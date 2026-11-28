# Changelog

## Unreleased

- Scan the full 87.5–108.0 MHz band when the Webserver tuning limit is disabled instead of applying its default 100–108 MHz limits, and use the configured limits only when `tuningLimit` is enabled.
- Prevent visitors from taking public tuner control during an administrator pause, and never let a public release, disconnection or time-out resume a scan the administrator paused.
- Enforce the Webserver tuning limits on every tune request sent through the plugin, administrators included as in FM-DX Webserver itself, and limit visitors to one tune request per second.
- Ignore forged scanner messages relayed by the Webserver's shared `/data_plugins` channel: each connection now receives a private token in a first `FMScanMonitor/hello` message, and browsers only accept FM Scan Monitor messages carrying it.
- Add server-level regression tests with stubbed FM-DX Webserver APIs, and run the client checks in CI.

## 0.9.29

- Keep continuous scans alive when the Webserver telemetry API is temporarily unavailable after its normal retry attempts.
- Wait five seconds and retry the same frequency automatically instead of leaving the scanner stopped on a persistent `Scan error` status.
- Continue to stop safely for genuine tuner-frequency confirmation failures rather than hiding hardware or receiver problems.

## 0.9.28

- Calculate FM band activity colours from a rolling window containing the 20 most recent passes instead of keeping a channel red after one historical threshold crossing.
- Separate recently quiet, occasional, persistent/intermittent and confirmed persistent station activity with green, yellow, orange and red report cells.
- Show recent average signal and recent occupancy percentage in the report grid while retaining historical average, minimum, maximum and threshold counts in CSV exports.

## 0.9.27

- Wait up to five seconds for the tuner to confirm each requested frequency instead of advancing while the receiver is still behind.
- Retry the same frequency once when confirmation is delayed, without queuing the following FM channels.
- Stop safely with a clear tuner-confirmation error after two failed attempts, preserving the resume position and preventing a runaway serial-command backlog.

## 0.9.26

- Keep the complete 206-channel FM band activity survey available to public visitors in their PDF and CSV exports; only starting and configuring the persistent scan remains administrator-only.
- Fix the public mobile toolbar so the PDF and CSV buttons remain separate 44 px controls instead of inheriting their wider desktop size and overlapping.
- Add regression checks for public survey sharing and the mobile-width override.

## 0.9.25

- Generate desktop, iPhone and iPad PDF reports in the signal unit selected in FM-DX Webserver settings.
- Apply the Webserver's exact conversions: `dBµV = dBf - 11.25` and `dBm = dBf - 120`.
- Convert station signal levels, best levels, strongest-station highlights, full-band measurements and quietest-frequency summaries consistently.
- Use the selected unit in CSV headers and convert every station and band-survey value while keeping the scanner's stored measurements unchanged in dBf.

## 0.9.24

- Record the received RF level separately at every scanned 0.1 MHz channel, including measurements below the station-detection threshold.
- Add a complete 87.5–108.0 MHz activity survey to desktop and iPhone/iPad reports, with measured-channel coverage, colour-coded activity and the ten quietest measured channels.
- Add average, minimum, maximum, latest level and sample count for all 206 FM channels to the CSV report.
- Keep low-level noise out of the received-station list and label it only as `Quiet / low activity`; it never creates a `No PS` station.
- Clear the band survey together with the existing received-station results.

## 0.9.23

- Replace the stopped administrator control with a clear **Resume scan** action.
- Resume the previous single or continuous scan from the frequency currently tuned in FM-DX Webserver, falling back to the exact stopped position if telemetry is temporarily unavailable.
- Repeat the selected resume frequency inclusively so a partially sampled station is not skipped, while preserving the existing results, cycle count and original scan start time.
- Keep **Single scan** and **Continuous** as explicit fresh-start actions from the beginning of the Webserver tuner range.
- Keep **Stop** and **Resume scan** at the same full width; the Stop button only contracts while the public-control countdown is actually visible beside it.

