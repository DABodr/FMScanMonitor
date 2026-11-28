'use strict';

const DEFAULTS = Object.freeze({
    startFrequency: 87.5,
    endFrequency: 108.0,
    step: 0.1,
    signalThreshold: 20,
    tuningDelay: 450,
    rdsTimeout: 15000,
    publicControlTimeoutMinutes: 10,
    localDistanceKm: 10,
    dxDistanceKm: 100,
    showHiddenWithDifferentPi: true
});

const RDS_SAMPLE_INTERVAL = 300;
const TUNER_FREQUENCY_CONFIRM_TIMEOUT = 5000;
const TUNER_FREQUENCY_CONFIRM_INTERVAL = 100;
const TUNER_FREQUENCY_CONFIRM_ATTEMPTS = 2;
const TRANSIENT_SCAN_RETRY_DELAY = 5000;
const BAND_SURVEY_RECENT_WINDOW = 20;
const RDS_MINIMUM_VOTES = 3;
const RDS_MAX_ACCEPTED_PS_ERROR = 4;
const ADJACENT_CHANNEL_GAP_DB = 15;
const MAX_HIDDEN_RULES = 2048;
const COUNTRY_CODE_ALIASES = Object.freeze({
    A: 'AT', AUT: 'AT',
    BE: 'BEL', BEL: 'BEL', BELGIUM: 'BEL',
    CHE: 'CH', SUI: 'CH', SWITZERLAND: 'CH',
    D: 'DE', DEU: 'DE', GER: 'DE', GERMANY: 'DE',
    DNK: 'DK',
    E: 'ES', ESP: 'ES', SPAIN: 'ES',
    F: 'FR', FRA: 'FR', FRANCE: 'FR',
    G: 'UK', GB: 'UK', GBR: 'UK', 'UNITED KINGDOM': 'UK',
    HOL: 'NL', NLD: 'NL', NETHERLANDS: 'NL', HOLLAND: 'NL',
    I: 'IT', ITA: 'IT', ITALY: 'IT',
    IRL: 'IE', LUX: 'LUX', NOR: 'NO', POL: 'PL', POR: 'PT', PRT: 'PT', S: 'SE', SWE: 'SE'
});

function sleep(milliseconds) {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function retryAsync(operation, { attempts = 3, delayMs = 250 } = {}) {
    if (typeof operation !== 'function') throw new TypeError('A retry operation is required.');
    const maximumAttempts = Math.max(1, Math.trunc(Number(attempts) || 1));
    const retryDelay = Math.max(0, Number(delayMs) || 0);
    let lastError = null;
    for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
        try {
            return await operation(attempt);
        } catch (error) {
            lastError = error instanceof Error ? error : new Error(String(error));
            if (attempt < maximumAttempts && retryDelay > 0) await sleep(retryDelay);
        }
    }
    throw lastError;
}

function normalizePi(value) {
    const pi = String(value ?? '').trim().toUpperCase();
    return /^[0-9A-F]{4}$/.test(pi) && pi !== '0000' ? pi : '';
}

function normalizePs(value) {
    const ps = String(value ?? '').trim();
    return ps && !/^[?\-_ ]+$/.test(ps) ? ps : '';
}

function normalizeTransmitterCountry(value) {
    const country = String(value ?? '').trim().toUpperCase();
    return country ? (COUNTRY_CODE_ALIASES[country] || country) : '';
}

function parsePsErrors(value) {
    if (Array.isArray(value)) return value.map(Number).filter(Number.isFinite);
    return String(value ?? '')
        .split(',')
        .map(part => Number(part.trim()))
        .filter(Number.isFinite);
}

function hasAcceptablePsErrors(errors) {
    return !errors.some(error => error > RDS_MAX_ACCEPTED_PS_ERROR);
}

function readRdsFlag(data, pi, ps) {
    if (typeof data.rds === 'boolean') return data.rds;
    if (data.rds === 1 || data.rds === '1' || data.rds === 'true') return true;
    if (data.rds === 0 || data.rds === '0' || data.rds === 'false') return false;
    return Boolean(pi || ps);
}

function boundedNumber(value, minimum, maximum, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(maximum, Math.max(minimum, number)) : fallback;
}

function normalizeHiddenRule(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const type = ['frequency', 'pi', 'station'].includes(input.type) ? input.type : 'station';
    const pi = normalizePi(input.pi);
    if (type === 'pi') return pi ? { type, pi } : null;
    const frequency = Number(input.frequency);
    if (!Number.isFinite(frequency) || frequency < 50 || frequency > 200) return null;
    return { type, frequency: Number(frequency.toFixed(3)), pi };
}

function hiddenRuleKey(rule) {
    return `${rule.type}|${rule.frequency ?? ''}|${rule.pi || ''}`;
}

function normalizeHiddenRules(input) {
    if (!Array.isArray(input)) return [];
    const rules = [];
    const seen = new Set();
    for (const value of input) {
        const rule = normalizeHiddenRule(value);
        if (!rule) continue;
        const key = hiddenRuleKey(rule);
        if (seen.has(key)) continue;
        seen.add(key);
        rules.push(rule);
        if (rules.length >= MAX_HIDDEN_RULES) break;
    }
    return rules;
}

