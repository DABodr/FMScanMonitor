'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const clientSource = fs.readFileSync(path.join(__dirname, 'fm-scan-monitor.js'), 'utf8');
const serverSource = fs.readFileSync(path.join(__dirname, 'fm-scan-monitor_server.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(__dirname, 'fm-scan-monitor.css'), 'utf8');

test('uses 20 dBf and 15 seconds as the interface defaults', () => {
    assert.match(clientSource, /signalThreshold: 20/);
    assert.match(clientSource, /pauseSeconds: 15/);
    assert.match(clientSource, /rdsTimeout: 15000/);
    assert.match(clientSource, /rdsTimeout \/ 1000/);
});

test('lists hidden frequencies with individual and global restore controls', () => {
    assert.match(clientSource, /id="\$\{PLUGIN_ID\}-hidden-list"/);
    assert.match(clientSource, /data-hidden-index="\$\{index\}"/);
    assert.match(clientSource, /function restoreHiddenRule\(event\)[\s\S]*sendCommand\('set-hidden', \{ rule, hidden: false \}\)/);
    assert.match(clientSource, /function updateHiddenSettings\(\)[\s\S]*No hidden frequencies\./);
    assert.match(styleSource, /\.fsm-settings-hidden-head\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(132px, auto\)/);
    assert.match(styleSource, /\.fsm-hidden-list\s*\{[^}]*max-height:\s*172px[^}]*overflow-y:\s*auto/);
    assert.match(styleSource, /@media \(max-width:\s*430px\)[\s\S]*\.fsm-settings-hidden-head button\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/);
    assert.match(styleSource, /\.fsm-dialog form\s*\{[^}]*overflow-x:\s*hidden/);
});

test('gives desktop filters room and groups compact report buttons without changing mobile flow', () => {
    assert.match(clientSource, /<div class="fsm-toolbar-actions">[\s\S]*id="\$\{PLUGIN_ID\}-pdf"[\s\S]*id="\$\{PLUGIN_ID\}-export"[\s\S]*id="\$\{PLUGIN_ID\}-clear"/);
    assert.match(styleSource, /#fsm-root\[data-access="admin"\] \.fsm-toolbar\s*\{[^}]*minmax\(165px, 1\.3fr\)[^}]*112px/);
    assert.match(styleSource, /\.fsm-toolbar-actions button\s*\{[^}]*width:\s*72px[^}]*height:\s*40px/);
    assert.match(styleSource, /#fsm-root\[data-access="public"\] #fsm-pdf, #fsm-root\[data-access="public"\] #fsm-export[^}]*width:\s*98px/);
    assert.match(styleSource, /@media \(max-width:\s*430px\)[\s\S]*\.fsm-toolbar-actions\s*\{\s*display:\s*contents/);
    assert.match(styleSource, /@media \(max-width:\s*430px\)[\s\S]*#fsm-root\[data-access="public"\] #fsm-pdf[\s\S]*#fsm-root\[data-access="public"\] #fsm-export[\s\S]*width:\s*44px[\s\S]*max-width:\s*44px/);
});

test('stops the Highpoint Scanner before starting FM Scan Monitor', () => {
    const startFunction = clientSource.indexOf('function startScan(continuous)');
    const stopCall = clientSource.indexOf('stopCompetingScanner();', startFunction);
    const startCall = clientSource.indexOf("sendCommand('start'", startFunction);

    assert.notEqual(startFunction, -1);
    assert.ok(stopCall > startFunction);
    assert.ok(startCall > stopCall);
});

test('offers Resume scan after Stop and asks the server to use the current tuner frequency', () => {
    assert.match(clientSource, /id="\$\{PLUGIN_ID\}-resume-scan"[^>]*>[^<]*<i[^>]*><\/i> Resume scan<\/button>/);
    assert.match(clientSource, /function resumeStoppedScan\(\)[\s\S]*sendCommand\('resume-scan'/);
    assert.match(clientSource, /resume\.hidden = state\.scanning \|\| !state\.resumeAvailable/);
    assert.match(clientSource, /stop\.hidden = !state\.scanning && state\.resumeAvailable/);
    assert.match(serverSource, /case 'resume-scan':[\s\S]*await readTelemetry\(\)[\s\S]*engine\.resumeStopped/);
    assert.match(styleSource, /\.fsm-stop-control > button\s*\{[^}]*grid-column:\s*1 \/ -1[^}]*width:\s*100%/);
    assert.match(clientSource, /closest\('\.fsm-stop-control'\)\?\.classList\.toggle\('has-countdown', active\)/);
    assert.match(styleSource, /\.fsm-stop-control\.has-countdown > button\s*\{[^}]*grid-column:\s*1/);
});

test('uses the legacy Scanner stop protocol without changing the Scanner plugin', () => {
    const stopFunction = clientSource.indexOf('function stopCompetingScanner()');
    const startFunction = clientSource.indexOf('function startScan(continuous)', stopFunction);
    const implementation = clientSource.slice(stopFunction, startFunction);

    assert.match(implementation, /type:\s*'Scanner'/);
    assert.match(implementation, /status:\s*'command'/);
    assert.match(implementation, /Scan:\s*'off'/);
    assert.match(implementation, /source:\s*'FM Scan Monitor'/);
});

test('mounts the scan status inside the existing Frequency card instead of the tuning arrows', () => {
    const statusFunction = clientSource.indexOf('function ensureTunerStatusControl()');
    const actionFunction = clientSource.indexOf('function handleTunerStatusAction', statusFunction);
    const implementation = clientSource.slice(statusFunction, actionFunction);

    assert.notEqual(statusFunction, -1);
    assert.match(implementation, /getElementById\('freq-container'\)/);
    assert.match(implementation, /frequencyPanel\.appendChild\(control\)/);
    assert.doesNotMatch(implementation, /tune-buttons/);
});

test('provides Frequency-card actions for public and administrator tuner handover', () => {
    assert.match(clientSource, /action = 'public-control'/);
    assert.match(clientSource, /action = 'pause-admin'/);
    assert.match(clientSource, /action = 'resume-admin'/);
    assert.match(clientSource, /text = 'Highpoint Scanner active'/);
});

test('adds a Webserver header shortcut that opens and reveals Scan Monitor', () => {
    assert.match(clientSource, /addIconToPluginPanel\(/);
    assert.match(clientSource, /'Scan Monitor'/);
    assert.match(clientSource, /'tower-broadcast'/);
    assert.match(clientSource, /publicList\.open = true/);
    assert.match(clientSource, /publicList\.scrollIntoView/);
    assert.match(clientSource, /launcher\.click\(\)/);
});

test('resumes immediately after an explicit tuner release while retaining disconnect grace', () => {
    assert.match(serverSource, /releasePublicControl\(ws, \{ immediate: true \}\)/);
    assert.match(serverSource, /function releasePublicControl\(ws, \{ immediate = false \} = \{\}\)/);
    assert.match(serverSource, /if \(immediate\)[\s\S]*engine\.resume\(\)/);
    assert.match(serverSource, /function removeClient\(ws\)[\s\S]*releasePublicControl\(ws\)/);
});

test('keeps hidden stations in an administrator-only view and out of normal results', () => {
    assert.match(clientSource, /<option value="hidden">Hidden stations<\/option>/);
    assert.match(clientSource, /value === 'hidden' && isAdmin\(\) \? 'hidden'/);
    assert.match(clientSource, /if \(filter === 'hidden'\)[\s\S]*\.filter\(hiddenByRule\)/);
    assert.match(clientSource, /return rows[\s\S]*\.filter\(item => !hiddenByRule\(item\)\)/);
    assert.match(clientSource, /sendCommand\('set-hidden', \{ rule, hidden \}\)/);
    assert.match(clientSource, /sendCommand\('reset-hidden'\)/);
});

test('excludes hidden stations from PDF and CSV exports', () => {
    assert.match(clientSource, /function exportableResultRows\(\)[\s\S]*activeResultRows\(\)\.filter\(item => !hiddenByRule\(item\)\)/);
    assert.match(clientSource, /function exportPdfReport\(\)[\s\S]*const rows = exportableResultRows\(\)/);
    assert.match(clientSource, /function exportCsv\(\)[\s\S]*const rows = exportableResultRows\(\)\.map/);
    assert.doesNotMatch(clientSource, /'Detections', 'Hidden'/);
});

test('adds a complete band survey without turning quiet noise into No PS stations', () => {
    assert.match(clientSource, /bandSurvey:\s*new Map\(\)/);
    assert.match(clientSource, /Array\.isArray\(snapshot\.bandSurvey\)/);
    assert.match(clientSource, /function fullBandSurveyRows\(\)[\s\S]*Quiet \/ low activity/);
    assert.match(clientSource, /const BAND_SURVEY_RECENT_WINDOW = 20/);
    assert.match(clientSource, /recentOccupancyRatio/);
    assert.match(clientSource, /occupancyRatio >= 0\.5/);
    assert.match(clientSource, /band-active/);
    assert.match(clientSource, /Confirmed persistent station/);
    assert.match(clientSource, /function addPdfBandSurveyPage\(documentPdf, rows, signalUnit = selectedSignalUnit\(\)\)/);
    assert.match(clientSource, /const bandHeader = \['Frequency MHz', 'Activity', `Recent average signal \$\{reportSignalLabel\}`/);
    assert.match(clientSource, /'Recent occupancy %'/);
    assert.match(clientSource, /`Historical average signal \$\{reportSignalLabel\}`/);
    assert.match(clientSource, /\['FM band activity survey'\]/);
    assert.match(serverSource, /const \{ settings, \.\.\.publicSnapshot \} = enrichedSnapshot;[\s\S]*return \{[\s\S]*\.\.\.publicSnapshot,[\s\S]*results: visibleResults/);
    const bandReportStart = clientSource.indexOf('function buildBandSurveyHtml(rows,');
    const legacyReportStart = clientSource.indexOf('function buildLegacyPrintableReport', bandReportStart);
    assert.ok(bandReportStart >= 0 && legacyReportStart > bandReportStart);
    assert.doesNotMatch(clientSource.slice(bandReportStart, legacyReportStart), /No PS/);
});

test('exports PDF and CSV signal levels in the Webserver-selected unit', () => {
    assert.match(clientSource, /localStorage\.getItem\('signalUnit'\)/);
    assert.match(clientSource, /if \(unit === 'dbuv'\) return signal - 11\.25/);
    assert.match(clientSource, /if \(unit === 'dbm'\) return signal - 120/);
    assert.match(clientSource, /function signalUnitLabel[\s\S]*dBµV[\s\S]*dBm[\s\S]*dBf/);
    assert.match(clientSource, /addPdfBandSurveyPage\(documentPdf, bandSurveyRows, reportSignalUnit\)/);
    assert.match(clientSource, /addPdfSignalPages\(documentPdf, rows, reportSignalUnit\)/);
    assert.match(clientSource, /`Signal \$\{reportSignalLabel\}`/);
    assert.match(clientSource, /`Recent average signal \$\{reportSignalLabel\}`/);
    assert.match(clientSource, /`Historical average signal \$\{reportSignalLabel\}`/);
});

test('fills failed topographic tiles from lower zoom parent tiles', () => {
    assert.match(clientSource, /function loadTopoParentTile\(request, cache\)/);
    assert.match(clientSource, /const maximumLevels = Math\.min\(3, request\.zoom\)/);
    assert.match(clientSource, /const sourceSize = 256 \/ divisor/);
    assert.match(clientSource, /loadTopoTiles\(tileRequests, iosPreview \? 2 : 6, tileCache\)/);
    assert.match(clientSource, /loadTopoParentTiles\(missingTileRequests, iosPreview \? 1 : 3, tileCache\)/);
    assert.match(clientSource, /replacement\.sourceX,[\s\S]*replacement\.sourceY,[\s\S]*replacement\.sourceSize/);
});

test('migrates browser-local hidden rules once and then follows server state', () => {
    assert.match(clientSource, /snapshot\.hiddenRulesInitialized === false/);
    assert.match(clientSource, /sendCommand\('initialize-hidden-rules', \{ rules: state\.hidden \}\)/);
    assert.match(clientSource, /Array\.isArray\(snapshot\.hiddenRules\)[\s\S]*state\.hidden = snapshot\.hiddenRules/);
});

test('filters shared hidden stations from public server snapshots', () => {
    assert.match(serverSource, /if \(client\.isAdmin\)[\s\S]*hiddenRules: hiddenRules\.map/);
    assert.match(serverSource, /visibleResults[\s\S]*filter\(result => !resultIsHidden/);
    assert.match(serverSource, /if \(!client\?\.isAdmin\) throw new Error\('Administrator access is required for scanner controls\.'\)[\s\S]*case 'set-hidden'/);
    assert.match(serverSource, /'plugins_configs', 'fm-scan-monitor-hidden\.json'/);
});

test('ignores relayed FMScanMonitor messages that lack this connection token', () => {
    const match = clientSource.match(/function createChannelGuard\(\) \{[\s\S]*?\n {4}\}\n/);
    assert.ok(match, 'createChannelGuard must exist');
    const createChannelGuard = new Function('HELLO_TYPE', `${match[0]}; return createChannelGuard;`)('FMScanMonitor/hello');
    const token = 'a'.repeat(32);
    const guard = createChannelGuard();
    const state = { type: 'FMScanMonitor/state', value: {}, token };

    assert.equal(guard.accept(state), false, 'nothing is trusted before the hello');
    assert.equal(guard.accept({ type: 'FMScanMonitor/hello', value: {}, token }), false);
    assert.equal(guard.accept(state), true);
    assert.equal(guard.accept({ type: 'FMScanMonitor/state', value: {} }), false, 'forged state without token');
    assert.equal(guard.accept({ ...state, token: 'b'.repeat(32) }), false, 'forged state with another token');
    assert.equal(guard.accept({ type: 'FMScanMonitor/hello', token: 'b'.repeat(32) }), false);
    assert.equal(guard.accept({ ...state, token: 'b'.repeat(32) }), false, 'a later forged hello cannot replace the token');
    assert.equal(guard.accept(state), true);
    assert.equal(guard.accept(null), false);

    const guarded = clientSource.indexOf('if (!channelGuard.accept(message)) return;');
    assert.ok(guarded > 0 && guarded < clientSource.indexOf('if (message.type === STATE_TYPE)'));
    assert.match(clientSource, /function connectBackend\(\)[\s\S]*const channelGuard = createChannelGuard\(\);/);
    assert.match(serverSource, /ws\.send\(JSON\.stringify\(\{ type, value, token \}\)\)/);
});