## 0.9.22

- Show every shared hidden-frequency rule directly in Scan settings.
- Add an individual Restore action so one station can be made visible without clearing the other hidden rules.
- Keep Restore all as a separate option and constrain the list height for a clean desktop and mobile layout.
- Keep the desktop PDF, CSV and Clear buttons at the same compact 72 by 40 pixel size.

## 0.9.21

- Give the Results and Sort selectors more room in the desktop administrator panel.
- Move PDF, CSV and Clear into a compact, equal-size action row aligned to the right.
- Preserve the established icon-only mobile toolbar flow.

## 0.9.20

- Correct the desktop alignment and width of the hidden-station reset control in Scan settings.
- Prevent the Webserver's global full-width button style from forcing the reset row outside the dialog and remove the resulting horizontal scrollbar.
- Retain a stacked full-width reset button on narrow mobile screens.

## 0.9.19

- Preserve every administrator setting after closing and reopening the panel, whether the scanner is running or stopped.
- Apply reception threshold, detected-station stop time, distance limits and public tuner timeout changes to the persistent engine without restarting the active scan.

## 0.9.18

- Change the default reception threshold from 30 dBf to 20 dBf.
- Change the default stop time on a detected station from 3 seconds to 15 seconds, giving RDS and transmitter metadata substantially more time to stabilize.
- Derive the settings-dialog stop time from the authoritative server `rdsTimeout`, keeping the displayed value aligned with the active scanner default after connection or restart.

## 0.9.17

- Move hidden-station rules to an administrator-controlled shared server state so hidden results are also removed from every visitor's live list, CSV report, PDF table and transmitter map.
- Persist shared hidden rules in the plugin data file and restore them after Webserver restarts.
- Migrate existing browser-local hidden rules automatically the first time an administrator opens this version, preserving earlier Hide choices.
- Keep the complete result set and dedicated `Hidden stations` restore view available only to authenticated administrators.
- Validate, normalize, deduplicate and bound all hidden-rule updates on the server before storing or applying them.

## 0.9.16

- Fill individual OpenTopoMap download failures with the matching geographic area cropped from a lower-zoom parent tile instead of leaving a conspicuous beige rectangle in an otherwise complete map.
- Cache duplicate topographic requests during one report and reduce iPhone/iPad tile concurrency from three to two, with single-request parent-tile recovery for improved Safari reliability.
- Keep the local contour background as the final offline fallback when neither the requested tile nor any of its three parent levels is available.

## 0.9.15

- Remove hidden stations immediately from every normal result view instead of leaving them visible as grey cards in `All stations`, `RDS only`, distance-category or other filtered lists.
- Add an administrator-only `Hidden stations` result view with an explicit `Unhide` action, while keeping it out of the saved default-view choices.
- Exclude hidden stations unconditionally from PDF and CSV reports, including when the hidden-station view is currently selected.
- Remove the redundant `Hidden` column from CSV exports because hidden results are no longer exportable.

## 0.9.14

- Fix: the server no longer honours a forged Highpoint Scanner `Scan` broadcast from a non-administrator plugin socket, closing a way for an unauthenticated visitor to pause the scan and drop other visitors' tuner control.
- Fix: a repeated `acquire-public-control` request from a connection that already holds the public tuner lease no longer resets the countdown, so the configured public tuner time limit can no longer be extended indefinitely by the same visitor.
- Fix: the PDF report button no longer becomes permanently unresponsive after the local jsPDF library fails to load once; a fresh load is retried instead of waiting on a script tag that will never re-fire its events.
- Fix: CSV export now neutralizes leading `=`, `+`, `-`, `@` characters in exported text fields (transmitter name/site come from the public FMLIST database) to prevent formula injection when the report is opened in a spreadsheet application.

## 0.9.13

