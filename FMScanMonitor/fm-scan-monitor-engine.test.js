'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    FMScanMonitorEngine,
    consolidateTelemetrySamples,
    highpointScannerState,
    normalizeHiddenRule,
    normalizeHiddenRules,
    normalizeTelemetry,
    normalizeTransmitterCountry,
    publicTuneAccessMode,
    retryAsync,
    resultIsHidden,
    resultMatchesHiddenRule,
    sanitizeSettings,
    shouldResumeAfterHighpoint
} = require('./fm-scan-monitor-engine');

test('uses the requested 20 dBf and 15 second scanner defaults', () => {
    assert.equal(sanitizeSettings().signalThreshold, 20);
    assert.equal(sanitizeSettings().rdsTimeout, 15000);
});

test('keeps saved settings while idle and updates the active scan configuration in place', () => {
    const scanner = new FMScanMonitorEngine({
        sendCommand: async () => true,
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    const activeSettings = scanner.settings;

    assert.equal(scanner.setSettings({
        ...scanner.settings,
        signalThreshold: 25,
        rdsTimeout: 12000
    }), true);
    assert.equal(scanner.settings.signalThreshold, 25);
    assert.equal(scanner.settings.rdsTimeout, 12000);

    scanner.scanning = true;
    assert.equal(scanner.setSettings({
        ...scanner.settings,
        signalThreshold: 20,
        rdsTimeout: 15000,
        localDistanceKm: 15,
        dxDistanceKm: 120
    }), true);
    assert.strictEqual(scanner.settings, activeSettings);
    assert.equal(activeSettings.signalThreshold, 20);
    assert.equal(activeSettings.rdsTimeout, 15000);
    assert.equal(activeSettings.localDistanceKm, 15);
    assert.equal(activeSettings.dxDistanceKm, 120);
});

test('normalizes and bounds administrator hidden-station rules', () => {
    assert.deepEqual(normalizeHiddenRule({ type: 'station', frequency: '103.4001', pi: 'f211' }), {
        type: 'station', frequency: 103.4, pi: 'F211'
    });
    assert.deepEqual(normalizeHiddenRule({ type: 'frequency', frequency: 90.1, pi: '' }), {
        type: 'frequency', frequency: 90.1, pi: ''
    });
    assert.equal(normalizeHiddenRule({ type: 'station', frequency: 500, pi: 'F211' }), null);
    assert.equal(normalizeHiddenRule({ type: 'pi', pi: 'not-a-pi' }), null);
    assert.deepEqual(normalizeHiddenRules([
        { type: 'station', frequency: 103.4, pi: 'F211' },
        { type: 'station', frequency: 103.4, pi: 'f211' },
        { type: 'pi', pi: 'F217' }
    ]), [
        { type: 'station', frequency: 103.4, pi: 'F211' },
        { type: 'pi', pi: 'F217' }
    ]);
});

test('matches shared hidden rules consistently for administrator and public snapshots', () => {
    const station = { frequency: 103.4, pi: 'F211' };
    assert.equal(resultMatchesHiddenRule(station, { type: 'station', frequency: 103.4, pi: 'F211' }), true);
    assert.equal(resultMatchesHiddenRule(station, { type: 'station', frequency: 103.4, pi: 'F212' }), false);
    assert.equal(resultMatchesHiddenRule(station, { type: 'pi', pi: 'F211' }), true);
    assert.equal(resultIsHidden(station, [{ type: 'station', frequency: 103.4, pi: 'F211' }]), true);
    assert.equal(resultIsHidden({ frequency: 103.4, pi: 'F212' }, [{ type: 'frequency', frequency: 103.4, pi: 'F211' }], true), false);
    assert.equal(resultIsHidden({ frequency: 103.4, pi: 'F212' }, [{ type: 'frequency', frequency: 103.4, pi: 'F211' }], false), true);
});

test('recognizes Highpoint Scanner ownership broadcasts and commands', () => {
    assert.equal(highpointScannerState({ type: 'Scanner', value: { status: 'command', Scan: 'on' } }), true);
    assert.equal(highpointScannerState({ type: 'Scanner', value: { status: 'broadcast', Scan: 'off' } }), false);
    assert.equal(highpointScannerState({ type: 'Scanner', value: { status: 'send', Scan: 'on' } }), true);
    assert.equal(highpointScannerState({ type: 'Scanner', value: { status: 'request', Scan: 'on' } }), null);
    assert.equal(highpointScannerState({ type: 'Scanner', value: { status: 'command', Scan: '' } }), null);
    assert.equal(highpointScannerState({ type: 'Other', value: { Scan: 'on' } }), null);
});

test('retries a transient telemetry operation and returns the recovered value', async () => {
    let calls = 0;
    const value = await retryAsync(async attempt => {
        calls += 1;
        if (attempt < 3) throw new Error('temporary telemetry delay');
        return { frequency: 100.9 };
    }, { attempts: 3, delayMs: 0 });

    assert.deepEqual(value, { frequency: 100.9 });
    assert.equal(calls, 3);
});

test('preserves the last telemetry error after all retry attempts fail', async () => {
    let calls = 0;
    await assert.rejects(
        retryAsync(async () => {
            calls += 1;
            throw new Error(`failure ${calls}`);
        }, { attempts: 3, delayMs: 0 }),
        /failure 3/
    );
    assert.equal(calls, 3);
});

test('sanitizes the shared LOC and DX distance thresholds', () => {
    const configured = sanitizeSettings({ localDistanceKm: 15, dxDistanceKm: 250 });
    assert.equal(configured.localDistanceKm, 15);
    assert.equal(configured.dxDistanceKm, 250);
    assert.equal(configured.publicControlTimeoutMinutes, 10);
    assert.equal(sanitizeSettings({ publicControlTimeoutMinutes: 0 }).publicControlTimeoutMinutes, 0);
    assert.equal(sanitizeSettings({ publicControlTimeoutMinutes: 25 }).publicControlTimeoutMinutes, 25);
    assert.equal(sanitizeSettings({ publicControlTimeoutMinutes: 2000 }).publicControlTimeoutMinutes, 1440);
    assert.equal(sanitizeSettings({ dxDistanceKm: 5000 }).dxDistanceKm, 4000);
    assert.equal(sanitizeSettings({ dxDistanceKm: 'invalid' }).dxDistanceKm, 100);
    assert.equal(sanitizeSettings({ dxDistanceKm: 5 }).localDistanceKm, 4);
    assert.throws(
        () => sanitizeSettings({ localDistanceKm: 100, dxDistanceKm: 100 }),
        /LOC distance threshold must be lower/
    );
});

test('normalizes FMLIST country identifiers for compact station labels', () => {
    assert.equal(normalizeTransmitterCountry('F'), 'FR');
    assert.equal(normalizeTransmitterCountry('BEL'), 'BEL');
    assert.equal(normalizeTransmitterCountry('HOL'), 'NL');
    assert.equal(normalizeTransmitterCountry('D'), 'DE');
    assert.equal(normalizeTransmitterCountry('SUI'), 'CH');
    assert.equal(normalizeTransmitterCountry('USA'), 'USA');
});

test('grants public station tuning only in safe scanner states', () => {
    assert.equal(publicTuneAccessMode({ canUsePublicTuner: true, scanning: false }), 'idle');
    assert.equal(publicTuneAccessMode({
        canUsePublicTuner: true,
        scanning: true,
        paused: true,
        publicControlUsers: 0
    }), 'administrator-pause');
    assert.equal(publicTuneAccessMode({
        canUsePublicTuner: true,
        scanning: true,
        paused: true,
        ownsPublicControl: true,
        publicControlUsers: 2
    }), 'owned-pause');
    assert.equal(publicTuneAccessMode({
        canUsePublicTuner: true,
        scanning: true,
        paused: true,
        publicControlUsers: 1
    }), '');
    assert.equal(publicTuneAccessMode({ canUsePublicTuner: true, scanning: true, paused: false }), '');
    assert.equal(publicTuneAccessMode({ canUsePublicTuner: false, scanning: false }), '');
});

test('lets a competing scanner replace the current pause reason safely', () => {
    const scanner = new FMScanMonitorEngine({
        sendCommand: async () => true,
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    scanner.scanning = true;
    assert.equal(scanner.pause('Tuner in use'), true);
    assert.equal(scanner.pause('Highpoint Scanner active', { replaceReason: true }), true);
    assert.equal(scanner.paused, true);
    assert.equal(scanner.pauseReason, 'Highpoint Scanner active');
    scanner.stop();
});

test('resumes after Highpoint only when FM scanning was active or publicly paused', () => {
    assert.equal(shouldResumeAfterHighpoint({ scanning: true, paused: false }), true);
    assert.equal(shouldResumeAfterHighpoint({ scanning: true, paused: true, pauseReason: 'Tuner in use' }), true);
    assert.equal(shouldResumeAfterHighpoint({ scanning: true, paused: true, publicControlUsers: 1 }), true);
    assert.equal(shouldResumeAfterHighpoint({ scanning: true, paused: true, pauseReason: 'Administrator tuner control' }), false);
    assert.equal(shouldResumeAfterHighpoint({ scanning: false, paused: false }), false);
});

function telemetry({ freq = 102.2, sig = 65, pi = 'F748', ps = 'CHAMP FM', psErrors = '0,0,0,0,0,0,0,0', tx = 'Champagne FM', itu = 'F' } = {}) {
    return normalizeTelemetry({
        freq,
        sig,
        pi,
        ps,
        ps_errors: psErrors,
        rds: Boolean(pi),
        st: true,
        txInfo: pi ? { pi, id: '1', tx, city: 'Charleville-Mézières', itu, dist: 5, azi: 180, erp: 1, pol: 'V' } : null,
        receiverLocation: { latitude: 49.76, longitude: 4.72 }
    });
}

function result({ frequency, signal, pi, ps, transmitterName = ps } = {}) {
    return {
        frequency,
        signal,
        pi,
        ps,
        psConfirmed: Boolean(pi && ps),
        stereo: true,
        rds: Boolean(pi),
        transmitterName,
        transmitterSite: 'Test',
        transmitterCountry: 'France'
    };
}

function engine() {
    return new FMScanMonitorEngine({
        sendCommand: async () => true,
        readTelemetry: async () => ({}),
        publish: () => {}
    });
}

async function waitFor(predicate, timeoutMs = 1500) {
    const deadline = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(predicate(), true, 'Timed out waiting for scanner state.');
}

test('waits for a slower tuner to confirm the requested frequency before measuring signal', async () => {
    const commands = [];
    const reportedFrequencies = [105.9, 105.9, 106.0];
    let telemetryReads = 0;
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({
            freq: reportedFrequencies[Math.min(telemetryReads++, reportedFrequencies.length - 1)],
            sig: 55,
            pi: '',
            ps: '',
            rds: false,
            st: true
        }),
        publish: () => {}
    });

    const outcome = await scanner.scanFrequency(106.0, {
        step: 0.1,
        tuningDelay: 100,
        signalThreshold: 30,
        rdsTimeout: 0
    });

    assert.equal(outcome, 'complete');
    assert.deepEqual(commands, ['T106000']);
    assert.equal(telemetryReads, 3);
    assert.equal(scanner.results.get('106.000|-').signal, 55);
});

test('does not queue later frequencies when the tuner never confirms the requested frequency', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({
            freq: 90.0,
            sig: 18,
            pi: '',
            ps: '',
            rds: false,
            st: false
        }),
        publish: () => {},
        tunerFrequencyConfirmTimeout: 30,
        tunerFrequencyConfirmInterval: 5,
        tunerFrequencyConfirmAttempts: 2
    });

    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 100,
        signalThreshold: 20,
        rdsTimeout: 0
    });
    await scanner.runPromise;

    assert.deepEqual(commands, ['T87500', 'T87500']);
    assert.equal(commands.includes('T87600'), false);
    assert.equal(scanner.scanning, false);
    assert.equal(scanner.resumeAvailable, true);
    assert.match(scanner.status, /Tuner did not confirm 87\.500 MHz after 2 attempts/);
});

