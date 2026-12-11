const Applet = imports.ui.applet;
const PopupMenu = imports.ui.popupMenu;
const St = imports.gi.St;
const GLib = imports.gi.GLib;
const Lang = imports.lang;
const Util = imports.misc.util;

// === PATHS ===
const CPU_MIN   = "/sys/devices/system/cpu/cpu0/cpufreq/scaling_min_freq";
const CPU_MAX   = "/sys/devices/system/cpu/cpu0/cpufreq/scaling_max_freq";
const CPU_EPP   = "/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference";
const CPU_EPP_ALL = "/sys/devices/system/cpu/cpu*/cpufreq/energy_performance_preference";
const CPU_GOV   = "/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor";
const CPU_GOV_ALL = "/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor";
const CPU_STATUS = "/sys/devices/system/cpu/amd_pstate/status";
const ACPI_CALL = "/proc/acpi/call";

// === RANGES ===
const TDP_MIN = 4;
const TDP_MAX = 30;
const TDP_RANGE = TDP_MAX - TDP_MIN;
const GPU_MODES = ["low", "auto", "high"];
const CPU_FREQ_MIN = 400;
const CPU_FREQ_MAX = 5132;
const CPU_FREQ_RANGE = CPU_FREQ_MAX - CPU_FREQ_MIN;
const EPP_MODES = ["power", "balance_power", "balance_performance", "performance"];
const GOV_MODES = ["powersave", "schedutil", "performance"];
const TEMP_MIN = 50;
const TEMP_MAX = 90;
const TEMP_RANGE = TEMP_MAX - TEMP_MIN;
const TEMP_DEFAULT = 70;

// === INSTALL ===
const SUDOERS_FILE = "/etc/sudoers.d/onexpower";

// === APPLET DIR ===
const APPLET_DIR = GLib.get_home_dir() + "/.local/share/cinnamon/applets/Onexpower-G1_Edition@RFMG";

class OnexpowerApplet extends Applet.IconApplet {
    constructor(metadata, orientation, panel_height, instanceId) {
        super(orientation);
        this.set_applet_icon_symbolic_name("icon-symbolic");

        this._gpuPerfPath = this._findGpuCard() + "/power_dpm_force_performance_level";

        this._cpuMode = "active";
        try {
            let [ok, val] = GLib.file_get_contents(CPU_STATUS);
            this._cpuMode = new TextDecoder().decode(val).trim();
        } catch(e) {}

        this._cpuPerfModes = (this._cpuMode === "active") ? EPP_MODES : GOV_MODES;
        this._cpuPerfCount = this._cpuPerfModes.length;

        this._tdpAdvanced = false;
        this._cpuAdvanced = false;
        this._snapping = false;

        this._tdpAvg = 15;
        this._tdpSustained = 15;
        this._tdpBoost = 15;
        this._tempC = TEMP_DEFAULT;
        this._gpuMode = "auto";
        this._cpuMinMhz = 400;
        this._cpuMaxMhz = 5132;
        this._cpuPerfMode = "performance";

        // === PROMPT STATE ===
        this._acpiCallMissing = !GLib.file_test(ACPI_CALL, GLib.FileTest.EXISTS);
        this._opmodeGuided = (this._cpuMode === "guided");
        this._opmodePromptDismissed = GLib.file_test(APPLET_DIR + "/.opmode_dismissed", GLib.FileTest.EXISTS);

        this._readCurrentValues();

        this._tooltipTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => {
            this._updateTooltip();
            return true;
        });
        this._updateTooltip();

        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        this.menu.connect("open-state-changed", Lang.bind(this, function(menu, isOpen) {
            if (isOpen) {
                this._readCurrentValues();
                this._updateSliderPositions();
                this._updateLabels();
                this._applyAllAdvancedStates();
                this._checkAcpiCall();
                this._checkOpMode();
            }
        }));

        // --- TDP AVERAGE ---
        this._tdpAvgLabel = new St.Label({ text: "TDP Average: " + this._tdpAvg + "W" });
        this._tdpAvgLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._tdpAvgLabelItem.addActor(this._tdpAvgLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._tdpAvgLabelItem);