- Add a native `Scan Monitor` shortcut beside the other Webserver plugin icons.
- Open and smoothly reveal the expanded `Frequency scan list` when a public visitor selects the shortcut.
- Open the administrator Scan Monitor panel from the same shortcut while signed in.
- Refine the desktop Frequency-card status spacing and text rendering.
- Improve the running indicator and public-control countdown legibility on desktop and mobile.
- Resume immediately after an explicit `Release tuner` action while retaining the reconnect grace period after an unexpected disconnect.

## 0.9.12

- Add a compact, always-visible FM scan status and tuner-handover control inside the existing Webserver `Frequency` card on desktop and mobile.
- Keep the original frequency-arrow area and surrounding receiver layout unchanged while scanner state, action and public-control countdown update in place.
- Add administrator pause/resume actions to the new control and move the public `Pause & tune` / `Release tuner` action there.
- Pause FM Scan Monitor automatically when Highpoint Scanner starts, then resume safely after Highpoint stops.
- Reject simultaneous scanner starts and preserve manual or visitor pauses during scanner handover.

## 0.9.11

- Stop an active Highpoint Scanner auto-scan before FM Scan Monitor starts a scan.
- Prevent the two plugins from sending competing frequency commands and skipping the upper FM band.
- Leave the Highpoint Scanner plugin and the FM-DX Webserver core unchanged.

## 0.9.10

- Wait up to 1.5 seconds for a slower TEF tuner to confirm the requested frequency before evaluating its signal.
- Poll only when telemetry still reports the previous frequency, preserving the normal scan speed on fast tuners.
- Prevent one delayed frequency update from making the remainder of the band scan too quickly without logging stations.

## 0.9.9

- Retry the internal telemetry request up to three times when the Webserver event loop is temporarily busy.
- Keep a single transient `/api` delay from stopping a continuous scan and leaving a permanent error status.
- Report the attempt count only when all recovery attempts fail.

## 0.9.8

- Limit simultaneous OpenTopoMap downloads, with a stricter three-request limit on iPhone and iPad.
- Retry each failed tile through the alternate OpenTopoMap hosts and wait for image decoding before drawing it.
- Render the local contour background before the online tiles so a final network failure never leaves a plain empty rectangle.

## 0.9.7

- Give the PDF, CSV and scanner-status controls the same 98 × 46 px size on desktop.
- Keep the same three controls uniformly sized at 44 × 46 px on narrow mobile screens.

## 0.9.6

- Replace the disabled `Pause scan` action with a red `Scan paused` status whenever the scanner is already stopped.
- Remove the pause icon from that status so it cannot be mistaken for a clickable control.
- Preserve the real `Pause scan`, `Take control` and `Release tuner` actions in the scanner states where they remain available.
- Keep the paused status readable in the compact mobile toolbar.

## 0.9.5

- Raise the collapsed scan-list banner on narrow mobile screens so it clears the protruding Play button with a visible gap.
- Keep desktop spacing unchanged and preserve the existing mobile width and toolbar layout.

## 0.9.4

- Add standalone publication of the CSS and local jsPDF dependency for Linux and Raspberry Pi OS, without modifying the Webserver core.
- Detect the shared Windows plugin junction and avoid copying assets onto themselves.
- Skip unchanged public assets and refresh stale copies automatically at Webserver startup.
- Add isolated tests for Linux-style publication, repeat startup, asset updates, Windows shared-root operation and path traversal protection.
- Document Windows, Linux and Raspberry Pi OS compatibility requirements.

## 0.9.3

- Match the scan-list area to the Webserver's native 75% dark background overlay on desktop and mobile.
- Reduce the list's own tint so the background remains visible without becoming darker than the receiver panel.

## 0.9.2

- Let the Webserver background continue behind the embedded scan-list area on desktop and mobile.
- Replace the opaque public-list surface with a lightly translucent, blurred panel that preserves result readability.
- Keep the administrator side panel and settings dialogs opaque for clarity.

## 0.9.1

