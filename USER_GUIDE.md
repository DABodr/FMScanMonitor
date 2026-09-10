# User guide

## Administrator workflow

After signing in, the **Scan** launcher appears in normal page flow below the receiver controls. Open it to configure and start the scanner. On desktop, the **Scan Monitor** shortcut beside the other plugin icons takes you directly to it and opens the panel.

### Settings

- **Signal threshold**: minimum detected signal used by the scanner. Default: 20 dBf.
- **Station stop time**: time, in seconds, allowed for stable RDS and transmitter metadata to arrive after a signal is detected. Default: 15 seconds. Empty frequencies are crossed faster.
- **Default results view**: restores your preferred filter, such as `RDS only`, every time the interface loads.
- **LOC limit**: maximum local-station distance. Default: 10 km.
- **DX limit**: distance at which a station becomes DX. Default: 100 km. Values between the LOC and DX limits are marked `DIST`.
- **Public tuner limit**: maximum time a visitor may hold the tuner. Default: 10 minutes. Use `0` for unlimited control.
- **Hidden frequencies**: lists every shared Hide rule. Use **Restore** beside one entry to make only that station visible again, or **Restore all** to remove every shared Hide rule.

The tuner frequency range and fixed 0.1 MHz step are managed by FM-DX Webserver and are intentionally absent from these settings.

Each requested frequency must be confirmed by the tuner before the scanner continues. If a tuner is temporarily slow, FM Scan Monitor waits and retries that same frequency once; if it still cannot be confirmed, scanning stops with an explicit error instead of sending a backlog of later frequencies. **Resume scan** can then continue from the preserved position after the receiver is ready.

### Starting a scan

Choose a single pass or continuous scan. While the scan is active, the Webserver's `<`, `<<`, `>>`, `>` buttons, preset buttons and F1-F4 shortcuts are locked so another command cannot move the tuner away from the frequency being sampled.

After pressing **Stop**, the same control becomes **Resume scan**. It continues the previous single or continuous run from the frequency currently tuned in the Webserver. Leave the tuner where the scan stopped to repeat that frequency safely, or manually tune another in-band frequency before pressing **Resume scan** to continue from there. **Single scan** and **Continuous** always start a fresh run from the beginning of the configured tuner band.

The scan engine runs on the Webserver. Refreshing the page, signing in or out and disconnecting a display do not stop it. During a continuous scan, a temporary telemetry outage triggers a five-second wait followed by an automatic retry of the same frequency; genuine tuner-confirmation failures still stop safely with an explicit error. Restarting FM-DX Webserver clears the in-memory scan and result list.

### Result list

Use **Results** to show all stations, confirmed RDS only, local stations, DIST stations or DX stations. Administrators also have a dedicated **Hidden stations** view. **Sort** orders the visible cards by frequency, distance, current signal or reception time. **Min. distance** hides known transmitters below the selected distance without deleting them.

Each card can show:

- frequency, confirmed PS and PI;
- current and best signal;
- last reception time and hit count;
- three-step signal graph;
- `LOC`, `DIST` or `DX` class;
- transmitter city, abbreviated country and distance.

Select the card or its chevron to expand the available city, site, full country, transmitter name, ERP, polarization, azimuth and distance fields. Metadata depends on what FM-DX Webserver identifies and supplies.

**Tune** moves the tuner to that result and starts browser playback when browser policy allows it. **Hide** is administrator-only and removes the station immediately from every normal administrator view, every visitor list and all future reports. Open **Hidden stations** and use **Unhide**, or open Settings and use **Restore** beside the required frequency. **Restore all** keeps the previous one-click reset option.

### Exports

- **CSV** downloads the currently filtered and sorted station results, followed by a complete 87.5–108.0 MHz activity survey with recent occupancy plus historical average, minimum and maximum received levels.
- **PDF** opens a full report preview with summary figures, topographic transmitter map, signal bars, station table and a colour-coded view of all 206 FM channels. Its colours use the 20 most recent passes: green means recently quiet, yellow means occasional activity, orange means a persistent signal or intermittent identified station, and red means a confirmed station that remains persistently occupied. Frequencies below the detection threshold never become false `No PS` stations.

