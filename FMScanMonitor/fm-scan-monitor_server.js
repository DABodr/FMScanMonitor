'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const pluginsApi = require('../../server/plugins_api');
const { logInfo, logWarn, logError } = require('../../server/console');
const { publishStaticAssets } = require('./fm-scan-monitor-assets');
const {
    ADMIN_PAUSE_REASON,
    FMScanMonitorEngine,
    PUBLIC_CONTROL_PAUSE_REASON,
    frequencyAllowedByTunerBand,
    highpointScannerState,
    normalizeHiddenRule,
    normalizeHiddenRules,
    publicControlAllowedDuringPause,
    publicControlMayResume,
    publicTuneAccessMode,
    publicTuneRateLimited,
    resultIsHidden,
    retryAsync,
    shouldResumeAfterHighpoint,
    tunerBandFromConfig
} = require('./fm-scan-monitor-engine');

try {
    const assetPublication = publishStaticAssets();
    if (assetPublication.copied.length) {
        logInfo(`[FM Scan Monitor] Published ${assetPublication.copied.length} browser asset(s) for this platform.`);
    }
} catch (error) {
    logWarn(`[FM Scan Monitor] Browser asset publication failed: ${error.message}`);
}

const COMMAND_TYPE = 'FMScanMonitor/command';
const HELLO_TYPE = 'FMScanMonitor/hello';
const STATE_TYPE = 'FMScanMonitor/state';
const ERROR_TYPE = 'FMScanMonitor/error';
const PUBLIC_CONTROL_EXPIRED_TYPE = 'FMScanMonitor/public-control-expired';
const PUBLIC_CONTROL_RESUME_DELAY_MS = 10000;
const HIGHPOINT_RESUME_DELAY_MS = 2000;
const HIGHPOINT_PAUSE_REASON = 'Highpoint Scanner active';
const TELEMETRY_REQUEST_TIMEOUT_MS = 2500;
const TELEMETRY_RETRY_ATTEMPTS = 3;
const TELEMETRY_RETRY_DELAY_MS = 250;
const HIDDEN_RULES_PATH = path.join(__dirname, '..', '..', 'plugins_configs', 'fm-scan-monitor-hidden.json');
const clients = new Map();
const publicControlLeases = new Set();
let publicControlResumeTimer = null;
let publicControlExpiryTimer = null;
let publicControlExpiresAt = null;
let highpointScannerActive = false;
let highpointResumeTimer = null;
const loadedHiddenState = loadHiddenRuleState();
let hiddenRules = loadedHiddenState.rules;
let hiddenRulesInitialized = loadedHiddenState.initialized;

function loadHiddenRuleState() {
    if (!fs.existsSync(HIDDEN_RULES_PATH)) return { rules: [], initialized: false };
    try {
        const saved = JSON.parse(fs.readFileSync(HIDDEN_RULES_PATH, 'utf8'));
        const rules = normalizeHiddenRules(Array.isArray(saved) ? saved : saved?.rules);
        return { rules, initialized: true };
    } catch (error) {
        logWarn(`[FM Scan Monitor] Hidden-station file could not be read: ${error.message}`);
        return { rules: [], initialized: false };
    }
}

function persistHiddenRules() {
    const temporaryPath = `${HIDDEN_RULES_PATH}.${process.pid}.tmp`;
    const content = `${JSON.stringify({ version: 1, rules: hiddenRules }, null, 2)}\n`;
    try {
        fs.mkdirSync(path.dirname(HIDDEN_RULES_PATH), { recursive: true });
        fs.writeFileSync(temporaryPath, content, 'utf8');
        try {
            fs.renameSync(temporaryPath, HIDDEN_RULES_PATH);
        } catch (_) {
            fs.copyFileSync(temporaryPath, HIDDEN_RULES_PATH);
            fs.unlinkSync(temporaryPath);
        }
    } catch (error) {
        try { if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath); }
        catch (_) {}
        logWarn(`[FM Scan Monitor] Hidden stations remain active in memory but could not be saved: ${error.message}`);
    }
}

function hiddenRuleEquals(left, right) {
    return left.type === right.type
        && left.frequency === right.frequency
        && left.pi === right.pi;
}

