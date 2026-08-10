# Installation and upgrades

## Requirements

- A working FM-DX Webserver installation.
- Administrator access to enable plugins.
- Node.js 20 or newer.
- A modern desktop or mobile browser.

FM Scan Monitor does not replace or patch any Webserver core file.

## Manual installation

Download the latest GitHub release and extract it. Copy both of these items into the Webserver's `plugins` directory:

```text
FMScanMonitorPlugin.js
FMScanMonitor/
```

Common layouts are:

```text
Windows:       C:\path\to\FM-DX-Webserver\plugins\
Linux/RPi OS:  /path/to/FM-DX-Webserver/plugins/
```

Do not copy only the JavaScript descriptor: the adjacent `FMScanMonitor` directory contains the browser interface, server companion, scan engine, stylesheet and PDF dependency.

Then:

1. Restart FM-DX Webserver.
2. Sign in as administrator.
3. Open **Administration > Plugins**.
4. Enable **FM Scan Monitor by Aurel [v0.9.19]** and save.
5. Restart the Webserver once more when enabling the plugin for the first time.
6. Reload the receiver page. If necessary, hard-refresh the browser to discard cached JavaScript and CSS.

## Installation with Updater

If the [FM-DX Webserver Updater plugin](https://github.com/mm-prg/updater) is already installed:

1. Open its repository/plugin installation page as administrator.
2. Add `https://github.com/DABodr/FMScanMonitor` as the repository URL.
3. Let Updater verify and install the repository contents.
4. Restart FM-DX Webserver.
5. Enable **FM Scan Monitor by Aurel** under **Administration > Plugins**, save, and restart once more if requested.
6. Hard-refresh the receiver page.

Updater interfaces can change between releases; the essential requirement is that the descriptor and complete plugin directory end up together in `plugins`.

## Upgrading

1. Stop or pause the scan before taking the Webserver offline.
2. Replace `FMScanMonitorPlugin.js` and the complete `FMScanMonitor` directory with the new release.
3. Restart FM-DX Webserver.
4. Verify the version shown in **Administration > Plugins**.
5. Hard-refresh every browser that had the previous version open.

Upgrading from the earlier `FMScanMobile` name migrates compatible browser settings, hidden-frequency rules, the distance filter and temporary public-control state to the `fmScanMonitor` storage keys. When an administrator first opens version 0.9.17, existing hidden rules are copied into the plugin's shared server storage. Legacy values remain as a fallback.

## Linux and Raspberry Pi OS

- Run the Webserver under a user allowed to read the plugin files and write to its public plugin-assets directory.
- Make sure the Webserver process has normal access to the tuner serial port. Depending on the distribution, this usually means membership in the serial-device group used by that installation.
- Both 32-bit and 64-bit Raspberry Pi OS use the Webserver's own bundled RDS parser libraries.
- FM Scan Monitor uses no PowerShell, Windows path or x86-only dependency at runtime.

## Uninstalling

1. Disable FM Scan Monitor in **Administration > Plugins** and save.
2. Restart FM-DX Webserver.
3. Remove only `plugins/FMScanMonitorPlugin.js` and `plugins/FMScanMonitor/`.

Browser-local settings can be removed separately by clearing the site's local storage. Uninstalling does not modify the Webserver core.

## Troubleshooting installation

### The plugin is not visible

- Confirm that the descriptor is named exactly `FMScanMonitorPlugin.js`.
- Confirm that `FMScanMonitor` is directly below `plugins`, not inside an extra archive directory.
- Restart the Webserver and check its log for a line beginning with `[FM Scan Monitor]`.
- Sign in as administrator; the public interface intentionally does not show the administrator Scan launcher.

### The style or buttons look like an older release

Hard-refresh the page, close old mobile tabs and clear the site cache if necessary. Server restart alone does not clear browser-cached files.

### Linux reports an asset publication error

Check ownership and write permission for the Webserver public plugin directory. The log message includes the affected path and error.