test('keeps a continuous scan alive and retries the same frequency after a temporary telemetry outage', async () => {
    const commands = [];
    const logs = [];
    let telemetryReads = 0;
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => {
            telemetryReads += 1;
            if (telemetryReads === 1) {
                const error = new Error('Telemetry API timed out after 3 attempts.');
                error.transient = true;
                throw error;
            }
            return {
                freq: 87.5,
                sig: 5,
                pi: '',
                ps: '',
                rds: false,
                st: false
            };
        },
        publish: () => {},
        log: (level, error) => logs.push({ level, message: error.message }),
        transientScanRetryDelay: 20
    });

    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 0,
        signalThreshold: 20,
        rdsTimeout: 0
    });

    await waitFor(() => commands.length >= 2);
    assert.deepEqual(commands.slice(0, 2), ['T87500', 'T87500']);
    assert.equal(scanner.scanning, true);
    assert.deepEqual(logs, [{
        level: 'warn',
        message: 'Telemetry API timed out after 3 attempts.'
    }]);

    scanner.stop();
    await scanner.runPromise;
    assert.equal(scanner.status, 'Idle');
});

test('keeps sub-threshold band measurements separate from station results', async () => {
    const signals = [8, 12];
    let telemetryReads = 0;
    const scanner = new FMScanMonitorEngine({
        sendCommand: async () => true,
        readTelemetry: async () => ({
            freq: 99.0,
            sig: signals[Math.min(telemetryReads++, signals.length - 1)],
            pi: '',
            ps: '',
            rds: false,
            st: false
        }),
        publish: () => {}
    });
    const settings = {
        step: 0.1,
        tuningDelay: 100,
        signalThreshold: 20,
        rdsTimeout: 0
    };

    assert.equal(await scanner.scanFrequency(99.0, settings), 'complete');
    assert.equal(await scanner.scanFrequency(99.0, settings), 'complete');
    assert.equal(scanner.results.size, 0);
    assert.deepEqual(scanner.snapshot().bandSurvey, [{
        frequency: 99,
        currentSignal: 12,
        averageSignal: 10,
        minimumSignal: 8,
        maximumSignal: 12,
        samples: 2,
        aboveThresholdSamples: 0,
        recentAverageSignal: 10,
        recentSamples: 2,
        recentAboveThresholdSamples: 0,
        recentOccupancyRatio: 0,
        recentWindowSize: 20,
        lastMeasured: scanner.snapshot().bandSurvey[0].lastMeasured
    }]);

    scanner.clear();
    assert.equal(scanner.snapshot().bandSurvey.length, 0);
});