- Show public Tune actions immediately when an administrator has already paused or stopped the scanner.
- Allow station-card tuning without requiring a redundant visitor pause while the administrator has left the tuner available.
- Continue hiding Tune from other visitors when a public pause belongs to a different browser tab.
- Hide Tune again as soon as an active scan resumes.

## 0.9.0

- Show the compact Tune action on every received-station card while a public visitor owns the active tuner pause.
- Start browser audio and tune directly from the public scan list without granting administrator access.
- Keep the continuous scan alive in its paused state when a public station card is tuned, then resume it normally after release, disconnect or timeout.
- Enforce the public Tune permission on the server for the exact WebSocket tab holding the pause lease, while keeping Hide, Clear, settings and scan controls administrator-only.
- Hide the public Tune actions immediately when the pause is released or expires.

## 0.8.1

- Keep the three-step signal meter visible whenever a valid signal is available, even while transmitter distance metadata is temporarily unavailable.
- Decouple signal rendering from the `LOC`, `DIST` and `DX` distance badge so an external transmitter-database outage no longer hides the bar graph.
- Preserve strict TLS verification while allowing Node.js to trust the local AVG Web/Mail Shield certificate on the affected Windows installation.

## 0.8.0

- Complete the technical rename from `FMScanMobile` to `FMScanMonitor`, including the descriptor, directory, frontend, stylesheet, server companion, engine, tests and WebSocket protocol names.
- Display the plugin as `FM Scan Monitor by Aurel [v0.8.0]` in the FM-DX Webserver plugin list.
- Migrate existing `fmScanMobile` browser settings, hidden-frequency rules, distance filter and public-control session state automatically to the new `fmScanMonitor` keys.
- Update report branding, PDF metadata, asset paths, documentation and installation instructions while leaving the FM-DX Webserver core untouched.

## 0.7.2

- Rename the user-facing plugin from `FM Scan Mobile` to `FM Scan Monitor` to reflect equal desktop and mobile support.
- Update the interface, plugin descriptor, notifications, server logs, CSV filenames, PDF/HTML reports and documentation.
- Preserve the `FMScanMobile` directory, protocol names, storage keys and `fsm` selectors so existing settings and compatibility remain intact.

## 0.7.1

- Add a red public-tuner countdown beside the release control and the administrator Stop button.
- Enforce a ten-minute default control limit on the server so an abandoned browser tab cannot pause the scan indefinitely.
- Let administrators configure the limit from 0 to 1,440 minutes, with `0` meaning unlimited.
- Clear the browser takeover request at expiry and resume the scan immediately without allowing automatic reconnection to renew an abandoned lease.

## 0.7.0

- Add a password-free `Pause scan` button to the public frequency list when the Webserver public tuner is available.
- Keep the persistent continuous scan alive in a true paused state while a visitor uses the normal tuner and preset controls.
- Associate tuner control with the requesting browser tab and resume automatically ten seconds after the last controlling tab releases or disconnects.
- Preserve control across a short page refresh or WebSocket reconnection and support several visitors taking a control lease simultaneously.
- Retry the interrupted frequency from the beginning after resuming so partial RDS samples are never stored.
- Keep administrator scan controls protected and leave the FM-DX Webserver core unchanged.

## 0.6.8

- Colour the compact signal meter red at one bar, orange at two bars and green at three bars.

## 0.6.7

- Add a compact three-step current-signal bar graph immediately before the grouped `LOC`, `DIST` or `DX` badge.
- Keep the indicator unobtrusive on desktop, mobile and the public result list, with an accessible signal-level label and tooltip.

## 0.6.6

- Standardize all visible plugin labels, messages, tooltips and expanded station details in English.
- Translate both the native PDF report and the iPhone/iPad printable report, including metadata, map labels, summaries, tables, help text and error messages.
- Display country names, polarization descriptions and compass directions in English and format report dates using the `en-GB` locale.

## 0.6.5

- Hide the expanded `Site` field entirely when Webserver telemetry does not provide a distinct transmitter site.
- Keep the field only for genuine `City / Site` values, avoiding an unnecessary unavailable-data row.

