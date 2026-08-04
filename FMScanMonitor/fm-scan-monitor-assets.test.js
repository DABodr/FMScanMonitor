'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const { publishStaticAssets } = require('./fm-scan-monitor-assets');

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-scan-monitor-assets-'));
    const sourceDir = path.join(root, 'plugins', 'FMScanMonitor');
    const publicDir = path.join(root, 'web', 'js', 'plugins', 'FMScanMonitor');
    const writeSource = (relative, contents) => {
        const filename = path.join(sourceDir, relative);
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, contents);
    };
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    writeSource('fm-scan-monitor.css', 'body { color: white; }');
    writeSource(path.join('vendor', 'jspdf.umd.min.js'), 'window.jspdf = {};');
    return { root, sourceDir, publicDir, writeSource };
}

test('publishes the CSS and nested PDF dependency into a separate Linux-style public directory', t => {
    const { sourceDir, publicDir } = fixture(t);
    const result = publishStaticAssets({ sourceDir, publicDir });
    assert.equal(result.mode, 'published');
    assert.deepEqual(result.copied.sort(), ['fm-scan-monitor.css', path.join('vendor', 'jspdf.umd.min.js')].sort());
    assert.equal(fs.readFileSync(path.join(publicDir, 'fm-scan-monitor.css'), 'utf8'), 'body { color: white; }');
    assert.equal(fs.readFileSync(path.join(publicDir, 'vendor', 'jspdf.umd.min.js'), 'utf8'), 'window.jspdf = {};');
});

test('does not rewrite assets whose contents are already current', t => {
    const { sourceDir, publicDir } = fixture(t);
    publishStaticAssets({ sourceDir, publicDir });
    const result = publishStaticAssets({ sourceDir, publicDir });
    assert.deepEqual(result.copied, []);
    assert.equal(result.unchanged.length, 2);
});

test('updates a stale public asset on the next startup', t => {
    const { sourceDir, publicDir, writeSource } = fixture(t);
    publishStaticAssets({ sourceDir, publicDir });
    writeSource('fm-scan-monitor.css', 'body { color: cyan; }');
    const result = publishStaticAssets({ sourceDir, publicDir });
    assert.deepEqual(result.copied, ['fm-scan-monitor.css']);
    assert.equal(fs.readFileSync(path.join(publicDir, 'fm-scan-monitor.css'), 'utf8'), 'body { color: cyan; }');
});

test('recognizes the shared Windows junction layout without copying files onto themselves', t => {
    const { sourceDir } = fixture(t);
    const result = publishStaticAssets({ sourceDir, publicDir: sourceDir });
    assert.equal(result.mode, 'shared-root');
    assert.deepEqual(result.copied, []);
    assert.equal(result.unchanged.length, 2);
});

test('rejects asset paths outside the plugin directory', t => {
    const { sourceDir, publicDir } = fixture(t);
    assert.throws(
        () => publishStaticAssets({ sourceDir, publicDir, assets: ['../private.txt'] }),
        /Invalid public asset path/
    );
});