Both report formats use the signal unit selected in FM-DX Webserver settings at export time: `dBf`, `dBµV` or `dBm`. Changing the display unit does not alter the stored scan data or the scanner threshold.

The administrator starts and configures the persistent scan, but its complete band-activity measurements are shared with visitors. A visitor's PDF or CSV therefore contains the same measured 87.5–108.0 MHz survey, with hidden stations still excluded.

Hidden stations are never included in either export. Selecting **Hidden stations** therefore leaves nothing eligible to export until you return to a normal result view or restore a station.

On iPhone and iPad, use **Share / save as PDF** in the report preview when you want to keep the file. The map can take a little longer while Safari downloads and decodes topographic tiles. Missing network tiles receive a local contour fallback.

## Public visitor workflow

A visitor does not see the administrator Scan launcher. The visitor can expand **Frequency scan list** and follow received stations live. On desktop, selecting **Scan Monitor** beside the other plugin icons automatically opens that list and scrolls to it.

### Taking temporary tuner control

When a continuous scan is active:

1. Look below the Webserver's main frequency display for the compact **FM SCAN** status.
2. Press **Pause & tune**. The control is kept in the same Frequency card on desktop, Android and iPhone, so the result toolbar does not need to be scrolled.
3. Wait for the red countdown and **Release tuner** action. The normal frequency and preset controls are now unlocked for that browser tab, and every received station card exposes **Tune**.
4. Listen or tune as required.
5. Press **Release tuner** when finished.

If the visitor closes the last controlling tab, loses the connection or reaches the configured time limit, the scanner resumes automatically. Refresh/reconnect recovery avoids abandoning a valid lease. Multiple open tabs are handled separately.

If an administrator has already stopped the scanner, public station-card **Tune** can appear immediately because there is no active scan to interrupt. While an active scan is paused, the Frequency-card action shows **Resume scan**, **Release tuner** or **Take control** according to the current user.

FM Scan Monitor and Highpoint Scanner cannot scan simultaneously. Starting FM Scan Monitor first stops Highpoint's auto-scan. Starting Highpoint while FM Scan Monitor is running pauses FM Scan Monitor, displays **Highpoint Scanner active**, and resumes the FM scan shortly after Highpoint stops.

Public tuner control grants no administrator rights: settings, scan start/stop, Hide, Clear and result management stay protected by the server.

## Understanding detection

`RDS only` requires a confirmed PI and stable PS. Three clean matching samples are required before the station name is accepted, and readings with high receiver-reported RDS errors are rejected. A weaker entry 0.1 MHz beside a confirmed strong station can be suppressed when it matches the same programme or looks like adjacent-frequency spillover.

Longer station stop times improve RDS and distance collection, but make a full pass slower. For weak DX reception, choose a threshold low enough for the tuner and allow several seconds for identification.

## Troubleshooting use

### Pause appears not to work on Android

Use **Pause & tune** below the main frequency display, not a frequency preset. Presets intentionally remain locked until the public-control lease is acquired. A successful pause shows a countdown and **Release tuner** in the same place.

### No distance, city or DX class appears

FM Scan Monitor displays transmitter metadata supplied by FM-DX Webserver. Allow enough station stop time for identification. If the main Webserver interface also lacks the location/distance, check its transmitter database/API availability; the plugin does not maintain a separate transmitter database.

### A transmitter is matched to the wrong city or distance

The match originates from the transmitter database used by FM-DX Webserver. Report the incorrect frequency, PI, station, city and correct transmitter information to that database's maintainer. The plugin deliberately does not override the shared database.

### Browser audio does not start after Tune

Mobile browsers can require a direct user gesture before playback. Tap the Webserver's Play control once, then use Tune again.

### The active scan disappeared

A page refresh should restore it. A full FM-DX Webserver restart intentionally resets the in-memory scan and results.
