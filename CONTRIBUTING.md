# Contributing

Bug reports and focused pull requests are welcome.

## Before opening an issue

- Reproduce the problem with the latest release.
- Hard-refresh the browser to rule out cached plugin assets.
- Check whether the same tuner or transmitter-data problem is visible in FM-DX Webserver without the plugin.
- Remove public IP addresses, passwords, local certificates and private logs from screenshots or attachments.

Include the FM Scan Monitor and FM-DX Webserver versions, operating system, browser/device, scan settings, exact steps and relevant sanitized log messages.

## Development

Keep the plugin standalone: do not require changes to FM-DX Webserver core files, and use its public plugin interfaces. Avoid platform-specific commands or hard-coded paths.

Run the dependency-free tests before proposing a change:

```bash
node --test FMScanMonitor/fm-scan-monitor-engine.test.js FMScanMonitor/fm-scan-monitor-assets.test.js
```

Update `FMScanMonitor/CHANGELOG.md` for user-visible changes. Keep all interface and generated-report text in English.

The minified jsPDF file is vendored third-party code. Do not hand-edit it; retain its license notice when updating it.