function replaceHiddenRules(rules) {
    hiddenRules = normalizeHiddenRules(rules);
    hiddenRulesInitialized = true;
    persistHiddenRules();
    publish(engine.snapshot());
}

function setHiddenRule(rule, hidden) {
    const normalized = normalizeHiddenRule(rule);
    if (!normalized) throw new Error('The hidden-station rule is invalid.');
    const existing = hiddenRules.findIndex(value => hiddenRuleEquals(value, normalized));
    if (hidden && existing < 0) hiddenRules.push(normalized);
    else if (!hidden && existing >= 0) hiddenRules.splice(existing, 1);
    hiddenRules = normalizeHiddenRules(hiddenRules);
    hiddenRulesInitialized = true;
    persistHiddenRules();
    publish(engine.snapshot());
}

function settingsForTuner(settings = {}) {
    const { startFrequency, endFrequency } = tunerBandFromConfig(pluginsApi.getServerConfig());
    return {
        ...settings,
        startFrequency,
        endFrequency,
        step: 0.1,
        tuningDelay: 450
    };
}

// FM-DX Webserver relays every message a browser sends on /data_plugins to
// all connected browsers, so anyone can forge FMScanMonitor messages. Each
// connection gets a secret token, sent only on that socket (direct sends are
// never relayed); browsers ignore FMScanMonitor messages without it.
function send(ws, type, value) {
    if (!ws || ws.readyState !== 1) return;
    const token = clients.get(ws)?.channelToken;
    if (!token) return;
    try {
        ws.send(JSON.stringify({ type, value, token }));
    } catch (error) {
        logWarn(`[FM Scan Monitor] Client update failed: ${error.message}`);
    }
}

function canClientTune(client = {}) {
    const config = pluginsApi.getServerConfig();
    if (client.isAdmin) return true;
    if (config?.lockToAdmin) return false;
    return Boolean(config?.publicTuner || client.isTuneAuthenticated);
}

function snapshotForClient(snapshot, client = {}, ws = null) {
    const remainingMs = publicControlExpiresAt == null
        ? null
        : Math.max(0, publicControlExpiresAt - Date.now());
    const enrichedSnapshot = {
        ...snapshot,
        publicControlUsers: publicControlLeases.size,
        hasPublicControl: Boolean(ws && publicControlLeases.has(ws)),
        canUsePublicTuner: canClientTune(client),
        publicControlRemainingMs: remainingMs,
        publicControlUnlimited: Boolean(publicControlLeases.size && publicControlExpiresAt == null),
        highpointScannerActive
    };
    if (client.isAdmin) {
        return {
            ...enrichedSnapshot,
            hiddenRules: hiddenRules.map(rule => ({ ...rule })),
            hiddenRulesInitialized
        };
    }
    const visibleResults = Array.isArray(enrichedSnapshot.results)
        ? enrichedSnapshot.results.filter(result => !resultIsHidden(
            result,
            hiddenRules,
            enrichedSnapshot.settings?.showHiddenWithDifferentPi !== false
        ))
        : [];
    const { settings, ...publicSnapshot } = enrichedSnapshot;
    return {
        ...publicSnapshot,
        results: visibleResults,
        localDistanceKm: settings?.localDistanceKm,
        dxDistanceKm: settings?.dxDistanceKm,
        readOnly: true
    };
}

function sendSnapshot(ws, client = clients.get(ws), snapshot = engine.snapshot()) {
    send(ws, STATE_TYPE, snapshotForClient(snapshot, client, ws));
}

function publish(snapshot) {
    if (!snapshot.scanning) {
        cancelPublicControlResume();
        cancelPublicControlExpiry();
        if (publicControlLeases.size) publicControlLeases.clear();
    }
    clients.forEach((client, ws) => sendSnapshot(ws, client, snapshot));
}

function cancelPublicControlResume() {
    if (!publicControlResumeTimer) return;
    clearTimeout(publicControlResumeTimer);
    publicControlResumeTimer = null;
}

function cancelPublicControlExpiry() {
    if (publicControlExpiryTimer) clearTimeout(publicControlExpiryTimer);
    publicControlExpiryTimer = null;
    publicControlExpiresAt = null;
}

function cancelHighpointResume() {
    if (!highpointResumeTimer) return;
    clearTimeout(highpointResumeTimer);
    highpointResumeTimer = null;
}

