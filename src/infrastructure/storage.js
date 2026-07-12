(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  var PREFIX = "lumenkin.gilded-passage.";
  var KEYS = Object.freeze({ profile: PREFIX + "profile.v1", settings: PREFIX + "settings.v1", run: PREFIX + "run.v1" });

  function stable(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    return "{" + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ":" + stable(value[key]);
    }).join(",") + "}";
  }

  function checksum(value) {
    var text = stable(value);
    var hash = 2166136261;
    var index;
    for (index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function defaultProfile() {
    return { schemaVersion: 1, unlockedLevels: ["level001"], records: {}, lastLevelId: "level001", completedLevels: 0 };
  }

  function defaultSettings() {
    return { schemaVersion: 1, volume: 70, reducedMotion: false, edgeScroll: true, autoPause: true };
  }

  function memoryStorage() {
    var values = Object.create(null);
    return {
      getItem: function (key) { return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null; },
      setItem: function (key, value) { values[key] = String(value); },
      removeItem: function (key) { delete values[key]; },
      clear: function () { values = Object.create(null); }
    };
  }

  function Manager(options) {
    options = options || {};
    this.storage = Object.prototype.hasOwnProperty.call(options, "storage") ? options.storage : root.localStorage;
    this.now = typeof options.now === "function" ? options.now : function () { return new Date().toISOString(); };
    this.engineVersion = options.engineVersion || (Lumenkin.version || "0.1.0");
  }

  Manager.prototype.requireStorage = function requireStorage() {
    if (!this.storage || typeof this.storage.getItem !== "function" || typeof this.storage.setItem !== "function") {
      throw new Error("Browser storage is unavailable.");
    }
    return this.storage;
  };

  Manager.prototype.write = function write(key, kind, payload) {
    var envelope = {
      schemaVersion: 1,
      kind: kind,
      engineVersion: this.engineVersion,
      savedAt: this.now(),
      payload: clone(payload)
    };
    envelope.checksum = checksum(envelope.payload);
    try {
      this.requireStorage().setItem(key, JSON.stringify(envelope));
    } catch (error) {
      throw new Error("Unable to save " + kind + ": " + (error && error.message || error));
    }
    return clone(envelope);
  };

  Manager.prototype.read = function read(key, kind, fallback) {
    var raw;
    try {
      raw = this.requireStorage().getItem(key);
    } catch (error) {
      throw new Error("Unable to read " + kind + ": " + (error && error.message || error));
    }
    if (!raw) return clone(fallback);
    var envelope;
    try { envelope = JSON.parse(raw); } catch (error) { throw new Error("Corrupt " + kind + " save: invalid JSON."); }
    if (!envelope || envelope.schemaVersion !== 1 || envelope.kind !== kind || !envelope.payload) {
      throw new Error("Corrupt " + kind + " save: invalid envelope.");
    }
    if (checksum(envelope.payload) !== envelope.checksum) throw new Error("Corrupt " + kind + " save: checksum mismatch.");
    return clone(envelope.payload);
  };

  Manager.prototype.loadProfile = function loadProfile() {
    return this.read(KEYS.profile, "profile", defaultProfile());
  };

  Manager.prototype.saveProfile = function saveProfile(profile) {
    return this.write(KEYS.profile, "profile", profile);
  };

  Manager.prototype.recordResult = function recordResult(levelId, result, nextLevelId) {
    var profile = this.loadProfile();
    var existing = profile.records[levelId] || null;
    var candidate = {
      rescued: Number(result.rescued || 0),
      total: Number(result.total || 0),
      rescuePercent: Number(result.rescuePercent || 0),
      timeRemainingTicks: Number(result.timeRemainingTicks || 0),
      completedAt: this.now()
    };
    if (!existing || candidate.rescued > existing.rescued || candidate.rescued === existing.rescued && candidate.timeRemainingTicks > existing.timeRemainingTicks) {
      profile.records[levelId] = candidate;
    }
    if (profile.unlockedLevels.indexOf(levelId) === -1) profile.unlockedLevels.push(levelId);
    if (nextLevelId && profile.unlockedLevels.indexOf(nextLevelId) === -1) profile.unlockedLevels.push(nextLevelId);
    profile.unlockedLevels.sort();
    profile.completedLevels = Object.keys(profile.records).length;
    profile.lastLevelId = nextLevelId || levelId;
    this.saveProfile(profile);
    return profile;
  };

  Manager.prototype.loadSettings = function loadSettings() {
    return this.read(KEYS.settings, "settings", defaultSettings());
  };

  Manager.prototype.saveSettings = function saveSettings(settings) {
    return this.write(KEYS.settings, "settings", Object.assign(defaultSettings(), clone(settings || {})));
  };

  Manager.prototype.saveRun = function saveRun(levelId, levelHash, snapshot) {
    return this.write(KEYS.run, "run", {
      levelId: levelId,
      levelHash: levelHash,
      engineVersion: this.engineVersion,
      snapshot: clone(snapshot)
    });
  };

  Manager.prototype.loadRun = function loadRun(levelId, levelHash) {
    var value = this.read(KEYS.run, "run", null);
    if (!value) return null;
    if (value.engineVersion !== this.engineVersion || value.levelId !== levelId || value.levelHash !== levelHash) return null;
    return value;
  };

  Manager.prototype.clearRun = function clearRun() {
    try { this.requireStorage().removeItem(KEYS.run); } catch (error) { throw new Error("Unable to clear run: " + error.message); }
  };

  Lumenkin.Storage = Object.freeze({
    create: function create(options) { return new Manager(options); },
    createMemoryStorage: memoryStorage,
    defaultProfile: defaultProfile,
    defaultSettings: defaultSettings,
    keys: KEYS,
    checksum: checksum
  });
}(typeof window !== "undefined" ? window : globalThis));
