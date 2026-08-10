// FM Scan Monitor plugin descriptor for FM-DX Webserver.
const { publishStaticAssets } = require('./FMScanMonitor/fm-scan-monitor-assets');

try {
    publishStaticAssets();
} catch (error) {
    console.warn(`[FM Scan Monitor] Browser asset publication failed: ${error.message}`);
}

const pluginConfig = {
    name: 'FM Scan Monitor',
    version: '0.9.20',
    author: 'Aurel',
    frontEndPath: 'FMScanMonitor/fm-scan-monitor.js'
};

module.exports = { pluginConfig };