## 0.6.4

- Show the full country name in expanded station details while retaining the compact country code on the collapsed card.
- Extract a distinct transmitter site when the Webserver value uses the `City / Site` format.
- Display an unavailable-data message instead of duplicating the city when Webserver telemetry does not expose a separate site name.

## 0.6.3

- Make every received-station card expandable on desktop, mobile and the public result list.
- Show city, full transmitter site, country, transmitter name, ERP, polarization, azimuth and distance in the expanded panel.
- Keep expanded cards open while live scan updates arrive and preserve the independent Tune and Hide button actions.
- Support keyboard opening and closing with Enter or Space and show a compact rotating disclosure indicator.

## 0.6.2

- Show the compact transmitter country after the city in every station card, for example `Charleville-Mézières - FR`.
- Convert FMLIST/ITU identifiers to familiar compact labels such as `F` to `FR` and `HOL` to `NL`, while retaining `BEL` for Belgium.
- Normalize existing in-memory scan results in the browser so the country appears without requiring a new scan.

## 0.6.1

- Lock all four Webserver preset buttons while an FM Scan Monitor scan is active.
- Block the F1-F4 preset keyboard shortcuts during scanning so they cannot change the tuner frequency behind the scanner.
- Restore each preset button's previous enabled state as soon as scanning stops.

## 0.6.0

- Classify identified transmitters as green `LOC`, orange `DIST` or red `DX` on desktop, mobile and the public result list.
- Use configurable LOC and DX limits, defaulting to `LOC ≤ 10 km`, `DIST > 10 km and < 100 km`, and `DX ≥ 100 km`.
- Add `DIST stations` to the Results selector and allow all three distance categories to be saved as the default view.
- Reject overlapping LOC and DX limits with a clear settings validation message.

## 0.5.9

- Show the transmitter city beside its distance in every desktop, mobile and public result card.
- Derive a compact city label from FMLIST's `City/Site` value while retaining the full transmitter site in tooltips, reports and exports.

## 0.5.8

- Add `Local stations` and `DX stations` to the Results selector on desktop, mobile and the public station list.
- Allow either distance category to be selected as the persistent default result display.
- Exclude stations with an unknown transmitter distance from both distance-category views.

## 0.5.7

- Fix the default 100 km DX threshold being rejected by the browser's numeric step validation.
- Allow the settings dialog Close and Cancel buttons to work even when another field is currently invalid or incomplete.

## 0.5.6

- Mark every result with a known transmitter distance as `LOC` or `DX` on both desktop and mobile.
- Add an administrator setting for the shared DX distance threshold, defaulting to 100 km.
- Publish only that display threshold to read-only visitors without exposing the remaining scanner settings.
- Leave stations whose distance is unavailable unclassified.

## 0.5.5

- Keep the Webserver AF frequencies on one fixed-height row on mobile.
- Preserve access to every AF entry through horizontal scrolling while preventing the scanner list from moving vertically.

## 0.5.4

- Shorten the displayed station-wait message to `Station detected · 3.0 s` while keeping the full text as a tooltip.
- Give the administrator Status card and its text area strict fixed heights so mobile results no longer shift vertically.

## 0.5.3

- Reserve a constant two-line height for the administrator Status card so scan messages cannot shift the controls and result list.
- Keep the public status row on a single stable line, with an ellipsis and full text available as a tooltip when necessary.

## 0.5.2

- Hide probable adjacent-channel `No PS` spillover from All stations as well as the other result views.
- Keep the raw observations only in the persistent scanner state so displayed lists remain concise.

## 0.5.1

- Hide probable `No PS` adjacent-channel spillover from Visible stations and Without RDS views.
- Require a confirmed RDS neighbor at ±0.1 MHz with at least a 15 dB advantage before applying the display filter.
- Preserve every filtered spillover observation in All stations, where it is labelled `Adjacent spill`.
- Make the station counter follow the active result filter.
- Apply the change entirely in the browser so an active scan continues without a Webserver restart.

