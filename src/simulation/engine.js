(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var Constants = Lumenkin.Core.Constants;
  var StableHash = Lumenkin.Core.StableHash;
  var TerrainRasterizer = Lumenkin.Simulation.TerrainRasterizer;
  var SnapshotCodec = Lumenkin.Simulation.SnapshotCodec;
  var Skills = Lumenkin.Simulation.Skills;
  var Hazards = Lumenkin.Simulation.Hazards;
  var SCALE = Constants.FIXED_POINT_SCALE;

  function clampInteger(value, minimum, maximum) {
    value = Math.round(Number(value));
    if (!Number.isFinite(value)) value = minimum;
    return Math.max(minimum, Math.min(maximum, value));
  }

  function releaseIntervalTicks(rate) {
    rate = clampInteger(rate, 1, 99);
    return Math.max(8, 84 - Math.floor(rate * 0.76));
  }

  function clone(value) {
    return SnapshotCodec.clonePlain(value);
  }

  function normalizeRect(item, fallbackId) {
    item = item || {};
    return {
      id: item.id || fallbackId,
      x: Number(item.x || 0),
      y: Number(item.y || 0),
      width: Number(item.width == null ? item.w : item.width) || 0,
      height: Number(item.height == null ? item.h : item.height) || 0,
      enabled: item.enabled !== false
    };
  }

  function normalizeEntrance(item, index) {
    item = item || {};
    return {
      id: item.id || "entrance-" + (index + 1),
      x: Math.round(Number(item.x || 0)),
      y: Math.round(Number(item.footY == null ? Number(item.y || 0) + Constants.ENTRANCE_FOOT_OFFSET : item.footY)),
      direction: Number(item.direction) < 0 || item.direction === "left" ? -1 : 1,
      delayTicks: Math.max(0, Math.round(Number(item.firstSpawnTick == null ? (item.delayTicks || item.delay || 0) : item.firstSpawnTick))),
      count: Math.max(1, Math.round(Number(item.count || 1)))
    };
  }

  function normalizedLevel(level) {
    Lumenkin.invariant(level && typeof level === "object", "Engine.create requires a level object.");
    var world = level.world || {};
    var population = level.lemmings || level.population || {};
    var objective = level.objective || {};
    var entrances = level.entrances || population.entrances || (level.entrance ? [level.entrance] : []);
    var exits = level.exits || (level.exit ? [level.exit] : []);
    Lumenkin.invariant(entrances.length > 0, "A level requires at least one entrance.");
    Lumenkin.invariant(exits.length > 0, "A level requires at least one exit.");
    var total = clampInteger(population.total, 1, 999);
    var requiredValue = population.requiredPercent == null ? population.requiredPercentage : population.requiredPercent;
    var requiredPercent = clampInteger(requiredValue == null ? objective.rescuePercent : requiredValue, 0, 100);
    var timeLimitSeconds = clampInteger(population.timeLimitSeconds || objective.timeLimitSeconds || level.timeLimitSeconds || 300, 1, 86400);
    var releaseValue = population.releaseRate && typeof population.releaseRate === "object" ? population.releaseRate.initial : population.releaseRate;
    return {
      id: String(level.id || "fixture-level"),
      number: Number(level.number || 1),
      themeId: level.themeId || level.theme || "default",
      width: Number(world.width || (level.terrain && level.terrain.width) || level.width),
      height: Number(world.height || (level.terrain && level.terrain.height) || level.height),
      killY: Number(world.killY || ((world.height || level.height) + 32)),
      total: total,
      requiredPercent: requiredPercent,
      requiredCount: Math.ceil(total * requiredPercent / 100),
      timeLimitTicks: timeLimitSeconds * Constants.TICKS_PER_SECOND,
      releaseRate: clampInteger(releaseValue || level.releaseRate || 50, 1, 99),
      releaseRateMin: clampInteger(population.releaseRate && population.releaseRate.min || 1, 1, 99),
      releaseRateMax: clampInteger(population.releaseRate && population.releaseRate.max || 99, 1, 99),
      entrances: entrances.map(normalizeEntrance),
      exits: exits.map(function (exit, index) { return normalizeRect(exit, "exit-" + (index + 1)); }),
      hazards: clone(level.hazards || []),
      skills: clone(level.skills || {}),
      source: clone(level)
    };
  }

  function initialSkillStock(level) {
    var result = {};
    Constants.SKILL_IDS.forEach(function (skillId) {
      result[skillId] = Math.max(0, Math.floor(Number(level.skills[skillId] || 0)));
    });
    return result;
  }

  function EngineInstance(level, options) {
    options = options || {};
    this.level = normalizedLevel(level);
    this.terrain = TerrainRasterizer.compile(level);
    Lumenkin.invariant(this.level.width === this.terrain.width && this.level.height === this.terrain.height, "Level and terrain dimensions disagree.");
    this._events = [];
    this._commandQueue = [];
    this._nextCommandSequence = 1;
    var firstRelease = Math.min.apply(null, this.level.entrances.map(function (entrance) { return entrance.delayTicks; }));
    this.state = {
      schemaVersion: 1,
      levelId: this.level.id,
      levelNumber: this.level.number,
      levelHash: StableHash.value(level),
      themeId: this.level.themeId,
      seed: String(options.seed == null ? this.level.id : options.seed),
      tick: 0,
      status: "playing",
      paused: false,
      total: this.level.total,
      requiredPercent: this.level.requiredPercent,
      requiredCount: this.level.requiredCount,
      rescued: 0,
      lost: 0,
      spawned: 0,
      remainingTicks: this.level.timeLimitTicks,
      releaseRate: this.level.releaseRate,
      releaseRateMin: this.level.releaseRateMin,
      releaseRateMax: this.level.releaseRateMax,
      releaseIntervalTicks: releaseIntervalTicks(this.level.releaseRate),
      nextReleaseTick: Math.max(1, firstRelease || 1),
      entranceSchedules: this.level.entrances.map(function (entrance, index) {
        return { entranceIndex: index, remaining: entrance.count, nextTick: Math.max(1, entrance.delayTicks || 1) };
      }),
      nextLemmingId: 1,
      entranceCursor: 0,
      nuking: false,
      skillStock: initialSkillStock(this.level),
      lemmings: [],
      result: null
    };
  }

  EngineInstance.prototype._emit = function emit(type, payload) {
    var event = clone(payload || {});
    event.type = type;
    event.tick = this.state.tick;
    this._events.push(event);
  };

  EngineInstance.prototype.drainEvents = function drainEvents() {
    var events = this._events.slice();
    this._events.length = 0;
    return events;
  };

  EngineInstance.prototype.enqueue = function enqueue(command) {
    Lumenkin.invariant(command && typeof command.type === "string", "Engine.enqueue requires a typed command.");
    var queued = clone(command);
    queued.tick = queued.tick == null ? this.state.tick + 1 : Math.floor(Number(queued.tick));
    Lumenkin.invariant(queued.tick > this.state.tick, "Commands cannot be queued in the past.");
    if (queued.sequence == null) {
      queued.sequence = this._nextCommandSequence;
      this._nextCommandSequence += 1;
    } else {
      queued.sequence = Math.floor(Number(queued.sequence));
      this._nextCommandSequence = Math.max(this._nextCommandSequence, queued.sequence + 1);
    }
    this._commandQueue.push(queued);
    this._commandQueue.sort(function (left, right) {
      return left.tick - right.tick || left.sequence - right.sequence;
    });
    return clone(queued);
  };

  EngineInstance.prototype._commandsAt = function commandsAt(tick) {
    var due = [];
    while (this._commandQueue.length && this._commandQueue[0].tick <= tick) due.push(this._commandQueue.shift());
    return due;
  };

  EngineInstance.prototype._processCommand = function processCommand(command) {
    var type = String(command.type).toUpperCase();
    if (type === "ASSIGN_SKILL") {
      Skills.assign(this, command.lemmingId, String(command.skillId || "").toLowerCase());
      return;
    }
    if (type === "SET_RELEASE_RATE") {
      this.state.releaseRate = clampInteger(command.value, this.state.releaseRateMin, this.state.releaseRateMax);
      this.state.releaseIntervalTicks = releaseIntervalTicks(this.state.releaseRate);
      this._emit("RELEASE_RATE_CHANGED", { value: this.state.releaseRate, intervalTicks: this.state.releaseIntervalTicks });
      return;
    }
    if (type === "SET_PAUSED") {
      this.state.paused = Boolean(command.paused);
      this._emit(this.state.paused ? "PAUSED" : "RESUMED", {});
      return;
    }
    if (type === "NUKE") {
      this._startNuke();
      return;
    }
    this._emit("COMMAND_REJECTED", { commandType: command.type, reason: "unknown-command" });
  };

  EngineInstance.prototype._spawn = function spawn(entranceIndex) {
    if (this.state.spawned >= this.state.total || this.state.nuking) return null;
    var entrance = this.level.entrances[entranceIndex == null ? this.state.entranceCursor % this.level.entrances.length : entranceIndex];
    var lemming = {
      id: this.state.nextLemmingId,
      xFp: entrance.x * SCALE,
      yFp: entrance.y * SCALE,
      vxFp: 0,
      vyFp: 0,
      direction: entrance.direction,
      state: "walk",
      abilities: { climber: false, floater: false },
      bomberTicks: null,
      fallStartY: entrance.y,
      actionTicks: 0,
      actionProgress: 0,
      lossReason: null
    };
    this.state.nextLemmingId += 1;
    this.state.entranceCursor += 1;
    this.state.spawned += 1;
    this.state.lemmings.push(lemming);
    this._emit("LEMMING_SPAWNED", { lemmingId: lemming.id, entranceId: entrance.id });
    return lemming;
  };

  EngineInstance.prototype._spawnDue = function spawnDue() {
    if (this.state.nuking) return;
    this.state.entranceSchedules.slice().sort(function (left, right) { return left.entranceIndex - right.entranceIndex; }).forEach(function (schedule) {
      while (schedule.remaining > 0 && this.state.spawned < this.state.total && this.state.tick >= schedule.nextTick) {
        this._spawn(schedule.entranceIndex);
        schedule.remaining -= 1;
        schedule.nextTick += this.state.releaseIntervalTicks;
      }
    }, this);
    var pending = this.state.entranceSchedules.filter(function (schedule) { return schedule.remaining > 0; });
    this.state.nextReleaseTick = pending.length ? Math.min.apply(null, pending.map(function (schedule) { return schedule.nextTick; })) : null;
  };

  EngineInstance.prototype._loseLemming = function loseLemming(lemming, reason) {
    if (!Skills.isAlive(lemming)) return false;
    lemming.state = "dead";
    lemming.lossReason = reason;
    lemming.vxFp = 0;
    lemming.vyFp = 0;
    this.state.lost += 1;
    this._emit("LEMMING_LOST", { lemmingId: lemming.id, reason: reason });
    return true;
  };

  EngineInstance.prototype._rescueLemming = function rescueLemming(lemming, exitId) {
    if (!Skills.isAlive(lemming)) return false;
    lemming.state = "rescued";
    lemming.vxFp = 0;
    lemming.vyFp = 0;
    this.state.rescued += 1;
    this._emit("LEMMING_RESCUED", { lemmingId: lemming.id, exitId: exitId });
    return true;
  };

  EngineInstance.prototype._startNuke = function startNuke() {
    if (this.state.nuking || this.state.status !== "playing") return;
    this.state.nuking = true;
    var unreleased = this.state.total - this.state.spawned;
    if (unreleased > 0) {
      this.state.spawned = this.state.total;
      this.state.lost += unreleased;
      this.state.entranceSchedules.forEach(function (schedule) { schedule.remaining = 0; });
      this.state.nextReleaseTick = null;
    }
    this.state.lemmings.filter(Skills.isAlive).sort(function (left, right) { return left.id - right.id; }).forEach(function (lemming, index) {
      var countdown = Constants.BOMBER_TICKS + index * 5;
      lemming.bomberTicks = lemming.bomberTicks == null ? countdown : Math.min(lemming.bomberTicks, countdown);
    });
    this._emit("NUKE_STARTED", { unreleasedLost: unreleased });
  };

  EngineInstance.prototype._blockedByBlocker = function blockedByBlocker(lemming, blockers) {
    var x = Math.floor(lemming.xFp / SCALE);
    var y = Math.floor(lemming.yFp / SCALE);
    return blockers.some(function (blocker) {
      if (blocker.id === lemming.id) return false;
      var blockerX = Math.floor(blocker.xFp / SCALE);
      var blockerY = Math.floor(blocker.yFp / SCALE);
      if (Math.abs(y - blockerY) > 8 || Math.abs(x - blockerX) > 7) return false;
      return (lemming.direction > 0 && x <= blockerX) || (lemming.direction < 0 && x >= blockerX);
    });
  };

  EngineInstance.prototype._frontWall = function frontWall(lemming) {
    var x = Math.floor(lemming.xFp / SCALE) + lemming.direction * (Constants.LEMMING_HALF_WIDTH + 1);
    var y = Math.floor(lemming.yFp / SCALE);
    return this.terrain.isSolid(x, y) || this.terrain.isSolid(x, y - 7) || this.terrain.isSolid(x, y - 14);
  };

  EngineInstance.prototype._tryStepUp = function tryStepUp(lemming) {
    var x = Math.floor(lemming.xFp / SCALE);
    var y = Math.floor(lemming.yFp / SCALE);
    var frontX = x + lemming.direction * (Constants.LEMMING_HALF_WIDTH + 1);
    var nextX = Math.floor((lemming.xFp + lemming.direction * Constants.WALK_SPEED_FP) / SCALE);
    var step;
    var feetY;
    var bodyX;
    var bodyY;
    var bodyClear;
    var supported;
    // A ceiling or torso-height ledge is a wall, not a stair. Requiring a
    // foot-level obstruction prevents a walker from teleporting onto it.
    if (!this.terrain.isSolid(frontX, y)) return false;
    for (step = 1; step <= Constants.WALK_STEP_UP_PIXELS; step += 1) {
      feetY = y - step;
      bodyClear = true;
      supported = false;
      for (bodyX = nextX - Constants.LEMMING_HALF_WIDTH; bodyX <= nextX + Constants.LEMMING_HALF_WIDTH; bodyX += 1) {
        if (this.terrain.isSolid(bodyX, feetY + 1)) supported = true;
        for (bodyY = feetY - Constants.LEMMING_HEIGHT + 1; bodyY <= feetY; bodyY += 1) {
          if (this.terrain.isSolid(bodyX, bodyY)) {
            bodyClear = false;
            break;
          }
        }
        if (!bodyClear) break;
      }
      if (!bodyClear || !supported) continue;
      lemming.xFp += lemming.direction * Constants.WALK_SPEED_FP;
      lemming.yFp = feetY * SCALE;
      lemming.fallStartY = feetY;
      return true;
    }
    return false;
  };

  EngineInstance.prototype._beginFall = function beginFall(lemming) {
    lemming.state = "fall";
    lemming.vyFp = 0;
    lemming.fallStartY = Math.floor(lemming.yFp / SCALE);
  };

  EngineInstance.prototype._updateWalk = function updateWalk(lemming, blockers) {
    if (!Skills.isGrounded(this.terrain, lemming)) {
      this._beginFall(lemming);
      return;
    }
    if (this._blockedByBlocker(lemming, blockers)) lemming.direction *= -1;
    if (this._frontWall(lemming)) {
      if (this._tryStepUp(lemming)) return;
      if (lemming.abilities.climber) {
        lemming.state = "climb";
        lemming.vyFp = -Constants.CLIMB_SPEED_FP;
      } else {
        lemming.direction *= -1;
      }
      return;
    }
    lemming.xFp += lemming.direction * Constants.WALK_SPEED_FP;
    if (!Skills.isGrounded(this.terrain, lemming)) this._beginFall(lemming);
  };

  EngineInstance.prototype._updateClimb = function updateClimb(lemming) {
    var x = Math.floor(lemming.xFp / SCALE);
    var y = Math.floor(lemming.yFp / SCALE);
    var frontX = x + lemming.direction * (Constants.LEMMING_HALF_WIDTH + 1);
    if (this.terrain.isSolid(x, y - Constants.LEMMING_HEIGHT - 1)) {
      lemming.direction *= -1;
      this._beginFall(lemming);
      return;
    }
    if (this.terrain.isSolid(frontX, y - 7) || this.terrain.isSolid(frontX, y)) {
      lemming.yFp -= Constants.CLIMB_SPEED_FP;
      return;
    }
    lemming.xFp += lemming.direction * (Constants.LEMMING_HALF_WIDTH + 2) * SCALE;
    lemming.state = Skills.isGrounded(this.terrain, lemming) ? "walk" : "fall";
    lemming.fallStartY = Math.floor(lemming.yFp / SCALE);
  };

  EngineInstance.prototype._land = function land(lemming, feetY) {
    lemming.yFp = feetY * SCALE;
    var fallOrigin = lemming.fallStartY == null ? feetY : lemming.fallStartY;
    var distance = Math.max(0, feetY - Number(fallOrigin));
    if (!lemming.abilities.floater && distance > Constants.SAFE_FALL_PIXELS) {
      this._loseLemming(lemming, "fatal-fall");
      return;
    }
    lemming.state = "walk";
    lemming.vyFp = 0;
    lemming.fallStartY = feetY;
  };

  EngineInstance.prototype._updateFall = function updateFall(lemming) {
    var currentY = Math.floor(lemming.yFp / SCALE);
    var fallOrigin = lemming.fallStartY == null ? currentY : lemming.fallStartY;
    var fallDistance = currentY - Number(fallOrigin);
    if (lemming.abilities.floater && fallDistance >= Constants.FLOATER_OPEN_PIXELS) lemming.state = "float";
    if (lemming.state === "float") {
      lemming.vyFp = Math.min(Constants.FLOATER_SPEED_FP, lemming.vyFp + Constants.GRAVITY_FP);
    } else {
      lemming.vyFp = Math.min(Constants.MAX_FALL_SPEED_FP, lemming.vyFp + Constants.GRAVITY_FP);
    }
    var targetFp = lemming.yFp + lemming.vyFp;
    var targetY = Math.floor(targetFp / SCALE);
    var candidate;
    for (candidate = currentY + 1; candidate <= targetY; candidate += 1) {
      lemming.yFp = candidate * SCALE;
      if (Skills.isGrounded(this.terrain, lemming)) {
        this._land(lemming, candidate);
        return;
      }
    }
    lemming.yFp = targetFp;
  };

  EngineInstance.prototype._updateLemming = function updateLemming(lemming, blockers, operations) {
    if (!Skills.isAlive(lemming)) return;
    if (Skills.tickBomb(this, lemming, operations)) return;
    if (lemming.state === "block") {
      if (!Skills.isGrounded(this.terrain, lemming)) this._beginFall(lemming);
      return;
    }
    if (Skills.updateAction(this, lemming, operations)) return;
    if (!Skills.isAlive(lemming)) return;
    if (lemming.state === "walk") this._updateWalk(lemming, blockers);
    else if (lemming.state === "climb") this._updateClimb(lemming);
    else if (lemming.state === "fall" || lemming.state === "float") this._updateFall(lemming);
  };

  EngineInstance.prototype._applyTerrainOperations = function applyTerrainOperations(operations) {
    var terrain = this.terrain;
    operations.sort(function (left, right) {
      var leftPriority = left.type.indexOf("erase") === 0 ? 0 : 1;
      var rightPriority = right.type.indexOf("erase") === 0 ? 0 : 1;
      return leftPriority - rightPriority || Number(left.sourceId) - Number(right.sourceId) || Number(left.localSequence) - Number(right.localSequence);
    }).forEach(function (operation) {
      var change;
      if (operation.type === "eraseEllipse") {
        change = terrain.eraseEllipse(operation.cx, operation.cy, operation.radiusX, operation.radiusY);
      } else if (operation.type === "eraseRect") {
        change = terrain.eraseRect(operation.x, operation.y, operation.width, operation.height);
      } else if (operation.type === "fillRect") {
        change = terrain.fillRect(operation.x, operation.y, operation.width, operation.height, operation.material, { preserveSteel: operation.preserveSteel });
      }
      if (change && change.changed) this._emit("TERRAIN_CHANGED", { operation: operation.type, dirty: change, sourceId: operation.sourceId });
    }, this);
  };

  EngineInstance.prototype._resolveWorldInteractions = function resolveWorldInteractions(lemming) {
    if (!Skills.isAlive(lemming)) return;
    var exit = this.level.exits.find(function (candidate) {
      return candidate.enabled && Hazards.overlapsLemming(candidate, lemming);
    });
    if (exit) {
      this._rescueLemming(lemming, exit.id);
      return;
    }
    var y = Math.floor(lemming.yFp / SCALE);
    if (y >= this.level.killY) {
      this._loseLemming(lemming, "abyss");
      return;
    }
    var lethal = Hazards.firstLethal(this.level.hazards, this.state.tick, lemming);
    if (lethal) {
      this._loseLemming(lemming, lethal.reason);
      this._emit("HAZARD_TRIGGERED", { lemmingId: lemming.id, hazardId: lethal.hazard.id || null, hazardType: lethal.reason });
    }
  };

  EngineInstance.prototype._finish = function finish() {
    if (this.state.status !== "playing") return;
    var won = this.state.rescued >= this.state.requiredCount;
    this.state.status = won ? "won" : "lost";
    this.state.paused = false;
    this.state.result = {
      won: won,
      rescued: this.state.rescued,
      lost: this.state.lost,
      requiredCount: this.state.requiredCount,
      remainingTicks: this.state.remainingTicks
    };
    this._emit("LEVEL_FINISHED", clone(this.state.result));
  };

  EngineInstance.prototype._timeout = function timeout() {
    var self = this;
    this.state.lemmings.filter(Skills.isAlive).forEach(function (lemming) { self._loseLemming(lemming, "timeout"); });
    var unresolved = this.state.total - this.state.rescued - this.state.lost;
    this.state.lost += Math.max(0, unresolved);
    this.state.spawned = this.state.total;
    this._finish();
  };

  EngineInstance.prototype.step = function step() {
    if (this.state.status !== "playing") return { tick: this.state.tick, status: this.state.status, paused: false };
    var nextTick = this.state.tick + 1;
    var due = this._commandsAt(nextTick);
    if (this.state.paused && due.length === 0) return { tick: this.state.tick, status: this.state.status, paused: true };
    this.state.tick = nextTick;
    due.forEach(this._processCommand, this);
    if (this.state.paused) return { tick: this.state.tick, status: this.state.status, paused: true };

    this._spawnDue();
    var blockers = this.state.lemmings.filter(function (lemming) { return Skills.isAlive(lemming) && lemming.state === "block"; });
    var operations = [];
    this.state.lemmings.slice().sort(function (left, right) { return left.id - right.id; }).forEach(function (lemming) {
      this._updateLemming(lemming, blockers, operations);
    }, this);
    this._applyTerrainOperations(operations);
    this.state.lemmings.slice().sort(function (left, right) { return left.id - right.id; }).forEach(this._resolveWorldInteractions, this);

    this.state.remainingTicks = Math.max(0, this.state.remainingTicks - 1);
    if (this.state.remainingTicks === 0) this._timeout();
    else if (this.state.rescued + this.state.lost >= this.state.total) this._finish();
    return { tick: this.state.tick, status: this.state.status, paused: this.state.paused };
  };

  EngineInstance.prototype.snapshot = function snapshot() {
    return SnapshotCodec.encodeEngine(this);
  };

  EngineInstance.prototype.restore = function restore(snapshot) {
    Lumenkin.invariant(snapshot && snapshot.schemaVersion === 1, "Unsupported engine snapshot schema.");
    Lumenkin.invariant(snapshot.engineVersion === Lumenkin.version, "Snapshot engine version does not match.");
    Lumenkin.invariant(snapshot.levelId === this.level.id, "Snapshot belongs to another level.");
    Lumenkin.invariant(snapshot.levelHash === StableHash.value(this.level.source), "Snapshot level content hash does not match.");
    this.state = clone(snapshot.state);
    this.terrain = SnapshotCodec.decodeMask(snapshot.terrain);
    this._commandQueue = clone(snapshot.commandQueue || []);
    this._nextCommandSequence = Number(snapshot.nextCommandSequence || 1);
    this._events.length = 0;
    return this;
  };

  EngineInstance.prototype.stateHash = function stateHash() {
    return StableHash.value(this.snapshot());
  };

  function create(level, options) {
    return new EngineInstance(level, options);
  }

  function fromSnapshot(level, snapshot, options) {
    return create(level, options).restore(snapshot);
  }

  var Engine = {
    create: create,
    fromSnapshot: fromSnapshot,
    restore: fromSnapshot,
    releaseIntervalTicks: releaseIntervalTicks,
    EngineInstance: EngineInstance
  };

  Lumenkin.Simulation.Engine = Engine;
  Lumenkin.Engine = Engine;
}(typeof window !== "undefined" ? window : globalThis));