        this._tdpAvgSlider = new PopupMenu.PopupSliderMenuItem(this._wattsToSlider(this._tdpAvg));
        this._tdpAvgSlider.connect("value-changed", Lang.bind(this, this._onTdpAvgChanged));
        this.menu.addMenuItem(this._tdpAvgSlider);

        // --- TDP ADVANCED TOGGLE ---
        this._tdpAdvSwitch = new PopupMenu.PopupSwitchMenuItem("Advanced TDP Options", false);
        this._tdpAdvSwitch.connect("toggled", Lang.bind(this, this._onTdpAdvancedToggled));
        this.menu.addMenuItem(this._tdpAdvSwitch);

        // --- TDP SUSTAINED ---
        this._tdpSusLabel = new St.Label({ text: "TDP Sustained: " + this._tdpSustained + "W" });
        this._tdpSusLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._tdpSusLabelItem.addActor(this._tdpSusLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._tdpSusLabelItem);

        this._tdpSusSlider = new PopupMenu.PopupSliderMenuItem(this._wattsToSlider(this._tdpSustained));
        this._tdpSusSlider.connect("value-changed", Lang.bind(this, this._onTdpSusChanged));
        this.menu.addMenuItem(this._tdpSusSlider);

        // --- TDP BOOST ---
        this._tdpBoostLabel = new St.Label({ text: "TDP Boost: " + this._tdpBoost + "W" });
        this._tdpBoostLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._tdpBoostLabelItem.addActor(this._tdpBoostLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._tdpBoostLabelItem);

        this._tdpBoostSlider = new PopupMenu.PopupSliderMenuItem(this._wattsToSlider(this._tdpBoost));
        this._tdpBoostSlider.connect("value-changed", Lang.bind(this, this._onTdpBoostChanged));
        this.menu.addMenuItem(this._tdpBoostSlider);

        // --- iGPU PERFORMANCE MODE ---
        this._gpuLabel = new St.Label({ text: "iGPU Performance Mode: " + this._gpuMode.capitalize() });
        this._gpuLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._gpuLabelItem.addActor(this._gpuLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._gpuLabelItem);

        let gpuIdx = GPU_MODES.indexOf(this._gpuMode);
        if (gpuIdx < 0) gpuIdx = 1;
        this._gpuSlider = new PopupMenu.PopupSliderMenuItem(gpuIdx / 2);
        this._gpuSlider.connect("value-changed", Lang.bind(this, this._onGpuModeChanged));
        this.menu.addMenuItem(this._gpuSlider);

        // --- CPU PERFORMANCE MODE ---
        this._cpuPerfLabel = new St.Label({ text: "CPU Performance Mode: " + this._cpuPerfMode });
        this._cpuPerfLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._cpuPerfLabelItem.addActor(this._cpuPerfLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._cpuPerfLabelItem);

        let cpuPerfIdx = this._cpuPerfModes.indexOf(this._cpuPerfMode);
        if (cpuPerfIdx < 0) cpuPerfIdx = this._cpuPerfCount - 1;
        this._cpuPerfSlider = new PopupMenu.PopupSliderMenuItem(cpuPerfIdx / (this._cpuPerfCount - 1));
        this._cpuPerfSlider.connect("value-changed", Lang.bind(this, this._onCpuPerfChanged));
        this.menu.addMenuItem(this._cpuPerfSlider);

        // --- CPU ADVANCED TOGGLE ---
        this._cpuAdvSwitch = new PopupMenu.PopupSwitchMenuItem("Advanced CPU Options", false);
        this._cpuAdvSwitch.connect("toggled", Lang.bind(this, this._onCpuAdvancedToggled));
        this.menu.addMenuItem(this._cpuAdvSwitch);

        // --- CPU MIN FREQ ---
        this._cpuMinLabel = new St.Label({ text: "CPU Minimum Freq: " + this._cpuMinMhz + " MHz" });
        this._cpuMinLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._cpuMinLabelItem.addActor(this._cpuMinLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._cpuMinLabelItem);

        this._cpuMinSlider = new PopupMenu.PopupSliderMenuItem(this._cpuFreqToSlider(this._cpuMinMhz));
        this._cpuMinSlider.connect("value-changed", Lang.bind(this, this._onCpuMinChanged));
        this.menu.addMenuItem(this._cpuMinSlider);

