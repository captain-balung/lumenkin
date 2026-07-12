(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.UI = Lumenkin.UI || {};

  function node(document, tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function button(document, label, attributes, className) {
    var element = node(document, "button", className, label);
    element.type = "button";
    Object.keys(attributes || {}).forEach(function (name) { element.setAttribute(name, String(attributes[name])); });
    return element;
  }

  function setText(element, value) {
    if (element) element.textContent = value == null ? "" : String(value);
  }

  function formatTime(ticks) {
    var seconds = Math.max(0, Math.ceil(Number(ticks || 0) / 50));
    return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  }

  function View(document, callbacks) {
    this.document = document;
    this.callbacks = callbacks || {};
    this.screens = Array.prototype.slice.call(document.querySelectorAll("[data-screen]"));
    this.dialogs = Array.prototype.slice.call(document.querySelectorAll("dialog"));
    this.selectedSkill = null;
    this.activeChapter = 1;
    this.bound = [];
    this.bind();
  }

  View.prototype.listen = function listen(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, listener, options);
    this.bound.push({ target: target, type: type, listener: listener, options: options });
  };

  View.prototype.bind = function bind() {
    var self = this;
    this.listen(this.document, "click", function (event) {
      var target = event.target && event.target.closest ? event.target.closest("button, [data-open-screen], [data-open-dialog]") : null;
      if (!target) return;
      if (target.dataset.openScreen && self.callbacks.onNavigate) return self.callbacks.onNavigate(target.dataset.openScreen);
      if (target.dataset.openDialog) return self.showDialog(target.dataset.openDialog);
      if (target.dataset.levelId && self.callbacks.onLevelStart) return self.callbacks.onLevelStart(target.dataset.levelId);
      if (target.dataset.chapter) {
        self.activeChapter = Number(target.dataset.chapter);
        if (self.callbacks.onChapter) self.callbacks.onChapter(self.activeChapter);
        return;
      }
      if (target.dataset.skill && self.callbacks.onSkill) return self.callbacks.onSkill(target.dataset.skill);
      if (target.dataset.camera && self.callbacks.onCamera) return self.callbacks.onCamera(target.dataset.camera);
      if (target.dataset.action && self.callbacks.onAction) return self.callbacks.onAction(target.dataset.action);
    });
    this.listen(this.document.getElementById("pause-button"), "click", function () {
      if (self.callbacks.onPause) self.callbacks.onPause();
    });
    this.listen(this.document.getElementById("nuke-button"), "click", function () { self.showDialog("confirm-nuke-dialog"); });
    this.listen(this.document.getElementById("release-down"), "click", function () { if (self.callbacks.onReleaseDelta) self.callbacks.onReleaseDelta(-5); });
    this.listen(this.document.getElementById("release-up"), "click", function () { if (self.callbacks.onReleaseDelta) self.callbacks.onReleaseDelta(5); });
    var settingsForm = this.document.getElementById("settings-form");
    this.listen(settingsForm, "submit", function (event) {
      event.preventDefault();
      if (self.callbacks.onSettings) self.callbacks.onSettings(self.settingsConfig());
    });
    var volume = this.document.getElementById("volume-setting");
    this.listen(volume, "input", function () { setText(self.document.getElementById("volume-output"), volume.value + "%"); });
  };

  View.prototype.destroy = function destroy() {
    this.bound.forEach(function (binding) { binding.target.removeEventListener(binding.type, binding.listener, binding.options); });
    this.bound = [];
  };

  View.prototype.settingsConfig = function settingsConfig() {
    return {
      volume: Number(this.document.getElementById("volume-setting").value),
      reducedMotion: this.document.getElementById("motion-setting").checked,
      edgeScroll: this.document.getElementById("edge-scroll-setting").checked,
      autoPause: this.document.getElementById("auto-pause-setting").checked
    };
  };

  View.prototype.applySettings = function applySettings(settings) {
    settings = settings || {};
    var volume = this.document.getElementById("volume-setting");
    volume.value = String(settings.volume == null ? 70 : settings.volume);
    setText(this.document.getElementById("volume-output"), volume.value + "%");
    this.document.getElementById("motion-setting").checked = Boolean(settings.reducedMotion);
    this.document.getElementById("edge-scroll-setting").checked = settings.edgeScroll !== false;
    this.document.getElementById("auto-pause-setting").checked = settings.autoPause !== false;
    this.document.documentElement.classList.toggle("reduced-motion", Boolean(settings.reducedMotion));
  };

  View.prototype.activeScreen = function activeScreen() {
    var screen = this.screens.find(function (candidate) { return !candidate.hidden && candidate.classList.contains("is-active"); });
    return screen ? screen.dataset.screen : null;
  };

  View.prototype.showScreen = function showScreen(name) {
    var active = null;
    this.screens.forEach(function (screen) {
      var selected = screen.dataset.screen === name;
      screen.hidden = !selected;
      screen.classList.toggle("is-active", selected);
      if (selected) active = screen;
    });
    if (name !== "game") this.closeDialogs();
    var focusTarget = name === "game" && active ? active.querySelector("#game-canvas") : active && active.querySelector("h1,h2,button");
    if (focusTarget && typeof focusTarget.focus === "function") {
      if (/^H[1-6]$/.test(focusTarget.tagName) && !focusTarget.hasAttribute("tabindex")) focusTarget.setAttribute("tabindex", "-1");
      try { focusTarget.focus({ preventScroll: true }); } catch (error) { focusTarget.focus(); }
    }
  };

  View.prototype.showDialog = function showDialog(id) {
    var dialog = this.document.getElementById(id);
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    var focus = dialog.querySelector("button:not([disabled])");
    if (focus && typeof focus.focus === "function") focus.focus();
  };

  View.prototype.closeDialog = function closeDialog(id) {
    var dialog = this.document.getElementById(id);
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
  };

  View.prototype.closeDialogs = function closeDialogs() {
    var self = this;
    this.dialogs.forEach(function (dialog) { self.closeDialog(dialog.id); });
  };

  View.prototype.anyDialogOpen = function anyDialogOpen() {
    return this.dialogs.some(function (dialog) { return dialog.open || dialog.hasAttribute("open"); });
  };

  View.prototype.setContinueAvailable = function setContinueAvailable(available) {
    var element = this.document.getElementById("continue-button");
    if (element) element.disabled = !available;
  };

  View.prototype.renderLevelSelect = function renderLevelSelect(levels, profile, activeChapter) {
    var document = this.document;
    var unlocked = new Set(profile && profile.unlockedLevels || ["level001"]);
    var records = profile && profile.records || {};
    var chapter = Number(activeChapter || this.activeChapter || 1);
    this.activeChapter = chapter;
    var completed = Object.keys(records).length;
    setText(document.getElementById("progress-summary"), "已完成 " + completed + " / " + levels.length);
    var tabs = [];
    for (var number = 1; number <= 10; number += 1) {
      var tab = button(document, "第 " + number + " 章", { "data-chapter": number, role: "tab", "aria-selected": number === chapter ? "true" : "false" });
      tabs.push(tab);
    }
    document.getElementById("chapter-tabs").replaceChildren.apply(document.getElementById("chapter-tabs"), tabs);
    var levelNodes = levels.filter(function (level) { return Number(level.chapter && level.chapter.number || level.chapter) === chapter; }).map(function (level) {
      var element = button(document, "", { "data-level-id": level.id, "aria-label": "第 " + level.number + " 關，" + level.title }, "level-node");
      var numberNode = node(document, "strong", null, String(level.number).padStart(3, "0"));
      var title = node(document, "small", null, level.title);
      element.append(numberNode, title);
      element.disabled = !unlocked.has(level.id);
      element.classList.toggle("is-complete", Boolean(records[level.id]));
      if (records[level.id]) element.setAttribute("aria-label", element.getAttribute("aria-label") + "，已完成");
      return element;
    });
    document.getElementById("level-grid").replaceChildren.apply(document.getElementById("level-grid"), levelNodes);
  };

  View.prototype.selectSkill = function selectSkill(skillId) {
    this.selectedSkill = skillId || null;
    Array.prototype.forEach.call(this.document.querySelectorAll("[data-skill]"), function (element) {
      var selected = element.dataset.skill === skillId;
      element.classList.toggle("is-selected", selected);
      element.setAttribute("aria-pressed", selected ? "true" : "false");
    });
  };

  View.prototype.renderHUD = function renderHUD(level, state, selectedSkill) {
    setText(this.document.getElementById("level-number"), String(level.number).padStart(3, "0"));
    setText(this.document.getElementById("chapter-name"), level.chapter && level.chapter.title || "第 " + Math.ceil(level.number / 10) + " 章");
    setText(this.document.getElementById("level-title"), level.title);
    setText(this.document.getElementById("released-value"), state.spawned);
    setText(this.document.getElementById("total-value"), state.total);
    setText(this.document.getElementById("rescued-value"), state.rescued);
    setText(this.document.getElementById("required-value"), state.requiredCount);
    setText(this.document.getElementById("time-value"), formatTime(state.remainingTicks));
    setText(this.document.getElementById("release-rate-value"), state.releaseRate);
    var rescuePercent = state.requiredCount ? Math.min(100, state.rescued / state.requiredCount * 100) : 100;
    this.document.getElementById("rescue-progress").style.width = rescuePercent.toFixed(2) + "%";
    this.document.getElementById("release-rate-progress").style.width = state.releaseRate + "%";
    var stock = state.skillStock || {};
    Object.keys(stock).forEach(function (skillId) {
      var count = this.document.querySelector('[data-skill-count="' + skillId + '"]');
      setText(count, stock[skillId]);
      var control = this.document.querySelector('[data-skill="' + skillId + '"]');
      if (control) control.disabled = Number(stock[skillId]) <= 0 || state.status !== "playing";
    }, this);
    this.selectSkill(selectedSkill);
    setText(this.document.getElementById("game-description"), "第 " + level.number + " 關；已釋出 " + state.spawned + "，已救出 " + state.rescued + "，需要 " + state.requiredCount + "，剩餘 " + formatTime(state.remainingTicks) + "。" + (selectedSkill ? "目前技能：" + selectedSkill + "。" : "尚未選擇技能。"));
  };

  View.prototype.renderResult = function renderResult(level, result, hasNext) {
    var won = result && result.status === "won";
    setText(this.document.getElementById("result-kicker"), won ? "THE PASSAGE SHINES" : "THE LIGHTS GROW DIM");
    setText(this.document.getElementById("result-title"), won ? "秘徑完成" : "旅程未竟");
    setText(this.document.getElementById("result-summary"), won ? "微光旅團穿越了「" + level.title + "」。" : "重新安排技能與釋放節奏，再試一次。" );
    var values = [
      ["救出", result.rescued + " / " + result.total],
      ["目標", result.requiredCount],
      ["剩餘", formatTime(result.remainingTicks)]
    ].map(function (entry) {
      var box = node(this.document, "div");
      box.append(node(this.document, "small", null, entry[0]), node(this.document, "strong", null, entry[1]));
      return box;
    }, this);
    this.document.getElementById("result-stats").replaceChildren.apply(this.document.getElementById("result-stats"), values);
    this.document.getElementById("next-level-button").hidden = !won || !hasNext;
    this.showDialog("result-dialog");
  };

  View.prototype.toast = function toast(message, tone) {
    var region = this.document.getElementById("toast-region");
    if (!region) return;
    var item = node(this.document, "div", "toast" + (tone === "error" ? " is-error" : ""), message);
    region.append(item);
    root.setTimeout(function () { if (item.parentNode) item.remove(); }, 2600);
  };

  View.prototype.showLoading = function showLoading(detail) {
    setText(this.document.getElementById("loading-detail"), detail || "喚醒微光旅團與古老機關……");
    this.document.getElementById("loading-overlay").hidden = false;
  };

  View.prototype.hideLoading = function hideLoading() {
    this.document.getElementById("loading-overlay").hidden = true;
  };

  Lumenkin.UI.View = Object.freeze({ create: function create(document, callbacks) { return new View(document, callbacks); }, View: View });
}(typeof window !== "undefined" ? window : globalThis));