test('expires old activity from the rolling band-survey occupancy window', () => {
    const scanner = new FMScanMonitorEngine({
        sendCommand: async () => true,
        readTelemetry: async () => ({}),
        publish: () => {},
        bandSurveyRecentWindow: 3
    });

    scanner.recordBandSample({ frequency: 101.2, signal: 30 }, 20);
    scanner.recordBandSample({ frequency: 101.2, signal: 5 }, 20);
    scanner.recordBandSample({ frequency: 101.2, signal: 6 }, 20);
    scanner.recordBandSample({ frequency: 101.2, signal: 7 }, 20);

    const measurement = scanner.snapshot().bandSurvey[0];
    assert.equal(measurement.samples, 4);
    assert.equal(measurement.aboveThresholdSamples, 1);
    assert.equal(measurement.averageSignal, 12);
    assert.equal(measurement.recentSamples, 3);
    assert.equal(measurement.recentAboveThresholdSamples, 0);
    assert.equal(measurement.recentAverageSignal, 6);
    assert.equal(measurement.recentOccupancyRatio, 0);
    assert.equal(measurement.recentWindowSize, 3);
});

test('pauses without ending a continuous scan and retries the interrupted frequency on resume', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 200,
        rdsTimeout: 0
    });
    await waitFor(() => commands.length === 1);
    assert.equal(scanner.pause('Tuner in use'), true);
    await waitFor(() => scanner.paused === true);
    const pausedCommandCount = commands.length;
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(commands.length, pausedCommandCount);
    assert.equal(scanner.snapshot().scanning, true);
    assert.equal(scanner.snapshot().continuous, true);
    assert.equal(scanner.resume(), true);
    await waitFor(() => commands.length > pausedCommandCount);
    assert.equal(commands[pausedCommandCount], 'T87500');
    scanner.stop();
    await scanner.runPromise;
    assert.equal(scanner.scanning, false);
    assert.equal(scanner.paused, false);
});