        // --- CPU MAX FREQ ---
        this._cpuMaxLabel = new St.Label({ text: "CPU Maximum Freq: " + this._cpuMaxMhz + " MHz" });
        this._cpuMaxLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._cpuMaxLabelItem.addActor(this._cpuMaxLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._cpuMaxLabelItem);

        this._cpuMaxSlider = new PopupMenu.PopupSliderMenuItem(this._cpuFreqToSlider(this._cpuMaxMhz));
        this._cpuMaxSlider.connect("value-changed", Lang.bind(this, this._onCpuMaxChanged));
        this.menu.addMenuItem(this._cpuMaxSlider);

        // --- TARGET TEMP (always visible) ---
        this._tempLabel = new St.Label({ text: "Target Temp: " + this._tempC + "\u00B0C" });
        this._tempLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._tempLabelItem.addActor(this._tempLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._tempLabelItem);

        this._tempSlider = new PopupMenu.PopupSliderMenuItem(this._tempToSlider(this._tempC));
        this._tempSlider.connect("value-changed", Lang.bind(this, this._onTempChanged));
        this.menu.addMenuItem(this._tempSlider);

        // --- STATUS ---
        this._statusLabel = new St.Label({ text: "" });
        this._statusItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._statusItem.addActor(this._statusLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._statusItem);

        // === ACPI CALL PROMPT (conditional) ===
        this._acpiPromptLabel = new St.Label({ text: "Make sure the ACPI_Call DKMS module is installed and loaded, or this applet will not work." });
        this._acpiPromptLabel.clipped = false;
        this._acpiPromptLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._acpiPromptLabelItem.addActor(this._acpiPromptLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._acpiPromptLabelItem);

        // === CPU OPMODE GUIDED PROMPT (conditional) ===
        this._opmodePromptLabel = new St.Label({ text: "Setting your APU's CPU DRIVER OPMODE to \"Guided\" is recommended, to enable more fine control options. You can use tools like TLP or TLP-GUI to do this." });
        this._opmodePromptLabel.clipped = false;
        this._opmodePromptLabelItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._opmodePromptLabelItem.addActor(this._opmodePromptLabel, { span: -1, expand: true });
        this.menu.addMenuItem(this._opmodePromptLabelItem);

        let opmodeDismissBtn = new St.Button({ label: "Dismiss Forever" });
        opmodeDismissBtn.connect("clicked", Lang.bind(this, function() {
            this._opmodePromptDismissed = true;
            GLib.file_set_contents(APPLET_DIR + "/.opmode_dismissed", "1");
            this._applyPromptVisibility();
        }));
        this._opmodeDismissBtnItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        this._opmodeDismissBtnItem.addActor(opmodeDismissBtn, { span: -1, expand: true });
        this.menu.addMenuItem(this._opmodeDismissBtnItem);

        // === BOTTOM BAR: Help + About ===
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        let helpBtn = new St.Button({ label: "Help" });
        helpBtn.connect("clicked", Lang.bind(this, function() {
            this._openFileInEditor(APPLET_DIR + "/Instructions.txt");
        }));
        let helpBtnItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        helpBtnItem.addActor(helpBtn, { span: -1, expand: true });
        this.menu.addMenuItem(helpBtnItem);

        let aboutBtn = new St.Button({ label: "About" });
        aboutBtn.connect("clicked", Lang.bind(this, function() {
            this.openAbout();
        }));
        let aboutBtnItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
        aboutBtnItem.addActor(aboutBtn, { span: -1, expand: true });
        this.menu.addMenuItem(aboutBtnItem);

        this._checkInstalled();
        this._applyAllAdvancedStates();
        this._applyPromptVisibility();

