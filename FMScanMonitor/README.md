# FM Scan Monitor

**FM Scan Monitor by Aurel** is a responsive live band scanner and reception monitor for FM-DX Webserver, designed for both desktop and mobile browsers. It is a standalone plugin and does not modify the Webserver core or the existing Scanner plugin.

## Version 0.9.30

- Single-pass and continuous scanning.
- Confirmed-frequency pacing prevents the scanner from outrunning a slow or temporarily overloaded tuner; the same frequency is retried once before the scan stops safely.
- Self-healing continuous scans wait five seconds and retry the same frequency after a temporary telemetry outage instead of remaining stopped on `Scan error`.
- A stopped scan exposes **Resume scan**, which continues the previous single or continuous run from the frequency currently tuned in the Webserver; the regular start buttons still begin at the start of the band.
- Native `Scan Monitor` shortcut beside the Webserver's other plugin icons; it opens and reveals the frequency list or administrator panel.
- Compact live scanner status and tuner-handover button inside the Webserver's existing `Frequency` card, without replacing the frequency arrows or adding a new receiver row.
- Bidirectional Highpoint Scanner interlock: starting either scanner releases the other, and FM Scan Monitor resumes safely when Highpoint stops.
- Password-free public tuner handover: a visitor can explicitly pause an active scan, use the normal tuner controls or tune directly from any received-station card, and release them without gaining scanner administration rights.
- Public station-card tuning remains available when an administrator has already paused or stopped the scanner; no extra visitor pause is required in that state.
- Automatic scan resume ten seconds after the last controlling tab disconnects, with refresh/reconnect recovery and support for multiple control leases.
- Server-enforced public tuner time limit, set to ten minutes by default, with a red live countdown and automatic scan resume at expiry.
- Administrator-configurable public tuner limit from 0 to 1,440 minutes; `0` keeps control unlimited.
- Webserver-managed tuner range with a fixed 0.1 MHz step: the full 87.5–108.0 MHz band unless the Webserver tuning limit is enabled, in which case its limits apply to scanning and to every tune request sent through the plugin.
- An administrator pause is never taken over or ended by a visitor's tuner handover, disconnection or time-out.
- Scanner messages are signed per connection, so forged messages relayed by the Webserver's shared plugin channel are ignored.
- Configurable signal threshold and station stop time, expressed in seconds; defaults are 20 dBf and 15 seconds.
- Fast traversal of empty frequencies, with the longer wait applied only to detected stations so RDS and distance have time to arrive.
- Aggregation by frequency and PI code.
- RDS-only filtering that requires a confirmed PI and PS and excludes incomplete, unstable and `No PS` results.
- RDS quality sampling every 300 ms throughout the configured station stop time.
- Three matching clean PI/PS samples required before a station name is confirmed.
- Rejection of PS values whose receiver-provided RDS error counters contain high-error characters.
- Protection of an already confirmed PS from later malformed readings.
- Automatic suppression of a weaker ±0.1 MHz adjacent-channel image when the same station PI/name is at least 15 dB stronger on the centred frequency.
- Suppression from every displayed result view of `No PS` spillover entries when an adjacent confirmed RDS station is at least 15 dB stronger.
- Stable scanner status layout: the administrator card reserves two text lines, while the public status bar remains on one fixed line.
- Compact mobile station-wait status and strictly fixed Status card height to eliminate the remaining result-list movement.
- Stable mobile AF display: frequencies remain on one fixed-height horizontal row and can be scrolled sideways without moving the scanner list.
- Automatic replacement of anonymous frequency entries when confirmed RDS is received later.
- Identified transmitter distance shown in kilometres.
- Compact transmitter city and country shown beside the distance on every result card (for example `Charleville-Mézières - FR`); the full FMLIST site remains available in the tooltip, reports and exports.
- Compact three-bar current-signal indicator grouped immediately before each `LOC`, `DIST` or `DX` badge, using red for one bar, orange for two and green for three.
- Expandable station cards with city, available site detail, full country name, transmitter name, ERP, polarization, azimuth and distance details on desktop, mobile and the public result list.
- A distinct `City / Site` value is separated when available; otherwise the Site field is omitted from the expanded panel.
- Green `LOC`, orange `DIST` and red `DX` badges on desktop, mobile and public result cards.
- Administrator-configurable LOC and DX limits, defaulting to `LOC ≤ 10 km`, `DIST > 10 km and < 100 km`, and `DX ≥ 100 km`.
- Dedicated `Local stations`, `DIST stations` and `DX stations` result views, all available as persistent default displays.
- Valid one-kilometre threshold inputs with overlap protection, plus Close and Cancel actions that never get blocked by form validation.
- Persistent minimum-distance filter for distant-station searches.
- Configurable and persistent default result mode, initially set to `RDS only`.
- Persistent result sorting by reception date, distance, frequency or the currently displayed signal level.
- Local last-received date and time shown on every station card.
- Stations whose transmitter distance is unavailable remain visible with `— km`.
- Server-side scan engine that continues across refresh, login and logout.
- Collapsible `Frequency scan list` tab for visitors who are not logged in as administrators.
- Server-enforced administrator authorization for scan and result-management commands, with direct station tuning granted only to the browser tab that currently owns the public pause.
- Automatic restoration of status, results and scan controls after reconnection.
- Automatic locking of the Webserver `<`, `<<`, `>>`, `>` and preset controls while a plugin scan is active, including the F1-F4 shortcuts.
- Touch-friendly result cards with Tune and Hide actions for administrators, plus Tune while a visitor owns the public pause.
- Administrator-only `Hidden stations` view: hidden cards disappear from every normal result view and can be restored from this dedicated list.
- Persistent browser-side display settings and server-side hidden-station rules shared with every visitor.
- Hidden-frequency list with individual Restore actions and a separate Restore all control.
- CSV export; hidden stations are excluded from both CSV and PDF reports.
- Complete 87.5–108.0 MHz band-activity survey in PDF and CSV reports, including every 0.1 MHz channel, measured coverage and the quietest frequencies without creating false `No PS` stations from noise.
- Rolling 20-pass occupancy analysis keeps old transient peaks from leaving channels red indefinitely; green, yellow, orange and red distinguish recent quiet, occasional activity, persistent/intermittent signals and confirmed persistent stations.
- The same band-activity survey is available in visitor PDF and CSV exports; scan controls and configuration remain administrator-only.
- Automatic PDF and CSV conversion to the signal unit selected in the Webserver (`dBf`, `dBµV` or `dBm`).
- Full-page PDF preview in the browser's native viewer for the currently displayed result set, without opening the print dialog or forcing a download.
- Native browser controls for paging, zooming and optional download of the complete report.
- iPhone and iPad compatibility mode that restores the complete browser report instead of opening an unsupported temporary PDF URL.
- Optional `Share / save as PDF` action on iOS; it is never opened automatically.
- PDF summary, closest/farthest/strongest highlights, signal bar graph, transmitter map, map legend and detailed station table.
- Transmitter site, country, ERP, polarization, distance and azimuth retained with each identified result.
- Estimated transmitter coordinates derived from the configured receiver QTH, distance and azimuth without modifying the Webserver core.
- OpenTopoMap topographic background with visible OpenStreetMap, SRTM and OpenTopoMap attribution; tile downloads are throttled and retried for iPhone/iPad reliability, with a local contour fallback beneath any unavailable tile.
- Missing map tiles are recovered from lower-zoom topographic parent tiles so isolated Safari/network failures do not leave beige rectangles in the report.
- Expanded CSV export with transmitter and estimated geographic information.
- Administrator-only scan controls, settings, Hide and Clear actions; public Tune appears only for the active pause owner.