function clearPublicControlLeases(message = '') {
    const affectedClients = [...publicControlLeases];
    publicControlLeases.clear();
    cancelPublicControlResume();
    cancelPublicControlExpiry();
    if (message) {
        affectedClients.forEach(ws => send(ws, PUBLIC_CONTROL_EXPIRED_TYPE, message));
    }
}

function configuredPublicControlTimeoutMinutes() {
    const value = Number(engine.settings?.publicControlTimeoutMinutes);
    return Number.isFinite(value) ? Math.min(1440, Math.max(0, value)) : 10;
}

function armPublicControlExpiry() {
    cancelPublicControlExpiry();
    if (!publicControlLeases.size) return;
    const timeoutMinutes = configuredPublicControlTimeoutMinutes();
    if (timeoutMinutes === 0) return;
    const durationMs = timeoutMinutes * 60 * 1000;
    publicControlExpiresAt = Date.now() + durationMs;
    publicControlExpiryTimer = setTimeout(expirePublicControl, durationMs);
}

function expirePublicControl() {
    const expiredClients = [...publicControlLeases];
    cancelPublicControlExpiry();
    publicControlLeases.clear();
    expiredClients.forEach(ws => send(
        ws,
        PUBLIC_CONTROL_EXPIRED_TYPE,
        'Public tuner control time limit reached. The scan has resumed.'
    ));
    if (highpointScannerActive || !resumeAfterPublicControl()) publish(engine.snapshot());
}

function resumeAfterPublicControl() {
    if (!publicControlMayResume({ paused: engine.paused, pauseReason: engine.pauseReason })) return false;
    return engine.resume();
}

function schedulePublicControlResume() {
    cancelPublicControlResume();
    if (publicControlLeases.size || highpointScannerActive || !engine.scanning) return;
    if (!publicControlMayResume({ paused: engine.paused, pauseReason: engine.pauseReason })) return;
    publicControlResumeTimer = setTimeout(() => {
        publicControlResumeTimer = null;
        if (!publicControlLeases.size && !highpointScannerActive) resumeAfterPublicControl();
    }, PUBLIC_CONTROL_RESUME_DELAY_MS);
    publish(engine.snapshot());
}

function acquirePublicControl(ws, client) {
    if (client?.isAdmin) throw new Error('Public tuner control is only available outside administrator mode.');
    if (!canClientTune(client)) throw new Error('The public tuner is currently locked.');
    if (!engine.scanning) throw new Error('No scan is currently running.');
    if (highpointScannerActive) throw new Error('Highpoint Scanner currently controls the tuner.');
    if (!publicControlAllowedDuringPause({ paused: engine.paused, pauseReason: engine.pauseReason })) {
        throw new Error('The administrator has paused the scan; public tuner control is unavailable.');
    }
    if (publicControlLeases.has(ws)) return;
    cancelPublicControlResume();
    publicControlLeases.add(ws);
    armPublicControlExpiry();
    if (!engine.pause(PUBLIC_CONTROL_PAUSE_REASON)) publish(engine.snapshot());
}

function releasePublicControl(ws, { immediate = false } = {}) {
    if (!publicControlLeases.delete(ws)) return;
    if (publicControlLeases.size) publish(engine.snapshot());
    else {
        cancelPublicControlExpiry();
        if (immediate) {
            cancelPublicControlResume();
            if (highpointScannerActive || !resumeAfterPublicControl()) publish(engine.snapshot());
        } else {
            schedulePublicControlResume();
        }
    }
}

function removeClient(ws) {
    clients.delete(ws);
    releasePublicControl(ws);
}

function scheduleHighpointResume() {
    cancelHighpointResume();
    if (highpointScannerActive || !engine.scanning || !engine.paused || engine.pauseReason !== HIGHPOINT_PAUSE_REASON) return;
    highpointResumeTimer = setTimeout(() => {
        highpointResumeTimer = null;
        if (!highpointScannerActive && !publicControlLeases.size && engine.pauseReason === HIGHPOINT_PAUSE_REASON) {
            engine.resume();
        }
    }, HIGHPOINT_RESUME_DELAY_MS);
}