test('stopping a paused scan wakes the engine and completes cleanly', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 200,
        rdsTimeout: 0
    });
    await waitFor(() => commands.length === 1);
    scanner.pause('Tuner in use');
    scanner.stop();
    await scanner.runPromise;
    assert.equal(scanner.scanning, false);
    assert.equal(scanner.paused, false);
    assert.equal(scanner.status, 'Idle');
});

test('resumes a stopped continuous scan from the live tuner frequency and preserves progress', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    const settings = {
        startFrequency: 87.5,
        endFrequency: 108.0,
        step: 0.1,
        tuningDelay: 200,
        rdsTimeout: 0
    };

    scanner.start(true, settings);
    await waitFor(() => commands.length === 1);
    scanner.cycles = 4;
    scanner.stop();
    await scanner.runPromise;

    assert.equal(scanner.resumeAvailable, true);
    assert.equal(scanner.resumeFrequency, 87.5);
    assert.equal(scanner.resumeContinuous, true);
    assert.equal(scanner.resumeStopped(settings, 99.5), true);
    await waitFor(() => commands.length > 1);
    assert.equal(commands[1], 'T99500');
    assert.equal(scanner.cycles, 4);
    assert.equal(scanner.continuous, true);

    scanner.stop();
    await scanner.runPromise;
});