The browser interface uses the Webserver's existing `/data_plugins` WebSocket. The server-side companion uses the public plugin API for privileged receiver commands and the existing read-only `/api` telemetry endpoint. It creates no routes and does not modify the Webserver core.

The scan engine and aggregated results live in Webserver memory. Closing or refreshing the page, logging out, and logging back in do not interrupt an active scan. Restarting the Webserver intentionally resets the in-memory scan and result list.

The report is generated locally and displayed directly in the browser's native PDF viewer so every page remains available. Downloading is optional. It honours the active result filter, distance filter and sort order. Map positions are estimates because the public telemetry supplies rounded distance and azimuth values. Only the topographic background tiles are requested from OpenTopoMap when the map is generated.

## Installation

Copy `FMScanMonitorPlugin.js` and the complete `FMScanMonitor` directory into the Webserver `plugins` directory. Restart FM-DX Webserver, open Administration > Plugins, enable **FM Scan Monitor by Aurel [v0.9.30]**, save, restart once more when enabling it for the first time, and reload the receiver page while logged in as administrator.

Upgrading from an earlier `FMScanMobile` release automatically copies the existing browser settings, hidden-frequency rules, distance filter and temporary public-control state to the new `fmScanMonitor` storage keys. Version 0.9.17 then migrates the administrator's existing hidden rules into shared server storage so visitors receive the same cleaned list. The legacy values are retained as a safe fallback.

## Compatibility and security

- Developed against FM-DX Webserver 1.4.0b's public plugin loader and browser WebSocket.
- Uses only Node.js and browser APIs, with no Windows-only commands or hard-coded filesystem paths.
- Supports the Webserver's shared plugin junction on Windows and automatically publishes its CSS and local PDF dependency when Linux or Raspberry Pi OS uses a separate public plugin directory.
- The automatic asset publisher is content-aware, skips unchanged files and is covered by isolated Windows/Linux-layout tests.
- Raspberry Pi OS requires a working FM-DX Webserver installation, Node.js 20 or newer and normal serial-port permission for the tuner; both 32-bit ARM and 64-bit ARM use the Webserver's bundled RDS parser libraries.
- Public visitors see a discreet expandable result-list tab instead of the administrator Scan launcher and panel.
- Both the public list tab and administrator Scan launcher are placed in normal page flow below the receiver control area, never over it.
- The full-width plugin area, list, inputs and dialogs reuse the active FM-DX Webserver theme colours.
- The public list tab and administrator Scan launcher automatically disappear while the Webserver settings/login panel is open.
- Scanner commands are accepted only from an administrator-authenticated plugin WebSocket; a public socket may only acquire or release its own tuner pause and tune while that pause remains active.
- Public snapshots omit scanner settings and every administrator-hidden result; only live status and visible received stations are exposed.
- The server companion uses the Webserver's internal-only privileged plugin command path; it does not bypass plugin authorization.
- Settings and exclusions are currently stored per browser profile. Server-wide persistence can be added later if a session-aware plugin route API becomes public.

## References

- FM-DX Webserver plugin descriptor, frontend loader, `/text` WebSocket and telemetry format.
- Highpoint2000 Webserver Scanner 4.7a, studied as a functional and compatibility reference.

This implementation is original and independent. It does not require Scanner at runtime.