function handleHighpointScannerMessage(message) {
    const active = highpointScannerState(message);
    if (active == null || active === highpointScannerActive) return;
    highpointScannerActive = active;
    cancelHighpointResume();

    if (active) {
        const resumeAfterHighpoint = shouldResumeAfterHighpoint({
            scanning: engine.scanning,
            paused: engine.paused,
            pauseReason: engine.pauseReason,
            publicControlUsers: publicControlLeases.size
        });
        clearPublicControlLeases('Public tuner control ended because Highpoint Scanner was started.');
        if (resumeAfterHighpoint) engine.pause(HIGHPOINT_PAUSE_REASON, { replaceReason: true });
        else publish(engine.snapshot());
        return;
    }

    publish(engine.snapshot());
    scheduleHighpointResume();
}

function requestTelemetry(config) {
    const port = Number(config?.webserver?.webserverPort) || 8080;
    return new Promise((resolve, reject) => {
        const request = http.get({
            hostname: '127.0.0.1',
            port,
            path: '/api',
            timeout: TELEMETRY_REQUEST_TIMEOUT_MS
        }, response => {
            if (response.statusCode !== 200) {
                response.resume();
                reject(new Error(`Telemetry API returned ${response.statusCode}.`));
                return;
            }
            let body = '';
            response.setEncoding('utf8');
            response.on('data', chunk => {
                body += chunk;
                if (body.length > 1024 * 1024) request.destroy(new Error('Telemetry response is too large.'));
            });
            response.on('end', () => {
                try {
                    const telemetry = JSON.parse(body);
                    const receiverLatitude = Number(config?.identification?.lat);
                    const receiverLongitude = Number(config?.identification?.lon);
                    if (Number.isFinite(receiverLatitude) && Number.isFinite(receiverLongitude)) {
                        telemetry.receiverLocation = {
                            latitude: receiverLatitude,
                            longitude: receiverLongitude
                        };
                    }
                    resolve(telemetry);
                }
                catch (_) { reject(new Error('Telemetry API returned invalid JSON.')); }
            });
        });
        request.on('timeout', () => request.destroy(new Error('Telemetry API timed out.')));
        request.on('error', reject);
    });
}

async function readTelemetry() {
    const config = pluginsApi.getServerConfig();
    try {
        return await retryAsync(
            () => requestTelemetry(config),
            { attempts: TELEMETRY_RETRY_ATTEMPTS, delayMs: TELEMETRY_RETRY_DELAY_MS }
        );
    } catch (error) {
        const detail = String(error?.message || 'Telemetry API request failed').replace(/\.$/, '');
        const telemetryError = new Error(`${detail} after ${TELEMETRY_RETRY_ATTEMPTS} attempts.`);
        telemetryError.code = 'FM_SCAN_TELEMETRY_UNAVAILABLE';
        telemetryError.transient = true;
        throw telemetryError;
    }
}

const engine = new FMScanMonitorEngine({
    sendCommand: command => pluginsApi.sendPrivilegedCommand(command, true),
    readTelemetry,
    publish,
    log(level, error) {
        if (level === 'error') logError(`[FM Scan Monitor] ${error.message || error}`);
        else if (level === 'warn') logWarn(`[FM Scan Monitor] Temporary telemetry issue: ${error.message || error}`);
    }
});

