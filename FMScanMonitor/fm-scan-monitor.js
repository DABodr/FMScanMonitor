(() => {
    'use strict';

    const PLUGIN_ID = 'fsm';
    const HEADER_SHORTCUT_ID = `${PLUGIN_ID}-header-shortcut`;
    const ADJACENT_SPILLOVER_GAP_DB = 15;
    const BAND_SURVEY_RECENT_WINDOW = 20;
    const SETTINGS_KEY = 'fmScanMonitor.settings.v1';
    const HIDDEN_KEY = 'fmScanMonitor.hidden.v1';
    const DISTANCE_FILTER_KEY = 'fmScanMonitor.minimumDistanceKm.v1';
    const PUBLIC_CONTROL_SESSION_KEY = 'fmScanMonitor.publicControl.v1';
    const LEGACY_SETTINGS_KEY = 'fmScanMobile.settings.v1';
    const LEGACY_HIDDEN_KEY = 'fmScanMobile.hidden.v1';
    const LEGACY_DISTANCE_FILTER_KEY = 'fmScanMobile.minimumDistanceKm.v1';
    const LEGACY_PUBLIC_CONTROL_SESSION_KEY = 'fmScanMobile.publicControl.v1';
    const COMMAND_TYPE = 'FMScanMonitor/command';
    const STATE_TYPE = 'FMScanMonitor/state';
    const ERROR_TYPE = 'FMScanMonitor/error';
    const PUBLIC_CONTROL_EXPIRED_TYPE = 'FMScanMonitor/public-control-expired';
    const HELLO_TYPE = 'FMScanMonitor/hello';
    const ADMIN_PAUSE_REASON = 'Administrator tuner control';

    migrateStorageKey(localStorage, SETTINGS_KEY, LEGACY_SETTINGS_KEY);
    migrateStorageKey(localStorage, HIDDEN_KEY, LEGACY_HIDDEN_KEY);
    migrateStorageKey(localStorage, DISTANCE_FILTER_KEY, LEGACY_DISTANCE_FILTER_KEY);
    migrateStorageKey(sessionStorage, PUBLIC_CONTROL_SESSION_KEY, LEGACY_PUBLIC_CONTROL_SESSION_KEY);
    const DEFAULTS = {
        startFrequency: 87.5,
        endFrequency: 108.0,
        step: 0.1,
        signalThreshold: 20,
        pauseSeconds: 15,
        tuningDelay: 450,
        rdsTimeout: 15000,
        publicControlTimeoutMinutes: 10,
        defaultResultFilter: 'rds',
        resultSort: 'recent',
        localDistanceKm: 10,
        dxDistanceKm: 100,
        showHiddenWithDifferentPi: true
    };

    const state = {
        settings: loadJson(SETTINGS_KEY, DEFAULTS),
        hidden: loadJson(HIDDEN_KEY, []),
        results: new Map(),
        bandSurvey: new Map(),
        scanning: false,
        paused: false,
        pauseReason: null,
        continuous: false,
        cycles: 0,
        frequency: null,
        resumeAvailable: false,
        resumeFrequency: null,
        resumeContinuous: false,
        resumePending: false,
        status: 'Connecting…',
        startedAt: null,
        backendReady: false,
        publicControlUsers: 0,
        hasPublicControl: false,
        canUsePublicTuner: false,
        publicControlDeadline: null,
        publicControlUnlimited: false,
        highpointScannerActive: false,
        minimumDistanceKm: Math.max(0, Number(localStorage.getItem(DISTANCE_FILTER_KEY)) || 0)
    };

    let backendSocket = null;
    let reconnectTimer = null;
    let tunerControlsObserver = null;
    let pdfLibraryPromise = null;
    let publicControlRestoreAttempted = false;
    let hiddenRulesMigrationAttempted = false;
    let publicControlCountdownTimer = null;
    const tunerControlStates = new WeakMap();
    const expandedResultKeys = new Set();
    const TUNER_CONTROL_SELECTOR = '#freq-down, #search-down, #search-up, #freq-up, #preset1, #preset2, #preset3, #preset4';
    const TUNER_SHORTCUT_KEYS = new Set(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'F1', 'F2', 'F3', 'F4']);
    const COUNTRY_CODE_ALIASES = Object.freeze({
        A: 'AT', AUT: 'AT',
        BE: 'BEL', BEL: 'BEL', BELGIUM: 'BEL',
        CHE: 'CH', SUI: 'CH', SWITZERLAND: 'CH',
        D: 'DE', DEU: 'DE', GER: 'DE', GERMANY: 'DE',
        DNK: 'DK',
        E: 'ES', ESP: 'ES', SPAIN: 'ES',
        F: 'FR', FRA: 'FR', FRANCE: 'FR',
        G: 'UK', GB: 'UK', GBR: 'UK', 'UNITED KINGDOM': 'UK',
        HOL: 'NL', NLD: 'NL', NETHERLANDS: 'NL', HOLLAND: 'NL',
        I: 'IT', ITA: 'IT', ITALY: 'IT',
        IRL: 'IE', LUX: 'LUX', NOR: 'NO', POL: 'PL', POR: 'PT', PRT: 'PT', S: 'SE', SWE: 'SE'
    });
    const COUNTRY_NAMES = Object.freeze({
        AD: 'Andorra', AND: 'Andorra',
        AT: 'Austria',
        BE: 'Belgium', BEL: 'Belgium',
        BG: 'Bulgaria',
        CA: 'Canada', CAN: 'Canada',
        CH: 'Switzerland',
        CZ: 'Czechia', CZE: 'Czechia',
        DE: 'Germany',
        DK: 'Denmark',
        ES: 'Spain',
        FI: 'Finland', FIN: 'Finland',
        FR: 'France',
        GR: 'Greece', GRC: 'Greece',
        HR: 'Croatia', HRV: 'Croatia',
        HU: 'Hungary', HNG: 'Hungary',
        IE: 'Ireland',
        IT: 'Italy',
        LI: 'Liechtenstein', LIE: 'Liechtenstein',
        LU: 'Luxembourg', LUX: 'Luxembourg',
        MC: 'Monaco', MCO: 'Monaco',
        NL: 'Netherlands',
        NO: 'Norway',
        PL: 'Poland',
        PT: 'Portugal',
        RO: 'Romania', ROU: 'Romania',
        SE: 'Sweden',
        SI: 'Slovenia', SVN: 'Slovenia',
        SK: 'Slovakia', SVK: 'Slovakia',
        UK: 'United Kingdom',
        US: 'United States', USA: 'United States'
    });

    function migrateStorageKey(storage, key, legacyKey) {
        try {
            if (storage.getItem(key) != null) return;
            const legacyValue = storage.getItem(legacyKey);
            if (legacyValue != null) storage.setItem(key, legacyValue);
        } catch (_) {}
    }

    function loadJson(key, fallback) {
        try {
            return Object.assign(Array.isArray(fallback) ? [] : {}, fallback, JSON.parse(localStorage.getItem(key) || 'null') || fallback);
        } catch (_) {
            return Array.isArray(fallback) ? [...fallback] : { ...fallback };
        }
    }

    function saveJson(key, value) {
        localStorage.setItem(key, JSON.stringify(value));
    }

    function selectedSignalUnit() {
        const unit = String(localStorage.getItem('signalUnit') || 'dbf').toLowerCase();
        return ['dbf', 'dbuv', 'dbm'].includes(unit) ? unit : 'dbf';
    }

    function signalUnitLabel(unit = selectedSignalUnit()) {
        if (unit === 'dbuv') return 'dBµV';
        if (unit === 'dbm') return 'dBm';
        return 'dBf';
    }

    function convertedSignalValue(value, unit = selectedSignalUnit()) {
        const signal = Number(value);
        if (!Number.isFinite(signal)) return null;
        if (unit === 'dbuv') return signal - 11.25;
        if (unit === 'dbm') return signal - 120;
        return signal;
    }

    function formattedSignalValue(value, unit = selectedSignalUnit(), decimals = 1) {
        const converted = convertedSignalValue(value, unit);
        return Number.isFinite(converted) ? converted.toFixed(decimals) : '—';
    }

    function isAdmin() {
        return Boolean(document.getElementById('dashboard-lock-admin'));
    }

    function canTuneResultStation(admin = isAdmin()) {
        if (admin) return true;
        if (!state.backendReady || !state.canUsePublicTuner) return false;
        if (!state.scanning) return true;
        if (!state.paused) return false;
        return state.hasPublicControl || state.publicControlUsers === 0;
    }

    function normalizedResultFilter(value) {
        return ['visible', 'all', 'rds', 'no-rds', 'local', 'dist', 'dx'].includes(value) ? value : DEFAULTS.defaultResultFilter;
    }

    function currentResultFilter(value) {
        return value === 'hidden' && isAdmin() ? 'hidden' : normalizedResultFilter(value);
    }

    function normalizedResultSort(value) {
        return ['recent', 'oldest', 'distance-desc', 'distance-asc', 'frequency-asc', 'frequency-desc', 'signal-desc', 'signal-asc'].includes(value)
            ? value
            : DEFAULTS.resultSort;
    }

    function normalizedLocalDistance(value) {
        const distance = Number(value);
        return Number.isFinite(distance)
            ? Math.min(3999, Math.max(1, distance))
            : DEFAULTS.localDistanceKm;
    }

    function normalizedDxDistance(value) {
        const distance = Number(value);
        return Number.isFinite(distance)
            ? Math.min(4000, Math.max(2, distance))
            : DEFAULTS.dxDistanceKm;
    }

    function normalizedPublicControlTimeout(value) {
        const minutes = Number(value);
        return Number.isFinite(minutes)
            ? Math.min(1440, Math.max(0, minutes))
            : DEFAULTS.publicControlTimeoutMinutes;
    }

    function distanceThresholds() {
        const localDistanceKm = normalizedLocalDistance(state.settings.localDistanceKm);
        const dxDistanceKm = Math.max(localDistanceKm + 1, normalizedDxDistance(state.settings.dxDistanceKm));
        return { localDistanceKm, dxDistanceKm };
    }

    function receptionCategory(distanceKm) {
        if (!Number.isFinite(distanceKm)) return '';
        const { localDistanceKm, dxDistanceKm } = distanceThresholds();
        if (distanceKm <= localDistanceKm) return 'LOC';
        if (distanceKm >= dxDistanceKm) return 'DX';
        return 'DIST';
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>'"]/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
        })[char]);
    }

    function transmitterCity(site) {
        const fullSite = String(site || '').trim();
        if (!fullSite) return '';
        return fullSite.split(/\s*\/\s*/, 1)[0].trim() || fullSite;
    }

    function transmitterSiteDetail(site) {
        const parts = String(site || '').split(/\s*\/\s*/).map(part => part.trim()).filter(Boolean);
        return parts.length > 1 ? parts.slice(1).join(' / ') : '';
    }

    function transmitterCountryCode(value) {
        const country = String(value ?? '').trim().toUpperCase();
        return country ? (COUNTRY_CODE_ALIASES[country] || country) : '';
    }

    function transmitterCountryName(value) {
        const country = transmitterCountryCode(value);
        if (!country) return '—';
        const parts = country.split(',').map(part => part.trim()).filter(Boolean);
        const code = parts[parts.length - 1];
        const name = COUNTRY_NAMES[code] || code;
        return parts.length > 1 ? `${name} (${parts.slice(0, -1).join(', ')})` : name;
    }

    function transmitterPowerText(value) {
        const powerKw = Number(value);
        if (!Number.isFinite(powerKw)) return '—';
        return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(powerKw)} kW`;
    }

    function transmitterPolarizationText(value) {
        const polarization = String(value || '').trim().toUpperCase();
        return ({
            H: 'Horizontal (H)',
            V: 'Vertical (V)',
            HV: 'Horizontal / vertical (HV)',
            VH: 'Horizontal / vertical (HV)',
            M: 'Mixed (M)',
            C: 'Circular (C)'
        })[polarization] || polarization || '—';
    }

    function transmitterAzimuthText(value) {
        const azimuth = Number(value);
        if (!Number.isFinite(azimuth)) return '—';
        const normalized = ((azimuth % 360) + 360) % 360;
        const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
        return `${Math.round(normalized)}° (${directions[Math.round(normalized / 45) % directions.length]})`;
    }

    function injectAssets() {
        if (document.getElementById(`${PLUGIN_ID}-styles`)) return;
        const link = document.createElement('link');
        link.id = `${PLUGIN_ID}-styles`;
        link.rel = 'stylesheet';
        link.href = 'js/plugins/FMScanMonitor/fm-scan-monitor.css?v=0.9.30';
        document.head.appendChild(link);
    }

    function mountBelowReceiver(root) {
        const receiverPanel = document.querySelector('.wrapper-outer.main-content');
        if (receiverPanel) receiverPanel.insertAdjacentElement('afterend', root);
        else document.body.appendChild(root);
    }

    function revealScanMonitor() {
        const publicList = document.getElementById(`${PLUGIN_ID}-public-list`);
        const scrollBehavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
        if (publicList) {
            publicList.open = true;
            window.requestAnimationFrame(() => publicList.scrollIntoView({ behavior: scrollBehavior, block: 'start' }));
            return;
        }

        const launcher = document.getElementById(`${PLUGIN_ID}-launcher`);
        if (!launcher) return;
        launcher.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
        launcher.click();
    }

    function ensureHeaderShortcut(attempt = 0) {
        if (document.getElementById(HEADER_SHORTCUT_ID)) return;
        if (typeof addIconToPluginPanel !== 'function' || !document.querySelector('.scrollable-container')) {
            if (attempt < 200) window.setTimeout(() => ensureHeaderShortcut(attempt + 1), 50);
            return;
        }
        addIconToPluginPanel(
            HEADER_SHORTCUT_ID,
            'Scan Monitor',
            'solid',
            'tower-broadcast',
            'Open FM Scan Monitor'
        );
        const shortcut = document.getElementById(HEADER_SHORTCUT_ID);
        if (!shortcut) return;
        shortcut.classList.add('fsm-header-shortcut');
        shortcut.setAttribute('aria-label', 'Open FM Scan Monitor');
        shortcut.addEventListener('click', revealScanMonitor);
    }

    function ensureTunerStatusControl() {
        const existing = document.getElementById(`${PLUGIN_ID}-tuner-status`);
        if (existing) return existing;
        const frequencyPanel = document.getElementById('freq-container');
        if (!frequencyPanel) return null;
        frequencyPanel.classList.add('fsm-frequency-host');
        const control = document.createElement('div');
        control.id = `${PLUGIN_ID}-tuner-status`;
        control.className = 'fsm-tuner-status is-idle';
        control.setAttribute('role', 'group');
        control.setAttribute('aria-label', 'FM Scan Monitor tuner control');
        control.innerHTML = `
            <span class="fsm-tuner-status-brand">FM SCAN</span>
            <span class="fsm-tuner-status-dot" aria-hidden="true"></span>
            <span class="fsm-tuner-status-text">Scan idle</span>
            <output class="fsm-public-countdown" aria-label="Public tuner time remaining">10:00</output>
            <button type="button" hidden><span>Pause &amp; tune</span></button>`;
        control.querySelector('button').addEventListener('click', handleTunerStatusAction);
        frequencyPanel.appendChild(control);
        document.querySelector(`#${PLUGIN_ID}-root .fsm-public-control-group`)?.classList.add('fsm-toolbar-control-hidden');
        return control;
    }

    function handleTunerStatusAction(event) {
        event.preventDefault();
        event.stopPropagation();
        const action = event.currentTarget.dataset.action || '';
        if (action === 'public-control') {
            togglePublicControl();
        } else if (action === 'pause-admin') {
            sendCommand('pause-admin');
        } else if (action === 'resume-admin') {
            sendCommand('resume-admin');
        }
    }

    function buildInterface() {
        const admin = isAdmin();
        const root = document.createElement('div');
        root.id = `${PLUGIN_ID}-root`;
        root.dataset.access = admin ? 'admin' : 'public';
        if (!admin) {
            root.innerHTML = `
                <details id="${PLUGIN_ID}-public-list" class="fsm-public-list">
                    <summary>
                        <span><i class="fa-solid fa-list-ul" aria-hidden="true"></i> Frequency scan list</span>
                        <span class="fsm-public-summary-meta"><strong id="${PLUGIN_ID}-count">0</strong><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></span>
                    </summary>
                    <div class="fsm-public-content">
                        <div class="fsm-public-status">
                            <span id="${PLUGIN_ID}-status">Connecting…</span>
                            <strong id="${PLUGIN_ID}-frequency">—</strong>
                            <span><strong id="${PLUGIN_ID}-cycles">0</strong> cycles</span>
                        </div>
                        <div class="fsm-toolbar">
                            <label class="fsm-filter-control">Results
                                <select id="${PLUGIN_ID}-filter">
                                    <option value="visible" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'visible' ? 'selected' : ''}>Visible stations</option>
                                    <option value="all" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'all' ? 'selected' : ''}>All stations</option>
                                    <option value="rds" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'rds' ? 'selected' : ''}>RDS only</option>
                                    <option value="no-rds" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'no-rds' ? 'selected' : ''}>Without RDS</option>
                                    <option value="local" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'local' ? 'selected' : ''}>Local stations</option>
                                    <option value="dist" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'dist' ? 'selected' : ''}>DIST stations</option>
                                    <option value="dx" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'dx' ? 'selected' : ''}>DX stations</option>
                                </select>
                            </label>
                            <label class="fsm-sort-control">Sort
                                <select id="${PLUGIN_ID}-sort">
                                    <option value="recent" ${normalizedResultSort(state.settings.resultSort) === 'recent' ? 'selected' : ''}>Latest received</option>
                                    <option value="oldest" ${normalizedResultSort(state.settings.resultSort) === 'oldest' ? 'selected' : ''}>Oldest received</option>
                                    <option value="distance-desc" ${normalizedResultSort(state.settings.resultSort) === 'distance-desc' ? 'selected' : ''}>Distance: farthest</option>
                                    <option value="distance-asc" ${normalizedResultSort(state.settings.resultSort) === 'distance-asc' ? 'selected' : ''}>Distance: nearest</option>
                                    <option value="frequency-asc" ${normalizedResultSort(state.settings.resultSort) === 'frequency-asc' ? 'selected' : ''}>Frequency: low to high</option>
                                    <option value="frequency-desc" ${normalizedResultSort(state.settings.resultSort) === 'frequency-desc' ? 'selected' : ''}>Frequency: high to low</option>
                                    <option value="signal-desc" ${normalizedResultSort(state.settings.resultSort) === 'signal-desc' ? 'selected' : ''}>Current signal: strongest</option>
                                    <option value="signal-asc" ${normalizedResultSort(state.settings.resultSort) === 'signal-asc' ? 'selected' : ''}>Current signal: weakest</option>
                                </select>
                            </label>
                            <label class="fsm-distance-control">Min. distance
                                <span class="fsm-distance-input"><input id="${PLUGIN_ID}-distance-filter" type="number" min="0" max="4000" step="10" inputmode="decimal" value="${state.minimumDistanceKm}" aria-label="Minimum distance in kilometres"><span>km</span></span>
                            </label>
                            <button id="${PLUGIN_ID}-pdf" type="button" aria-label="Open PDF report" title="Open PDF report"><i class="fa-solid fa-file-pdf"></i><span class="fsm-toolbar-label">PDF</span></button>
                            <button id="${PLUGIN_ID}-export" type="button" aria-label="Export CSV" title="Export CSV"><i class="fa-solid fa-download"></i><span class="fsm-toolbar-label">CSV</span></button>
                            <div class="fsm-public-control-group">
                                <button id="${PLUGIN_ID}-public-control" class="fsm-public-control" type="button" aria-label="Pause scan and use tuner" title="Pause scan and use tuner" disabled><i class="fa-solid fa-pause"></i><span class="fsm-toolbar-label">Pause scan</span></button>
                                <output class="fsm-public-countdown" aria-label="Public tuner time remaining">10:00</output>
                            </div>
                        </div>
                        <div id="${PLUGIN_ID}-results" class="fsm-results"><p class="fsm-empty">Waiting for the persistent scanner…</p></div>
                    </div>
                </details>`;
            mountBelowReceiver(root);
            return;
        }
        root.innerHTML = `
            <button id="${PLUGIN_ID}-launcher" class="fsm-launcher" type="button" aria-label="Open FM Scan Monitor" title="FM Scan Monitor by Aurel v0.9.30">
                <i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i><span>Scan</span>
            </button>
            <section id="${PLUGIN_ID}-panel" class="fsm-panel" aria-hidden="true" aria-label="FM Scan Monitor">
                <header class="fsm-header">
                    <div><strong>FM Scan Monitor</strong><small>by Aurel · v0.9.30 · ${admin ? 'Persistent administrator scanner' : 'Live scan results and tuner control'}</small></div>
                    <div class="fsm-header-actions">
                        <button id="${PLUGIN_ID}-settings-open" type="button" aria-label="Settings" ${admin ? '' : 'hidden'}><i class="fa-solid fa-gear"></i></button>
                        <button id="${PLUGIN_ID}-close" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </header>
                <div class="fsm-body">
                    <div class="fsm-status-grid">
                        <div><span>Status</span><strong id="${PLUGIN_ID}-status">Connecting…</strong></div>
                        <div><span>Frequency</span><strong id="${PLUGIN_ID}-frequency">—</strong></div>
                        <div><span>Stations</span><strong id="${PLUGIN_ID}-count">0</strong></div>
                        <div><span>Cycles</span><strong id="${PLUGIN_ID}-cycles">0</strong></div>
                    </div>
                    <div class="fsm-controls" ${admin ? '' : 'hidden'}>
                        <button id="${PLUGIN_ID}-single" class="fsm-primary" type="button" disabled><i class="fa-solid fa-play"></i> Single scan</button>
                        <button id="${PLUGIN_ID}-continuous" class="fsm-primary" type="button" disabled><i class="fa-solid fa-repeat"></i> Continuous</button>
                        <div class="fsm-stop-control">
                            <button id="${PLUGIN_ID}-stop" class="fsm-danger" type="button" disabled><i class="fa-solid fa-stop"></i> Stop</button>
                            <button id="${PLUGIN_ID}-resume-scan" class="fsm-primary" type="button" hidden disabled><i class="fa-solid fa-rotate-right"></i> Resume scan</button>
                            <output class="fsm-public-countdown" aria-label="Public tuner time remaining">10:00</output>
                        </div>
                    </div>
                    <div class="fsm-toolbar">
                        <label class="fsm-filter-control">Results
                            <select id="${PLUGIN_ID}-filter">
                                <option value="visible" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'visible' ? 'selected' : ''}>Visible stations</option>
                                <option value="all" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'all' ? 'selected' : ''}>All stations</option>
                                <option value="rds" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'rds' ? 'selected' : ''}>RDS only</option>
                                <option value="no-rds" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'no-rds' ? 'selected' : ''}>Without RDS</option>
                                <option value="local" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'local' ? 'selected' : ''}>Local stations</option>
                                <option value="dist" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'dist' ? 'selected' : ''}>DIST stations</option>
                                <option value="dx" ${normalizedResultFilter(state.settings.defaultResultFilter) === 'dx' ? 'selected' : ''}>DX stations</option>
                                <option value="hidden">Hidden stations</option>
                            </select>
                        </label>
                        <label class="fsm-sort-control">Sort
                            <select id="${PLUGIN_ID}-sort">
                                <option value="recent" ${normalizedResultSort(state.settings.resultSort) === 'recent' ? 'selected' : ''}>Latest received</option>
                                <option value="oldest" ${normalizedResultSort(state.settings.resultSort) === 'oldest' ? 'selected' : ''}>Oldest received</option>
                                <option value="distance-desc" ${normalizedResultSort(state.settings.resultSort) === 'distance-desc' ? 'selected' : ''}>Distance: farthest</option>
                                <option value="distance-asc" ${normalizedResultSort(state.settings.resultSort) === 'distance-asc' ? 'selected' : ''}>Distance: nearest</option>
                                <option value="frequency-asc" ${normalizedResultSort(state.settings.resultSort) === 'frequency-asc' ? 'selected' : ''}>Frequency: low to high</option>
                                <option value="frequency-desc" ${normalizedResultSort(state.settings.resultSort) === 'frequency-desc' ? 'selected' : ''}>Frequency: high to low</option>
                                <option value="signal-desc" ${normalizedResultSort(state.settings.resultSort) === 'signal-desc' ? 'selected' : ''}>Current signal: strongest</option>
                                <option value="signal-asc" ${normalizedResultSort(state.settings.resultSort) === 'signal-asc' ? 'selected' : ''}>Current signal: weakest</option>
                            </select>
                        </label>
                        <label class="fsm-distance-control">Min. distance
                            <span class="fsm-distance-input"><input id="${PLUGIN_ID}-distance-filter" type="number" min="0" max="4000" step="10" inputmode="decimal" value="${state.minimumDistanceKm}" aria-label="Minimum distance in kilometres"><span>km</span></span>
                        </label>
                        <div class="fsm-toolbar-actions">
                            <button id="${PLUGIN_ID}-pdf" type="button" aria-label="Open PDF report" title="Open PDF report"><i class="fa-solid fa-file-pdf"></i><span class="fsm-toolbar-label">PDF</span></button>
                            <button id="${PLUGIN_ID}-export" type="button" aria-label="Export CSV" title="Export CSV"><i class="fa-solid fa-download"></i><span class="fsm-toolbar-label">CSV</span></button>
                            <button id="${PLUGIN_ID}-clear" type="button" aria-label="Clear results" title="Clear results" ${admin ? '' : 'hidden'}><i class="fa-solid fa-trash"></i><span class="fsm-toolbar-label">Clear</span></button>
                        </div>
                    </div>
                    <div id="${PLUGIN_ID}-results" class="fsm-results"><p class="fsm-empty">Waiting for the persistent scanner…</p></div>
                </div>
            </section>
            <div id="${PLUGIN_ID}-backdrop" class="fsm-backdrop" hidden></div>
            <dialog id="${PLUGIN_ID}-settings" class="fsm-dialog">
                <form method="dialog" id="${PLUGIN_ID}-settings-form">
                    <header><strong>Scan settings</strong><button value="cancel" formnovalidate aria-label="Close"><i class="fa-solid fa-xmark"></i></button></header>
                    <div class="fsm-form-grid">
                        <label>Signal threshold (dBf)<input name="signalThreshold" type="number" min="-50" max="150" step="0.1" required></label>
                        <label>Stop on detected station (seconds)<input name="pauseSeconds" type="number" min="1" max="60" step="0.5" inputmode="decimal" required></label>
                        <label>LOC through (km)<input name="localDistanceKm" type="number" min="1" max="3999" step="1" inputmode="decimal" required></label>
                        <label>DX from (km)<input name="dxDistanceKm" type="number" min="2" max="4000" step="1" inputmode="decimal" required></label>
                        <label>Public tuner limit (minutes, 0 = unlimited)<input name="publicControlTimeoutMinutes" type="number" min="0" max="1440" step="1" inputmode="numeric" required></label>
                        <label>Default results<select name="defaultResultFilter">
                            <option value="visible">Visible stations</option>
                            <option value="all">All stations</option>
                            <option value="rds">RDS only</option>
                            <option value="no-rds">Without RDS</option>
                            <option value="local">Local stations</option>
                            <option value="dist">DIST stations</option>
                            <option value="dx">DX stations</option>
                        </select></label>
                    </div>
                    <label class="fsm-check"><input name="showHiddenWithDifferentPi" type="checkbox"> Show a hidden frequency when a different PI code is detected</label>
                    <div class="fsm-settings-hidden">
                        <div class="fsm-settings-hidden-head">
                            <div><strong>Hidden frequencies</strong><small>Restore one hidden station or make every station visible again.</small></div>
                            <button id="${PLUGIN_ID}-hidden-reset" type="button"><i class="fa-solid fa-eye"></i><span>Restore all (0)</span></button>
                        </div>
                        <div id="${PLUGIN_ID}-hidden-list" class="fsm-hidden-list" role="list" aria-live="polite"></div>
                    </div>
                    <footer><button value="cancel" formnovalidate>Cancel</button><button id="${PLUGIN_ID}-settings-save" class="fsm-primary" value="default">Save</button></footer>
                </form>
            </dialog>`;
        mountBelowReceiver(root);
    }

    function bindInterface() {
        document.getElementById(`${PLUGIN_ID}-filter`).addEventListener('change', event => {
            const filter = currentResultFilter(event.currentTarget.value);
            if (filter !== 'hidden') {
                state.settings.defaultResultFilter = filter;
                saveJson(SETTINGS_KEY, state.settings);
            }
            renderResults();
        });
        document.getElementById(`${PLUGIN_ID}-sort`).addEventListener('change', event => {
            state.settings.resultSort = normalizedResultSort(event.currentTarget.value);
            saveJson(SETTINGS_KEY, state.settings);
            renderResults();
        });
        document.getElementById(`${PLUGIN_ID}-distance-filter`).addEventListener('input', event => {
            const value = Number(event.currentTarget.value);
            state.minimumDistanceKm = Number.isFinite(value) && value > 0 ? Math.min(value, 4000) : 0;
            localStorage.setItem(DISTANCE_FILTER_KEY, String(state.minimumDistanceKm));
            renderResults();
        });
        document.getElementById(`${PLUGIN_ID}-pdf`).addEventListener('click', exportPdfReport);
        document.getElementById(`${PLUGIN_ID}-export`).addEventListener('click', exportCsv);
        document.getElementById(`${PLUGIN_ID}-results`).addEventListener('click', handleResultAction);
        document.getElementById(`${PLUGIN_ID}-results`).addEventListener('keydown', handleResultKeydown);
        document.getElementById(`${PLUGIN_ID}-public-control`)?.addEventListener('click', togglePublicControl);
        if (!isAdmin()) return;

        const panel = document.getElementById(`${PLUGIN_ID}-panel`);
        const backdrop = document.getElementById(`${PLUGIN_ID}-backdrop`);
        const togglePanel = open => {
            panel.classList.toggle('is-open', open);
            panel.setAttribute('aria-hidden', String(!open));
            backdrop.hidden = !open;
        };
        document.getElementById(`${PLUGIN_ID}-launcher`).addEventListener('click', () => togglePanel(true));
        document.getElementById(`${PLUGIN_ID}-close`).addEventListener('click', () => togglePanel(false));
        backdrop.addEventListener('click', () => togglePanel(false));
        document.getElementById(`${PLUGIN_ID}-single`).addEventListener('click', () => startScan(false));
        document.getElementById(`${PLUGIN_ID}-continuous`).addEventListener('click', () => startScan(true));
        document.getElementById(`${PLUGIN_ID}-stop`).addEventListener('click', stopScan);
        document.getElementById(`${PLUGIN_ID}-resume-scan`).addEventListener('click', resumeStoppedScan);
        document.getElementById(`${PLUGIN_ID}-clear`).addEventListener('click', () => {
            if (state.results.size && window.confirm('Clear all scan results?')) sendCommand('clear');
        });
        document.getElementById(`${PLUGIN_ID}-settings-open`).addEventListener('click', openSettings);
        document.getElementById(`${PLUGIN_ID}-hidden-reset`).addEventListener('click', resetHiddenStations);
        document.getElementById(`${PLUGIN_ID}-hidden-list`).addEventListener('click', restoreHiddenRule);
        document.getElementById(`${PLUGIN_ID}-settings-save`).addEventListener('click', saveSettings);
    }

    // FM-DX Webserver relays every browser message on /data_plugins to all
    // browsers, so only messages carrying the secret token from this
    // connection's first hello come from the FM Scan Monitor server.
    function createChannelGuard() {
        let channelToken = null;
        return {
            accept(message) {
                if (!message || typeof message !== 'object') return false;
                if (message.type === HELLO_TYPE) {
                    if (channelToken === null && typeof message.token === 'string' && /^[0-9a-f]{32}$/.test(message.token)) {
                        channelToken = message.token;
                    }
                    return false;
                }
                return channelToken !== null && message.token === channelToken;
            }
        };
    }

    function connectBackend() {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        publicControlRestoreAttempted = false;
        hiddenRulesMigrationAttempted = false;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${window.location.host}/data_plugins`);
        backendSocket = socket;
        state.backendReady = false;
        updateStatus();
        let stateTimeout = null;
        const channelGuard = createChannelGuard();

        socket.addEventListener('open', () => {
            socket.send(JSON.stringify({ type: COMMAND_TYPE, value: { action: 'get-state' } }));
            stateTimeout = setTimeout(() => socket.close(), 4000);
        });
        socket.addEventListener('message', event => {
            let message;
            try { message = JSON.parse(event.data); }
            catch (_) { return; }
            if (!channelGuard.accept(message)) return;
            if (message.type === STATE_TYPE) {
                if (stateTimeout) clearTimeout(stateTimeout);
                state.backendReady = true;
                applyBackendState(message.value);
            } else if (message.type === PUBLIC_CONTROL_EXPIRED_TYPE) {
                setPublicControlRequested(false);
                publicControlRestoreAttempted = true;
                notify(String(message.value || 'Public tuner control time limit reached. The scan has resumed.'));
            } else if (message.type === ERROR_TYPE) {
                state.resumePending = false;
                updateStatus();
                notify(String(message.value || 'Persistent scanner command failed.'));
            }
        });
        socket.addEventListener('close', () => {
            if (backendSocket !== socket) return;
            if (stateTimeout) clearTimeout(stateTimeout);
            state.backendReady = false;
            updateStatus();
            reconnectTimer = setTimeout(connectBackend, 1000);
        });
        socket.addEventListener('error', () => socket.close());
    }

    function applyBackendState(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return;
        state.scanning = Boolean(snapshot.scanning);
        state.paused = Boolean(snapshot.paused);
        state.pauseReason = snapshot.pauseReason ? String(snapshot.pauseReason) : null;
        state.continuous = Boolean(snapshot.continuous);
        state.cycles = Number(snapshot.cycles) || 0;
        const snapshotFrequency = Number(snapshot.frequency);
        state.frequency = snapshot.frequency != null && Number.isFinite(snapshotFrequency) ? snapshotFrequency : null;
        const resumeFrequency = Number(snapshot.resumeFrequency);
        state.resumeAvailable = Boolean(snapshot.resumeAvailable);
        state.resumeFrequency = snapshot.resumeFrequency != null && Number.isFinite(resumeFrequency) ? resumeFrequency : null;
        state.resumeContinuous = Boolean(snapshot.resumeContinuous);
        state.resumePending = false;
        state.status = String(snapshot.status || 'Idle');
        state.startedAt = snapshot.startedAt || null;
        state.publicControlUsers = Math.max(0, Number(snapshot.publicControlUsers) || 0);
        state.hasPublicControl = Boolean(snapshot.hasPublicControl);
        state.canUsePublicTuner = Boolean(snapshot.canUsePublicTuner);
        const publicControlRemainingMs = Number(snapshot.publicControlRemainingMs);
        state.publicControlDeadline = Number.isFinite(publicControlRemainingMs)
            ? Date.now() + Math.max(0, publicControlRemainingMs)
            : null;
        state.publicControlUnlimited = Boolean(snapshot.publicControlUnlimited);
        state.highpointScannerActive = Boolean(snapshot.highpointScannerActive);
        if (!state.scanning) {
            setPublicControlRequested(false);
            publicControlRestoreAttempted = false;
        }
        if (snapshot.settings && typeof snapshot.settings === 'object') {
            const rdsTimeout = Number(snapshot.settings.rdsTimeout);
            state.settings = {
                ...state.settings,
                ...snapshot.settings,
                ...(Number.isFinite(rdsTimeout) ? { pauseSeconds: Math.min(60, Math.max(1, rdsTimeout / 1000)) } : {})
            };
            saveJson(SETTINGS_KEY, state.settings);
        }
        if (isAdmin() && snapshot.hiddenRulesInitialized === false) {
            if (!hiddenRulesMigrationAttempted) {
                hiddenRulesMigrationAttempted = true;
                sendCommand('initialize-hidden-rules', { rules: state.hidden });
            }
        } else if (isAdmin() && Array.isArray(snapshot.hiddenRules)) {
            state.hidden = snapshot.hiddenRules;
            saveJson(HIDDEN_KEY, state.hidden);
        }
        const publicDxDistanceKm = Number(snapshot.dxDistanceKm);
        const publicLocalDistanceKm = Number(snapshot.localDistanceKm);
        if (Number.isFinite(publicLocalDistanceKm)) {
            state.settings.localDistanceKm = normalizedLocalDistance(publicLocalDistanceKm);
            saveJson(SETTINGS_KEY, state.settings);
        }
        if (Number.isFinite(publicDxDistanceKm)) {
            state.settings.dxDistanceKm = normalizedDxDistance(publicDxDistanceKm);
            saveJson(SETTINGS_KEY, state.settings);
        }
        const rows = Array.isArray(snapshot.results) ? snapshot.results : [];
        state.results = new Map(rows.filter(item => item && item.key).map(item => {
            const normalizedItem = {
                ...item,
                transmitterCountry: transmitterCountryCode(item.transmitterCountry)
            };
            return [normalizedItem.key, normalizedItem];
        }));
        const bandSurvey = Array.isArray(snapshot.bandSurvey) ? snapshot.bandSurvey : [];
        state.bandSurvey = new Map(bandSurvey
            .filter(item => item && Number.isFinite(Number(item.frequency)))
            .map(item => {
                const frequency = Number(Number(item.frequency).toFixed(3));
                return [frequency.toFixed(3), {
                    ...item,
                    frequency,
                    currentSignal: Number(item.currentSignal),
                    averageSignal: Number(item.averageSignal),
                    minimumSignal: Number(item.minimumSignal),
                    maximumSignal: Number(item.maximumSignal),
                    samples: Math.max(0, Number(item.samples) || 0),
                    aboveThresholdSamples: Math.max(0, Number(item.aboveThresholdSamples) || 0)
                }];
            }));
        expandedResultKeys.forEach(key => {
            if (!state.results.has(key)) expandedResultKeys.delete(key);
        });
        renderResults();
        updateHiddenSettings();
        updateStatus();
        restorePublicControlIfNeeded();
    }

    function sendCommand(action, value = {}) {
        if (!state.backendReady || !backendSocket || backendSocket.readyState !== WebSocket.OPEN) {
            notify('The persistent scanner is reconnecting. Please try again.');
            return false;
        }
        backendSocket.send(JSON.stringify({ type: COMMAND_TYPE, value: { action, ...value } }));
        return true;
    }

    function stopCompetingScanner() {
        if (!backendSocket || backendSocket.readyState !== WebSocket.OPEN) return false;
        backendSocket.send(JSON.stringify({
            type: 'Scanner',
            value: {
                status: 'command',
                Scan: 'off',
                Search: '',
                Sensitivity: '',
                ScannerMode: '',
                ScanHoldTime: ''
            },
            source: 'FM Scan Monitor',
            target: '127.0.0.1'
        }));
        return true;
    }

    function startScan(continuous) {
        if (state.scanning || !isAdmin()) return;
        stopCompetingScanner();
        sendCommand('start', { continuous, settings: engineSettings() });
    }

    function resumeStoppedScan() {
        if (state.scanning || !state.resumeAvailable || state.resumePending || !isAdmin()) return;
        stopCompetingScanner();
        if (!sendCommand('resume-scan', { settings: engineSettings() })) return;
        state.resumePending = true;
        updateStatus('Resuming scan…');
    }

    function stopScan() {
        if (state.scanning) sendCommand('stop');
    }

    function publicControlRequested() {
        try { return sessionStorage.getItem(PUBLIC_CONTROL_SESSION_KEY) === '1'; }
        catch (_) { return false; }
    }

    function setPublicControlRequested(requested) {
        try {
            if (requested) sessionStorage.setItem(PUBLIC_CONTROL_SESSION_KEY, '1');
            else sessionStorage.removeItem(PUBLIC_CONTROL_SESSION_KEY);
        } catch (_) {}
    }

    function pausedByAdministrator() {
        return state.scanning && state.paused && state.pauseReason === ADMIN_PAUSE_REASON;
    }

    function restorePublicControlIfNeeded() {
        if (isAdmin() || publicControlRestoreAttempted || !publicControlRequested()) return;
        if (!state.backendReady || !state.scanning || !state.canUsePublicTuner) return;
        if (pausedByAdministrator()) return;
        if (state.hasPublicControl) {
            publicControlRestoreAttempted = true;
            return;
        }
        publicControlRestoreAttempted = sendCommand('acquire-public-control');
    }

    function togglePublicControl() {
        if (!state.backendReady || !state.scanning || !state.canUsePublicTuner) return;
        const acquire = !state.hasPublicControl;
        if (acquire && pausedByAdministrator()) {
            notify('The administrator has paused the scan; public tuner control is unavailable.');
            return;
        }
        if (sendCommand(acquire ? 'acquire-public-control' : 'release-public-control')) {
            setPublicControlRequested(acquire);
            publicControlRestoreAttempted = acquire;
        }
    }

    function updatePublicControlButton() {
        const button = document.getElementById(`${PLUGIN_ID}-public-control`);
        if (!button) return;
        const icon = button.querySelector('i');
        const label = button.querySelector('.fsm-toolbar-label');
        let text = 'Pause scan';
        let title = 'Pause scan and use tuner';
        let iconClass = 'fa-pause';
        const pausedStatus = state.backendReady && !state.scanning;
        if (pausedStatus) {
            text = 'Scan paused';
            title = 'The scan is currently paused';
            iconClass = '';
        } else if (state.hasPublicControl) {
            text = 'Release tuner';
            title = 'Release tuner and resume the scan automatically';
            iconClass = 'fa-play';
        } else if (pausedByAdministrator()) {
            text = 'Admin pause';
            title = 'The administrator has paused the scan';
            iconClass = 'fa-lock';
        } else if (state.paused && state.publicControlUsers > 0) {
            text = 'Take control';
            title = 'Keep the scan paused while you use the tuner';
            iconClass = 'fa-hand';
        } else if (state.paused) {
            text = 'Keep paused';
            title = 'Take control before the scan resumes';
            iconClass = 'fa-hand';
        }
        button.disabled = !state.backendReady || !state.scanning || !state.canUsePublicTuner
            || (!state.hasPublicControl && pausedByAdministrator());
        button.classList.toggle('is-active', state.hasPublicControl);
        button.classList.toggle('is-paused-status', pausedStatus);
        button.setAttribute('aria-label', title);
        button.title = pausedStatus || state.canUsePublicTuner ? title : 'The public tuner is locked';
        if (label) label.textContent = text;
        if (icon) {
            icon.hidden = pausedStatus;
            icon.className = iconClass ? `fa-solid ${iconClass}` : '';
        }
    }

    function updatePublicControlCountdown() {
        const outputs = document.querySelectorAll(`#${PLUGIN_ID}-root .fsm-public-countdown, #${PLUGIN_ID}-tuner-status .fsm-public-countdown`);
        if (!outputs.length) return;
        const active = state.scanning && state.paused && state.publicControlUsers > 0;
        let text = '10:00';
        let title = 'Public tuner time remaining';
        if (active && state.publicControlUnlimited) {
            text = '∞';
            title = 'Public tuner control has no time limit';
        } else if (active && Number.isFinite(state.publicControlDeadline)) {
            const remainingSeconds = Math.max(0, Math.ceil((state.publicControlDeadline - Date.now()) / 1000));
            const minutes = Math.floor(remainingSeconds / 60);
            const seconds = remainingSeconds % 60;
            text = `${minutes}:${String(seconds).padStart(2, '0')}`;
            title = `${text} remaining before the scan resumes`;
        }
        outputs.forEach(output => {
            output.textContent = text;
            output.title = title;
            output.setAttribute('aria-label', title);
            output.classList.toggle('is-visible', active);
            output.closest('.fsm-stop-control')?.classList.toggle('has-countdown', active);
        });
    }

    function updateTunerStatusControl() {
        const control = ensureTunerStatusControl();
        if (!control) return;
        const statusText = control.querySelector('.fsm-tuner-status-text');
        const button = control.querySelector('button');
        const buttonText = button.querySelector('span');
        let mode = 'idle';
        let text = 'Scan idle';
        let action = '';
        let actionText = '';
        let title = '';

        if (!state.backendReady) {
            mode = 'connecting';
            text = 'Scanner reconnecting';
        } else if (state.highpointScannerActive || state.pauseReason === 'Highpoint Scanner active') {
            mode = 'highpoint';
            text = 'Highpoint Scanner active';
        } else if (state.scanning && !state.paused) {
            mode = 'running';
            text = 'Scan running';
            if (isAdmin()) {
                action = 'pause-admin';
                actionText = 'Pause & tune';
                title = 'Pause FM Scan Monitor and use the tuner';
            } else if (state.canUsePublicTuner) {
                action = 'public-control';
                actionText = 'Pause & tune';
                title = 'Pause the scan and use the tuner';
            }
        } else if (state.scanning && state.paused) {
            mode = 'paused';
            text = state.publicControlUsers > 0 ? 'Tuner in use' : 'Scan paused';
            if (isAdmin()) {
                action = 'resume-admin';
                actionText = 'Resume scan';
                title = 'Release the tuner and resume FM Scan Monitor';
            } else if (state.hasPublicControl) {
                action = 'public-control';
                actionText = 'Release tuner';
                title = 'Release the tuner and resume the scan automatically';
            } else if (state.canUsePublicTuner) {
                action = 'public-control';
                actionText = state.publicControlUsers > 0 ? 'Take control' : 'Keep paused';
                title = 'Take control of the tuner';
            }
        } else if (/^Error:/i.test(state.status)) {
            mode = 'error';
            text = 'Scan error';
        }

        control.className = `fsm-tuner-status is-${mode}`;
        statusText.textContent = text;
        control.title = state.pauseReason || state.status || text;
        button.hidden = !action;
        button.dataset.action = action;
        button.title = title;
        button.setAttribute('aria-label', title || actionText || text);
        buttonText.textContent = actionText;
    }

    function ensureAudioPlayback() {
        try {
            const streamIsActive = typeof Stream !== 'undefined' && Boolean(Stream);
            if (streamIsActive) return true;
            if (typeof OnPlayButtonClick === 'function') {
                OnPlayButtonClick();
                return typeof Stream !== 'undefined' && Boolean(Stream);
            }
            const playButton = [...document.querySelectorAll('.playbutton')].find(button => !button.disabled);
            if (playButton) {
                playButton.click();
                return true;
            }
        } catch (error) {
            console.error('FM Scan Monitor audio start:', error);
        }
        return false;
    }

    function hiddenRuleEquals(left, right) {
        return left?.type === right?.type
            && left?.frequency === right?.frequency
            && left?.pi === right?.pi;
    }

    function resultMatchesHiddenRule(result, rule) {
        if (!result || !rule) return false;
        if (rule.type === 'frequency') {
            if (rule.frequency !== result.frequency) return false;
            return !(state.settings.showHiddenWithDifferentPi && rule.pi && result.pi && rule.pi !== result.pi);
        }
        if (rule.type === 'pi') return Boolean(result.pi && rule.pi === result.pi);
        return rule.frequency === result.frequency && rule.pi === result.pi;
    }

    function hiddenByRule(result) {
        return isAdmin() && state.hidden.some(rule => resultMatchesHiddenRule(result, rule));
    }

    function hasProgramService(result) {
        const ps = String(result?.ps ?? '').trim();
        return Boolean(ps && !/^[?\-_ ]+$/.test(ps));
    }

    function hasConfirmedRds(result) {
        return Boolean(
            result?.rds
            && result?.psConfirmed === true
            && /^[0-9A-F]{4}$/i.test(String(result?.pi || '').trim())
            && hasProgramService(result)
        );
    }

    function isAdjacentNoPsSpillover(result) {
        if (hasConfirmedRds(result) || !Number.isFinite(result?.frequency)) return false;
        const resultSignal = Number.isFinite(result.bestSignal) ? result.bestSignal : result.signal;
        if (!Number.isFinite(resultSignal)) return false;
        return [...state.results.values()].some(neighbor => {
            if (neighbor === result || !hasConfirmedRds(neighbor) || !Number.isFinite(neighbor.frequency)) return false;
            if (Math.abs(Math.abs(neighbor.frequency - result.frequency) - 0.1) > 0.006) return false;
            const neighborSignal = Number.isFinite(neighbor.bestSignal) ? neighbor.bestSignal : neighbor.signal;
            return Number.isFinite(neighborSignal) && neighborSignal - resultSignal >= ADJACENT_SPILLOVER_GAP_DB;
        });
    }

    function formatSeenDate(value) {
        const date = new Date(value);
        if (!value || Number.isNaN(date.getTime())) return '—';
        return new Intl.DateTimeFormat(undefined, {
            year: '2-digit',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        }).format(date);
    }

    function compareNumberWithUnknownLast(a, b, direction) {
        const aKnown = Number.isFinite(a);
        const bKnown = Number.isFinite(b);
        if (aKnown !== bKnown) return aKnown ? -1 : 1;
        if (!aKnown) return 0;
        return (a - b) * direction;
    }

    function compareResults(a, b, sort) {
        let compared = 0;
        if (sort === 'oldest') compared = String(a.lastSeen || '').localeCompare(String(b.lastSeen || ''));
        else if (sort === 'distance-desc') compared = compareNumberWithUnknownLast(a.distanceKm, b.distanceKm, -1);
        else if (sort === 'distance-asc') compared = compareNumberWithUnknownLast(a.distanceKm, b.distanceKm, 1);
        else if (sort === 'frequency-asc') compared = compareNumberWithUnknownLast(a.frequency, b.frequency, 1);
        else if (sort === 'frequency-desc') compared = compareNumberWithUnknownLast(a.frequency, b.frequency, -1);
        else if (sort === 'signal-desc') compared = compareNumberWithUnknownLast(a.signal, b.signal, -1);
        else if (sort === 'signal-asc') compared = compareNumberWithUnknownLast(a.signal, b.signal, 1);
        else compared = String(b.lastSeen || '').localeCompare(String(a.lastSeen || ''));
        return compared || compareNumberWithUnknownLast(a.frequency, b.frequency, 1);
    }

    function activeResultRows() {
        const filterElement = document.getElementById(`${PLUGIN_ID}-filter`);
        const sortElement = document.getElementById(`${PLUGIN_ID}-sort`);
        const filter = currentResultFilter(filterElement?.value);
        const sort = normalizedResultSort(sortElement?.value);
        const minimumDistanceKm = state.minimumDistanceKm;
        const rows = [...state.results.values()];
        if (filter === 'hidden') {
            return rows
                .filter(hiddenByRule)
                .sort((a, b) => compareResults(a, b, sort));
        }
        return rows
            .filter(item => !hiddenByRule(item))
            .filter(item => !isAdjacentNoPsSpillover(item))
            .filter(item => ['visible', 'all'].includes(filter)
                || (filter === 'rds' && hasConfirmedRds(item))
                || (filter === 'no-rds' && !hasConfirmedRds(item))
                || (['local', 'dist', 'dx'].includes(filter) && receptionCategory(item.distanceKm).toLowerCase() === filter))
            .filter(item => minimumDistanceKm <= 0 || !Number.isFinite(item.distanceKm) || item.distanceKm >= minimumDistanceKm)
            .sort((a, b) => compareResults(a, b, sort));
    }

    function exportableResultRows() {
        return activeResultRows().filter(item => !hiddenByRule(item));
    }

    function fullBandSurveyRows() {
        const start = DEFAULTS.startFrequency;
        const end = DEFAULTS.endFrequency;
        const increment = DEFAULTS.step;
        const steps = Math.min(10000, Math.max(0, Math.floor(((end - start) / increment) + 0.000001)));
        const visibleStations = [...state.results.values()]
            .filter(item => !hiddenByRule(item) && hasConfirmedRds(item));
        const stationByFrequency = new Map(visibleStations.map(item => [Number(item.frequency).toFixed(3), item]));
        const threshold = Number.isFinite(Number(state.settings.signalThreshold))
            ? Number(state.settings.signalThreshold)
            : DEFAULTS.signalThreshold;
        return Array.from({ length: steps + 1 }, (_, index) => {
            const frequency = Number((start + (index * increment)).toFixed(3));
            const key = frequency.toFixed(3);
            const measurement = state.bandSurvey.get(key) || null;
            const measured = Boolean(measurement
                && Number.isFinite(measurement.averageSignal)
                && measurement.samples > 0);
            const station = stationByFrequency.get(key) || null;
            const averageSignal = measured ? measurement.averageSignal : null;
            const samples = measured ? Number(measurement.samples) || 0 : 0;
            const recentSamples = measured && Number.isFinite(Number(measurement.recentSamples))
                ? Math.max(0, Number(measurement.recentSamples))
                : samples;
            const recentAboveThresholdSamples = measured && Number.isFinite(Number(measurement.recentAboveThresholdSamples))
                ? Math.max(0, Number(measurement.recentAboveThresholdSamples))
                : Math.max(0, Number(measurement?.aboveThresholdSamples) || 0);
            const recentAverageSignal = measured && Number.isFinite(Number(measurement.recentAverageSignal))
                ? Number(measurement.recentAverageSignal)
                : averageSignal;
            const providedOccupancy = Number(measurement?.recentOccupancyRatio);
            const recentOccupancyRatio = measured
                ? Math.min(1, Math.max(0, Number.isFinite(providedOccupancy)
                    ? providedOccupancy
                    : (recentSamples ? recentAboveThresholdSamples / recentSamples : 0)))
                : 0;
            const row = {
                frequency,
                measured,
                station,
                currentSignal: measured && Number.isFinite(measurement.currentSignal) ? measurement.currentSignal : averageSignal,
                averageSignal,
                minimumSignal: measured && Number.isFinite(measurement.minimumSignal) ? measurement.minimumSignal : averageSignal,
                maximumSignal: measured && Number.isFinite(measurement.maximumSignal) ? measurement.maximumSignal : averageSignal,
                samples,
                aboveThresholdSamples: measured ? measurement.aboveThresholdSamples : 0,
                recentAverageSignal,
                recentSamples,
                recentAboveThresholdSamples,
                recentOccupancyRatio,
                recentWindowSize: measured && Number.isFinite(Number(measurement.recentWindowSize))
                    ? Number(measurement.recentWindowSize)
                    : BAND_SURVEY_RECENT_WINDOW,
                lastMeasured: measured ? measurement.lastMeasured : null
            };
            row.activity = bandSurveyActivity(row, threshold);
            return row;
        });
    }

    function hasBandSurveyMeasurements(rows = fullBandSurveyRows()) {
        return rows.some(item => item.measured);
    }

    function renderResults() {
        const container = document.getElementById(`${PLUGIN_ID}-results`);
        if (!container) return;
        if (!state.backendReady && !state.results.size) {
            container.innerHTML = '<p class="fsm-empty">Connecting to the persistent scanner…</p>';
            return;
        }
        const rows = activeResultRows();
        const count = document.getElementById(`${PLUGIN_ID}-count`);
        if (count) count.textContent = String(rows.length);
        if (!rows.length) {
            container.innerHTML = '<p class="fsm-empty">No matching stations. Check the active filters.</p>';
            return;
        }
        const admin = isAdmin();
        const resultTuningAllowed = canTuneResultStation(admin);
        container.innerHTML = rows.map(item => {
            const knownDistance = Number.isFinite(item.distanceKm);
            const city = transmitterCity(item.transmitterSite);
            const siteDetail = transmitterSiteDetail(item.transmitterSite);
            const country = transmitterCountryCode(item.transmitterCountry);
            const countryName = transmitterCountryName(country);
            const cityCountry = [city, country].filter(Boolean).join(' - ');
            const locationTitle = item.transmitterSite
                ? `Transmitter: ${item.transmitterSite}${country ? ` - ${country}` : ''}`
                : (knownDistance ? 'Transmitter distance' : 'Transmitter distance unavailable');
            const locationText = knownDistance ? `${Math.round(item.distanceKm)} km` : '— km';
            const locationMeta = `<span class="fsm-location-meta" title="${escapeHtml(locationTitle)}"><i class="fa-solid fa-location-dot" aria-hidden="true"></i>${cityCountry ? `<span class="fsm-transmitter-city">${escapeHtml(cityCountry)}</span><span aria-hidden="true">·</span>` : ''}<b>${locationText}</b></span>`;
            const { localDistanceKm, dxDistanceKm } = distanceThresholds();
            const receptionMark = receptionCategory(item.distanceKm);
            const receptionRange = receptionMark === 'LOC'
                ? `up to ${Math.round(localDistanceKm)} km`
                : (receptionMark === 'DIST'
                    ? `over ${Math.round(localDistanceKm)} km and under ${Math.round(dxDistanceKm)} km`
                    : `from ${Math.round(dxDistanceKm)} km`);
            const signalLevel = !Number.isFinite(item.signal) ? 0 : (item.signal < 35 ? 1 : (item.signal < 50 ? 2 : 3));
            const signalLabel = signalLevel
                ? `Signal: ${item.signal.toFixed(1)} dBf · ${signalLevel} of 3 bars`
                : 'Signal unavailable';
            const signalMeter = signalLevel
                ? `<span class="fsm-signal-meter has-level-${signalLevel}" role="img" aria-label="${escapeHtml(signalLabel)}" title="${escapeHtml(signalLabel)}"><i></i><i></i><i></i></span>`
                : '';
            const distanceBadge = receptionMark
                ? `<b class="fsm-distance-badge is-${receptionMark.toLowerCase()}" title="${receptionMark}: ${Math.round(item.distanceKm)} km · ${receptionRange}">${receptionMark}</b>`
                : '';
            const receptionGroup = signalMeter || distanceBadge
                ? `<span class="fsm-reception-group">${signalMeter}${distanceBadge}</span>`
                : '';
            const expanded = expandedResultKeys.has(item.key);
            const detailItems = [
                ['City', city || '—'],
                ...(siteDetail ? [['Site', siteDetail]] : []),
                ['Country', countryName],
                ['Transmitter', item.transmitterName || item.ps || '—'],
                ['ERP power', transmitterPowerText(item.transmitterPowerKw)],
                ['Polarization', transmitterPolarizationText(item.transmitterPolarization)],
                ['Azimuth', transmitterAzimuthText(item.azimuthDeg)],
                ['Distance', knownDistance ? `${Math.round(item.distanceKm)} km` : '—']
            ].map(([label, value]) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
            const actionButtons = `${resultTuningAllowed
                ? `<button data-action="tune" type="button" aria-label="Tune to ${item.frequency.toFixed(3)} MHz and play" title="Tune and play"><i class="fa-solid fa-radio"></i><span class="fsm-action-label">Tune</span></button>`
                : ''}${admin
                ? `<button data-action="hide" type="button" aria-label="${hiddenByRule(item) ? 'Unhide' : 'Hide'} ${item.frequency.toFixed(3)} MHz" title="${hiddenByRule(item) ? 'Unhide' : 'Hide'}"><i class="fa-solid ${hiddenByRule(item) ? 'fa-eye' : 'fa-eye-slash'}"></i><span class="fsm-action-label">${hiddenByRule(item) ? 'Unhide' : 'Hide'}</span></button>`
                : ''}`;
            return `
            <article class="fsm-result ${hiddenByRule(item) ? 'is-hidden' : ''} ${expanded ? 'is-expanded' : ''}" data-key="${escapeHtml(item.key)}" tabindex="0" aria-expanded="${expanded}" title="Click to ${expanded ? 'hide' : 'show'} transmitter details">
                <div class="fsm-result-main"><strong>${item.frequency.toFixed(3)}</strong><span>${escapeHtml(item.ps || 'No PS')}</span>${receptionGroup}<code>${escapeHtml(item.pi || '----')}</code></div>
                <div class="fsm-result-meta">${locationMeta}<span>${Number.isFinite(item.signal) ? item.signal.toFixed(1) : '—'} dBf</span><span>Best ${Number.isFinite(item.bestSignal) ? item.bestSignal.toFixed(1) : '—'}</span><span title="Last received"><i class="fa-solid fa-clock" aria-hidden="true"></i> ${escapeHtml(formatSeenDate(item.lastSeen))}</span><span>${item.detections} hit${item.detections === 1 ? '' : 's'}</span><span class="fsm-result-details-hint" aria-hidden="true"><i class="fa-solid fa-chevron-down"></i></span></div>
                ${actionButtons ? `<div class="fsm-result-actions">${actionButtons}</div>` : ''}
                <div class="fsm-result-details" ${expanded ? '' : 'hidden'}>${detailItems}</div>
            </article>`;
        }).join('');
    }

    function toggleResultDetails(article) {
        const key = article?.dataset.key;
        if (!key || !state.results.has(key)) return;
        const restoreFocus = document.activeElement === article;
        if (expandedResultKeys.has(key)) expandedResultKeys.delete(key);
        else expandedResultKeys.add(key);
        renderResults();
        if (restoreFocus) {
            const replacement = [...document.querySelectorAll(`#${PLUGIN_ID}-results [data-key]`)]
                .find(result => result.dataset.key === key);
            replacement?.focus();
        }
    }

    function handleResultKeydown(event) {
        const article = event.target.closest('[data-key]');
        if (!article || event.target !== article || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        toggleResultDetails(article);
    }

    function handleResultAction(event) {
        const article = event.target.closest('[data-key]');
        if (!article) return;
        const button = event.target.closest('button[data-action]');
        if (!button) {
            event.preventDefault();
            toggleResultDetails(article);
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const item = state.results.get(article.dataset.key);
        if (!item) return;
        if (button.dataset.action === 'tune') {
            if (!canTuneResultStation()) return notify('Tuning is unavailable while the scan is running or controlled by another visitor.');
            if (!state.backendReady) return notify('The persistent scanner is reconnecting. Please try again.');
            const audioIsPlaying = ensureAudioPlayback();
            if (sendCommand('tune', { frequency: item.frequency })) {
                updateStatus(`${audioIsPlaying ? 'Tuning and playing' : 'Tuning to'} ${item.frequency.toFixed(3)} MHz`);
                if (!audioIsPlaying) notify('The station will be tuned, but audio playback could not be started.');
            }
            return;
        }
        if (!isAdmin()) return;
        const rule = { type: 'station', frequency: item.frequency, pi: item.pi };
        const existing = state.hidden.findIndex(value => hiddenRuleEquals(value, rule));
        const hidden = existing < 0;
        if (!sendCommand('set-hidden', { rule, hidden })) return;
        if (hidden) state.hidden.push(rule);
        else state.hidden.splice(existing, 1);
        saveJson(HIDDEN_KEY, state.hidden);
        updateHiddenSettings();
        renderResults();
        updateStatus();
    }

    function updateStatus(override) {
        const status = document.getElementById(`${PLUGIN_ID}-status`);
        if (!status) return;
        const displayStatus = override || (state.backendReady ? state.status : 'Reconnecting…');
        const compactStatus = displayStatus.replace(
            /^Station detected - waiting ([0-9.]+) s for data$/,
            'Station detected · $1 s'
        );
        status.textContent = compactStatus;
        status.title = displayStatus;
        document.getElementById(`${PLUGIN_ID}-frequency`).textContent = Number.isFinite(state.frequency) ? `${state.frequency.toFixed(3)} MHz` : '—';
        document.getElementById(`${PLUGIN_ID}-count`).textContent = String(activeResultRows().length);
        document.getElementById(`${PLUGIN_ID}-cycles`).textContent = String(state.cycles);
        const single = document.getElementById(`${PLUGIN_ID}-single`);
        const continuous = document.getElementById(`${PLUGIN_ID}-continuous`);
        const stop = document.getElementById(`${PLUGIN_ID}-stop`);
        const resume = document.getElementById(`${PLUGIN_ID}-resume-scan`);
        if (single) single.disabled = state.scanning || state.resumePending || !state.backendReady;
        if (continuous) continuous.disabled = state.scanning || state.resumePending || !state.backendReady;
        if (stop) stop.disabled = !state.scanning || !state.backendReady;
        if (stop) stop.hidden = !state.scanning && state.resumeAvailable;
        if (resume) {
            resume.hidden = state.scanning || !state.resumeAvailable;
            resume.disabled = state.resumePending || !state.backendReady;
            const stoppedFrequency = Number.isFinite(state.resumeFrequency)
                ? ` The stopped position was ${state.resumeFrequency.toFixed(1)} MHz.`
                : '';
            resume.title = `Continue the ${state.resumeContinuous ? 'continuous' : 'single'} scan from the frequency currently tuned in the Webserver.${stoppedFrequency}`;
        }
        updatePublicControlButton();
        updateTunerStatusControl();
        updatePublicControlCountdown();
        syncTunerControlsLock();
    }

    function syncTunerControlsLock() {
        const scannerOwnsTuner = state.scanning && !state.paused;
        document.querySelectorAll(TUNER_CONTROL_SELECTOR).forEach(button => {
            if (scannerOwnsTuner) {
                if (!tunerControlStates.has(button)) {
                    tunerControlStates.set(button, {
                        disabled: button.disabled,
                        ariaDisabled: button.getAttribute('aria-disabled')
                    });
                }
                button.disabled = true;
                button.setAttribute('aria-disabled', 'true');
                button.classList.add('fsm-tuner-locked');
                return;
            }
            const previous = tunerControlStates.get(button);
            if (!previous) return;
            button.disabled = previous.disabled;
            if (previous.ariaDisabled == null) button.removeAttribute('aria-disabled');
            else button.setAttribute('aria-disabled', previous.ariaDisabled);
            button.classList.remove('fsm-tuner-locked');
            tunerControlStates.delete(button);
        });
    }

    function observeTunerControls() {
        if (tunerControlsObserver) return;
        const controlGroups = [
            document.getElementById('tune-buttons'),
            document.getElementById('preset1')?.parentElement
        ].filter(Boolean);
        if (!controlGroups.length) return;
        tunerControlsObserver = new MutationObserver(() => syncTunerControlsLock());
        controlGroups.forEach(group => tunerControlsObserver.observe(group, { childList: true, subtree: true }));
    }

    function blockTunerShortcutsDuringScan(event) {
        if (!state.scanning || state.paused || !TUNER_SHORTCUT_KEYS.has(event.key)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }

    function openSettings() {
        const dialog = document.getElementById(`${PLUGIN_ID}-settings`);
        const form = document.getElementById(`${PLUGIN_ID}-settings-form`);
        form.elements.localDistanceKm.setCustomValidity('');
        Object.entries(state.settings).forEach(([name, value]) => {
            const input = form.elements[name];
            if (!input) return;
            if (input.type === 'checkbox') input.checked = Boolean(value);
            else input.value = value;
        });
        updateHiddenSettings();
        dialog.showModal();
    }

    function hiddenRuleResult(rule) {
        return [...state.results.values()].find(result => resultMatchesHiddenRule(result, rule)) || null;
    }

    function hiddenRuleView(rule) {
        const result = hiddenRuleResult(rule);
        const frequency = Number(rule?.frequency);
        const frequencyText = Number.isFinite(frequency) ? `${frequency.toFixed(3)} MHz` : 'All frequencies';
        const ps = String(result?.ps || '').replace(/_/g, ' ').trim();
        const station = hasProgramService(result) ? ps : String(result?.transmitterName || '').trim();
        const city = transmitterCity(result?.transmitterSite);
        const details = [station, rule?.pi ? `PI ${rule.pi}` : '', city].filter(Boolean);
        if (!details.length) {
            details.push(rule?.type === 'frequency' ? 'Entire frequency' : 'Hidden station');
        }
        return { frequencyText, details: details.join(' · ') };
    }

    function updateHiddenSettings() {
        const button = document.getElementById(`${PLUGIN_ID}-hidden-reset`);
        const list = document.getElementById(`${PLUGIN_ID}-hidden-list`);
        if (!button || !list) return;
        const count = state.hidden.length;
        button.disabled = count === 0;
        button.querySelector('span').textContent = count ? `Restore all (${count})` : 'Nothing hidden';
        if (!count) {
            list.innerHTML = '<p class="fsm-hidden-empty">No hidden frequencies.</p>';
            return;
        }
        list.innerHTML = state.hidden.map((rule, index) => {
            const view = hiddenRuleView(rule);
            const label = `Restore ${view.frequencyText}${view.details ? `, ${view.details}` : ''}`;
            return `<div class="fsm-hidden-rule" role="listitem">
                <div><strong>${escapeHtml(view.frequencyText)}</strong><small>${escapeHtml(view.details)}</small></div>
                <button type="button" data-hidden-index="${index}" aria-label="${escapeHtml(label)}" title="Restore this station"><i class="fa-solid fa-eye"></i><span>Restore</span></button>
            </div>`;
        }).join('');
    }

    function restoreHiddenRule(event) {
        const button = event.target.closest('button[data-hidden-index]');
        if (!button) return;
        const index = Number(button.dataset.hiddenIndex);
        if (!Number.isInteger(index) || index < 0 || index >= state.hidden.length) return;
        const rule = state.hidden[index];
        if (!sendCommand('set-hidden', { rule, hidden: false })) return;
        state.hidden.splice(index, 1);
        saveJson(HIDDEN_KEY, state.hidden);
        updateHiddenSettings();
        renderResults();
        updateStatus();
    }

    function resetHiddenStations() {
        if (!state.hidden.length) return;
        if (!window.confirm('Reset all hidden frequencies and stations?')) return;
        if (!sendCommand('reset-hidden')) return;
        state.hidden = [];
        saveJson(HIDDEN_KEY, state.hidden);
        updateHiddenSettings();
        renderResults();
        updateStatus();
    }

    function engineSettings(settings = state.settings) {
        const requestedSeconds = Number(settings.pauseSeconds);
        const pauseSeconds = Number.isFinite(requestedSeconds)
            ? Math.min(60, Math.max(1, requestedSeconds))
            : DEFAULTS.pauseSeconds;
        return {
            ...settings,
            pauseSeconds,
            publicControlTimeoutMinutes: normalizedPublicControlTimeout(settings.publicControlTimeoutMinutes),
            tuningDelay: DEFAULTS.tuningDelay,
            rdsTimeout: Math.round(pauseSeconds * 1000)
        };
    }

    function saveSettings(event) {
        event.preventDefault();
        const form = document.getElementById(`${PLUGIN_ID}-settings-form`);
        const localDistanceInput = form.elements.localDistanceKm;
        const dxDistanceInput = form.elements.dxDistanceKm;
        localDistanceInput.setCustomValidity('');
        if (!form.reportValidity()) return;
        const localDistanceKm = normalizedLocalDistance(localDistanceInput.value);
        const dxDistanceKm = normalizedDxDistance(dxDistanceInput.value);
        if (localDistanceKm >= dxDistanceKm) {
            localDistanceInput.setCustomValidity('The LOC limit must be lower than the DX limit.');
            form.reportValidity();
            return;
        }
        const next = {
            ...state.settings,
            signalThreshold: Number(form.elements.signalThreshold.value),
            pauseSeconds: Number(form.elements.pauseSeconds.value),
            localDistanceKm,
            dxDistanceKm,
            publicControlTimeoutMinutes: normalizedPublicControlTimeout(form.elements.publicControlTimeoutMinutes.value),
            defaultResultFilter: normalizedResultFilter(form.elements.defaultResultFilter.value),
            showHiddenWithDifferentPi: form.elements.showHiddenWithDifferentPi.checked
        };
        state.settings = engineSettings(next);
        saveJson(SETTINGS_KEY, state.settings);
        sendCommand('settings', { settings: state.settings });
        document.getElementById(`${PLUGIN_ID}-settings`).close();
        document.getElementById(`${PLUGIN_ID}-filter`).value = state.settings.defaultResultFilter;
        renderResults();
    }

    function reportDate(value) {
        const date = new Date(value);
        if (!value || Number.isNaN(date.getTime())) return '—';
        return new Intl.DateTimeFormat('en-GB', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit'
        }).format(date);
    }

    function reportSiteKey(item) {
        if (item.transmitterId) return `id:${item.transmitterId}`;
        if (Number.isFinite(item.transmitterLatitude) && Number.isFinite(item.transmitterLongitude)) {
            return `geo:${item.transmitterLatitude.toFixed(4)},${item.transmitterLongitude.toFixed(4)}`;
        }
        return `site:${item.transmitterSite || ''}|${item.transmitterCountry || ''}|${item.distanceKm ?? ''}|${item.azimuthDeg ?? ''}`;
    }

    function reportSites(rows) {
        const sites = new Map();
        rows.forEach(item => {
            if (!Number.isFinite(item.transmitterLatitude) || !Number.isFinite(item.transmitterLongitude)) return;
            const key = reportSiteKey(item);
            const existing = sites.get(key);
            if (existing) {
                if (item.ps) existing.stations.add(item.ps);
                existing.signal = Math.max(existing.signal, Number(item.signal) || -Infinity);
                existing.bestSignal = Math.max(existing.bestSignal, Number(item.bestSignal) || -Infinity);
                return;
            }
            sites.set(key, {
                key,
                latitude: item.transmitterLatitude,
                longitude: item.transmitterLongitude,
                site: item.transmitterSite || 'Unidentified location',
                country: item.transmitterCountry || '',
                distanceKm: item.distanceKm,
                azimuthDeg: item.azimuthDeg,
                powerKw: item.transmitterPowerKw,
                polarization: item.transmitterPolarization || '',
                signal: Number.isFinite(item.signal) ? item.signal : -Infinity,
                bestSignal: Number.isFinite(item.bestSignal) ? item.bestSignal : -Infinity,
                stations: new Set(item.ps ? [item.ps] : [])
            });
        });
        return [...sites.values()].sort((a, b) => compareNumberWithUnknownLast(a.distanceKm, b.distanceKm, -1));
    }

    function buildReportMap(rows) {
        const receiverRow = rows.find(item => Number.isFinite(item.receiverLatitude) && Number.isFinite(item.receiverLongitude));
        const sites = reportSites(rows);
        if (!receiverRow || !sites.length) {
            return {
                sites,
                html: '<div class="map-unavailable">Map unavailable for these results. Coordinates will be stored during the next scan performed after restarting the Webserver.</div>'
            };
        }

        const width = 1000;
        const height = 560;
        const margin = 46;
        const project = (latitude, longitude) => {
            const clampedLatitude = Math.max(-85, Math.min(85, latitude));
            return {
                x: longitude * Math.PI / 180,
                y: Math.log(Math.tan((Math.PI / 4) + (clampedLatitude * Math.PI / 360)))
            };
        };
        const receiver = {
            latitude: receiverRow.receiverLatitude,
            longitude: receiverRow.receiverLongitude,
            ...project(receiverRow.receiverLatitude, receiverRow.receiverLongitude)
        };
        const projectedSites = sites.map((site, index) => ({ ...site, index: index + 1, ...project(site.latitude, site.longitude) }));
        const points = [receiver, ...projectedSites];
        let minX = Math.min(...points.map(point => point.x));
        let maxX = Math.max(...points.map(point => point.x));
        let minY = Math.min(...points.map(point => point.y));
        let maxY = Math.max(...points.map(point => point.y));
        if (maxX - minX < 0.0001) { minX -= 0.0001; maxX += 0.0001; }
        if (maxY - minY < 0.0001) { minY -= 0.0001; maxY += 0.0001; }
        const scale = Math.min((width - (margin * 2)) / (maxX - minX), (height - (margin * 2)) / (maxY - minY));
        const contentWidth = (maxX - minX) * scale;
        const contentHeight = (maxY - minY) * scale;
        const offsetX = (width - contentWidth) / 2;
        const offsetY = (height - contentHeight) / 2;
        const screen = point => ({
            x: offsetX + ((point.x - minX) * scale),
            y: height - offsetY - ((point.y - minY) * scale)
        });
        const receiverScreen = screen(receiver);
        const grid = Array.from({ length: 5 }, (_, index) => {
            const x = margin + ((width - (margin * 2)) * index / 4);
            const y = margin + ((height - (margin * 2)) * index / 4);
            return `<line x1="${x}" y1="${margin}" x2="${x}" y2="${height - margin}"/><line x1="${margin}" y1="${y}" x2="${width - margin}" y2="${y}"/>`;
        }).join('');
        const links = projectedSites.map(site => {
            const point = screen(site);
            return `<line x1="${receiverScreen.x.toFixed(1)}" y1="${receiverScreen.y.toFixed(1)}" x2="${point.x.toFixed(1)}" y2="${point.y.toFixed(1)}"/>`;
        }).join('');
        const markers = projectedSites.map(site => {
            const point = screen(site);
            return `<g><circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="13"/><text x="${point.x.toFixed(1)}" y="${(point.y + 4).toFixed(1)}">${site.index}</text></g>`;
        }).join('');
        const svg = `<svg class="tx-map" viewBox="0 0 ${width} ${height}" role="img" aria-label="Map of all identified transmitters">
            <rect class="map-background" x="1" y="1" width="998" height="558" rx="12"/>
            <g class="map-grid">${grid}</g>
            <g class="map-links">${links}</g>
            <g class="map-markers">${markers}</g>
            <g class="map-receiver"><circle cx="${receiverScreen.x.toFixed(1)}" cy="${receiverScreen.y.toFixed(1)}" r="16"/><circle cx="${receiverScreen.x.toFixed(1)}" cy="${receiverScreen.y.toFixed(1)}" r="6"/><text x="${(receiverScreen.x + 20).toFixed(1)}" y="${(receiverScreen.y - 10).toFixed(1)}">Receiver</text></g>
            <g class="map-north"><line x1="955" y1="72" x2="955" y2="28"/><path d="M955 20 L946 36 L964 36 Z"/><text x="955" y="88">N</text></g>
        </svg>`;
        return { sites, html: svg };
    }

    function signalReportColor(signal) {
        if (signal < 35) return '#dc2626';
        if (signal < 50) return '#f59e0b';
        return '#16a34a';
    }

    function bandSurveyRecentAverage(item) {
        return Number.isFinite(Number(item?.recentAverageSignal))
            ? Number(item.recentAverageSignal)
            : Number(item?.averageSignal);
    }

    function bandSurveyOccupancyPercent(item) {
        const ratio = Number(item?.recentOccupancyRatio);
        return Number.isFinite(ratio) ? Math.round(Math.min(1, Math.max(0, ratio)) * 100) : 0;
    }

    function bandSurveyTone(item, suppliedThreshold = null) {
        if (!item.measured) return 'unmeasured';
        const threshold = Number.isFinite(Number(suppliedThreshold))
            ? Number(suppliedThreshold)
            : (Number(state.settings.signalThreshold) || DEFAULTS.signalThreshold);
        const recentAverageSignal = bandSurveyRecentAverage(item);
        const recentAboveThresholdSamples = Math.max(0, Number(item.recentAboveThresholdSamples) || 0);
        const occupancyRatio = Math.min(1, Math.max(0, Number(item.recentOccupancyRatio) || 0));
        const persistent = occupancyRatio >= 0.5 || recentAverageSignal >= threshold;
        const occasional = persistent || recentAboveThresholdSamples > 0 || recentAverageSignal >= threshold * 0.65;
        if (item.station && persistent) return 'occupied';
        if (persistent || (item.station && occasional)) return 'active';
        return occasional ? 'medium' : 'quiet';
    }

    function bandSurveyActivity(item, suppliedThreshold = null) {
        const tone = bandSurveyTone(item, suppliedThreshold);
        if (tone === 'unmeasured') return 'Not measured';
        if (tone === 'occupied') return `Confirmed station: ${item.station.ps}`;
        if (tone === 'active') return item.station
            ? `Intermittent station: ${item.station.ps}`
            : 'Persistent signal';
        if (tone === 'medium') return item.station
            ? `Occasional station: ${item.station.ps}`
            : 'Occasional activity';
        return item.station ? `Previously identified: ${item.station.ps}` : 'Quiet / low activity';
    }

    function quietestBandSurveyRows(rows) {
        return rows
            .filter(item => item.measured && !item.station && item.activity === 'Quiet / low activity')
            .sort((left, right) => (bandSurveyRecentAverage(left) - bandSurveyRecentAverage(right)) || (left.frequency - right.frequency))
            .slice(0, 10);
    }

    function buildBandSurveyHtml(rows, signalUnit = selectedSignalUnit()) {
        const unitLabel = signalUnitLabel(signalUnit);
        const measuredRows = rows.filter(item => item.measured);
        const quietest = quietestBandSurveyRows(rows);
        const cells = rows.map(item => `<div class="band-cell band-${bandSurveyTone(item)}" title="${escapeHtml(`${item.activity} · recent occupancy ${bandSurveyOccupancyPercent(item)}%`)}">
            <strong>${item.frequency.toFixed(1)}</strong>
            <span>${item.measured ? `${formattedSignalValue(bandSurveyRecentAverage(item), signalUnit)} ${unitLabel} · ${bandSurveyOccupancyPercent(item)}%` : 'Not measured'}</span>
        </div>`).join('');
        const quietestText = quietest.length
            ? quietest.map(item => `${item.frequency.toFixed(1)} MHz (${formattedSignalValue(bandSurveyRecentAverage(item), signalUnit)} ${unitLabel})`).join(' · ')
            : 'No quiet frequency has been measured yet.';
        return `<section class="section page-break band-survey">
            <h2>FM band activity survey</h2>
            <p class="section-note">All ${rows.length} channels from ${rows[0]?.frequency.toFixed(1) || '87.5'} to ${rows[rows.length - 1]?.frequency.toFixed(1) || '108.0'} MHz. Colours and displayed levels use up to the ${BAND_SURVEY_RECENT_WINDOW} most recent passes, so an old transient does not remain red indefinitely. Historical minimum, average and maximum levels remain available in the CSV.</p>
            <div class="band-summary"><b>Measured:</b> ${measuredRows.length} / ${rows.length}<br><b>Quietest measured channels:</b> ${escapeHtml(quietestText)}</div>
            <div class="band-legend"><span class="band-quiet">Recently quiet</span><span class="band-medium">Occasional activity</span><span class="band-active">Persistent signal / intermittent station</span><span class="band-occupied">Confirmed persistent station</span><span class="band-unmeasured">Not measured</span></div>
            <div class="band-grid">${cells}</div>
        </section>`;
    }

    function buildLegacyPrintableReport(existingWindow = null, suppliedRows = null, suppliedTopoMap = null) {
        const rows = suppliedRows || exportableResultRows();
        const bandSurveyRows = fullBandSurveyRows();
        const reportSignalUnit = selectedSignalUnit();
        const reportSignalLabel = signalUnitLabel(reportSignalUnit);
        if (!rows.length && !hasBandSurveyMeasurements(bandSurveyRows)) return notify('No station or band-survey measurement is available for the PDF report.');
        const reportWindow = existingWindow || window.open('', '_blank');
        if (!reportWindow) return notify('The PDF report window was blocked by the browser. Please allow pop-ups and try again.');

        const generatedAt = new Date();
        const fallbackMap = buildReportMap(rows);
        const reportMap = suppliedTopoMap ? {
            sites: suppliedTopoMap.sites,
            html: suppliedTopoMap.dataUrl
                ? `<img class="tx-map" src="${suppliedTopoMap.dataUrl}" alt="Topographic map of all identified transmitters">`
                : fallbackMap.html
        } : fallbackMap;
        const knownRows = rows.filter(item => item.transmitterSite || Number.isFinite(item.transmitterLatitude));
        const rdsCount = rows.filter(hasConfirmedRds).length;
        const distanceRows = rows.filter(item => Number.isFinite(item.distanceKm));
        const signalRows = rows.filter(item => Number.isFinite(item.signal));
        const closest = [...distanceRows].sort((a, b) => a.distanceKm - b.distanceKm)[0];
        const farthest = [...distanceRows].sort((a, b) => b.distanceKm - a.distanceKm)[0];
        const strongest = [...signalRows].sort((a, b) => b.signal - a.signal)[0];
        const filterElement = document.getElementById(`${PLUGIN_ID}-filter`);
        const sortElement = document.getElementById(`${PLUGIN_ID}-sort`);
        const filterLabel = filterElement?.selectedOptions?.[0]?.textContent || '—';
        const sortLabel = sortElement?.selectedOptions?.[0]?.textContent || '—';
        const lastReceived = rows.reduce((latest, item) => String(item.lastSeen || '') > latest ? String(item.lastSeen) : latest, '');
        const filenameDate = generatedAt.toISOString().replace(/[:.]/g, '-');
        const title = `FM-Scan-Monitor-Report-${filenameDate}`;

        const highlights = [
            closest ? `<div><span>Closest transmitter</span><strong>${escapeHtml(closest.transmitterSite || closest.ps || `${closest.frequency.toFixed(3)} MHz`)}</strong><small>${closest.distanceKm.toFixed(0)} km</small></div>` : '',
            farthest ? `<div><span>Farthest transmitter</span><strong>${escapeHtml(farthest.transmitterSite || farthest.ps || `${farthest.frequency.toFixed(3)} MHz`)}</strong><small>${farthest.distanceKm.toFixed(0)} km</small></div>` : '',
            strongest ? `<div><span>Strongest current signal</span><strong>${escapeHtml(strongest.ps || `${strongest.frequency.toFixed(3)} MHz`)}</strong><small>${formattedSignalValue(strongest.signal, reportSignalUnit)} ${reportSignalLabel}</small></div>` : ''
        ].filter(Boolean).join('');

        const chartRows = [...signalRows].sort((a, b) => a.frequency - b.frequency).map(item => {
            const width = Math.max(1, Math.min(100, item.signal));
            return `<div class="signal-row"><span class="signal-label">${item.frequency.toFixed(3)} · ${escapeHtml(item.ps || 'No PS')}</span><span class="signal-track"><i style="width:${width}%;background:${signalReportColor(item.signal)}"></i></span><strong>${formattedSignalValue(item.signal, reportSignalUnit)} ${reportSignalLabel}</strong><small>Best ${formattedSignalValue(item.bestSignal, reportSignalUnit)}</small></div>`;
        }).join('');

        const siteLegend = reportMap.sites.length ? `<table class="site-table"><thead><tr><th>#</th><th>Transmitter location</th><th>Stations</th><th>Distance / azimuth</th><th>ERP / polarization</th><th>Estimated coordinates</th></tr></thead><tbody>${reportMap.sites.map((site, index) => `<tr><td><b>${index + 1}</b></td><td>${escapeHtml(site.site)}${site.country ? `<br><small>${escapeHtml(transmitterCountryName(site.country))}</small>` : ''}</td><td>${escapeHtml([...site.stations].join(', ') || '—')}</td><td>${Number.isFinite(site.distanceKm) ? `${site.distanceKm.toFixed(0)} km` : '—'} / ${Number.isFinite(site.azimuthDeg) ? `${site.azimuthDeg.toFixed(0)}°` : '—'}</td><td>${Number.isFinite(site.powerKw) ? `${site.powerKw} kW` : '—'} / ${escapeHtml(site.polarization || '—')}</td><td>${site.latitude.toFixed(4)}, ${site.longitude.toFixed(4)}</td></tr>`).join('')}</tbody></table>` : '';

        const detailRows = rows.map(item => {
            const site = [item.transmitterSite, item.transmitterCountry ? transmitterCountryName(item.transmitterCountry) : ''].filter(Boolean).join(' · ') || 'Unidentified';
            return `<tr>
                <td><b>${item.frequency.toFixed(3)}</b></td>
                <td>${escapeHtml(item.ps || 'No PS')}<br><small>PI ${escapeHtml(item.pi || '----')}</small></td>
                <td>${escapeHtml(site)}${item.transmitterName ? `<br><small>${escapeHtml(item.transmitterName)}</small>` : ''}</td>
                <td>${Number.isFinite(item.distanceKm) ? `${item.distanceKm.toFixed(0)} km` : '—'}<br><small>${Number.isFinite(item.azimuthDeg) ? `${item.azimuthDeg.toFixed(0)}°` : 'Azimuth —'}</small></td>
                <td>${formattedSignalValue(item.signal, reportSignalUnit)} ${reportSignalLabel}<br><small>Best ${formattedSignalValue(item.bestSignal, reportSignalUnit)}</small></td>
                <td>${Number.isFinite(item.transmitterPowerKw) ? `${item.transmitterPowerKw} kW` : '—'}<br><small>${escapeHtml(item.transmitterPolarization || 'Pol. —')}</small></td>
                <td>${item.detections ?? 0}</td>
                <td>${escapeHtml(reportDate(item.lastSeen))}</td>
            </tr>`;
        }).join('');

        const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
            @page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{margin:0;color:#172033;background:#fff;font:10.5px/1.35 Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1,h2,p{margin:0}.print-help{position:sticky;top:0;z-index:10;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;background:#172033;color:#fff;font-size:13px}.print-actions{display:flex;gap:8px}.print-help button{border:0;border-radius:8px;padding:9px 14px;background:#1597c5;color:#fff;font-weight:700;cursor:pointer}.print-help button.secondary{background:#ffffff1c}.report{max-width:1120px;margin:0 auto;padding:18px}.report-header{display:flex;justify-content:space-between;gap:20px;padding-bottom:14px;border-bottom:3px solid #1597c5}.report-header h1{font-size:24px}.report-header p,.report-header aside{color:#5b6475}.report-header aside{text-align:right}.summary{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:14px 0}.summary div,.highlights div{padding:10px;border:1px solid #d9e0ea;border-radius:9px;background:#f7f9fc}.summary span,.highlights span{display:block;color:#647084;font-size:9px;text-transform:uppercase;letter-spacing:.04em}.summary strong{display:block;margin-top:4px;font-size:20px;color:#117ea5}.highlights{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:16px}.highlights strong,.highlights small{display:block;margin-top:3px}.highlights strong{font-size:13px}.section{margin-top:17px}.section h2{margin-bottom:8px;font-size:16px;color:#26364d}.section-note{margin:-4px 0 8px;color:#667085}.tx-map{display:block;width:100%;height:auto;border:1px solid #cdd6e2;border-radius:10px}.map-background{fill:#f3f8fc;stroke:#b9c8d8}.map-grid{stroke:#dce6ef;stroke-width:1}.map-links{stroke:#65a9c3;stroke-width:1.5;stroke-dasharray:5 4;opacity:.7}.map-markers circle{fill:#167fa7;stroke:#fff;stroke-width:2}.map-markers text{fill:#fff;font-weight:700;font-size:10px;text-anchor:middle}.map-receiver circle:first-child{fill:#ef4444;stroke:#fff;stroke-width:3}.map-receiver circle:nth-child(2){fill:#fff}.map-receiver text{fill:#9f1239;font-size:13px;font-weight:700}.map-north line,.map-north path{stroke:#26364d;fill:#26364d;stroke-width:2}.map-north text{fill:#26364d;font-weight:700;text-anchor:middle}.map-unavailable{padding:30px;border:1px dashed #d59b22;border-radius:10px;background:#fffbeb;color:#8a5a08;text-align:center}.signal-chart{columns:2;column-gap:18px}.signal-row{break-inside:avoid;display:grid;grid-template-columns:142px minmax(80px,1fr) 56px 58px;align-items:center;gap:7px;min-height:21px;padding:3px 0;border-bottom:1px solid #edf0f4}.signal-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.signal-track{height:8px;border-radius:5px;background:#e6ebf1;overflow:hidden}.signal-track i{display:block;height:100%;border-radius:5px}.signal-row strong{text-align:right}.signal-row small{color:#697386}.site-table,.details-table{width:100%;border-collapse:collapse;table-layout:fixed}.site-table th,.site-table td,.details-table th,.details-table td{padding:6px;border:1px solid #dce2ea;vertical-align:top;text-align:left;overflow-wrap:anywhere}.site-table th,.details-table th{background:#2f455f;color:#fff;font-size:9px;text-transform:uppercase}.site-table tbody tr:nth-child(even),.details-table tbody tr:nth-child(even){background:#f7f9fc}.site-table small,.details-table small{color:#697386}.site-table th:nth-child(1){width:4%}.site-table th:nth-child(4),.site-table th:nth-child(5),.site-table th:nth-child(6){width:16%}.details-table th:nth-child(1){width:8%}.details-table th:nth-child(2){width:12%}.details-table th:nth-child(3){width:25%}.details-table th:nth-child(4),.details-table th:nth-child(5),.details-table th:nth-child(6){width:12%}.details-table th:nth-child(7){width:7%}.details-table th:nth-child(8){width:12%}tr{break-inside:avoid}.page-break{break-before:page}.report-footer{margin-top:18px;padding-top:8px;border-top:1px solid #dce2ea;color:#697386;font-size:9px}@media(max-width:700px){.print-help{align-items:flex-start;flex-direction:column}.print-actions{width:100%}.print-help button{flex:1;padding:9px 8px}.report{padding:12px}.report-header{flex-direction:column}.report-header aside{text-align:left}.summary{grid-template-columns:repeat(2,1fr)}.highlights{grid-template-columns:1fr}.signal-chart{columns:1}.site-table,.details-table{min-width:860px}.section{overflow-x:auto}}@media print{.no-print{display:none!important}.report{max-width:none;padding:0}.page-break{break-before:page}}
            .band-summary{margin:8px 0;padding:9px 11px;border:1px solid #d9e0ea;border-radius:8px;background:#f7f9fc}.band-legend{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.band-legend span{padding:4px 8px;border-radius:6px;border:1px solid #cbd5e1}.band-grid{display:grid;grid-template-columns:repeat(10,1fr);gap:3px}.band-cell{min-height:33px;padding:4px;border:1px solid #cbd5e1;border-radius:5px}.band-cell strong,.band-cell span{display:block}.band-cell span{font-size:8px}.band-quiet{background:#dcfce7}.band-medium{background:#fef3c7}.band-active{background:#ffedd5}.band-occupied{background:#fee2e2}.band-unmeasured{background:#eef2f7;color:#667085}@media(max-width:700px){.band-grid{grid-template-columns:repeat(5,1fr)}}@media print{.band-grid{grid-template-columns:repeat(10,1fr)}.band-cell{min-height:26px;padding:2px 4px}}
        </style></head><body>
            <div class="print-help no-print"><span><b>FM Scan Monitor by Aurel</b> · Full preview compatible with iPhone and iPad</span><div class="print-actions"><button class="secondary" type="button" onclick="window.close()">Close</button><button type="button" onclick="window.print()">Share / save as PDF</button></div></div>
            <main class="report">
                <header class="report-header"><div><h1>FM Scan Monitor</h1><p>by Aurel · Detailed FM reception report</p></div><aside>Generated on ${escapeHtml(reportDate(generatedAt))}<br>Scan started: ${escapeHtml(reportDate(state.startedAt))}<br>Last reception: ${escapeHtml(reportDate(lastReceived))}</aside></header>
                <section class="summary"><div><span>Exported stations</span><strong>${rows.length}</strong></div><div><span>Stations with RDS</span><strong>${rdsCount}</strong></div><div><span>Identified results</span><strong>${knownRows.length}</strong></div><div><span>Mapped locations</span><strong>${reportMap.sites.length}</strong></div><div><span>Scan cycles</span><strong>${state.cycles}</strong></div></section>
                <section class="highlights">${highlights || '<div><span>Information</span><strong>No identified transmitter</strong></div>'}</section>
                <p class="section-note"><b>Exported view:</b> ${escapeHtml(filterLabel)} · <b>Sort:</b> ${escapeHtml(sortLabel)} · <b>Minimum distance:</b> ${state.minimumDistanceKm || 0} km · <b>Signal unit:</b> ${reportSignalLabel}</p>
                <section class="section"><h2>Map of all identified transmitters</h2><p class="section-note">Positions are estimated from the receiver QTH, distance and azimuth provided by the Webserver.</p>${reportMap.html}</section>
                ${siteLegend ? `<section class="section"><h2>Locations shown on the map</h2>${siteLegend}</section>` : ''}
                ${buildBandSurveyHtml(bandSurveyRows, reportSignalUnit)}
                <section class="section page-break"><h2>Received signal levels</h2><p class="section-note">Bars are sorted by frequency. The main value is the current signal; “Best” is the best stored level.</p><div class="signal-chart">${chartRows}</div></section>
                <section class="section page-break"><h2>Detailed station and transmitter list</h2><table class="details-table"><thead><tr><th>Frequency</th><th>Station / PI</th><th>Transmitter location</th><th>Distance</th><th>Signal</th><th>ERP / pol.</th><th>Detections</th><th>Last reception</th></tr></thead><tbody>${detailRows}</tbody></table></section>
                <footer class="report-footer">Report generated locally with FM Scan Monitor by Aurel. No result was sent to an external service.</footer>
            </main>
        </body></html>`;
        reportWindow.document.open();
        reportWindow.document.write(html);
        reportWindow.document.close();
        reportWindow.focus();
    }

    function needsIosHtmlPdfPreview() {
        const userAgent = navigator.userAgent || '';
        return /iPad|iPhone|iPod/i.test(userAgent)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function loadPdfLibrary() {
        if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
        if (pdfLibraryPromise) return pdfLibraryPromise;
        pdfLibraryPromise = new Promise((resolve, reject) => {
            const loaded = () => {
                if (window.jspdf?.jsPDF) resolve(window.jspdf.jsPDF);
                else {
                    pdfLibraryPromise = null;
                    reject(new Error('The local PDF library did not initialize.'));
                }
            };
            const failed = () => {
                pdfLibraryPromise = null;
                reject(new Error('The local PDF library could not be loaded.'));
            };
            let script = document.getElementById(`${PLUGIN_ID}-jspdf`);
            if (script && !window.jspdf?.jsPDF) {
                // A previous attempt left a script tag that never finished loading;
                // its load/error events already fired once and won't fire again.
                script.remove();
                script = null;
            }
            if (script) {
                loaded();
                return;
            }
            script = document.createElement('script');
            script.id = `${PLUGIN_ID}-jspdf`;
            script.addEventListener('load', loaded, { once: true });
            script.addEventListener('error', failed, { once: true });
            script.src = 'js/plugins/FMScanMonitor/vendor/jspdf.umd.min.js';
            document.head.appendChild(script);
        });
        return pdfLibraryPromise;
    }

    function topoWorldPoint(latitude, longitude, zoom) {
        const size = 256 * (2 ** zoom);
        const clampedLatitude = Math.max(-85.05112878, Math.min(85.05112878, latitude));
        const sinLatitude = Math.sin(clampedLatitude * Math.PI / 180);
        return {
            x: ((longitude + 180) / 360) * size,
            y: (0.5 - (Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI))) * size
        };
    }

    function loadTopoTileAttempt(url, timeoutMs) {
        return new Promise(resolve => {
            const image = new Image();
            let settled = false;
            const finish = value => {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                image.onload = null;
                image.onerror = null;
                resolve(value);
            };
            const timer = window.setTimeout(() => finish(null), timeoutMs);
            image.crossOrigin = 'anonymous';
            image.onload = async () => {
                try {
                    if (typeof image.decode === 'function') await image.decode();
                } catch (_) {
                    // A completed load is still drawable when Safari rejects decode().
                }
                finish(image.naturalWidth && image.naturalHeight ? image : null);
            };
            image.onerror = () => finish(null);
            image.src = url;
        });
    }

    async function loadTopoTile(zoom, tileX, tileY) {
        const tileCount = 2 ** zoom;
        if (tileY < 0 || tileY >= tileCount) return null;
        const wrappedX = ((tileX % tileCount) + tileCount) % tileCount;
        const hosts = ['a', 'b', 'c'];
        const firstHost = Math.abs(tileX + tileY) % hosts.length;
        for (let attempt = 0; attempt < hosts.length; attempt += 1) {
            const host = hosts[(firstHost + attempt) % hosts.length];
            const image = await loadTopoTileAttempt(
                `https://${host}.tile.opentopomap.org/${zoom}/${wrappedX}/${tileY}.png`,
                8000
            );
            if (image) return image;
            if (attempt < hosts.length - 1) {
                await new Promise(resolve => window.setTimeout(resolve, 250 * (attempt + 1)));
            }
        }
        return null;
    }

    function cachedTopoTile(cache, zoom, tileX, tileY) {
        const tileCount = 2 ** zoom;
        if (tileY < 0 || tileY >= tileCount) return Promise.resolve(null);
        const wrappedX = ((tileX % tileCount) + tileCount) % tileCount;
        const key = `${zoom}/${wrappedX}/${tileY}`;
        if (!cache.has(key)) {
            const request = loadTopoTile(zoom, tileX, tileY).then(image => {
                if (!image) cache.delete(key);
                return image;
            });
            cache.set(key, request);
        }
        return cache.get(key);
    }

    async function loadTopoTiles(tileRequests, concurrency, cache = new Map()) {
        const images = new Array(tileRequests.length).fill(null);
        let nextIndex = 0;
        const worker = async () => {
            while (nextIndex < tileRequests.length) {
                const index = nextIndex;
                nextIndex += 1;
                const request = tileRequests[index];
                images[index] = await cachedTopoTile(cache, request.zoom, request.tileX, request.tileY);
            }
        };
        const workerCount = Math.min(Math.max(1, concurrency), tileRequests.length);
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
        return images;
    }

    async function loadTopoParentTile(request, cache) {
        const maximumLevels = Math.min(3, request.zoom);
        for (let levels = 1; levels <= maximumLevels; levels += 1) {
            const divisor = 2 ** levels;
            const parentZoom = request.zoom - levels;
            const parentTileX = Math.floor(request.tileX / divisor);
            const parentTileY = Math.floor(request.tileY / divisor);
            const image = await cachedTopoTile(cache, parentZoom, parentTileX, parentTileY);
            if (!image) continue;
            const sourceSize = 256 / divisor;
            return {
                image,
                sourceX: (request.tileX - (parentTileX * divisor)) * sourceSize,
                sourceY: (request.tileY - (parentTileY * divisor)) * sourceSize,
                sourceSize
            };
        }
        return null;
    }

    async function loadTopoParentTiles(tileRequests, concurrency, cache) {
        const replacements = new Array(tileRequests.length).fill(null);
        let nextIndex = 0;
        const worker = async () => {
            while (nextIndex < tileRequests.length) {
                const index = nextIndex;
                nextIndex += 1;
                replacements[index] = await loadTopoParentTile(tileRequests[index], cache);
            }
        };
        const workerCount = Math.min(Math.max(1, concurrency), tileRequests.length);
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
        return replacements;
    }

    function drawTopoFallback(context, width, height) {
        context.save();
        context.strokeStyle = '#b5aa83';
        context.lineWidth = 2;
        for (let index = 0; index < 10; index += 1) {
            const baseY = 42 + (index * 62);
            context.beginPath();
            context.moveTo(-20, baseY);
            context.bezierCurveTo(width * .22, baseY - 70, width * .46, baseY + 75, width * .68, baseY - 10);
            context.bezierCurveTo(width * .8, baseY - 55, width * .91, baseY + 25, width + 20, baseY - 20);
            context.stroke();
        }
        context.restore();
    }

    async function createTopoMap(rows) {
        const receiverRow = rows.find(item => Number.isFinite(item.receiverLatitude) && Number.isFinite(item.receiverLongitude));
        const sites = reportSites(rows);
        if (!receiverRow || !sites.length) return { dataUrl: null, sites, tilesLoaded: 0 };

        const canvas = document.createElement('canvas');
        canvas.width = 1400;
        canvas.height = 620;
        const context = canvas.getContext('2d');
        const receiver = { latitude: receiverRow.receiverLatitude, longitude: receiverRow.receiverLongitude };
        const geographicPoints = [receiver, ...sites];
        const padding = 78;
        let zoom = 2;
        for (let candidate = 12; candidate >= 2; candidate -= 1) {
            const projected = geographicPoints.map(point => topoWorldPoint(point.latitude, point.longitude, candidate));
            const spanX = Math.max(...projected.map(point => point.x)) - Math.min(...projected.map(point => point.x));
            const spanY = Math.max(...projected.map(point => point.y)) - Math.min(...projected.map(point => point.y));
            if (spanX <= canvas.width - (padding * 2) && spanY <= canvas.height - (padding * 2)) {
                zoom = candidate;
                break;
            }
        }

        const projected = geographicPoints.map(point => topoWorldPoint(point.latitude, point.longitude, zoom));
        const minX = Math.min(...projected.map(point => point.x));
        const maxX = Math.max(...projected.map(point => point.x));
        const minY = Math.min(...projected.map(point => point.y));
        const maxY = Math.max(...projected.map(point => point.y));
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;
        const topLeftX = centerX - (canvas.width / 2);
        const topLeftY = centerY - (canvas.height / 2);

        context.fillStyle = '#e8e3d2';
        context.fillRect(0, 0, canvas.width, canvas.height);
        drawTopoFallback(context, canvas.width, canvas.height);
        const firstTileX = Math.floor(topLeftX / 256);
        const lastTileX = Math.floor((topLeftX + canvas.width) / 256);
        const firstTileY = Math.floor(topLeftY / 256);
        const lastTileY = Math.floor((topLeftY + canvas.height) / 256);
        const tileRequests = [];
        for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
            for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
                tileRequests.push({ zoom, tileX, tileY });
            }
        }
        const iosPreview = needsIosHtmlPdfPreview();
        const tileCache = new Map();
        const tileImages = await loadTopoTiles(tileRequests, iosPreview ? 2 : 6, tileCache);
        const missingTileRequests = tileRequests.filter((_, index) => !tileImages[index]);
        const parentTiles = missingTileRequests.length
            ? await loadTopoParentTiles(missingTileRequests, iosPreview ? 1 : 3, tileCache)
            : [];
        let tilesLoaded = 0;
        tileImages.forEach((image, index) => {
            if (!image) return;
            tilesLoaded += 1;
            const request = tileRequests[index];
            context.drawImage(image, (request.tileX * 256) - topLeftX, (request.tileY * 256) - topLeftY, 256, 256);
        });
        parentTiles.forEach((replacement, index) => {
            if (!replacement) return;
            tilesLoaded += 1;
            const request = missingTileRequests[index];
            context.drawImage(
                replacement.image,
                replacement.sourceX,
                replacement.sourceY,
                replacement.sourceSize,
                replacement.sourceSize,
                (request.tileX * 256) - topLeftX,
                (request.tileY * 256) - topLeftY,
                256,
                256
            );
        });

        const mapPoint = point => {
            const world = topoWorldPoint(point.latitude, point.longitude, zoom);
            return { x: world.x - topLeftX, y: world.y - topLeftY };
        };
        const receiverPoint = mapPoint(receiver);
        context.save();
        context.lineWidth = 2;
        context.strokeStyle = 'rgba(10, 96, 132, .72)';
        context.setLineDash([9, 7]);
        sites.forEach(site => {
            const point = mapPoint(site);
            context.beginPath();
            context.moveTo(receiverPoint.x, receiverPoint.y);
            context.lineTo(point.x, point.y);
            context.stroke();
        });
        context.restore();

        sites.forEach((site, index) => {
            const point = mapPoint(site);
            context.beginPath();
            context.arc(point.x, point.y, 15, 0, Math.PI * 2);
            context.fillStyle = '#087eaa';
            context.fill();
            context.lineWidth = 3;
            context.strokeStyle = '#ffffff';
            context.stroke();
            context.fillStyle = '#ffffff';
            context.font = 'bold 16px Arial';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(String(index + 1), point.x, point.y + 1);
        });

        context.beginPath();
        context.arc(receiverPoint.x, receiverPoint.y, 19, 0, Math.PI * 2);
        context.fillStyle = '#dc2626';
        context.fill();
        context.lineWidth = 4;
        context.strokeStyle = '#ffffff';
        context.stroke();
        context.beginPath();
        context.arc(receiverPoint.x, receiverPoint.y, 6, 0, Math.PI * 2);
        context.fillStyle = '#ffffff';
        context.fill();
        context.font = 'bold 17px Arial';
        context.textAlign = 'left';
        context.fillStyle = '#7f1d1d';
        context.fillText('Receiver', receiverPoint.x + 25, receiverPoint.y - 20);

        context.fillStyle = 'rgba(255,255,255,.9)';
        context.fillRect(0, canvas.height - 31, canvas.width, 31);
        context.fillStyle = '#263238';
        context.font = '14px Arial';
        context.textAlign = 'left';
        const attribution = tilesLoaded
            ? 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)'
            : 'Topographic background unavailable — locally generated fallback';
        context.fillText(attribution, 12, canvas.height - 10);

        return { dataUrl: canvas.toDataURL('image/jpeg', 0.9), sites, tilesLoaded };
    }

    function pdfText(value) {
        return String(value ?? '')
            .replace(/[–—]/g, '-')
            .replace(/…/g, '...')
            .replace(/[’‘]/g, "'")
            .replace(/\u202f/g, ' ');
    }

    function pdfShortText(documentPdf, value, maximumWidth) {
        const original = pdfText(value);
        if (documentPdf.getTextWidth(original) <= maximumWidth) return original;
        let shortened = original;
        while (shortened.length > 2 && documentPdf.getTextWidth(`${shortened}...`) > maximumWidth) shortened = shortened.slice(0, -1);
        return `${shortened}...`;
    }

    function addPdfSectionHeader(documentPdf, title, subtitle = '') {
        documentPdf.setFont('helvetica', 'bold');
        documentPdf.setFontSize(15);
        documentPdf.setTextColor(33, 52, 72);
        documentPdf.text(pdfText(title), 12, 16);
        if (subtitle) {
            documentPdf.setFont('helvetica', 'normal');
            documentPdf.setFontSize(8.5);
            documentPdf.setTextColor(95, 107, 122);
            documentPdf.text(pdfText(subtitle), 12, 21);
        }
        documentPdf.setDrawColor(21, 151, 197);
        documentPdf.setLineWidth(0.8);
        documentPdf.line(12, 24, 285, 24);
    }

    function addPdfTablePages(documentPdf, title, subtitle, columns, dataRows) {
        if (!dataRows.length) return;
        let pageRow = 0;
        let y = 31;
        const rowHeight = 9.2;
        const drawHeader = () => {
            addPdfSectionHeader(documentPdf, title, subtitle);
            let x = 12;
            documentPdf.setFont('helvetica', 'bold');
            documentPdf.setFontSize(7.5);
            documentPdf.setTextColor(255, 255, 255);
            columns.forEach(column => {
                documentPdf.setFillColor(47, 69, 95);
                documentPdf.rect(x, 27, column.width, 7, 'F');
                documentPdf.text(pdfShortText(documentPdf, column.label, column.width - 2.4), x + 1.2, 31.5);
                x += column.width;
            });
            y = 34;
        };
        documentPdf.addPage('a4', 'landscape');
        drawHeader();
        dataRows.forEach((row, index) => {
            if (y + rowHeight > 199) {
                documentPdf.addPage('a4', 'landscape');
                pageRow = 0;
                drawHeader();
            }
            let x = 12;
            const background = pageRow % 2 ? [247, 249, 252] : [255, 255, 255];
            columns.forEach(column => {
                documentPdf.setFillColor(...background);
                documentPdf.setDrawColor(220, 226, 234);
                documentPdf.rect(x, y, column.width, rowHeight, 'FD');
                const values = pdfText(column.value(row, index)).split('\n').slice(0, 2);
                documentPdf.setFont('helvetica', column.bold ? 'bold' : 'normal');
                documentPdf.setFontSize(7.3);
                documentPdf.setTextColor(39, 49, 65);
                values.forEach((line, lineIndex) => {
                    documentPdf.text(pdfShortText(documentPdf, line, column.width - 2.6), x + 1.3, y + 3.5 + (lineIndex * 3.2));
                });
                x += column.width;
            });
            y += rowHeight;
            pageRow += 1;
        });
    }

    function addPdfSignalPages(documentPdf, rows, signalUnit = selectedSignalUnit()) {
        const unitLabel = signalUnitLabel(signalUnit);
        const signalRows = rows.filter(item => Number.isFinite(item.signal)).sort((a, b) => a.frequency - b.frequency);
        if (!signalRows.length) return;
        const rowsPerColumn = 28;
        const rowsPerPage = rowsPerColumn * 2;
        for (let start = 0; start < signalRows.length; start += rowsPerPage) {
            documentPdf.addPage('a4', 'landscape');
            addPdfSectionHeader(documentPdf, 'Received signal levels', 'Current signal sorted by frequency; Best is the best stored level.');
            signalRows.slice(start, start + rowsPerPage).forEach((item, localIndex) => {
                const column = Math.floor(localIndex / rowsPerColumn);
                const row = localIndex % rowsPerColumn;
                const x = 12 + (column * 139);
                const y = 30 + (row * 5.8);
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setFontSize(7.5);
                documentPdf.setTextColor(42, 51, 65);
                documentPdf.text(pdfShortText(documentPdf, `${item.frequency.toFixed(3)}  ${item.ps || 'No PS'}`, 43), x, y + 3.3);
                documentPdf.setFillColor(228, 233, 240);
                documentPdf.roundedRect(x + 45, y + 1.1, 54, 2.8, 1.2, 1.2, 'F');
                const barWidth = Math.max(0.8, Math.min(54, (Math.max(0, item.signal) / 100) * 54));
                const color = item.signal < 35 ? [220, 38, 38] : item.signal < 50 ? [245, 158, 11] : [22, 163, 74];
                documentPdf.setFillColor(...color);
                documentPdf.roundedRect(x + 45, y + 1.1, barWidth, 2.8, 1.2, 1.2, 'F');
                documentPdf.setFont('helvetica', 'bold');
                documentPdf.text(`${formattedSignalValue(item.signal, signalUnit)} ${unitLabel}`, x + 102, y + 3.3);
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setTextColor(98, 110, 126);
                documentPdf.text(`Best ${formattedSignalValue(item.bestSignal, signalUnit)}`, x + 119, y + 3.3);
            });
        }
    }

    function addPdfBandSurveyPage(documentPdf, rows, signalUnit = selectedSignalUnit()) {
        if (!rows.length || !hasBandSurveyMeasurements(rows)) return;
        const unitLabel = signalUnitLabel(signalUnit);
        documentPdf.addPage('a4', 'landscape');
        addPdfSectionHeader(
            documentPdf,
            'FM band activity survey',
            `Recent occupancy across the complete band, calculated from up to the last ${BAND_SURVEY_RECENT_WINDOW} passes.`
        );
        const measuredRows = rows.filter(item => item.measured);
        const quietest = quietestBandSurveyRows(rows);
        documentPdf.setFillColor(247, 249, 252);
        documentPdf.setDrawColor(217, 224, 234);
        documentPdf.roundedRect(12, 28, 273, 16, 2, 2, 'FD');
        documentPdf.setFont('helvetica', 'bold');
        documentPdf.setFontSize(8.5);
        documentPdf.setTextColor(39, 49, 65);
        documentPdf.text(`Measured channels: ${measuredRows.length} / ${rows.length}`, 15, 33);
        documentPdf.setFont('helvetica', 'normal');
        documentPdf.setFontSize(7.3);
        const quietestLabels = quietest.map(item => `${item.frequency.toFixed(1)} (${formattedSignalValue(bandSurveyRecentAverage(item), signalUnit)} ${unitLabel})`);
        const quietestLines = quietestLabels.length
            ? [quietestLabels.slice(0, 5).join('  ·  '), quietestLabels.slice(5).join('  ·  ')].filter(Boolean)
            : ['No quiet frequency has been measured yet.'];
        quietestLines.forEach((line, index) => {
            const prefix = index === 0 ? 'Quietest measured channels: ' : '';
            documentPdf.text(pdfShortText(documentPdf, `${prefix}${line}`, 265), 15, 37.5 + (index * 3.4));
        });

        const legend = [
            ['quiet', 'Recently quiet', [220, 252, 231]],
            ['medium', 'Occasional', [254, 243, 199]],
            ['active', 'Persistent / intermittent station', [255, 237, 213]],
            ['occupied', 'Confirmed persistent station', [254, 226, 226]],
            ['unmeasured', 'Not measured', [238, 242, 247]]
        ];
        let legendX = 13;
        legend.forEach(([, label, color]) => {
            documentPdf.setFillColor(...color);
            documentPdf.setDrawColor(203, 213, 225);
            documentPdf.roundedRect(legendX, 46, 4, 4, 0.7, 0.7, 'FD');
            documentPdf.setFont('helvetica', 'normal');
            documentPdf.setFontSize(7);
            documentPdf.setTextColor(72, 84, 101);
            documentPdf.text(label, legendX + 5.5, 49.1);
            legendX += documentPdf.getTextWidth(label) + 13;
        });

        const columns = 10;
        const gap = 1.2;
        const cellWidth = (273 - ((columns - 1) * gap)) / columns;
        const cellHeight = 6.7;
        const gridTop = 53;
        const colors = {
            quiet: [220, 252, 231],
            medium: [254, 243, 199],
            active: [255, 237, 213],
            occupied: [254, 226, 226],
            unmeasured: [238, 242, 247]
        };
        rows.forEach((item, index) => {
            const column = index % columns;
            const row = Math.floor(index / columns);
            const x = 12 + (column * (cellWidth + gap));
            const y = gridTop + (row * cellHeight);
            documentPdf.setFillColor(...colors[bandSurveyTone(item)]);
            documentPdf.setDrawColor(203, 213, 225);
            documentPdf.roundedRect(x, y, cellWidth, cellHeight - 0.7, 0.8, 0.8, 'FD');
            documentPdf.setFont('helvetica', 'bold');
            documentPdf.setFontSize(6.8);
            documentPdf.setTextColor(35, 49, 66);
            documentPdf.text(item.frequency.toFixed(1), x + 1.1, y + 2.6);
            documentPdf.setFont('helvetica', 'normal');
            documentPdf.setFontSize(6.1);
            documentPdf.setTextColor(77, 91, 109);
            const recentLabel = item.measured
                ? `${formattedSignalValue(bandSurveyRecentAverage(item), signalUnit)} ${unitLabel} · ${bandSurveyOccupancyPercent(item)}%`
                : 'Not measured';
            documentPdf.text(pdfShortText(documentPdf, recentLabel, cellWidth - 2.2), x + 1.1, y + 5.1);
            if (item.station) {
                documentPdf.setFont('helvetica', 'bold');
                documentPdf.setTextColor(153, 27, 27);
                documentPdf.text('S', x + cellWidth - 2.2, y + 2.6);
            }
        });
    }

    async function exportPdfReport() {
        const rows = exportableResultRows();
        const bandSurveyRows = fullBandSurveyRows();
        const reportSignalUnit = selectedSignalUnit();
        const reportSignalLabel = signalUnitLabel(reportSignalUnit);
        if (!rows.length && !hasBandSurveyMeasurements(bandSurveyRows)) return notify('No station or band-survey measurement is available for the PDF report.');
        const previewWindow = window.open('', '_blank');
        if (!previewWindow) return notify('The PDF preview was blocked by the browser. Please allow pop-ups and try again.');
        previewWindow.document.open();
        previewWindow.document.write('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>FM Scan Monitor - Preparing PDF</title><style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#20242b;color:#eef2f6;font:15px Arial,sans-serif}.loading{text-align:center}.spinner{width:38px;height:38px;margin:0 auto 16px;border:4px solid #ffffff30;border-top-color:#28a8d7;border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}</style></head><body><div class="loading"><div class="spinner"></div><strong>Preparing PDF report…</strong><p>Loading topographic map</p></div></body></html>');
        previewWindow.document.close();
        const button = document.getElementById(`${PLUGIN_ID}-pdf`);
        const label = button?.querySelector('.fsm-toolbar-label');
        const originalLabel = label?.textContent || 'PDF';
        if (button) button.disabled = true;
        if (label) label.textContent = '...';
        try {
            if (needsIosHtmlPdfPreview()) {
                const topoMap = await createTopoMap(rows);
                buildLegacyPrintableReport(previewWindow, rows, topoMap);
                return;
            }
            const [JsPdf, topoMap] = await Promise.all([loadPdfLibrary(), createTopoMap(rows)]);
            const documentPdf = new JsPdf({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
            const generatedAt = new Date();
            const rdsCount = rows.filter(hasConfirmedRds).length;
            const knownRows = rows.filter(item => item.transmitterSite || Number.isFinite(item.transmitterLatitude));
            const distanceRows = rows.filter(item => Number.isFinite(item.distanceKm));
            const signalRows = rows.filter(item => Number.isFinite(item.signal));
            const closest = [...distanceRows].sort((a, b) => a.distanceKm - b.distanceKm)[0];
            const farthest = [...distanceRows].sort((a, b) => b.distanceKm - a.distanceKm)[0];
            const strongest = [...signalRows].sort((a, b) => b.signal - a.signal)[0];
            const filterElement = document.getElementById(`${PLUGIN_ID}-filter`);
            const sortElement = document.getElementById(`${PLUGIN_ID}-sort`);
            const filterLabel = filterElement?.selectedOptions?.[0]?.textContent || '-';
            const sortLabel = sortElement?.selectedOptions?.[0]?.textContent || '-';

            documentPdf.setProperties({
                title: 'FM Scan Monitor - Detailed FM reception report',
                subject: 'Received FM stations and transmitters',
                author: 'Aurel',
                creator: 'FM Scan Monitor by Aurel 0.9.30'
            });
            documentPdf.setFont('helvetica', 'bold');
            documentPdf.setFontSize(20);
            documentPdf.setTextColor(25, 44, 66);
            documentPdf.text('FM Scan Monitor', 12, 15);
            documentPdf.setFont('helvetica', 'normal');
            documentPdf.setFontSize(9);
            documentPdf.setTextColor(91, 103, 120);
            documentPdf.text('by Aurel · Detailed FM reception report', 12, 21);
            documentPdf.text(`Generated on ${pdfText(reportDate(generatedAt))}`, 285, 15, { align: 'right' });
            documentPdf.text(`Scan started: ${pdfText(reportDate(state.startedAt))}`, 285, 20, { align: 'right' });
            documentPdf.setDrawColor(21, 151, 197);
            documentPdf.setLineWidth(0.8);
            documentPdf.line(12, 24, 285, 24);

            const summaries = [
                ['Exported stations', rows.length],
                ['With RDS', rdsCount],
                ['Identified results', knownRows.length],
                ['Mapped locations', topoMap.sites.length],
                ['Scan cycles', state.cycles]
            ];
            summaries.forEach((summary, index) => {
                const x = 12 + (index * 54.6);
                documentPdf.setFillColor(247, 249, 252);
                documentPdf.setDrawColor(217, 224, 234);
                documentPdf.roundedRect(x, 28, 50.5, 15, 2, 2, 'FD');
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setFontSize(7);
                documentPdf.setTextColor(100, 112, 130);
                documentPdf.text(pdfText(summary[0]).toUpperCase(), x + 2.5, 33);
                documentPdf.setFont('helvetica', 'bold');
                documentPdf.setFontSize(14);
                documentPdf.setTextColor(17, 126, 165);
                documentPdf.text(String(summary[1]), x + 2.5, 40);
            });

            const highlights = [
                ['Closest', closest ? `${closest.transmitterSite || closest.ps || closest.frequency.toFixed(3)} - ${closest.distanceKm.toFixed(0)} km` : '-'],
                ['Farthest', farthest ? `${farthest.transmitterSite || farthest.ps || farthest.frequency.toFixed(3)} - ${farthest.distanceKm.toFixed(0)} km` : '-'],
                ['Strongest current signal', strongest ? `${strongest.ps || strongest.frequency.toFixed(3)} - ${formattedSignalValue(strongest.signal, reportSignalUnit)} ${reportSignalLabel}` : '-']
            ];
            highlights.forEach((highlight, index) => {
                const x = 12 + (index * 91);
                documentPdf.setFillColor(239, 247, 251);
                documentPdf.roundedRect(x, 47, 87, 14, 2, 2, 'F');
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setFontSize(7);
                documentPdf.setTextColor(79, 100, 118);
                documentPdf.text(pdfText(highlight[0]).toUpperCase(), x + 2.5, 52);
                documentPdf.setFont('helvetica', 'bold');
                documentPdf.setFontSize(9);
                documentPdf.setTextColor(32, 52, 73);
                documentPdf.text(pdfShortText(documentPdf, highlight[1], 81), x + 2.5, 58);
            });

            documentPdf.setFont('helvetica', 'bold');
            documentPdf.setFontSize(12);
            documentPdf.setTextColor(35, 53, 75);
            documentPdf.text('Topographic map of identified transmitters', 12, 68);
            if (topoMap.dataUrl) {
                documentPdf.addImage(topoMap.dataUrl, 'JPEG', 12, 72, 273, 121, undefined, 'FAST');
            } else {
                documentPdf.setFillColor(248, 245, 233);
                documentPdf.setDrawColor(211, 180, 112);
                documentPdf.roundedRect(12, 72, 273, 121, 3, 3, 'FD');
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setFontSize(11);
                documentPdf.setTextColor(126, 88, 17);
                documentPdf.text('Map unavailable: no geolocated transmitter in the displayed results.', 148.5, 132, { align: 'center' });
            }
            documentPdf.setFont('helvetica', 'normal');
            documentPdf.setFontSize(7.5);
            documentPdf.setTextColor(91, 103, 120);
            documentPdf.text(pdfShortText(documentPdf, `View: ${filterLabel} | Sort: ${sortLabel} | Minimum distance: ${state.minimumDistanceKm || 0} km | Signal unit: ${reportSignalLabel}`, 273), 12, 198);

            const siteColumns = [
                { label: '#', width: 10, bold: true, value: (_, index) => index + 1 },
                { label: 'Transmitter location', width: 62, bold: true, value: site => `${site.site}\n${site.country ? transmitterCountryName(site.country) : ''}` },
                { label: 'Stations', width: 64, value: site => [...site.stations].join(', ') || '-' },
                { label: 'Distance / azimuth', width: 38, value: site => `${Number.isFinite(site.distanceKm) ? `${site.distanceKm.toFixed(0)} km` : '-'}\n${Number.isFinite(site.azimuthDeg) ? `${site.azimuthDeg.toFixed(0)}°` : '-'}` },
                { label: 'ERP / polarization', width: 36, value: site => `${Number.isFinite(site.powerKw) ? `${site.powerKw} kW` : '-'}\n${site.polarization || '-'}` },
                { label: 'Estimated coordinates', width: 55, value: site => `${site.latitude.toFixed(5)}\n${site.longitude.toFixed(5)}` }
            ];
            addPdfTablePages(documentPdf, 'Locations shown on the map', 'Coordinates are estimated from the receiver QTH, distance and azimuth.', siteColumns, topoMap.sites);
            addPdfBandSurveyPage(documentPdf, bandSurveyRows, reportSignalUnit);
            addPdfSignalPages(documentPdf, rows, reportSignalUnit);

            const detailColumns = [
                { label: 'Frequency', width: 20, bold: true, value: item => item.frequency.toFixed(3) },
                { label: 'Station / PI', width: 31, bold: true, value: item => `${item.ps || 'No PS'}\n${item.pi || '----'}` },
                { label: 'Transmitter location', width: 62, value: item => `${item.transmitterSite || 'Unidentified'}\n${item.transmitterCountry ? transmitterCountryName(item.transmitterCountry) : (item.transmitterName || '')}` },
                { label: 'Distance / azimuth', width: 30, value: item => `${Number.isFinite(item.distanceKm) ? `${item.distanceKm.toFixed(0)} km` : '-'}\n${Number.isFinite(item.azimuthDeg) ? `${item.azimuthDeg.toFixed(0)}°` : '-'}` },
                { label: `Signal / Best (${reportSignalLabel})`, width: 29, value: item => `${formattedSignalValue(item.signal, reportSignalUnit)}\n${formattedSignalValue(item.bestSignal, reportSignalUnit)}` },
                { label: 'ERP / pol.', width: 27, value: item => `${Number.isFinite(item.transmitterPowerKw) ? `${item.transmitterPowerKw} kW` : '-'}\n${item.transmitterPolarization || '-'}` },
                { label: 'Detections', width: 18, value: item => item.detections ?? 0 },
                { label: 'Last reception', width: 48, value: item => reportDate(item.lastSeen) }
            ];
            addPdfTablePages(documentPdf, 'Detailed station and transmitter list', 'Results match the filters and sorting active at export time.', detailColumns, rows);

            const pageCount = documentPdf.getNumberOfPages();
            for (let page = 1; page <= pageCount; page += 1) {
                documentPdf.setPage(page);
                documentPdf.setDrawColor(220, 226, 234);
                documentPdf.line(12, 203, 285, 203);
                documentPdf.setFont('helvetica', 'normal');
                documentPdf.setFontSize(7);
                documentPdf.setTextColor(103, 114, 129);
                documentPdf.text('FM Scan Monitor by Aurel 0.9.30 - Report generated locally', 12, 207);
                documentPdf.text(`${page} / ${pageCount}`, 285, 207, { align: 'right' });
            }
            const pdfBlob = documentPdf.output('blob');
            const pdfUrl = URL.createObjectURL(pdfBlob);
            previewWindow.location.replace(pdfUrl);
            window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 2 * 60 * 60 * 1000);
        } catch (error) {
            console.error('FM Scan Monitor PDF export:', error);
            if (!previewWindow.closed) {
                previewWindow.document.body.innerHTML = `<div style="margin:0;display:grid;place-items:center;min-height:100vh;background:#20242b;color:#fff;font:15px Arial,sans-serif"><div><h1>The PDF report could not be created</h1><p>${escapeHtml(error.message || error)}</p></div></div>`;
            }
            notify(`PDF generation failed: ${error.message || error}`);
        } finally {
            if (button) button.disabled = false;
            if (label) label.textContent = originalLabel;
        }
    }

    function csvCell(value) {
        let text = String(value ?? '');
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    }

    function exportCsv() {
        const reportSignalUnit = selectedSignalUnit();
        const reportSignalLabel = signalUnitLabel(reportSignalUnit);
        const csvSignal = value => {
            const converted = convertedSignalValue(value, reportSignalUnit);
            return Number.isFinite(converted) ? converted.toFixed(2) : '';
        };
        const header = ['Frequency MHz', 'PI', 'PS', 'Transmitter', 'Transmitter site', 'Country', 'Distance km', 'Azimuth deg', 'ERP kW', 'Polarization', 'Transmitter latitude (estimated)', 'Transmitter longitude (estimated)', `Signal ${reportSignalLabel}`, `Best signal ${reportSignalLabel}`, 'Stereo', 'RDS', 'First seen', 'Last seen', 'Detections'];
        const rows = exportableResultRows().map(item => [item.frequency.toFixed(3), item.pi, item.ps, item.transmitterName, item.transmitterSite, item.transmitterCountry, Number.isFinite(item.distanceKm) ? item.distanceKm : '', Number.isFinite(item.azimuthDeg) ? item.azimuthDeg : '', Number.isFinite(item.transmitterPowerKw) ? item.transmitterPowerKw : '', item.transmitterPolarization, Number.isFinite(item.transmitterLatitude) ? item.transmitterLatitude : '', Number.isFinite(item.transmitterLongitude) ? item.transmitterLongitude : '', csvSignal(item.signal), csvSignal(item.bestSignal), item.stereo, item.rds, item.firstSeen, item.lastSeen, item.detections]);
        const bandHeader = ['Frequency MHz', 'Activity', `Recent average signal ${reportSignalLabel}`, 'Recent samples', 'Recent above-threshold samples', 'Recent occupancy %', `Historical average signal ${reportSignalLabel}`, `Minimum signal ${reportSignalLabel}`, `Maximum signal ${reportSignalLabel}`, `Latest signal ${reportSignalLabel}`, 'Historical samples', 'Historical above-threshold samples', 'Last measured'];
        const bandRows = fullBandSurveyRows().map(item => [
            item.frequency.toFixed(3),
            item.activity,
            item.measured ? csvSignal(bandSurveyRecentAverage(item)) : '',
            item.recentSamples,
            item.recentAboveThresholdSamples,
            item.measured ? bandSurveyOccupancyPercent(item) : '',
            item.measured ? csvSignal(item.averageSignal) : '',
            item.measured ? csvSignal(item.minimumSignal) : '',
            item.measured ? csvSignal(item.maximumSignal) : '',
            item.measured ? csvSignal(item.currentSignal) : '',
            item.samples,
            item.aboveThresholdSamples,
            item.lastMeasured || ''
        ]);
        const csv = [header, ...rows, [], ['FM band activity survey'], bandHeader, ...bandRows]
            .map(row => row.map(csvCell).join(','))
            .join('\r\n');
        const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `fm-scan-monitor-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function notify(message) {
        if (typeof window.sendToast === 'function') window.sendToast('warning', 'FM Scan Monitor', message, false, false);
        else window.alert(message);
    }

    function init() {
        if (document.getElementById(`${PLUGIN_ID}-root`)) return;
        injectAssets();
        buildInterface();
        ensureHeaderShortcut();
        ensureTunerStatusControl();
        bindInterface();
        observeTunerControls();
        window.addEventListener('keydown', blockTunerShortcutsDuringScan, true);
        renderResults();
        updateStatus();
        if (!publicControlCountdownTimer) {
            publicControlCountdownTimer = window.setInterval(updatePublicControlCountdown, 250);
        }
        connectBackend();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