## 0.5.0

- Sample live telemetry every 300 ms during the full station stop time instead of trusting only two snapshots.
- Require three matching clean PI and PS observations before confirming an RDS station name.
- Use the receiver's `ps_errors` data to reject malformed PS characters in the same way as the Scanner plugin.
- Preserve an already confirmed PS instead of replacing it with a later lower-quality value.
- Suppress weaker adjacent-channel images at ±0.1 MHz when the same station identity is at least 15 dB stronger on the centred channel.
- Remove anonymous duplicates at a frequency when confirmed RDS subsequently becomes available.
- Make `RDS only` depend on confirmed PI and PS quality rather than a raw RDS flag.
- Add automated coverage for malformed RDS, confirmation voting, adjacent-channel rejection and result replacement.

## 0.4.4

- Add an iPhone and iPad compatible full HTML report preview instead of navigating iOS to an unsupported temporary `blob:` URL.
- Keep every report section visible on iOS, including the topographic map, transmitter legend, signal graph and detailed station list.
- Make sharing or saving as PDF an explicit user action and never open the print dialog automatically.
- Keep the native full-page PDF viewer on desktop browsers.

## 0.4.3

- Display the generated report directly in the browser's native PDF viewer instead of embedding it in an iframe.
- Restore reliable access to every report page and section, including the map, transmitter list, signal graphs and detailed station table.
- Keep printing and downloading optional through the browser's own PDF controls.

## 0.4.2

- Open the generated PDF in a dedicated browser preview instead of forcing a download.
- Do not trigger the browser print dialog.
- Add optional Download and Close controls above the PDF preview.
- Open the preview immediately on the PDF button click so browser pop-up protection does not block the generated report.

## 0.4.1

- Download the generated PDF directly instead of opening the browser print dialog.
- Bundle jsPDF locally inside the standalone plugin without adding a Webserver package dependency.
- Replace the grey vector map with an OpenTopoMap topographic background.
- Overlay the receiver, numbered transmitters and reception paths on the topographic map.
- Include the required OpenStreetMap, SRTM and OpenTopoMap attribution in the PDF map.
- Fall back to a locally drawn contour map when topographic tiles are unavailable.

## 0.4.0

- Add a printable PDF report based on the active result list.
- Include scan statistics, closest/farthest/strongest highlights, a signal bar graph, a map of identified transmitters, a map legend and a detailed station table.
- Retain transmitter name, site, country, ERP, polarization, azimuth and identifier from the public telemetry API.
- Estimate transmitter coordinates from the configured receiver QTH, distance and azimuth for a standalone map without Webserver core changes.
- Expand CSV exports with transmitter metadata and estimated coordinates, while respecting the active filters and sort order.
- Keep report generation entirely local and dependency-free.

## 0.3.8

- Fix strongest/weakest sorting to use the current displayed signal instead of the historical best signal.
- Clarify the signal sort labels.
- Show the local last-received date and time on every result so latest/oldest ordering can be checked directly.

## 0.3.7

- Add a persistent `Sort` selector to the public and administrator station lists.
- Sort by latest or oldest reception, farthest or nearest distance, ascending or descending frequency, and strongest or weakest signal.
- Keep stations with unknown distance or signal at the end of the corresponding sorted list.
- Adapt the result toolbar layout for narrow mobile screens.

## 0.3.6

- Add a `Default results` selector to the settings dialog.
- Offer Visible stations, All stations, RDS only and Without RDS as persistent defaults.
- Remember direct changes made in the result toolbar across refresh, login and logout.
- Use RDS only as the initial default for this installation.

## 0.3.5

- Disable the Webserver Tune Down, Scan Down, Scan Up and Tune Up buttons while FM Scan Monitor is scanning.
- Restore each button to its previous enabled or disabled state when the scan stops.
- Reapply the lock after refresh, login, logout or dynamic reconstruction of the frequency controls.