function resultMatchesHiddenRule(result, rule, showHiddenWithDifferentPi = true) {
    const normalizedRule = normalizeHiddenRule(rule);
    if (!normalizedRule || !result || typeof result !== 'object') return false;
    const resultPi = normalizePi(result.pi);
    if (normalizedRule.type === 'pi') return Boolean(resultPi && normalizedRule.pi === resultPi);
    const frequency = Number(result.frequency);
    if (!Number.isFinite(frequency) || Number(frequency.toFixed(3)) !== normalizedRule.frequency) return false;
    if (normalizedRule.type === 'frequency') {
        return !(showHiddenWithDifferentPi && normalizedRule.pi && resultPi && normalizedRule.pi !== resultPi);
    }
    return normalizedRule.pi === resultPi;
}

function resultIsHidden(result, rules, showHiddenWithDifferentPi = true) {
    return normalizeHiddenRules(rules).some(rule => resultMatchesHiddenRule(result, rule, showHiddenWithDifferentPi));
}

function publicTuneAccessMode({
    canUsePublicTuner = false,
    scanning = false,
    paused = false,
    ownsPublicControl = false,
    publicControlUsers = 0
} = {}) {
    if (!canUsePublicTuner) return '';
    if (!scanning) return 'idle';
    if (!paused) return '';
    if (ownsPublicControl) return 'owned-pause';
    return Math.max(0, Number(publicControlUsers) || 0) === 0 ? 'administrator-pause' : '';
}

function highpointScannerState(message) {
    if (!message || message.type !== 'Scanner' || !message.value || typeof message.value !== 'object') return null;
    const status = String(message.value.status ?? '').trim().toLowerCase();
    if (!['broadcast', 'command', 'send'].includes(status)) return null;
    const scan = String(message.value.Scan ?? '').trim().toLowerCase();
    if (scan === 'on') return true;
    if (scan === 'off') return false;
    return null;
}

const PUBLIC_CONTROL_PAUSE_REASON = 'Tuner in use';
const ADMIN_PAUSE_REASON = 'Administrator tuner control';
const PUBLIC_TUNE_MIN_INTERVAL_MS = 1000;

// FM-DX Webserver only enforces tuningLowerLimit/tuningUpperLimit when
// webserver.tuningLimit is truthy (the same test as its /text tune handler);
// its default limits (100-108 MHz) must not shrink the scan band otherwise.
function tunerBandFromConfig(config) {
    const webserver = config?.webserver || {};
    const fallback = {
        startFrequency: DEFAULTS.startFrequency,
        endFrequency: DEFAULTS.endFrequency,
        limited: false
    };
    if (!webserver.tuningLimit) return fallback;
    const lower = String(webserver.tuningLowerLimit ?? '').trim();
    const upper = String(webserver.tuningUpperLimit ?? '').trim();
    const startFrequency = lower === '' ? NaN : Number(lower);
    const endFrequency = upper === '' ? NaN : Number(upper);
    if (!Number.isFinite(startFrequency) || !Number.isFinite(endFrequency)) return fallback;
    if (startFrequency >= endFrequency) throw new Error('The Webserver tuner frequency range is invalid.');
    return { startFrequency, endFrequency, limited: true };
}

function frequencyAllowedByTunerBand(frequency, band) {
    const value = Number(frequency);
    if (!Number.isFinite(value)) return false;
    if (!band?.limited) return true;
    return value >= band.startFrequency - 0.0005 && value <= band.endFrequency + 0.0005;
}

// A visitor may neither take over nor end a pause the administrator placed.
function publicControlAllowedDuringPause({ paused = false, pauseReason = '' } = {}) {
    return !(paused && pauseReason === ADMIN_PAUSE_REASON);
}

function publicControlMayResume({ paused = false, pauseReason = '' } = {}) {
    return Boolean(paused) && pauseReason !== ADMIN_PAUSE_REASON;
}

function publicTuneRateLimited(lastTuneAt, now = Date.now(), minimumIntervalMs = PUBLIC_TUNE_MIN_INTERVAL_MS) {
    const previous = Number(lastTuneAt);
    return Number.isFinite(previous) && now - previous < minimumIntervalMs;
}

function shouldResumeAfterHighpoint({
    scanning = false,
    paused = false,
    pauseReason = '',
    publicControlUsers = 0
} = {}) {
    if (!scanning) return false;
    if (!paused) return true;
    return Math.max(0, Number(publicControlUsers) || 0) > 0 || pauseReason === PUBLIC_CONTROL_PAUSE_REASON;
}

function destinationPoint(latitude, longitude, distanceKm, azimuthDeg) {
    if (![latitude, longitude, distanceKm, azimuthDeg].every(Number.isFinite)) return null;
    const angularDistance = distanceKm / 6371;
    const bearing = azimuthDeg * Math.PI / 180;
    const lat1 = latitude * Math.PI / 180;
    const lon1 = longitude * Math.PI / 180;
    const lat2 = Math.asin(
        (Math.sin(lat1) * Math.cos(angularDistance))
        + (Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing))
    );
    const lon2 = lon1 + Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1),
        Math.cos(angularDistance) - (Math.sin(lat1) * Math.sin(lat2))
    );
    return {
        latitude: lat2 * 180 / Math.PI,
        longitude: ((lon2 * 180 / Math.PI) + 540) % 360 - 180
    };
}