async function handleCommand(ws, message, client) {
    const value = message.value && typeof message.value === 'object' ? message.value : {};
    if (value.action === 'tune') {
        // Same rule as FM-DX Webserver's own tune handler: the limits apply to
        // every user, administrators included.
        const band = tunerBandFromConfig(pluginsApi.getServerConfig());
        if (!frequencyAllowedByTunerBand(value.frequency, band)) {
            throw new Error('This frequency is outside the tuning limits set by the administrator.');
        }
    }
    if (value.action === 'get-state') {
        sendSnapshot(ws, client);
        return;
    }
    if (value.action === 'acquire-public-control') {
        acquirePublicControl(ws, client);
        return;
    }
    if (value.action === 'release-public-control') {
        releasePublicControl(ws, { immediate: true });
        return;
    }
    if (value.action === 'tune' && !client?.isAdmin) {
        const accessMode = publicTuneAccessMode({
            canUsePublicTuner: canClientTune(client),
            scanning: engine.scanning,
            paused: engine.paused,
            ownsPublicControl: publicControlLeases.has(ws),
            publicControlUsers: publicControlLeases.size
        });
        if (!accessMode) throw new Error('Public tuning is not available in the current scanner state.');
        const now = Date.now();
        if (publicTuneRateLimited(client?.lastPublicTuneAt, now)) {
            throw new Error('Please wait a moment before tuning again.');
        }
        if (client) client.lastPublicTuneAt = now;
        await engine.tune(value.frequency, { preservePausedScan: accessMode !== 'idle' });
        return;
    }
    if (!client?.isAdmin) throw new Error('Administrator access is required for scanner controls.');
    switch (value.action) {
        case 'start':
            if (highpointScannerActive) throw new Error('Stop Highpoint Scanner before starting FM Scan Monitor.');
            engine.start(Boolean(value.continuous), settingsForTuner(value.settings));
            break;
        case 'resume-scan':
            {
                if (highpointScannerActive) throw new Error('Stop Highpoint Scanner before resuming FM Scan Monitor.');
                let tunerFrequency = engine.resumeFrequency;
                try {
                    const telemetry = await readTelemetry();
                    const currentFrequency = Number(telemetry?.freq);
                    if (Number.isFinite(currentFrequency)) tunerFrequency = currentFrequency;
                } catch (error) {
                    logWarn(`[FM Scan Monitor] Current tuner frequency could not be read; using the stopped scan position: ${error.message}`);
                }
                if (!engine.resumeStopped(settingsForTuner(value.settings), tunerFrequency)) {
                    throw new Error('No stopped scan is available to resume.');
                }
            }
            break;
        case 'stop':
            engine.stop();
            break;
        case 'pause-admin':
            if (highpointScannerActive) throw new Error('Highpoint Scanner currently controls the tuner.');
            clearPublicControlLeases('Public tuner control ended by the administrator.');
            engine.pause(ADMIN_PAUSE_REASON, { replaceReason: true });
            break;
        case 'resume-admin':
            if (highpointScannerActive) throw new Error('Stop Highpoint Scanner before resuming FM Scan Monitor.');
            clearPublicControlLeases('The administrator resumed FM Scan Monitor.');
            engine.resume();
            break;
        case 'tune':
            await engine.tune(value.frequency);
            break;
        case 'clear':
            engine.clear();
            break;
        case 'initialize-hidden-rules':
            if (!hiddenRulesInitialized) replaceHiddenRules(value.rules);
            else sendSnapshot(ws, client);
            break;
        case 'set-hidden':
            setHiddenRule(value.rule, value.hidden === true);
            break;
        case 'reset-hidden':
            replaceHiddenRules([]);
            break;
        case 'settings':
            {
                const settings = settingsForTuner(value.settings);
                engine.setSettings(settings);
                if (publicControlLeases.size) {
                    armPublicControlExpiry();
                    publish(engine.snapshot());
                }
            }
            break;
        default:
            throw new Error('Unknown FM Scan Monitor command.');
    }
}

const pluginsWss = pluginsApi.getPluginsWss();
if (!pluginsWss) {
    logError('[FM Scan Monitor] Plugin WebSocket is unavailable.');
} else {
    pluginsWss.on('connection', (ws, request) => {
        const client = {
            isAdmin: request?.session?.isAdminAuthenticated === true,
            isTuneAuthenticated: request?.session?.isTuneAuthenticated === true,
            channelToken: crypto.randomBytes(16).toString('hex')
        };
        clients.set(ws, client);
        // Sent synchronously on connection, so it reaches the browser before
        // any relayed message can.
        send(ws, HELLO_TYPE, { protocol: 2 });
        sendSnapshot(ws, client);
        ws.on('message', raw => {
            let message;
            try { message = JSON.parse(raw.toString()); }
            catch (_) { return; }
            if (client.isAdmin) handleHighpointScannerMessage(message);
            if (message?.type !== COMMAND_TYPE) return;
            handleCommand(ws, message, client).catch(error => {
                logWarn(`[FM Scan Monitor] Command rejected: ${error.message}`);
                send(ws, ERROR_TYPE, error.message || 'Command failed.');
            });
        });
        ws.on('close', () => removeClient(ws));
        ws.on('error', () => removeClient(ws));
    });
    logInfo('[FM Scan Monitor] Persistent scan engine is ready.');
}

module.exports = { engine };
