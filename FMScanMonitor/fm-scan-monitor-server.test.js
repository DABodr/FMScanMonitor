'use strict';

const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const serverConfig = {
    publicTuner: true,
    lockToAdmin: false,
    webserver: { tuningLimit: false, tuningLowerLimit: '100', tuningUpperLimit: '108', webserverPort: 1 }
};
const sentCommands = [];
const pluginsWss = new EventEmitter();
const stubs = {
    plugins_api: {
        getServerConfig: () => serverConfig,
        getPluginsWss: () => pluginsWss,
        sendPrivilegedCommand: async command => { sentCommands.push(command); return true; }
    },
    console: { logInfo() {}, logWarn() {}, logError() {} },
    assets: { publishStaticAssets: () => ({ copied: [] }) }
};

// Load the server module against in-memory FM-DX Webserver stubs.
const originalResolve = Module._resolveFilename;
const stubPaths = {
    '../../server/plugins_api': path.join(__dirname, '__stub_plugins_api.js'),
    '../../server/console': path.join(__dirname, '__stub_console.js')
};
Module._resolveFilename = function resolve(request, ...rest) {
    return stubPaths[request] || originalResolve.call(this, request, ...rest);
};
function cache(filename, exports) {
    const stubModule = new Module(filename);
    stubModule.filename = filename;
    stubModule.loaded = true;
    stubModule.exports = exports;
    require.cache[filename] = stubModule;
}
cache(stubPaths['../../server/plugins_api'], stubs.plugins_api);
cache(stubPaths['../../server/console'], stubs.console);
cache(require.resolve('./fm-scan-monitor-assets'), stubs.assets);
const { engine } = require('./fm-scan-monitor_server');
Module._resolveFilename = originalResolve;

function connect({ isAdmin = false } = {}) {
    const ws = new EventEmitter();
    ws.readyState = 1;
    ws.messages = [];
    ws.send = raw => ws.messages.push(JSON.parse(raw));
    pluginsWss.emit('connection', ws, { session: { isAdminAuthenticated: isAdmin } });
    return ws;
}

async function command(ws, value) {
    ws.emit('message', Buffer.from(JSON.stringify({ type: 'FMScanMonitor/command', value })));
    await new Promise(resolve => setImmediate(resolve));
}

function errors(ws) {
    return ws.messages.filter(message => message.type === 'FMScanMonitor/error').map(message => message.value);
}

function fakeRunningScan({ paused = false, pauseReason = null } = {}) {
    engine.scanning = true;
    engine.paused = paused;
    engine.pauseReason = pauseReason;
}

test.afterEach(() => {
    engine.scanning = false;
    engine.paused = false;
    engine.pauseReason = null;
    sentCommands.length = 0;
    serverConfig.webserver.tuningLimit = false;
});

test('scans the full FM band when the Webserver tuning limit is disabled', async () => {
    const admin = connect({ isAdmin: true });
    await command(admin, { action: 'settings', settings: {} });
    assert.deepEqual(errors(admin), []);
    assert.equal(engine.settings.startFrequency, 87.5);
    assert.equal(engine.settings.endFrequency, 108);

    serverConfig.webserver.tuningLimit = true;
    await command(admin, { action: 'settings', settings: {} });
    assert.equal(engine.settings.startFrequency, 100);
    assert.equal(engine.settings.endFrequency, 108);
});

test('refuses public control during an administrator pause and never resumes it', async () => {
    const visitor = connect();
    fakeRunningScan({ paused: true, pauseReason: 'Administrator tuner control' });
    await command(visitor, { action: 'acquire-public-control' });
    assert.match(errors(visitor).at(-1), /administrator has paused/);

    await command(visitor, { action: 'release-public-control' });
    visitor.emit('close');
    assert.equal(engine.paused, true);
    assert.equal(engine.pauseReason, 'Administrator tuner control');
});

test('still resumes the scan when a visitor releases their own public control', async () => {
    const visitor = connect();
    fakeRunningScan();
    await command(visitor, { action: 'acquire-public-control' });
    assert.equal(engine.pauseReason, 'Tuner in use');
    await command(visitor, { action: 'release-public-control' });
    assert.equal(engine.paused, false);
});

test('enforces tuning limits for everyone and a rate limit on public tune requests', async () => {
    serverConfig.webserver.tuningLimit = true;
    const visitor = connect();
    await command(visitor, { action: 'tune', frequency: 95.0 });
    assert.match(errors(visitor).at(-1), /outside the tuning limits/);
    assert.deepEqual(sentCommands, []);

    await command(visitor, { action: 'tune', frequency: 101.0 });
    await command(visitor, { action: 'tune', frequency: 102.0 });
    assert.deepEqual(sentCommands, ['T101000']);
    assert.match(errors(visitor).at(-1), /wait a moment/);

    const admin = connect({ isAdmin: true });
    await command(admin, { action: 'tune', frequency: 95.0 });
    assert.match(errors(admin).at(-1), /outside the tuning limits/);
    await command(admin, { action: 'tune', frequency: 103.0 });
    await command(admin, { action: 'tune', frequency: 104.0 });
    assert.deepEqual(sentCommands, ['T101000', 'T103000', 'T104000']);
});

test('signs every message with a per-connection token announced first by a hello', async () => {
    const first = connect();
    const second = connect({ isAdmin: true });
    await command(first, { action: 'get-state' });
    for (const ws of [first, second]) {
        assert.equal(ws.messages[0].type, 'FMScanMonitor/hello');
        assert.match(ws.messages[0].token, /^[0-9a-f]{32}$/);
        assert.ok(ws.messages.length > 1);
        assert.ok(ws.messages.every(message => message.token === ws.messages[0].token));
    }
    assert.notEqual(first.messages[0].token, second.messages[0].token);
});