function sanitizeSettings(input = {}) {
    const dxDistanceKm = boundedNumber(input.dxDistanceKm, 2, 4000, DEFAULTS.dxDistanceKm);
    const localDistanceFallback = Math.min(DEFAULTS.localDistanceKm, dxDistanceKm - 1);
    const localDistanceKm = boundedNumber(input.localDistanceKm, 1, 3999, localDistanceFallback);
    if (localDistanceKm >= dxDistanceKm) {
        throw new Error('The LOC distance threshold must be lower than the DX distance threshold.');
    }
    const settings = {
        startFrequency: boundedNumber(input.startFrequency, 0.1, 2000, DEFAULTS.startFrequency),
        endFrequency: boundedNumber(input.endFrequency, 0.1, 2000, DEFAULTS.endFrequency),
        step: boundedNumber(input.step, 0.001, 10, DEFAULTS.step),
        signalThreshold: boundedNumber(input.signalThreshold, -50, 150, DEFAULTS.signalThreshold),
        tuningDelay: boundedNumber(input.tuningDelay, 100, 2000, DEFAULTS.tuningDelay),
        rdsTimeout: boundedNumber(input.rdsTimeout, 0, 60000, DEFAULTS.rdsTimeout),
        publicControlTimeoutMinutes: boundedNumber(input.publicControlTimeoutMinutes, 0, 1440, DEFAULTS.publicControlTimeoutMinutes),
        localDistanceKm,
        dxDistanceKm,
        showHiddenWithDifferentPi: input.showHiddenWithDifferentPi !== false
    };
    if (settings.startFrequency >= settings.endFrequency) {
        throw new Error('End frequency must be higher than start frequency.');
    }
    const steps = Math.floor(((settings.endFrequency - settings.startFrequency) / settings.step) + 0.000001);
    if (steps < 0 || steps > 10000) throw new Error('Invalid frequency range or step.');
    return settings;
}

function normalizeTelemetry(data) {
    if (!data || data.freq == null) return null;
    const frequency = Number(data.freq);
    if (!Number.isFinite(frequency)) return null;
    const pi = normalizePi(data.pi);
    const ps = normalizePs(data.ps);
    const psErrors = parsePsErrors(data.ps_errors);
    const psReliable = Boolean(ps && hasAcceptablePsErrors(psErrors));
    const rds = readRdsFlag(data, pi, ps);
    const txInfo = data.txInfo && typeof data.txInfo === 'object' ? data.txInfo : null;
    const txPi = normalizePi(txInfo?.pi);
    const txDistance = Number(txInfo?.dist);
    const txAzimuth = Number(txInfo?.azi);
    const receiverLatitude = Number(data.receiverLocation?.latitude);
    const receiverLongitude = Number(data.receiverLocation?.longitude);
    const txMatchesStation = Boolean(pi && (txPi === pi || txInfo?.reg === true));
    const hasReceiverCoordinates = Number.isFinite(receiverLatitude) && Number.isFinite(receiverLongitude);
    const transmitterCoordinates = txMatchesStation && hasReceiverCoordinates
        ? destinationPoint(receiverLatitude, receiverLongitude, txDistance, txAzimuth)
        : null;
    return {
        frequency,
        pi: rds ? pi : '',
        ps: rds ? ps : '',
        psErrors,
        psReliable: rds && psReliable,
        signal: Number(data.sig ?? data.signal ?? NaN),
        stereo: Boolean(data.st),
        rds,
        distanceKm: txMatchesStation && Number.isFinite(txDistance) && txDistance >= 0 && txDistance < 4000
            ? txDistance
            : null,
        azimuthDeg: txMatchesStation && Number.isFinite(txAzimuth) ? txAzimuth : null,
        transmitterId: txMatchesStation ? String(txInfo?.id ?? '').trim() : '',
        transmitterSite: txMatchesStation ? String(txInfo?.city ?? '').trim() : '',
        transmitterName: txMatchesStation ? String(txInfo?.tx ?? '').trim() : '',
        transmitterCountry: txMatchesStation ? normalizeTransmitterCountry(txInfo?.itu) : '',
        transmitterPowerKw: txMatchesStation && Number.isFinite(Number(txInfo?.erp)) ? Number(txInfo.erp) : null,
        transmitterPolarization: txMatchesStation ? String(txInfo?.pol ?? '').trim() : '',
        transmitterLatitude: transmitterCoordinates?.latitude ?? null,
        transmitterLongitude: transmitterCoordinates?.longitude ?? null,
        receiverLatitude: hasReceiverCoordinates ? receiverLatitude : null,
        receiverLongitude: hasReceiverCoordinates ? receiverLongitude : null
    };
}

function winningValue(samples, readValue, minimumVotes = RDS_MINIMUM_VOTES) {
    const votes = new Map();
    samples.forEach((sample, index) => {
        const value = readValue(sample);
        if (!value) return;
        const current = votes.get(value) || { value, count: 0, lastIndex: -1 };
        current.count += 1;
        current.lastIndex = index;
        votes.set(value, current);
    });
    const winner = [...votes.values()].sort((a, b) => (b.count - a.count) || (b.lastIndex - a.lastIndex))[0];
    return winner && winner.count >= minimumVotes ? winner : null;
}