## 0.3.4

- Match the background below the receiver controls to the active Webserver theme.
- Extend the native `--color-main` background across the full plugin area.
- Replace fixed plugin colours with FM-DX theme variables for the list, inputs, scan panel and settings dialog.

## 0.3.3

- Move both public and administrator launch surfaces below the main receiver control panel.
- Remove fixed positioning so FM Scan Monitor no longer overlaps Webserver controls or the login area.
- Keep the public list full-width and collapsible in the normal page flow.

## 0.3.2

- Hide both the public `Frequency scan list` tab and administrator Scan interface while the Webserver settings/login panel is open.
- Restore the appropriate FM Scan Monitor interface automatically when the Webserver panel closes.

## 0.3.1

- Replace the public Scan launcher with a collapsible `Frequency scan list` tab.
- Keep the visitor list compact when closed and expand it upward without opening the administrator panel.
- Preserve the full Scan launcher and controls for administrators.

## 0.3.0

- Show the live scan status and accumulated station list to non-administrator visitors.
- Keep the public view read-only while retaining filters and CSV export.
- Hide settings, scan controls, Tune, Hide and Clear outside an administrator session.
- Enforce administrator authorization for every state-changing command on the server.
- Omit scanner settings from public state snapshots.

## 0.2.4

- Require a valid PS station name in the RDS-only result filter.
- Exclude every `No PS` result from the RDS-only list, even when a PI or RDS flag is present.

## 0.2.3

- Replace millisecond timing controls with one detected-station stop time expressed in seconds.
- Keep empty frequencies fast and wait for the selected duration only after a signal is detected, before recording RDS and transmitter distance.
- Use a 3-second default and allow values from 1 to 60 seconds.

## 0.2.2

- Keep stations with an unknown transmitter distance visible when a minimum-distance filter is active.
- Clarify the empty result message when another active filter hides every station.

## 0.2.1

- Remove frequency-range and step controls from the settings dialog.
- Always use the Webserver tuner limits with a fixed 0.1 MHz scan step.
- Add a confirmed reset for all browser-side hidden-frequency rules.

## 0.2.0

- Move the scan loop and result aggregation to a persistent server-side plugin engine.
- Keep single and continuous scans running across page refreshes, login and logout.
- Restore live scan status, frequency, cycles and results when an administrator reconnects.
- Validate all scanner commands on the authenticated plugin WebSocket.
- Keep Tune stopping the background scan before retuning and starting browser audio.

## 0.1.6

- Display the identified transmitter distance on each scan result.
- Add a persistent minimum-distance filter in kilometres.
- Exclude unidentified distances only while the minimum-distance filter is active.
- Include transmitter distance in CSV exports.

## 0.1.5

- Move Tune and Hide controls to a compact right-side action column.
- Reduce result-card height and spacing for denser mobile lists.
- Keep icon-only mobile controls accessible with descriptive labels.

## 0.1.4

- Use the Webserver's authoritative RDS boolean for result filters.
- Treat placeholder PI/PS values such as `?`, `----` and `0000` as no RDS.
- Prevent stale PI/PS text from classifying a non-RDS station as RDS.

## 0.1.3

- Start Webserver audio playback when Tune is selected.
- Preserve mobile browser autoplay permission by starting audio inside the Tune click.
- Keep an already playing audio stream running instead of toggling it off.

## 0.1.2

- Update the visible station counter immediately after Hide or Unhide.
- Make CSV downloads reliable by attaching the temporary link before clicking it.

## 0.1.1

- Stop an active scan before tuning to a result.
- Make scan delays interruptible for an immediate Stop or Tune action.
- Display the tuned frequency and receiver connection errors in the panel.

## 0.1.0

- Add standalone plugin descriptor and admin-only mobile panel.
- Add single and continuous scanning.
- Add configurable scan parameters, aggregated results and hidden stations.
- Add CSV export.