        // === APPLY SETTINGS ON STARTUP ===
        this._writeTDP(this._tdpAvg, this._tdpAvg, this._tdpAvg, this._tempC);
        this._run("echo auto | sudo tee " + this._gpuPerfPath + " > /dev/null");
        let cpuTarget = (this._cpuMode === "active") ? CPU_EPP_ALL : CPU_GOV_ALL;
        this._run("echo performance | sudo tee " + cpuTarget + " > /dev/null");
    }

    on_applet_clicked(event) {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        if (this._tooltipTimer) {
            GLib.source_remove(this._tooltipTimer);
        }
    }

    // === DYNAMIC GPU DETECTION ===
    _findGpuCard() {
        for (let i = 0; i < 8; i++) {
            let devPath = "/sys/class/drm/card" + i + "/device/device";
            try {
                let [ok, val] = GLib.file_get_contents(devPath);
                if (ok && new TextDecoder().decode(val).trim().toLowerCase() === "0x1900") {
                    return "/sys/class/drm/card" + i + "/device";
                }
            } catch(e) {}
        }
        return "/sys/class/drm/card0/device";
    }

    // === SELF-INSTALL ===
    _checkInstalled() {
        if (GLib.file_test(SUDOERS_FILE, GLib.FileTest.EXISTS)) return;
        let user = GLib.get_user_name();
        let rule = user + " ALL=(root) NOPASSWD: /usr/bin/tee\n";
        this._run("pkexec /bin/sh -c 'printf \"" + rule + "\" > " + SUDOERS_FILE + " && chmod 440 " + SUDOERS_FILE + "'");
        this._status("Permissions installed.");
    }

    // === OPEN FILE IN DEFAULT EDITOR ===
    _openFileInEditor(path) {
        Util.spawn(["xdg-open", path]);
    }

    // === CHECK ACPI CALL MODULE ===
    _checkAcpiCall() {
        this._acpiCallMissing = !GLib.file_test(ACPI_CALL, GLib.FileTest.EXISTS);
        this._applyPromptVisibility();
    }

    // === CHECK CPU OPMODE ===
    _checkOpMode() {
        try {
            let [ok, val] = GLib.file_get_contents(CPU_STATUS);
            let status = new TextDecoder().decode(val).trim();
            this._opmodeGuided = (status === "guided");
        } catch(e) {
            this._opmodeGuided = false;
        }
        this._applyPromptVisibility();
    }

    // === APPLY PROMPT VISIBILITY ===
    _applyPromptVisibility() {
        let showAcpi = this._acpiCallMissing;
        this._acpiPromptLabelItem.actor.visible = showAcpi;

        let showOpMode = !this._opmodeGuided && !this._opmodePromptDismissed;
        this._opmodePromptLabelItem.actor.visible = showOpMode;
        this._opmodeDismissBtnItem.actor.visible = showOpMode;
    }

    // === CONVERSIONS ===
    _wattsToSlider(watts) {
        return (watts - TDP_MIN) / TDP_RANGE;
    }

    _sliderToWatts(value) {
        return Math.round(TDP_MIN + value * TDP_RANGE);
    }

    _snapWatts(slider) {
        let raw = slider.value;
        let w = this._sliderToWatts(raw);
        let snapped = this._wattsToSlider(w);
        if (snapped !== raw) {
            this._snapping = true;
            slider.setValue(snapped);
            this._snapping = false;
        }
        return w;
    }

    _tempToSlider(c) {
        return (c - TEMP_MIN) / TEMP_RANGE;
    }

    _sliderToTemp(value) {
        return Math.round(TEMP_MIN + value * TEMP_RANGE);
    }

    _snapTemp(slider) {
        let raw = slider.value;
        let c = this._sliderToTemp(raw);
        let snapped = this._tempToSlider(c);
        if (snapped !== raw) {
            this._snapping = true;
            slider.setValue(snapped);
            this._snapping = false;
        }
        return c;
    }

    _cpuFreqToSlider(mhz) {
        return (mhz - CPU_FREQ_MIN) / CPU_FREQ_RANGE;
    }

    _sliderToCpuFreq(value) {
        return Math.round(CPU_FREQ_MIN + value * CPU_FREQ_RANGE);
    }

    _snapCpuFreq(slider) {
        let raw = slider.value;
        let mhz = this._sliderToCpuFreq(raw);
        let snapped = this._cpuFreqToSlider(mhz);
        if (snapped !== raw) {
            this._snapping = true;
            slider.setValue(snapped);
            this._snapping = false;
        }
        return mhz;
    }

    _toLE(val) {
        let h = val.toString(16).padStart(8, '0');
        return h.slice(6,8) + h.slice(4,6) + h.slice(2,4) + h.slice(0,2);
    }

    // === READ CURRENT VALUES ===
    _readCurrentValues() {
        try {
            let [ok, contents] = GLib.file_get_contents(this._gpuPerfPath);
            if (ok) this._gpuMode = new TextDecoder().decode(contents).trim();
        } catch(e) {}

        try {
            let [ok, val] = GLib.file_get_contents(CPU_MIN);
            if (ok) this._cpuMinMhz = Math.round(parseInt(new TextDecoder().decode(val)) / 1000);
        } catch(e) {}

        try {
            let [ok, val] = GLib.file_get_contents(CPU_MAX);
            if (ok) this._cpuMaxMhz = Math.round(parseInt(new TextDecoder().decode(val)) / 1000);
        } catch(e) {}

        try {
            let path = (this._cpuMode === "active") ? CPU_EPP : CPU_GOV;
            let [ok, val] = GLib.file_get_contents(path);
            if (ok) this._cpuPerfMode = new TextDecoder().decode(val).trim();
        } catch(e) {}
    }

    _updateSliderPositions() {
        try {
            this._snapping = true;
            this._tdpAvgSlider.setValue(this._wattsToSlider(this._tdpAvg));
            this._tdpSusSlider.setValue(this._wattsToSlider(this._tdpSustained));
            this._tdpBoostSlider.setValue(this._wattsToSlider(this._tdpBoost));
            this._tempSlider.setValue(this._tempToSlider(this._tempC));

            let gpuIdx = GPU_MODES.indexOf(this._gpuMode);
            if (gpuIdx < 0) gpuIdx = 1;
            this._gpuSlider.setValue(gpuIdx / 2);

            this._cpuMinSlider.setValue(this._cpuFreqToSlider(this._cpuMinMhz));
            this._cpuMaxSlider.setValue(this._cpuFreqToSlider(this._cpuMaxMhz));

            let cpuPerfIdx = this._cpuPerfModes.indexOf(this._cpuPerfMode);
            if (cpuPerfIdx < 0) cpuPerfIdx = this._cpuPerfCount - 1;
            this._cpuPerfSlider.setValue(cpuPerfIdx / (this._cpuPerfCount - 1));
            this._snapping = false;
        } catch(e) {}
    }

    _updateLabels() {
        this._tdpAvgLabel.text = "TDP Average: " + this._tdpAvg + "W";
        this._tdpSusLabel.text = "TDP Sustained: " + this._tdpSustained + "W";
        this._tdpBoostLabel.text = "TDP Boost: " + this._tdpBoost + "W";
        this._tempLabel.text = "Target Temp: " + this._tempC + "\u00B0C";
        this._gpuLabel.text = "iGPU Performance Mode: " + this._gpuMode.capitalize();
        this._cpuPerfLabel.text = "CPU Performance Mode: " + this._cpuPerfMode;
        this._cpuMinLabel.text = "CPU Minimum Freq: " + this._cpuMinMhz + " MHz";
        this._cpuMaxLabel.text = "CPU Maximum Freq: " + this._cpuMaxMhz + " MHz";
    }

    // === TOOLTIP ===
    _updateTooltip() {
        let gpu = this._readFile(this._gpuPerfPath);
        let gpuMode = gpu ? gpu.trim() : "?";
        let cpuPerf;
        try {
            let path = (this._cpuMode === "active") ? CPU_EPP : CPU_GOV;
            cpuPerf = this._readFile(path);
        } catch(e) {}
        let cpuPerfMode = cpuPerf ? cpuPerf.trim() : "?";

        let parts = [];

        if (this._tdpAdvanced) {
            parts.push("TDP Sustained: " + this._tdpSustained + "W");
            parts.push("TDP Boost: " + this._tdpBoost + "W");
        } else {
            parts.push("TDP Average: " + this._tdpAvg + "W");
        }

        parts.push("iGPU Perf Mode: " + gpuMode);
        parts.push("CPU Perf Mode: " + cpuPerfMode);

        if (this._cpuAdvanced && this._cpuMode !== "active") {
            parts.push("CPU Min Freq: " + this._cpuMinMhz + "MHz");
            parts.push("CPU Max Freq: " + this._cpuMaxMhz + "MHz");
        }

        parts.push("Target Temp: " + this._tempC + "\u00B0C");

        this.set_applet_tooltip(parts.join(" | "));
    }

    _readFile(path) {
        try {
            let [success, contents] = GLib.file_get_contents(path);
            return success ? new TextDecoder().decode(contents) : null;
        } catch(e) { return null; }
    }

    // === HANDLERS: TDP ===
    _onTdpAvgChanged(slider) {
        if (this._tdpAdvanced || this._snapping) return;
        let w = this._snapWatts(slider);
        this._tdpAvg = w;
        this._tdpAvgLabel.text = "TDP Average: " + w + "W";
        this._writeTDP(w, w, w, this._tempC);
        this._status("TDP: " + w + "W");
    }

    _onTdpAdvancedToggled(switchItem) {
        this._tdpAdvanced = switchItem.state;
        this._applyTdpAdvancedState();
        this._updateTooltip();
    }

    _onTdpSusChanged(slider) {
        if (!this._tdpAdvanced || this._snapping) return;
        let w = this._snapWatts(slider);
        this._tdpSustained = w;
        this._tdpSusLabel.text = "TDP Sustained: " + w + "W";
        this._writeTDP(this._tdpBoost, w, w, this._tempC);
        this._status("Sustained: " + w + "W");
    }

    _onTdpBoostChanged(slider) {
        if (!this._tdpAdvanced || this._snapping) return;
        let w = this._snapWatts(slider);
        if (w < this._tdpSustained) w = this._tdpSustained;
        this._tdpBoost = w;
        this._tdpBoostLabel.text = "TDP Boost: " + w + "W";
        this._writeTDP(w, this._tdpSustained, this._tdpSustained, this._tempC);
        this._status("Boost: " + w + "W");
    }

    // === HANDLERS: iGPU ===
    _onGpuModeChanged(slider) {
        if (this._snapping) return;
        let raw = slider.value;
        let snapped = Math.round(raw * 2) / 2;
        if (snapped !== raw) {
            this._snapping = true;
            slider.setValue(snapped);
            this._snapping = false;
        }
        let idx = Math.round(snapped * 2);
        if (idx < 0) idx = 0;
        if (idx > 2) idx = 2;
        let mode = GPU_MODES[idx];
        if (mode === this._gpuMode) return;
        this._gpuMode = mode;
        this._gpuLabel.text = "iGPU Performance Mode: " + mode.capitalize();
        this._run("echo " + mode + " | sudo tee " + this._gpuPerfPath + " > /dev/null");
        this._status("iGPU: " + mode);
    }

    // === HANDLERS: CPU ===
    _onCpuPerfChanged(slider) {
        if (this._snapping) return;
        let raw = slider.value;
        let div = this._cpuPerfCount - 1;
        let snapped = Math.round(raw * div) / div;
        if (snapped !== raw) {
            this._snapping = true;
            slider.setValue(snapped);
            this._snapping = false;
        }
        let idx = Math.round(snapped * div);
        if (idx < 0) idx = 0;
        if (idx > div) idx = div;
        let mode = this._cpuPerfModes[idx];
        if (mode === this._cpuPerfMode) return;
        this._cpuPerfMode = mode;
        this._cpuPerfLabel.text = "CPU Performance Mode: " + mode;
        let target = (this._cpuMode === "active") ? CPU_EPP_ALL : CPU_GOV_ALL;
        this._run("echo " + mode + " | sudo tee " + target + " > /dev/null");
        this._status("CPU: " + mode);
    }

    _onCpuAdvancedToggled(switchItem) {
        this._cpuAdvanced = switchItem.state;
        this._applyCpuAdvancedState();
        this._updateTooltip();
        if (!this._cpuAdvanced) {
            this._cpuMinMhz = CPU_FREQ_MIN;
            this._cpuMaxMhz = CPU_FREQ_MAX;
            this._cpuMinLabel.text = "CPU Minimum Freq: " + this._cpuMinMhz + " MHz";
            this._cpuMaxLabel.text = "CPU Maximum Freq: " + this._cpuMaxMhz + " MHz";
            this._snapping = true;
            this._cpuMinSlider.setValue(this._cpuFreqToSlider(this._cpuMinMhz));
            this._cpuMaxSlider.setValue(this._cpuFreqToSlider(this._cpuMaxMhz));
            this._snapping = false;
            this._run("echo " + (CPU_FREQ_MIN * 1000) + " | sudo tee " + CPU_MIN + " > /dev/null");
            this._run("echo " + (CPU_FREQ_MAX * 1000) + " | sudo tee " + CPU_MAX + " > /dev/null");
            this._status("CPU Freq: reset to defaults");
        }
    }

    _onCpuMinChanged(slider) {
        if (this._snapping || !this._cpuAdvanced) return;
        let mhz = this._snapCpuFreq(slider);
        if (mhz > this._cpuMaxMhz) mhz = this._cpuMaxMhz;
        this._cpuMinMhz = mhz;
        this._cpuMinLabel.text = "CPU Minimum Freq: " + mhz + " MHz";
        this._run("echo " + (mhz * 1000) + " | sudo tee " + CPU_MIN + " > /dev/null");
        this._status("CPU Min: " + mhz + " MHz");
    }

    _onCpuMaxChanged(slider) {
        if (this._snapping || !this._cpuAdvanced) return;
        let mhz = this._snapCpuFreq(slider);
        if (mhz < this._cpuMinMhz) mhz = this._cpuMinMhz;
        this._cpuMaxMhz = mhz;
        this._cpuMaxLabel.text = "CPU Maximum Freq: " + mhz + " MHz";
        this._run("echo " + (mhz * 1000) + " | sudo tee " + CPU_MAX + " > /dev/null");
        this._status("CPU Max: " + mhz + " MHz");
    }

    // === HANDLERS: TEMP ===
    _onTempChanged(slider) {
        if (this._snapping) return;
        let c = this._snapTemp(slider);
        this._tempC = c;
        this._tempLabel.text = "Target Temp: " + c + "\u00B0C";
        this._writeTDP(this._tdpBoost, this._tdpSustained, this._tdpSustained, c);
        this._status("Target Temp: " + c + "\u00B0C");
    }

    // === UI STATE ===
    _applyTdpAdvancedState() {
        let adv = this._tdpAdvanced;
        this._tdpAvgLabelItem.actor.visible = !adv;
        this._tdpAvgSlider.actor.visible = !adv;
        this._tdpSusLabelItem.actor.visible = adv;
        this._tdpSusSlider.actor.visible = adv;
        this._tdpBoostLabelItem.actor.visible = adv;
        this._tdpBoostSlider.actor.visible = adv;
    }

    _applyCpuAdvancedState() {
        let showAdvanced = this._cpuAdvanced && this._cpuMode !== "active";
        this._cpuAdvSwitch.actor.visible = (this._cpuMode !== "active");
        this._cpuMinLabelItem.actor.visible = showAdvanced;
        this._cpuMinSlider.actor.visible = showAdvanced;
        this._cpuMaxLabelItem.actor.visible = showAdvanced;
        this._cpuMaxSlider.actor.visible = showAdvanced;
    }

    _applyAllAdvancedStates() {
        this._applyTdpAdvancedState();
        this._applyCpuAdvancedState();
    }

    _status(text) {
        this._statusLabel.text = text;
    }

    // === WRITE FUNCTIONS ===
    _writeTDP(fastWatts, slowWatts, stapmWatts, tempC) {
        let fastMw = fastWatts * 1000;
        let slowMw = slowWatts * 1000;
        let stapmMw = stapmWatts * 1000;
        let buf = "1600"
            + "05" + this._toLE(stapmMw)
            + "06" + this._toLE(fastMw)
            + "07" + this._toLE(slowMw)
            + "03" + this._toLE(tempC);
        this._run("echo '\\_SB.ALIB 0x0C b" + buf + "' | sudo tee " + ACPI_CALL + " > /dev/null");
    }

    _run(cmd) {
        Util.spawn(["/bin/sh", "-c", cmd]);
    }
}

function main(metadata, orientation, panel_height, instanceId) {
    return new OnexpowerApplet(metadata, orientation, panel_height, instanceId);
}   