function consolidateTelemetrySamples(samples, minimumVotes = RDS_MINIMUM_VOTES) {
    const usable = samples.filter(Boolean);
    if (!usable.length) return null;
    const latest = usable[usable.length - 1];
    const piWinner = winningValue(usable, sample => normalizePi(sample.pi), minimumVotes);
    const pi = piWinner?.value || '';
    const psWinner = pi ? winningValue(
        usable,
        sample => sample.pi === pi && sample.psReliable ? normalizePs(sample.ps) : '',
        minimumVotes
    ) : null;
    const ps = psWinner?.value || '';
    const metadata = pi
        ? [...usable].reverse().find(sample => sample.pi === pi && (sample.transmitterId || sample.transmitterSite || sample.transmitterName))
        : null;
    const source = metadata || latest;
    return {
        ...latest,
        pi,
        ps,
        rds: Boolean(pi),
        psConfirmed: Boolean(pi && ps),
        rdsSampleCount: usable.length,
        rdsPiVotes: piWinner?.count || 0,
        rdsPsVotes: psWinner?.count || 0,
        distanceKm: Number.isFinite(source.distanceKm) ? source.distanceKm : latest.distanceKm,
        azimuthDeg: Number.isFinite(source.azimuthDeg) ? source.azimuthDeg : latest.azimuthDeg,
        transmitterId: source.transmitterId || latest.transmitterId,
        transmitterSite: source.transmitterSite || latest.transmitterSite,
        transmitterName: source.transmitterName || latest.transmitterName,
        transmitterCountry: source.transmitterCountry || latest.transmitterCountry,
        transmitterPowerKw: Number.isFinite(source.transmitterPowerKw) ? source.transmitterPowerKw : latest.transmitterPowerKw,
        transmitterPolarization: source.transmitterPolarization || latest.transmitterPolarization,
        transmitterLatitude: Number.isFinite(source.transmitterLatitude) ? source.transmitterLatitude : latest.transmitterLatitude,
        transmitterLongitude: Number.isFinite(source.transmitterLongitude) ? source.transmitterLongitude : latest.transmitterLongitude,
        receiverLatitude: Number.isFinite(source.receiverLatitude) ? source.receiverLatitude : latest.receiverLatitude,
        receiverLongitude: Number.isFinite(source.receiverLongitude) ? source.receiverLongitude : latest.receiverLongitude
    };
}