test('tunes during a public pause without ending the continuous scan', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 200,
        rdsTimeout: 0
    });
    await waitFor(() => commands.length === 1);
    scanner.pause('Tuner in use');
    await scanner.tune(99.5, { preservePausedScan: true });
    const pausedCommandCount = commands.length;
    assert.equal(commands[pausedCommandCount - 1], 'T99500');
    assert.equal(scanner.scanning, true);
    assert.equal(scanner.paused, true);
    assert.equal(scanner.continuous, true);
    assert.equal(scanner.frequency, 99.5);
    assert.equal(scanner.status, 'Tuned to 99.500 MHz');
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(commands.length, pausedCommandCount);
    scanner.resume();
    await waitFor(() => commands.length > pausedCommandCount);
    assert.equal(commands[pausedCommandCount], 'T87500');
    scanner.stop();
    await scanner.runPromise;
});

test('keeps the administrator Tune behavior that ends an active scan', async () => {
    const commands = [];
    const scanner = new FMScanMonitorEngine({
        sendCommand: async command => {
            commands.push(command);
            return true;
        },
        readTelemetry: async () => ({}),
        publish: () => {}
    });
    scanner.start(true, {
        startFrequency: 87.5,
        endFrequency: 87.6,
        step: 0.1,
        tuningDelay: 200,
        rdsTimeout: 0
    });
    await waitFor(() => commands.length === 1);
    await scanner.tune(99.5);
    assert.equal(scanner.scanning, false);
    assert.equal(scanner.paused, false);
    assert.equal(commands[commands.length - 1], 'T99500');
});

test('rejects a PS carrying the high error values reported during RDS startup', () => {
    const corrupt = telemetry({ ps: 'CH', psErrors: '0,0,10,10,10,10,10,10' });
    assert.equal(corrupt.psReliable, false);
    const consolidated = consolidateTelemetrySamples([corrupt, corrupt, corrupt]);
    assert.equal(consolidated.pi, 'F748');
    assert.equal(consolidated.ps, '');
    assert.equal(consolidated.psConfirmed, false);
});

test('accepts a PI and PS only after three clean matching samples', () => {
    const corrupt = telemetry({ ps: 'CH', psErrors: '0,0,10,10,10,10,10,10' });
    const clean = telemetry();
    const consolidated = consolidateTelemetrySamples([corrupt, clean, clean, clean]);
    assert.equal(consolidated.pi, 'F748');
    assert.equal(consolidated.ps, 'CHAMP FM');
    assert.equal(consolidated.psConfirmed, true);
    assert.equal(consolidated.rdsPsVotes, 3);
});

test('does not confirm a changing or deformed PS without a stable majority', () => {
    const samples = ['EU  PE 1', 'EURO E 1', 'EUROPE', 'EUROPE1'].map(ps => telemetry({ pi: 'F213', ps, tx: 'Europe 1' }));
    const consolidated = consolidateTelemetrySamples(samples);
    assert.equal(consolidated.pi, 'F213');
    assert.equal(consolidated.ps, '');
    assert.equal(consolidated.psConfirmed, false);
});

test('keeps the first confirmed PS instead of overwriting it with a later deformation', () => {
    const scanner = engine();
    scanner.addResult(result({ frequency: 102.2, signal: 66, pi: 'F748', ps: 'CHAMP FM' }));
    scanner.addResult(result({ frequency: 102.2, signal: 64, pi: 'F748', ps: 'CH MP FM' }));
    assert.equal(scanner.results.get('102.200|F748').ps, 'CHAMP FM');
});

test('removes a weaker adjacent-channel image with the same PI and station identity', () => {
    const scanner = engine();
    scanner.addResult(result({ frequency: 90.0, signal: 52.8, pi: 'F202', ps: 'CULTURE', transmitterName: 'France Culture' }));
    scanner.addResult(result({ frequency: 90.1, signal: 90.6, pi: 'F202', ps: 'CULTURE', transmitterName: 'France Culture' }));
    assert.equal(scanner.results.has('90.000|F202'), false);
    assert.equal(scanner.results.has('90.100|F202'), true);
});

