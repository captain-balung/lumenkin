(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  var TICK_MS = 1000 / 50;
  var MAX_CATCH_UP_STEPS = 8;
  var AUTOSAVE_INTERVAL_TICKS = 500;
  var currentApp = null;

  function noop() {}

  function NullRenderer() {}
  NullRenderer.prototype.setLevel = noop;
  NullRenderer.prototype.resize = noop;
  NullRenderer.prototype.render = noop;
  NullRenderer.prototype.pan = noop;
  NullRenderer.prototype.home = noop;
  NullRenderer.prototype.pickLemming = function pickLemming() { return null; };
  NullRenderer.prototype.screenToWorld = function screenToWorld(x, y) { return { x: x, y: y }; };

  function cloneManifest(manifest) {
    manifest = manifest && typeof manifest === "object" ? manifest : { assets: [] };
    var copy = {};
    Object.keys(manifest).forEach(function (key) { copy[key] = manifest[key]; });
    copy.assets = Array.isArray(manifest.assets) ? manifest.assets.slice() : [];
    copy.images = Object.create(null);
    copy.failedAssetIds = [];
    return copy;
  }

  function preloadAssets(manifest, progress) {
    // Eagerly decode only frequently animated gameplay art. Theme panoramas and
    // large terrain textures remain lazy and are promoted by Renderer on demand.
    var assets = manifest.assets.filter(function (asset) {
      var category = String(asset && asset.category || "");
      return asset && asset.runtime !== false && asset.path &&
        (category === "character.animation" || category === "fx.animation" || category.indexOf("hazard.") === 0);
    });
    if (!assets.length || typeof root.Image !== "function") {
      manifest.failedAssetIds = assets.map(function (asset) { return asset.id; });
      return Promise.resolve({ loaded: 0, failed: manifest.failedAssetIds.length, total: assets.length });
    }
    var completed = 0;
    var loaded = 0;
    var failed = 0;
    function report() {
      completed += 1;
      if (typeof progress === "function") progress(completed, assets.length);
    }
    return Promise.all(assets.map(function (asset) {
      return new Promise(function (resolve) {
        var image = new root.Image();
        var settled = false;
        var timeoutId = null;
        function finish(ok) {
          if (settled) return;
          settled = true;
          if (timeoutId != null) root.clearTimeout(timeoutId);
          if (ok) {
            loaded += 1;
            manifest.images[asset.id] = image;
          } else {
            failed += 1;
            manifest.failedAssetIds.push(asset.id);
          }
          report();
          resolve();
        }
        image.onload = function () { finish(true); };
        image.onerror = function () { finish(false); };
        image.decoding = "async";
        timeoutId = root.setTimeout(function () { finish(false); }, 15000);
        image.src = asset.path;
      });
    })).then(function () {
      return { loaded: loaded, failed: failed, total: assets.length };
    });
  }

  function safeLocalStorage() {
    try {
      var storage = root.localStorage;
      if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") return null;
      var probe = "lumenkin.storage-probe";
      storage.setItem(probe, "1");
      storage.removeItem(probe);
      return storage;
    } catch (error) {
      return null;
    }
  }

  function resolveRendererConstructor() {
    var candidate = Lumenkin.Renderer || Lumenkin.Presentation && Lumenkin.Presentation.Renderer;
    return candidate || null;
  }

  function createRenderer(options) {
    var candidate = resolveRendererConstructor();
    if (!candidate) return new NullRenderer();
    if (typeof candidate.create === "function") return candidate.create(options);
    if (typeof candidate === "function") return new candidate(options);
    return new NullRenderer();
  }

  function frameRequest(callback) {
    if (typeof root.requestAnimationFrame === "function") return { kind: "raf", id: root.requestAnimationFrame(callback) };
    return { kind: "timer", id: root.setTimeout(function () { callback(Date.now()); }, 16) };
  }

  function cancelFrame(handle) {
    if (!handle) return;
    if (handle.kind === "raf" && typeof root.cancelAnimationFrame === "function") root.cancelAnimationFrame(handle.id);
    else root.clearTimeout(handle.id);
  }

  function afterPaint() {
    return new Promise(function (resolve) { frameRequest(function () { resolve(); }); });
  }

  function AppController(options) {
    options = options || {};
    this.document = options.document || root.document;
    if (!this.document) throw new Error("Lumenkin.App.init requires a document.");
    this.canvas = this.document.getElementById("game-canvas");
    this.minimap = this.document.getElementById("minimap-canvas");
    if (!this.canvas) throw new Error("Lumenkin requires #game-canvas.");

    this.repository = options.repository || Lumenkin.Data.LevelRepository.fromGlobal();
    this.levels = this.repository.list();
    this.storagePersistent = true;
    var storageAdapter = Object.prototype.hasOwnProperty.call(options, "storage") ? options.storage : safeLocalStorage();
    if (!storageAdapter) {
      storageAdapter = Lumenkin.Storage.createMemoryStorage();
      this.storagePersistent = false;
    }
    this.storage = options.storageManager || Lumenkin.Storage.create({
      storage: storageAdapter,
      now: options.now,
      engineVersion: Lumenkin.version
    });

    this.profile = this.safeLoad("profile", Lumenkin.Storage.defaultProfile());
    this.settings = this.safeLoad("settings", Lumenkin.Storage.defaultSettings());
    this.audio = Lumenkin.Presentation && Lumenkin.Presentation.Audio ?
      Lumenkin.Presentation.Audio.create({ volume: this.settings.volume }) : null;
    this.engine = null;
    this.level = null;
    this.renderer = null;
    this.rendererFallback = false;
    this.selectedSkill = null;
    this.resultShown = false;
    this.running = false;
    this.frameHandle = null;
    this.lastFrameTime = null;
    this.accumulator = 0;
    this.lastAutosaveTick = 0;
    this.loadGeneration = 0;
    this.nukeWasPaused = false;
    this.selectionPulseId = null;
    this.pendingReleaseRate = null;
    this.bound = [];
    this.destroyed = false;

    this.assetManifest = cloneManifest(options.assetManifest || root.LUMENKIN_ASSET_MANIFEST);
    this.view = Lumenkin.UI.View.create(this.document, this.viewCallbacks());
    this.input = Lumenkin.UI.Input.create(this.document, this.canvas, this.inputCallbacks());
    this.view.applySettings(this.settings);
    this.view.renderLevelSelect(this.levels, this.profile, 1);
    this.view.setContinueAvailable(this.hasJourneyToContinue());

    var self = this;
    this.assetsReady = preloadAssets(this.assetManifest, function (done, total) {
      var detail = self.document.getElementById("loading-detail");
      if (detail && !self.document.getElementById("loading-overlay").hidden) {
        detail.textContent = "正在準備華麗素材… " + done + " / " + total;
      }
    }).then(function (summary) {
      if (!self.destroyed) self.ensureRenderer();
      if (summary.failed && self.view && self.view.activeScreen() === "game") {
        self.view.toast("部分圖像無法載入，已使用安全替代顯示。", "error");
      }
      return summary;
    });

    this.bindRootEvents();
    if (!this.storagePersistent) {
      root.setTimeout(function () {
        if (self.view) self.view.toast("此瀏覽器不允許本機存檔；本次進度只保留到關閉頁面。", "error");
      }, 0);
    }
  }

  AppController.prototype.listen = function listen(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, listener, options);
    this.bound.push({ target: target, type: type, listener: listener, options: options });
  };

  AppController.prototype.safeLoad = function safeLoad(kind, fallback) {
    try {
      return kind === "profile" ? this.storage.loadProfile() : this.storage.loadSettings();
    } catch (error) {
      return JSON.parse(JSON.stringify(fallback));
    }
  };

  AppController.prototype.safeSaveProfile = function safeSaveProfile() {
    try {
      this.storage.saveProfile(this.profile);
      return true;
    } catch (error) {
      if (this.view) this.view.toast("無法儲存旅程進度。", "error");
      return false;
    }
  };

  AppController.prototype.ensureRenderer = function ensureRenderer() {
    if (this.renderer) return this.renderer;
    try {
      this.renderer = createRenderer({
        canvas: this.canvas,
        minimap: this.minimap,
        assetManifest: this.assetManifest
      });
      this.rendererFallback = this.renderer instanceof NullRenderer;
    } catch (error) {
      this.renderer = new NullRenderer();
      this.rendererFallback = true;
    }
    if (typeof this.renderer.setSettings === "function") this.renderer.setSettings(this.settings);
    return this.renderer;
  };

  AppController.prototype.viewCallbacks = function viewCallbacks() {
    var self = this;
    return {
      onNavigate: function (screen) { self.navigate(screen); },
      onLevelStart: function (levelId) { self.startLevel(levelId); },
      onChapter: function (chapter) { self.view.renderLevelSelect(self.levels, self.profile, chapter); },
      onSkill: function (skillId) { self.chooseSkill(skillId); },
      onCamera: function (direction) { self.cameraAction(direction); },
      onAction: function (action) { self.action(action); },
      onPause: function () { self.openPause(); },
      onReleaseDelta: function (delta) { self.changeReleaseRate(delta); },
      onSettings: function (settings) { self.saveSettings(settings); }
    };
  };

  AppController.prototype.inputCallbacks = function inputCallbacks() {
    var self = this;
    return {
      onEscape: function () { self.escape(); },
      onSkill: function (skillId) { self.chooseSkill(skillId); },
      onPause: function () { self.togglePause(); },
      onReleaseDelta: function (delta) { self.changeReleaseRate(delta); },
      onCameraPan: function (delta) { self.cameraPan(delta); },
      onCameraHome: function () { self.cameraAction("home"); },
      onNuke: function () { self.prepareNuke(); },
      onSelect: function (x, y) { self.assignAt(x, y); },
      onHover: function (x, y) { self.hoverAt(x, y); }
    };
  };

  AppController.prototype.bindRootEvents = function bindRootEvents() {
    var self = this;
    this.listen(this.document, "pointerdown", function () {
      if (self.audio) self.audio.unlock();
    }, { once: true, capture: true });
    this.listen(this.document, "click", function (event) {
      if (!self.audio || !event.target || typeof event.target.closest !== "function") return;
      var control = event.target.closest("button, [data-level-id], [data-skill]");
      if (!control) return;
      var sound = control.dataset && control.dataset.skill || control.dataset && control.dataset.levelId ? "select" : "click";
      if (control.id === "nuke-button" || control.dataset && control.dataset.action === "confirm-nuke") sound = "danger";
      else if (control.id === "pause-button") sound = "pause";
      else if (control.dataset && control.dataset.action === "resume") sound = "resume";
      self.audio.playUi(sound);
    });
    this.listen(root, "resize", function () { if (self.renderer) self.renderer.resize(); });
    this.listen(this.document, "visibilitychange", function () {
      if (self.document.hidden && self.settings.autoPause !== false && self.isPlaying() && !self.engine.state.paused) {
        self.applyPaused(true);
        self.saveActiveRun(true);
        self.view.showDialog("pause-dialog");
      }
    });
    this.listen(root, "pagehide", function () { self.saveActiveRun(true); });
    this.listen(root, "beforeunload", function () { self.saveActiveRun(true); });
    this.listen(this.document.getElementById("nuke-button"), "click", function (event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      self.prepareNuke();
    }, { capture: true });
    this.listen(this.document.getElementById("result-dialog"), "cancel", function (event) {
      event.preventDefault();
      self.action("return-levels");
    });
  };

  AppController.prototype.isPlaying = function isPlaying() {
    return Boolean(this.engine && this.engine.state && this.engine.state.status === "playing");
  };

  AppController.prototype.hasJourneyToContinue = function hasJourneyToContinue() {
    return Boolean(this.profile && (Number(this.profile.completedLevels) > 0 || Object.keys(this.profile.records || {}).length > 0 || this.findSavedRun()));
  };

  AppController.prototype.findSavedRun = function findSavedRun() {
    var levelId = this.profile && this.profile.lastLevelId;
    var level = levelId && this.repository.get(levelId);
    if (!level) return null;
    try {
      return this.storage.loadRun(level.id, Lumenkin.Core.StableHash.value(level));
    } catch (error) {
      return null;
    }
  };

  AppController.prototype.navigate = function navigate(screen) {
    if (["menu", "levels", "settings", "game"].indexOf(screen) < 0) return;
    if (this.view.activeScreen() === "game" && screen !== "game") {
      this.saveActiveRun(true);
      this.stopLoop();
    }
    if (screen === "levels") this.view.renderLevelSelect(this.levels, this.profile, this.view.activeChapter || 1);
    if (screen === "settings") this.view.applySettings(this.settings);
    if (screen === "menu") this.view.setContinueAvailable(this.hasJourneyToContinue());
    this.view.showScreen(screen);
  };

  AppController.prototype.levelIsUnlocked = function levelIsUnlocked(levelId) {
    return (this.profile.unlockedLevels || ["level001"]).indexOf(levelId) >= 0;
  };

  AppController.prototype.startLevel = function startLevel(levelId, options) {
    options = options || {};
    var level = this.repository.get(levelId);
    if (!level) {
      this.view.toast("找不到指定關卡。", "error");
      return Promise.resolve(null);
    }
    if (!options.allowLocked && !this.levelIsUnlocked(level.id)) {
      this.view.toast("這條通道尚未解鎖。", "error");
      return Promise.resolve(null);
    }

    this.stopLoop();
    this.loadGeneration += 1;
    var generation = this.loadGeneration;
    this.view.closeDialogs();
    this.view.showLoading("正在展開「" + level.title + "」…");
    this.selectedSkill = null;
    this.resultShown = false;
    var self = this;
    return afterPaint().then(function () { return self.assetsReady; }).then(function () {
      if (self.destroyed || generation !== self.loadGeneration) return null;
      var engine;
      if (options.snapshot) engine = Lumenkin.Engine.fromSnapshot(level, options.snapshot);
      else engine = Lumenkin.Engine.create(level, { seed: level.authoring && level.authoring.seed || level.id });
      self.level = level;
      self.engine = engine;
      self.pendingReleaseRate = engine.state.releaseRate;
      self.lastAutosaveTick = engine.state.tick;
      self.profile.lastLevelId = level.id;
      self.safeSaveProfile();
      var renderer = self.ensureRenderer();
      renderer.setLevel(level, engine);
      if (typeof renderer.setSettings === "function") renderer.setSettings(self.settings);
      self.view.renderHUD(level, engine.state, null);
      self.view.showScreen("game");
      // The game screen was hidden during loading; measure only after it participates
      // in layout so high-DPI backing stores and camera zoom match the real viewport.
      renderer.resize();
      if (engine.state.paused) self.view.showDialog("pause-dialog");
      self.view.hideLoading();
      self.saveActiveRun(true);
      self.startLoop();
      if (self.rendererFallback) self.view.toast("繪圖器未就緒；遊戲核心仍可運作。", "error");
      if (!options.snapshot && level.hints && level.hints[0] && level.hints[0].text) {
        root.setTimeout(function () {
          if (!self.destroyed && self.level && self.level.id === level.id && self.view.activeScreen() === "game") {
            self.view.toast("提示：" + level.hints[0].text);
          }
        }, 900);
      }
      return engine;
    }).catch(function (error) {
      if (generation !== self.loadGeneration) return null;
      if (options.snapshot && !options.snapshotFallback) {
        self.view.hideLoading();
        self.clearRun();
        self.view.toast("舊旅程快照不相容，已改為重新開始本關。", "error");
        return self.startLevel(level.id, { allowLocked: true, snapshotFallback: true });
      }
      self.view.hideLoading();
      self.view.toast("關卡載入失敗：" + (error && error.message || error), "error");
      self.view.renderLevelSelect(self.levels, self.profile, self.view.activeChapter || 1);
      self.view.showScreen("levels");
      return null;
    });
  };

  AppController.prototype.continueJourney = function continueJourney() {
    var saved = this.findSavedRun();
    if (saved) return this.startLevel(saved.levelId, { snapshot: saved.snapshot, allowLocked: true });
    var levelId = this.profile.lastLevelId || "level001";
    if (!this.levelIsUnlocked(levelId)) levelId = "level001";
    return this.startLevel(levelId);
  };

  AppController.prototype.startLoop = function startLoop() {
    this.stopLoop();
    this.running = true;
    this.lastFrameTime = null;
    this.accumulator = 0;
    var self = this;
    this.frameHandle = frameRequest(function (time) { self.frame(time); });
  };

  AppController.prototype.stopLoop = function stopLoop() {
    this.running = false;
    cancelFrame(this.frameHandle);
    this.frameHandle = null;
    this.lastFrameTime = null;
    this.accumulator = 0;
  };

  AppController.prototype.frame = function frame(time) {
    if (!this.running || this.destroyed || !this.engine) return;
    if (this.lastFrameTime == null) this.lastFrameTime = time;
    var delta = Math.max(0, Math.min(250, Number(time) - Number(this.lastFrameTime)));
    this.lastFrameTime = time;
    if (!this.engine.state.paused && this.engine.state.status === "playing") this.accumulator += delta;

    var steps = 0;
    while (this.accumulator >= TICK_MS && steps < MAX_CATCH_UP_STEPS && this.engine.state.status === "playing" && !this.engine.state.paused) {
      this.engine.step();
      this.accumulator -= TICK_MS;
      steps += 1;
      this.processEngineEvents();
      if (this.engine.state.status !== "playing") this.finishLevel();
    }
    if (steps === MAX_CATCH_UP_STEPS && this.accumulator >= TICK_MS) this.accumulator %= TICK_MS;

    if (steps > 0) {
      this.view.renderHUD(this.level, this.engine.state, this.selectedSkill);
      if (this.engine.state.tick - this.lastAutosaveTick >= AUTOSAVE_INTERVAL_TICKS) this.saveActiveRun(false);
    }
    this.renderer.render(this.engine, Math.min(1, this.accumulator / TICK_MS));
    if (this.running) {
      var self = this;
      this.frameHandle = frameRequest(function (nextTime) { self.frame(nextTime); });
    }
  };

  AppController.prototype.processEngineEvents = function processEngineEvents() {
    if (!this.engine) return [];
    var events = this.engine.drainEvents();
    var self = this;
    events.forEach(function (event) {
      if (event.type === "SKILL_REJECTED") self.view.toast(self.skillRejectionMessage(event.reason), "error");
      if (event.type === "RELEASE_RATE_CHANGED") self.pendingReleaseRate = event.value;
      if (event.type === "SKILL_ASSIGNED" && self.engine.state.skillStock[event.skillId] <= 0) {
        self.selectedSkill = null;
        self.view.selectSkill(null);
      }
    });
    if (this.renderer && typeof this.renderer.handleEvents === "function") this.renderer.handleEvents(events, this.engine);
    if (this.audio) this.audio.handleEvents(events);
    return events;
  };

  AppController.prototype.skillRejectionMessage = function skillRejectionMessage(reason) {
    var messages = {
      "unknown-skill": "未知技能。",
      "invalid-target": "請選擇仍在通道中的旅伴。",
      "out-of-stock": "這項技能已經用完。",
      "already-owned": "這位旅伴已具備該能力。",
      "already-bombing": "倒數已經開始。",
      "requires-grounded-walker": "只能指派給站在地面行走的旅伴。",
      "requires-destructible-wall": "前方沒有可挖除的牆。",
      "requires-destructible-slope": "斜下方沒有可開採的地形。",
      "requires-destructible-floor": "腳下沒有可挖除的地形。"
    };
    return messages[reason] || "目前無法指派這項技能。";
  };

  AppController.prototype.chooseSkill = function chooseSkill(skillId) {
    if (!this.isPlaying() || this.engine.state.paused) return;
    if ((this.engine.state.skillStock[skillId] || 0) <= 0) {
      this.view.toast("這項技能已經用完。", "error");
      return;
    }
    this.selectedSkill = this.selectedSkill === skillId ? null : skillId;
    this.view.selectSkill(this.selectedSkill);
  };

  AppController.prototype.assignAt = function assignAt(clientX, clientY) {
    if (!this.isPlaying() || this.engine.state.paused || this.view.anyDialogOpen()) return;
    if (!this.selectedSkill) {
      this.view.toast("請先選擇一項技能。", "error");
      return;
    }
    var picked = this.renderer.pickLemming(clientX, clientY);
    var lemmingId = picked && typeof picked === "object" ? picked.id : picked;
    if (lemmingId == null) {
      this.view.toast("沒有選到旅伴。", "error");
      return;
    }
    if (this.renderer && typeof this.renderer.setSelection === "function") {
      var self = this;
      this.selectionPulseId = lemmingId;
      this.renderer.setSelection(lemmingId);
      root.setTimeout(function () {
        if (self.selectionPulseId === lemmingId && self.renderer && typeof self.renderer.setSelection === "function") {
          self.selectionPulseId = null;
          self.renderer.setSelection(null);
        }
      }, 620);
    }
    this.engine.enqueue({ type: "ASSIGN_SKILL", lemmingId: Number(lemmingId), skillId: this.selectedSkill });
  };

  AppController.prototype.changeReleaseRate = function changeReleaseRate(delta) {
    if (!this.isPlaying() || this.engine.state.paused) return;
    var base = this.pendingReleaseRate == null ? this.engine.state.releaseRate : this.pendingReleaseRate;
    var value = Math.max(this.engine.state.releaseRateMin, Math.min(this.engine.state.releaseRateMax, base + Number(delta || 0)));
    if (value === base) return;
    this.pendingReleaseRate = value;
    this.engine.enqueue({ type: "SET_RELEASE_RATE", value: value });
  };

  AppController.prototype.applyPaused = function applyPaused(paused) {
    if (!this.isPlaying() || this.engine.state.paused === paused) return;
    this.engine.enqueue({ type: "SET_PAUSED", paused: paused });
    this.engine.step();
    this.processEngineEvents();
    if (this.engine.state.status !== "playing") this.finishLevel();
    this.accumulator = 0;
    this.lastFrameTime = null;
    this.view.renderHUD(this.level, this.engine.state, this.selectedSkill);
  };

  AppController.prototype.openPause = function openPause() {
    if (!this.isPlaying()) return;
    this.applyPaused(true);
    this.saveActiveRun(true);
    this.view.showDialog("pause-dialog");
  };

  AppController.prototype.resume = function resume() {
    if (!this.isPlaying()) return;
    this.view.closeDialog("pause-dialog");
    this.applyPaused(false);
    if (this.canvas && typeof this.canvas.focus === "function") {
      try { this.canvas.focus({ preventScroll: true }); } catch (error) { this.canvas.focus(); }
    }
  };

  AppController.prototype.togglePause = function togglePause() {
    if (!this.isPlaying()) return;
    if (this.engine.state.paused) this.resume();
    else this.openPause();
  };

  AppController.prototype.prepareNuke = function prepareNuke() {
    if (!this.isPlaying()) return;
    var dialog = this.document.getElementById("confirm-nuke-dialog");
    if (dialog && (dialog.open || dialog.hasAttribute("open"))) return;
    this.nukeWasPaused = this.engine.state.paused;
    if (!this.nukeWasPaused) this.applyPaused(true);
    this.view.showDialog("confirm-nuke-dialog");
  };

  AppController.prototype.cancelNuke = function cancelNuke() {
    this.view.closeDialog("confirm-nuke-dialog");
    if (!this.nukeWasPaused) this.applyPaused(false);
    this.nukeWasPaused = false;
  };

  AppController.prototype.confirmNuke = function confirmNuke() {
    if (!this.isPlaying()) return;
    this.view.closeDialog("confirm-nuke-dialog");
    var tick = this.engine.state.tick + 1;
    if (!this.nukeWasPaused) this.engine.enqueue({ type: "SET_PAUSED", paused: false, tick: tick });
    this.engine.enqueue({ type: "NUKE", tick: tick });
    this.engine.step();
    this.processEngineEvents();
    if (this.engine.state.status !== "playing") this.finishLevel();
    this.nukeWasPaused = false;
    this.accumulator = 0;
    this.lastFrameTime = null;
    this.view.renderHUD(this.level, this.engine.state, this.selectedSkill);
  };

  AppController.prototype.escape = function escape() {
    var result = this.document.getElementById("result-dialog");
    if (result && (result.open || result.hasAttribute("open"))) {
      this.action("return-levels");
      return;
    }
    var nuke = this.document.getElementById("confirm-nuke-dialog");
    if (nuke && (nuke.open || nuke.hasAttribute("open"))) {
      this.cancelNuke();
      return;
    }
    var pause = this.document.getElementById("pause-dialog");
    if (pause && (pause.open || pause.hasAttribute("open"))) {
      this.resume();
      return;
    }
    if (this.view.anyDialogOpen()) {
      this.view.closeDialogs();
      return;
    }
    this.openPause();
  };

  AppController.prototype.cameraPan = function cameraPan(delta) {
    if (this.renderer && typeof this.renderer.pan === "function") this.renderer.pan(Number(delta) || 0);
  };

  AppController.prototype.cameraAction = function cameraAction(direction) {
    if (!this.renderer) return;
    if (direction === "home") this.renderer.home();
    else this.renderer.pan(direction === "left" ? -180 : 180);
  };

  AppController.prototype.hoverAt = function hoverAt(clientX, clientY) {
    if (!this.isPlaying() || this.engine.state.paused) return;
    if (clientX == null || clientY == null) {
      if (this.renderer && typeof this.renderer.setHover === "function") this.renderer.setHover(null);
      return;
    }
    if (this.renderer && typeof this.renderer.setHover === "function") {
      var picked = this.renderer.pickLemming(clientX, clientY);
      this.renderer.setHover(picked && typeof picked === "object" ? picked.id : picked);
    }
    if (!this.settings.edgeScroll) return;
    var rect = this.canvas.getBoundingClientRect();
    var margin = Math.min(48, rect.width * 0.08);
    if (clientX <= rect.left + margin) this.cameraPan(-14);
    else if (clientX >= rect.right - margin) this.cameraPan(14);
  };

  AppController.prototype.saveActiveRun = function saveActiveRun(silent) {
    if (!this.engine || !this.level || this.engine.state.status !== "playing") return false;
    try {
      this.storage.saveRun(this.level.id, this.engine.state.levelHash, this.engine.snapshot());
      this.lastAutosaveTick = this.engine.state.tick;
      this.view.setContinueAvailable(true);
      if (!silent) this.view.toast("目前旅程已保存。");
      return true;
    } catch (error) {
      if (!silent) this.view.toast("無法儲存目前旅程。", "error");
      return false;
    }
  };

  AppController.prototype.clearRun = function clearRun() {
    try { this.storage.clearRun(); } catch (error) {}
  };

  AppController.prototype.finishLevel = function finishLevel() {
    if (!this.engine || this.resultShown || this.engine.state.status === "playing") return;
    this.resultShown = true;
    this.stopLoop();
    var state = this.engine.state;
    var next = this.repository.get(Number(this.level.number) + 1);
    var result = {
      status: state.status,
      won: state.status === "won",
      rescued: state.rescued,
      lost: state.lost,
      total: state.total,
      requiredCount: state.requiredCount,
      rescuePercent: state.total ? Math.round(state.rescued * 100 / state.total) : 0,
      remainingTicks: state.remainingTicks,
      timeRemainingTicks: state.remainingTicks
    };
    var resultRecorded = false;
    if (result.won) {
      try {
        this.profile = this.storage.recordResult(this.level.id, result, next && next.id);
        resultRecorded = true;
      } catch (error) {
        this.view.toast("過關成功，但最佳紀錄無法寫入。", "error");
      }
    }
    // Preserve the last active snapshot if a winning profile write fails. That gives
    // the player a recoverable path instead of losing both the run and its completion.
    if (!result.won || resultRecorded) this.clearRun();
    this.view.setContinueAvailable(this.hasJourneyToContinue());
    this.view.renderResult(this.level, result, Boolean(next));
  };

  AppController.prototype.saveSettings = function saveSettings(settings) {
    this.settings = Object.assign({}, Lumenkin.Storage.defaultSettings(), settings || {});
    try { this.storage.saveSettings(this.settings); } catch (error) {
      this.view.toast("設定只能暫時套用，無法寫入瀏覽器。", "error");
    }
    this.view.applySettings(this.settings);
    if (this.renderer && typeof this.renderer.setSettings === "function") this.renderer.setSettings(this.settings);
    if (this.audio) this.audio.setVolume(this.settings.volume);
    this.view.showScreen("menu");
  };

  AppController.prototype.action = function action(name) {
    if (name === "continue") {
      this.continueJourney();
    } else if (name === "resume") {
      this.resume();
    } else if (name === "restart" || name === "retry") {
      this.view.closeDialogs();
      this.clearRun();
      if (this.level) this.startLevel(this.level.id, { allowLocked: true });
    } else if (name === "save-run") {
      this.saveActiveRun(false);
    } else if (name === "return-levels") {
      this.saveActiveRun(true);
      this.stopLoop();
      this.view.closeDialogs();
      this.view.renderLevelSelect(this.levels, this.profile, this.view.activeChapter || 1);
      this.view.showScreen("levels");
    } else if (name === "cancel-nuke") {
      this.cancelNuke();
    } else if (name === "confirm-nuke") {
      this.confirmNuke();
    } else if (name === "next-level") {
      var next = this.level && this.repository.get(Number(this.level.number) + 1);
      this.view.closeDialogs();
      if (next) this.startLevel(next.id, { allowLocked: true });
    }
  };

  AppController.prototype.snapshot = function snapshot() {
    return this.engine ? this.engine.snapshot() : null;
  };

  AppController.prototype.destroy = function destroy() {
    if (this.destroyed) return;
    this.saveActiveRun(true);
    this.destroyed = true;
    this.stopLoop();
    this.loadGeneration += 1;
    if (this.view) this.view.destroy();
    if (this.input) this.input.destroy();
    this.bound.forEach(function (binding) { binding.target.removeEventListener(binding.type, binding.listener, binding.options); });
    this.bound = [];
    if (this.renderer && typeof this.renderer.destroy === "function") this.renderer.destroy();
    if (this.audio) this.audio.destroy();
  };

  var App = {
    init: function init(options) {
      if (currentApp) currentApp.destroy();
      currentApp = new AppController(options || {});
      return currentApp;
    },
    current: function current() { return currentApp; },
    startLevel: function startLevel(levelId, options) { return currentApp && currentApp.startLevel(levelId, options); },
    continueJourney: function continueJourney() { return currentApp && currentApp.continueJourney(); },
    saveActiveRun: function saveActiveRun() { return currentApp && currentApp.saveActiveRun(false); },
    pause: function pause() { return currentApp && currentApp.togglePause(); },
    snapshot: function snapshot() { return currentApp && currentApp.snapshot(); },
    destroy: function destroy() {
      if (currentApp) currentApp.destroy();
      currentApp = null;
    },
    Controller: AppController,
    preloadAssets: preloadAssets,
    NullRenderer: NullRenderer
  };

  Lumenkin.App = Object.freeze(App);

  function autoInit() {
    if (!root.document || currentApp) return;
    try {
      App.init({ document: root.document });
    } catch (error) {
      if (root.console && typeof root.console.error === "function") root.console.error("Lumenkin failed to initialize.", error);
    }
  }

  if (root.document) {
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", autoInit, { once: true });
    else root.setTimeout(autoInit, 0);
  }
}(typeof window !== "undefined" ? window : globalThis));
