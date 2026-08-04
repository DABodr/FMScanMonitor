'use strict';

const fs = require('fs');
const path = require('path');

const PUBLIC_ASSETS = Object.freeze([
    'fm-scan-monitor.css',
    path.join('vendor', 'jspdf.umd.min.js')
]);

function comparablePath(value) {
    const resolveRealPath = fs.realpathSync.native || fs.realpathSync;
    let resolved;
    try {
        resolved = resolveRealPath(value);
    } catch (_) {
        resolved = path.resolve(value);
    }
    const normalized = path.normalize(resolved);
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function safeRelativeAsset(value) {
    const asset = String(value || '').trim();
    const parts = asset.replace(/\\/g, '/').split('/');
    if (!asset || path.isAbsolute(asset) || /^[a-z]:/i.test(asset) || parts.includes('..')) {
        throw new Error(`Invalid public asset path: ${asset || '(empty)'}`);
    }
    return path.join(...parts.filter(Boolean));
}

function existingEntry(pathname) {
    try {
        return fs.lstatSync(pathname);
    } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
    }
}

function filesMatch(source, destination) {
    const destinationEntry = existingEntry(destination);
    if (!destinationEntry) return false;
    if (comparablePath(source) === comparablePath(destination)) return true;
    if (!destinationEntry.isFile()) return false;
    const sourceStats = fs.statSync(source);
    if (sourceStats.size !== destinationEntry.size) return false;
    return fs.readFileSync(source).equals(fs.readFileSync(destination));
}

function publishStaticAssets({
    sourceDir = __dirname,
    publicDir = path.resolve(__dirname, '..', '..', 'web', 'js', 'plugins', 'FMScanMonitor'),
    assets = PUBLIC_ASSETS
} = {}) {
    const sourceRoot = path.resolve(sourceDir);
    const publicRoot = path.resolve(publicDir);
    const mappings = assets.map(value => {
        const asset = safeRelativeAsset(value);
        const source = path.resolve(sourceRoot, asset);
        const destination = path.resolve(publicRoot, asset);
        if (!source.startsWith(`${sourceRoot}${path.sep}`) || !destination.startsWith(`${publicRoot}${path.sep}`)) {
            throw new Error(`Public asset escapes its plugin directory: ${value}`);
        }
        const sourceStats = fs.statSync(source);
        if (!sourceStats.isFile()) throw new Error(`Public asset is not a file: ${source}`);
        return { asset, source, destination };
    });

    fs.mkdirSync(publicRoot, { recursive: true });
    if (comparablePath(sourceRoot) === comparablePath(publicRoot)) {
        return {
            mode: 'shared-root',
            publicDir: publicRoot,
            copied: [],
            unchanged: mappings.map(item => item.asset)
        };
    }

    const copied = [];
    const unchanged = [];
    mappings.forEach(({ asset, source, destination }) => {
        if (filesMatch(source, destination)) {
            unchanged.push(asset);
            return;
        }
        const destinationEntry = existingEntry(destination);
        if (destinationEntry?.isSymbolicLink()) fs.unlinkSync(destination);
        else if (destinationEntry?.isDirectory()) throw new Error(`Public asset destination is a directory: ${destination}`);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.copyFileSync(source, destination);
        copied.push(asset);
    });

    return { mode: 'published', publicDir: publicRoot, copied, unchanged };
}

module.exports = { PUBLIC_ASSETS, publishStaticAssets };
