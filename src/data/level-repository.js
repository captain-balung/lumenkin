(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Data = Lumenkin.Data || {};

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeBundle(bundle) {
    var source = bundle || root.LUMENKIN_LEVELS;
    if (Array.isArray(source)) {
      return { schemaVersion: 1, levels: source };
    }
    Lumenkin.invariant(source && typeof source === "object", "LUMENKIN_LEVELS must be loaded before the repository.");
    Lumenkin.invariant(Array.isArray(source.levels), "The level bundle must expose a levels array.");
    return source;
  }

  function validateLevelIdentity(level, index) {
    Lumenkin.invariant(level && typeof level === "object", "Level at index " + index + " is invalid.");
    Lumenkin.invariant(typeof level.id === "string" && level.id.length > 0, "Every level requires an id.");
    Lumenkin.invariant(Number.isInteger(level.number) && level.number > 0, "Every level requires a positive number.");
  }

  function LevelRepository(bundle) {
    var normalized = normalizeBundle(bundle);
    this.schemaVersion = normalized.schemaVersion || 1;
    this.generatedFrom = clone(normalized.generatedFrom || []);
    this._levels = normalized.levels.slice().sort(function (left, right) {
      return left.number - right.number;
    });
    this._byId = Object.create(null);
    this._byNumber = Object.create(null);
    this._levels.forEach(function (level, index) {
      validateLevelIdentity(level, index);
      Lumenkin.invariant(!this._byId[level.id], "Duplicate level id: " + level.id);
      Lumenkin.invariant(!this._byNumber[level.number], "Duplicate level number: " + level.number);
      this._byId[level.id] = level;
      this._byNumber[level.number] = level;
    }, this);
  }

  LevelRepository.prototype.count = function count() {
    return this._levels.length;
  };

  LevelRepository.prototype.list = function list() {
    return clone(this._levels);
  };

  LevelRepository.prototype.get = function get(idOrNumber) {
    var level = typeof idOrNumber === "number" ? this._byNumber[idOrNumber] : this._byId[idOrNumber];
    return level ? clone(level) : null;
  };

  LevelRepository.prototype.require = function requireLevel(idOrNumber) {
    var level = this.get(idOrNumber);
    Lumenkin.invariant(level, "Unknown level: " + idOrNumber);
    return level;
  };

  LevelRepository.fromGlobal = function fromGlobal() {
    return new LevelRepository(root.LUMENKIN_LEVELS);
  };

  Lumenkin.Data.LevelRepository = LevelRepository;
}(typeof window !== "undefined" ? window : globalThis));
