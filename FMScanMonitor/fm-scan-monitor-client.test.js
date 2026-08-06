'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const clientSource = fs.readFileSync(path.join(__dirname, 'fm-scan-monitor.js'), 'utf8');

test('stops the Highpoint Scanner before starting FM Scan Monitor', () => {
    const startFunction = clientSource.indexOf('function startScan(continuous)');
    const stopCall = clientSource.indexOf('stopCompetingScanner();', startFunction);
    const startCall = clientSource.indexOf("sendCommand('start'", startFunction);

    assert.notEqual(startFunction, -1);
    assert.ok(stopCall > startFunction);
    assert.ok(startCall > stopCall);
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