function normalizedIdentity(value) {
    return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function sameStationIdentity(left, right) {
    if (!left.pi || left.pi !== right.pi) return false;
    const leftPs = normalizedIdentity(left.ps);
    const rightPs = normalizedIdentity(right.ps);
    if (leftPs && rightPs && leftPs === rightPs) return true;
    const leftName = normalizedIdentity(left.transmitterName);
    const rightName = normalizedIdentity(right.transmitterName);
    return Boolean(leftName && rightName && leftName === rightName);
}

class FMScanMonitorEngine {
    constructor({
        sendCommand,
        readTelemetry,
        publish = () => {},
        log = () => {},
        rdsSampleInterval = RDS_SAMPLE_INTERVAL,
        tunerFrequencyConfirmTimeout = TUNER_FREQUENCY_CONFIRM_TIMEOUT,
        tunerFrequencyConfirmInterval = TUNER_FREQUENCY_CONFIRM_INTERVAL,
        tunerFrequencyConfirmAttempts = TUNER_FREQUENCY_CONFIRM_ATTEMPTS,
        transientScanRetryDelay = TRANSIENT_SCAN_RETRY_DELAY,
        bandSurveyRecentWindow = BAND_SURVEY_RECENT_WINDOW
    }) {
        if (typeof sendCommand !== 'function' || typeof readTelemetry !== 'function') {
            throw new TypeError('sendCommand and readTelemetry are required.');
        }
        this.sendCommand = sendCommand;
        this.readTelemetry = readTelemetry;
        this.publishSnapshot = publish;
        this.log = log;
        this.rdsSampleInterval = boundedNumber(rdsSampleInterval, 1, 2000, RDS_SAMPLE_INTERVAL);
        this.tunerFrequencyConfirmTimeout = boundedNumber(tunerFrequencyConfirmTimeout, 20, 30000, TUNER_FREQUENCY_CONFIRM_TIMEOUT);
        this.tunerFrequencyConfirmInterval = boundedNumber(tunerFrequencyConfirmInterval, 5, 2000, TUNER_FREQUENCY_CONFIRM_INTERVAL);
        this.tunerFrequencyConfirmAttempts = Math.trunc(boundedNumber(tunerFrequencyConfirmAttempts, 1, 5, TUNER_FREQUENCY_CONFIRM_ATTEMPTS));
        this.transientScanRetryDelay = boundedNumber(transientScanRetryDelay, 20, 60000, TRANSIENT_SCAN_RETRY_DELAY);
        this.bandSurveyRecentWindow = Math.trunc(boundedNumber(bandSurveyRecentWindow, 3, 100, BAND_SURVEY_RECENT_WINDOW));
        this.results = new Map();
        this.bandSurvey = new Map();
        this.settings = { ...DEFAULTS };
        this.scanning = false;
        this.paused = false;
        this.pauseReason = null;
        this.stopRequested = false;
        this.continuous = false;
        this.cycles = 0;
        this.frequency = null;
        this.scanCursor = null;
        this.runStartFrequency = null;
        this.resumeAvailable = false;
        this.resumeFrequency = null;
        this.resumeContinuous = false;
        this.status = 'Idle';
        this.startedAt = null;
        this.runPromise = null;
        this.idleTimer = null;
        this.pauseWaiters = new Set();
    }

    snapshot() {
        return {
            protocol: 1,
            scanning: this.scanning,
            paused: this.paused,
            pauseReason: this.pauseReason,
            continuous: this.continuous,
            cycles: this.cycles,
            frequency: this.frequency,
            resumeAvailable: this.resumeAvailable,
            resumeFrequency: this.resumeFrequency,
            resumeContinuous: this.resumeContinuous,
            status: this.status,
            startedAt: this.startedAt,
            settings: { ...this.settings },
            results: [...this.results.values()].map(item => ({ ...item })),
            bandSurvey: [...this.bandSurvey.values()].map(item => {
                const recentSignals = Array.isArray(item.recentSignals) && item.recentSignals.length
                    ? item.recentSignals
                    : [item.currentSignal].filter(Number.isFinite);
                const recentSamples = recentSignals.length;
                const recentAverageSignal = recentSamples
                    ? recentSignals.reduce((sum, signal) => sum + signal, 0) / recentSamples
                    : item.averageSignal;
                const threshold = Number(this.settings.signalThreshold);
                const recentAboveThresholdSamples = Number.isFinite(threshold)
                    ? recentSignals.filter(signal => signal >= threshold).length
                    : 0;
                return {
                    frequency: item.frequency,
                    currentSignal: item.currentSignal,
                    averageSignal: item.averageSignal,
                    minimumSignal: item.minimumSignal,
                    maximumSignal: item.maximumSignal,
                    samples: item.samples,
                    aboveThresholdSamples: item.aboveThresholdSamples,
                    recentAverageSignal,
                    recentSamples,
                    recentAboveThresholdSamples,
                    recentOccupancyRatio: recentSamples ? recentAboveThresholdSamples / recentSamples : 0,
                    recentWindowSize: this.bandSurveyRecentWindow,
                    lastMeasured: item.lastMeasured
                };
            })
        };
    }

    publish() {
        this.publishSnapshot(this.snapshot());
    }

    setSettings(settings) {
        const nextSettings = sanitizeSettings(settings);
        // Keep the object identity used by an active scan cycle so changes made
        // from the settings dialog take effect without stopping the scanner.
        Object.assign(this.settings, nextSettings);
        this.publish();
        return true;
    }

    setPublicControlTimeoutMinutes(value) {
        this.settings.publicControlTimeoutMinutes = boundedNumber(
            value,
            0,
            1440,
            DEFAULTS.publicControlTimeoutMinutes
        );
        this.publish();
        return true;
    }

    start(continuous, settings, options = {}) {
        if (this.scanning) return false;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.settings = sanitizeSettings(settings);
        const resumeRun = Boolean(options.resume);
        const requestedStartFrequency = Number(options.startFrequency);
        const startFrequency = resumeRun && Number.isFinite(requestedStartFrequency)
            ? Math.min(this.settings.endFrequency, Math.max(this.settings.startFrequency, requestedStartFrequency))
            : this.settings.startFrequency;
        const startIndex = Math.ceil(((startFrequency - this.settings.startFrequency) / this.settings.step) - 0.000001);
        this.runStartFrequency = Number((this.settings.startFrequency + (Math.max(0, startIndex) * this.settings.step)).toFixed(3));
        this.scanCursor = this.runStartFrequency;
        this.frequency = this.runStartFrequency;
        this.scanning = true;
        this.paused = false;
        this.pauseReason = null;
        this.stopRequested = false;
        this.continuous = Boolean(continuous);
        this.resumeContinuous = this.continuous;
        this.resumeAvailable = false;
        this.resumeFrequency = null;
        if (!options.preserveProgress) this.cycles = 0;
        if (!options.preserveProgress || !this.startedAt) this.startedAt = new Date().toISOString();
        this.status = this.continuous ? 'Continuous scan' : 'Single scan';
        this.publish();

        const task = this.run();
        this.runPromise = task;
        task.finally(() => {
            if (this.runPromise === task) this.runPromise = null;
        });
        return true;
    }

    resumeStopped(settings, currentFrequency) {
        if (this.scanning || !this.resumeAvailable) return false;
        const nextSettings = sanitizeSettings(settings);
        const liveFrequency = Number(currentFrequency);
        const storedFrequency = Number(this.resumeFrequency);
        const requestedFrequency = Number.isFinite(liveFrequency)
            && liveFrequency >= nextSettings.startFrequency
            && liveFrequency <= nextSettings.endFrequency
            ? liveFrequency
            : storedFrequency;
        if (!Number.isFinite(requestedFrequency)) return false;
        return this.start(this.resumeContinuous, nextSettings, {
            resume: true,
            startFrequency: requestedFrequency,
            preserveProgress: true
        });
    }

    pause(reason = 'Tuner in use', { replaceReason = false } = {}) {
        if (!this.scanning) return false;
        if (this.paused && !replaceReason) return false;
        this.paused = true;
        this.pauseReason = String(reason || 'Tuner in use');
        this.frequency = null;
        this.status = `Paused - ${this.pauseReason}`;
        this.publish();
        return true;
    }

    wakePauseWaiters() {
        this.pauseWaiters.forEach(resolve => resolve());
        this.pauseWaiters.clear();
    }

    resume() {
        if (!this.scanning || !this.paused) return false;
        this.paused = false;
        this.pauseReason = null;
        this.status = this.continuous ? 'Continuous scan' : 'Single scan';
        this.wakePauseWaiters();
        this.publish();
        return true;
    }

    stop() {
        if (!this.scanning) return false;
        const cursor = Number(this.scanCursor);
        const displayedFrequency = Number(this.frequency);
        const resumeFrequency = Number.isFinite(cursor) ? cursor : displayedFrequency;
        this.resumeAvailable = Number.isFinite(resumeFrequency)
            && resumeFrequency >= this.settings.startFrequency
            && resumeFrequency <= this.settings.endFrequency;
        this.resumeFrequency = this.resumeAvailable ? Number(resumeFrequency.toFixed(3)) : null;
        this.resumeContinuous = this.continuous;
        this.stopRequested = true;
        this.paused = false;
        this.pauseReason = null;
        this.wakePauseWaiters();
        this.status = 'Stopping…';
        this.publish();
        return true;
    }

    clear() {
        this.results.clear();
        this.bandSurvey.clear();
        this.publish();
    }

    recordBandSample(sample, signalThreshold = this.settings.signalThreshold) {
        if (!sample || !Number.isFinite(sample.frequency) || !Number.isFinite(sample.signal)) return false;
        const frequency = Number(sample.frequency.toFixed(3));
        const key = frequency.toFixed(3);
        const signal = Number(sample.signal);
        const existing = this.bandSurvey.get(key);
        const samples = (existing?.samples || 0) + 1;
        const signalSum = (existing?.signalSum || 0) + signal;
        const threshold = Number(signalThreshold);
        const aboveThreshold = Number.isFinite(threshold) && signal >= threshold;
        const recentSignals = [...(Array.isArray(existing?.recentSignals) ? existing.recentSignals : []), signal]
            .slice(-this.bandSurveyRecentWindow);
        this.bandSurvey.set(key, {
            frequency,
            currentSignal: signal,
            averageSignal: signalSum / samples,
            minimumSignal: existing ? Math.min(existing.minimumSignal, signal) : signal,
            maximumSignal: existing ? Math.max(existing.maximumSignal, signal) : signal,
            samples,
            signalSum,
            aboveThresholdSamples: (existing?.aboveThresholdSamples || 0) + (aboveThreshold ? 1 : 0),
            recentSignals,
            lastMeasured: new Date().toISOString()
        });
        return true;
    }

    async tune(frequency, options = {}) {
        const target = Number(frequency);
        if (!Number.isFinite(target) || target < 0.1 || target > 2000) throw new Error('Invalid tune frequency.');
        const preservePausedScan = Boolean(options.preservePausedScan && this.scanning && this.paused);
        if (this.scanning && !preservePausedScan) {
            this.stop();
            if (this.runPromise) await this.runPromise;
        }
        if (this.idleTimer) clearTimeout(this.idleTimer);
        const sent = await this.sendCommand(`T${Math.round(target * 1000)}`);
        if (!sent) throw new Error('Receiver connection is not ready.');
        this.frequency = target;
        this.status = `Tuned to ${target.toFixed(3)} MHz`;
        this.publish();
        if (!this.scanning) {
            this.idleTimer = setTimeout(() => {
                if (!this.scanning) {
                    this.status = 'Idle';
                    this.publish();
                }
            }, 1800);
        }
    }

    async run() {
        let failed = false;
        let firstCycleStartFrequency = this.runStartFrequency;
        try {
            do {
                await this.scanCycle(firstCycleStartFrequency);
                firstCycleStartFrequency = null;
                if (!this.stopRequested) this.cycles += 1;
                this.publish();
            } while (this.continuous && !this.stopRequested);
        } catch (error) {
            failed = true;
            this.status = `Error: ${error.message || 'Scan failed'}`;
            this.log('error', error);
        } finally {
            const interrupted = this.stopRequested || failed;
            if (failed && !this.resumeAvailable && Number.isFinite(this.scanCursor)) {
                this.resumeAvailable = true;
                this.resumeFrequency = Number(this.scanCursor.toFixed(3));
            }
            if (!interrupted) {
                this.resumeAvailable = false;
                this.resumeFrequency = null;
            }
            this.scanning = false;
            this.paused = false;
            this.pauseReason = null;
            this.stopRequested = false;
            this.continuous = false;
            this.runStartFrequency = null;
            this.wakePauseWaiters();
            if (!failed) this.status = 'Idle';
            this.publish();
        }
    }

    async waitWhilePaused() {
        while (this.paused && !this.stopRequested) {
            await new Promise(resolve => this.pauseWaiters.add(resolve));
        }
        return !this.stopRequested;
    }

    async sleepInterruptible(milliseconds) {
        const deadline = Date.now() + milliseconds;
        while (!this.stopRequested && !this.paused && Date.now() < deadline) {
            await sleep(Math.min(50, deadline - Date.now()));
        }
        if (this.stopRequested) return 'stopped';
        if (this.paused) return 'paused';
        return 'complete';
    }

    async scanCycle(startFrequency = null) {
        const cfg = this.settings;
        const steps = Math.floor(((cfg.endFrequency - cfg.startFrequency) / cfg.step) + 0.000001);
        const requestedStart = Number(startFrequency);
        let index = Number.isFinite(requestedStart)
            ? Math.ceil(((requestedStart - cfg.startFrequency) / cfg.step) - 0.000001)
            : 0;
        index = Math.min(steps, Math.max(0, index));
        while (index <= steps && !this.stopRequested) {
            if (!await this.waitWhilePaused()) break;
            const frequency = Number((cfg.startFrequency + (index * cfg.step)).toFixed(3));
            this.scanCursor = frequency;
            let outcome;
            try {
                outcome = await this.scanFrequency(frequency, cfg);
            } catch (error) {
                if (!this.continuous || error?.transient !== true) throw error;
                const retrySeconds = (this.transientScanRetryDelay / 1000).toFixed(1);
                this.status = `Telemetry temporarily unavailable - retrying in ${retrySeconds} s`;
                this.log('warn', error);
                this.publish();
                const retryWait = await this.sleepInterruptible(this.transientScanRetryDelay);
                if (retryWait === 'stopped') break;
                // A pause or a completed delay both retry the same frequency.
                continue;
            }
            if (outcome === 'stopped') break;
            if (outcome === 'paused') continue;
            index += 1;
        }
    }

    async scanFrequency(frequency, cfg) {
        this.frequency = frequency;
        this.status = this.continuous ? 'Continuous scan' : 'Single scan';
        this.publish();
        const confirmation = await this.tuneAndConfirmFrequency(frequency, cfg);
        if (confirmation.outcome !== 'complete') return confirmation.outcome;
        const initialSample = confirmation.sample;
        this.recordBandSample(initialSample, cfg.signalThreshold);
        if (!Number.isFinite(initialSample.signal) || initialSample.signal < cfg.signalThreshold) return 'complete';

        this.status = `Station detected - waiting ${(cfg.rdsTimeout / 1000).toFixed(1)} s for data`;
        this.publish();
        const samples = [initialSample];
        const deadline = Date.now() + cfg.rdsTimeout;
        while (!this.stopRequested && !this.paused && Date.now() < deadline) {
            const sampleWait = await this.sleepInterruptible(Math.min(this.rdsSampleInterval, deadline - Date.now()));
            if (sampleWait !== 'complete') return sampleWait;
            const sample = normalizeTelemetry(await this.readTelemetry());
            if (this.stopRequested) return 'stopped';
            if (this.paused) return 'paused';
            if (this.matchesFrequency(sample, frequency, cfg.step)) samples.push(sample);
        }
        if (this.stopRequested) return 'stopped';
        if (this.paused) return 'paused';
        this.addResult(consolidateTelemetrySamples(samples));
        return 'complete';
    }

    async tuneAndConfirmFrequency(frequency, cfg) {
        for (let attempt = 1; attempt <= this.tunerFrequencyConfirmAttempts; attempt += 1) {
            if (attempt > 1) {
                this.status = `Waiting for tuner - retry ${attempt}/${this.tunerFrequencyConfirmAttempts} at ${frequency.toFixed(3)} MHz`;
                this.publish();
            }
            const sent = await this.sendCommand(`T${Math.round(frequency * 1000)}`);
            if (!sent) throw new Error('Receiver connection is not ready.');
            const tuningWait = await this.sleepInterruptible(cfg.tuningDelay);
            if (tuningWait !== 'complete') return { outcome: tuningWait, sample: null };
            const confirmation = await this.waitForTunedSample(
                frequency,
                cfg.step,
                Date.now() + this.tunerFrequencyConfirmTimeout
            );
            if (confirmation.outcome !== 'complete' || confirmation.sample) return confirmation;
        }
        throw new Error(`Tuner did not confirm ${frequency.toFixed(3)} MHz after ${this.tunerFrequencyConfirmAttempts} attempts.`);
    }

    async waitForTunedSample(frequency, step, deadline) {
        while (!this.stopRequested && !this.paused) {
            const sample = normalizeTelemetry(await this.readTelemetry());
            if (this.stopRequested) return { outcome: 'stopped', sample: null };
            if (this.paused) return { outcome: 'paused', sample: null };
            if (this.matchesFrequency(sample, frequency, step)) {
                return { outcome: 'complete', sample };
            }

            const remaining = deadline - Date.now();
            if (remaining <= 0) return { outcome: 'complete', sample: null };
            const confirmationWait = await this.sleepInterruptible(
                Math.min(this.tunerFrequencyConfirmInterval, remaining)
            );
            if (confirmationWait !== 'complete') {
                return { outcome: confirmationWait, sample: null };
            }
        }
        return { outcome: this.stopRequested ? 'stopped' : 'paused', sample: null };
    }

    matchesFrequency(sample, frequency, step) {
        return Boolean(sample && Math.abs(sample.frequency - frequency) <= Math.max(step / 2, 0.006));
    }

    addResult(sample) {
        if (!sample || !Number.isFinite(sample.frequency) || !Number.isFinite(sample.signal)) return false;
        const key = `${sample.frequency.toFixed(3)}|${sample.pi || '-'}`;
        const anonymousKey = `${sample.frequency.toFixed(3)}|-`;
        if (sample.pi) this.results.delete(anonymousKey);
        else if ([...this.results.values()].some(item => item.frequency === sample.frequency && item.pi)) return false;
        const now = new Date().toISOString();
        const existing = this.results.get(key);
        this.results.set(key, existing ? {
            ...existing,
            ps: existing.ps || sample.ps,
            psConfirmed: existing.psConfirmed || sample.psConfirmed,
            signal: sample.signal,
            bestSignal: Math.max(existing.bestSignal, sample.signal),
            lastSeen: now,
            detections: existing.detections + 1,
            stereo: sample.stereo || existing.stereo,
            rds: sample.rds || existing.rds,
            rdsSampleCount: Math.max(existing.rdsSampleCount || 0, sample.rdsSampleCount || 0),
            rdsPiVotes: Math.max(existing.rdsPiVotes || 0, sample.rdsPiVotes || 0),
            rdsPsVotes: Math.max(existing.rdsPsVotes || 0, sample.rdsPsVotes || 0),
            distanceKm: Number.isFinite(sample.distanceKm) ? sample.distanceKm : existing.distanceKm,
            azimuthDeg: Number.isFinite(sample.azimuthDeg) ? sample.azimuthDeg : existing.azimuthDeg,
            transmitterId: sample.transmitterId || existing.transmitterId,
            transmitterSite: sample.transmitterSite || existing.transmitterSite,
            transmitterName: sample.transmitterName || existing.transmitterName,
            transmitterCountry: sample.transmitterCountry || existing.transmitterCountry,
            transmitterPowerKw: Number.isFinite(sample.transmitterPowerKw) ? sample.transmitterPowerKw : existing.transmitterPowerKw,
            transmitterPolarization: sample.transmitterPolarization || existing.transmitterPolarization,
            transmitterLatitude: Number.isFinite(sample.transmitterLatitude) ? sample.transmitterLatitude : existing.transmitterLatitude,
            transmitterLongitude: Number.isFinite(sample.transmitterLongitude) ? sample.transmitterLongitude : existing.transmitterLongitude,
            receiverLatitude: Number.isFinite(sample.receiverLatitude) ? sample.receiverLatitude : existing.receiverLatitude,
            receiverLongitude: Number.isFinite(sample.receiverLongitude) ? sample.receiverLongitude : existing.receiverLongitude
        } : {
            key,
            frequency: sample.frequency,
            pi: sample.pi,
            ps: sample.ps,
            psConfirmed: sample.psConfirmed,
            signal: sample.signal,
            bestSignal: sample.signal,
            firstSeen: now,
            lastSeen: now,
            detections: 1,
            stereo: sample.stereo,
            rds: sample.rds,
            rdsSampleCount: sample.rdsSampleCount || 0,
            rdsPiVotes: sample.rdsPiVotes || 0,
            rdsPsVotes: sample.rdsPsVotes || 0,
            distanceKm: sample.distanceKm,
            azimuthDeg: sample.azimuthDeg,
            transmitterId: sample.transmitterId,
            transmitterSite: sample.transmitterSite,
            transmitterName: sample.transmitterName,
            transmitterCountry: sample.transmitterCountry,
            transmitterPowerKw: sample.transmitterPowerKw,
            transmitterPolarization: sample.transmitterPolarization,
            transmitterLatitude: sample.transmitterLatitude,
            transmitterLongitude: sample.transmitterLongitude,
            receiverLatitude: sample.receiverLatitude,
            receiverLongitude: sample.receiverLongitude
        });
        this.suppressAdjacentGhosts();
        this.publish();
        return true;
    }

    suppressAdjacentGhosts() {
        const rows = [...this.results.values()];
        for (let leftIndex = 0; leftIndex < rows.length; leftIndex += 1) {
            for (let rightIndex = leftIndex + 1; rightIndex < rows.length; rightIndex += 1) {
                const left = rows[leftIndex];
                const right = rows[rightIndex];
                if (Math.abs(Math.abs(left.frequency - right.frequency) - 0.1) > 0.006) continue;
                if (!sameStationIdentity(left, right)) continue;
                const leftSignal = Number(left.bestSignal);
                const rightSignal = Number(right.bestSignal);
                if (!Number.isFinite(leftSignal) || !Number.isFinite(rightSignal)) continue;
                if (Math.abs(leftSignal - rightSignal) < ADJACENT_CHANNEL_GAP_DB) continue;
                const weaker = leftSignal < rightSignal ? left : right;
                this.results.delete(weaker.key);
            }
        }
    }
}

module.exports = {
    ADJACENT_CHANNEL_GAP_DB,
    ADMIN_PAUSE_REASON,
    DEFAULTS,
    FMScanMonitorEngine,
    MAX_HIDDEN_RULES,
    PUBLIC_CONTROL_PAUSE_REASON,
    PUBLIC_TUNE_MIN_INTERVAL_MS,
    RDS_MINIMUM_VOTES,
    consolidateTelemetrySamples,
    destinationPoint,
    frequencyAllowedByTunerBand,
    publicControlAllowedDuringPause,
    publicControlMayResume,
    publicTuneRateLimited,
    tunerBandFromConfig,
    normalizeTelemetry,
    normalizeHiddenRule,
    normalizeHiddenRules,
    normalizeTransmitterCountry,
    parsePsErrors,
    highpointScannerState,
    publicTuneAccessMode,
    retryAsync,
    resultIsHidden,
    resultMatchesHiddenRule,
    sanitizeSettings,
    shouldResumeAfterHighpoint
};