test('rejects a weaker adjacent image even when it arrives after the centered station', () => {
    const scanner = engine();
    scanner.addResult(result({ frequency: 100.9, signal: 80.5, pi: 'F207', ps: 'ICICHAMP', transmitterName: 'ici Champagne-Ardenne' }));
    scanner.addResult(result({ frequency: 100.8, signal: 45.7, pi: 'F207', ps: 'IC    MP', transmitterName: 'ici Champagne-Ardenne' }));
    assert.equal(scanner.results.has('100.800|F207'), false);
    assert.equal(scanner.results.has('100.900|F207'), true);
});

test('keeps adjacent frequencies when their PI codes identify different stations', () => {
    const scanner = engine();
    scanner.addResult(result({ frequency: 90.0, signal: 52, pi: 'F201', ps: 'INTER' }));
    scanner.addResult(result({ frequency: 90.1, signal: 90, pi: 'F202', ps: 'CULTURE' }));
    assert.equal(scanner.results.size, 2);
});

test('replaces an anonymous frequency result when confirmed RDS arrives later', () => {
    const scanner = engine();
    scanner.addResult(result({ frequency: 94.6, signal: 40, pi: '', ps: '' }));
    scanner.addResult(result({ frequency: 94.6, signal: 75, pi: 'F20C', ps: 'RCF51-08' }));
    assert.equal(scanner.results.has('94.600|-'), false);
    assert.equal(scanner.results.has('94.600|F20C'), true);
});

test('ignores the Webserver tuning limits unless the tuning limit is enabled', () => {
    const { tunerBandFromConfig } = require('./fm-scan-monitor-engine');
    const defaultConfig = { webserver: { tuningLimit: false, tuningLowerLimit: '100', tuningUpperLimit: '108' } };
    assert.deepEqual(tunerBandFromConfig(defaultConfig), { startFrequency: 87.5, endFrequency: 108, limited: false });
    assert.deepEqual(tunerBandFromConfig(null), { startFrequency: 87.5, endFrequency: 108, limited: false });
    assert.equal(tunerBandFromConfig({ webserver: { tuningLimit: 'true', tuningLowerLimit: '88', tuningUpperLimit: '108' } }).limited, true);
    assert.deepEqual(
        tunerBandFromConfig({ webserver: { tuningLimit: true, tuningLowerLimit: '88', tuningUpperLimit: '104.5' } }),
        { startFrequency: 88, endFrequency: 104.5, limited: true }
    );
    assert.equal(tunerBandFromConfig({ webserver: { tuningLimit: true, tuningLowerLimit: '', tuningUpperLimit: '108' } }).limited, false);
    assert.throws(() => tunerBandFromConfig({ webserver: { tuningLimit: true, tuningLowerLimit: '108', tuningUpperLimit: '100' } }));
});

test('keeps public tuning inside the enabled Webserver tuning limits', () => {
    const { frequencyAllowedByTunerBand } = require('./fm-scan-monitor-engine');
    const band = { startFrequency: 88, endFrequency: 104, limited: true };
    assert.equal(frequencyAllowedByTunerBand(88, band), true);
    assert.equal(frequencyAllowedByTunerBand(104, band), true);
    assert.equal(frequencyAllowedByTunerBand(104.1, band), false);
    assert.equal(frequencyAllowedByTunerBand(1500, band), false);
    assert.equal(frequencyAllowedByTunerBand('abc', band), false);
    assert.equal(frequencyAllowedByTunerBand(150, { limited: false }), true);
});

test('never lets public control take over or end an administrator pause', () => {
    const { publicControlAllowedDuringPause, publicControlMayResume, ADMIN_PAUSE_REASON } = require('./fm-scan-monitor-engine');
    assert.equal(publicControlAllowedDuringPause({ paused: true, pauseReason: ADMIN_PAUSE_REASON }), false);
    assert.equal(publicControlAllowedDuringPause({ paused: true, pauseReason: 'Tuner in use' }), true);
    assert.equal(publicControlAllowedDuringPause({ paused: false }), true);
    assert.equal(publicControlMayResume({ paused: true, pauseReason: ADMIN_PAUSE_REASON }), false);
    assert.equal(publicControlMayResume({ paused: true, pauseReason: 'Tuner in use' }), true);
    assert.equal(publicControlMayResume({ paused: false, pauseReason: null }), false);
});

test('rate-limits repeated public tune requests', () => {
    const { publicTuneRateLimited } = require('./fm-scan-monitor-engine');
    assert.equal(publicTuneRateLimited(undefined, 5000), false);
    assert.equal(publicTuneRateLimited(4500, 5000), true);
    assert.equal(publicTuneRateLimited(4000, 5000), false);
});
