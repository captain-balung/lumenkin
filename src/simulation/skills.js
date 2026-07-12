(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var Constants = Lumenkin.Core.Constants;
  var SCALE = Constants.FIXED_POINT_SCALE;

  function pixelX(lemming) { return Math.floor(lemming.xFp / SCALE); }
  function pixelY(lemming) { return Math.floor(lemming.yFp / SCALE); }

  function isAlive(lemming) {
    return lemming && Constants.TERMINAL_STATES.indexOf(lemming.state) < 0;
  }

  function isGrounded(terrain, lemming) {
    var x = pixelX(lemming);
    var y = pixelY(lemming);
    return terrain.isSolid(x - 2, y + 1) || terrain.isSolid(x + 2, y + 1);
  }

  function frontRegion(lemming, horizontalDistance, topOffset, height) {
    var x = pixelX(lemming);
    var direction = lemming.direction < 0 ? -1 : 1;
    return {
      x: direction > 0 ? x + 3 : x - horizontalDistance - 3,
      y: pixelY(lemming) + topOffset,
      width: horizontalDistance,
      height: height
    };
  }

  function reject(engine, lemmingId, skillId, reason) {
    engine._emit("SKILL_REJECTED", { lemmingId: lemmingId, skillId: skillId, reason: reason });
    return { ok: false, reason: reason };
  }

  function assign(engine, lemmingId, skillId) {
    var state = engine.state;
    var lemming = state.lemmings.find(function (candidate) { return candidate.id === lemmingId; });
    if (Constants.SKILL_IDS.indexOf(skillId) < 0) return reject(engine, lemmingId, skillId, "unknown-skill");
    if (!isAlive(lemming)) return reject(engine, lemmingId, skillId, "invalid-target");
    if (!state.skillStock[skillId]) return reject(engine, lemmingId, skillId, "out-of-stock");

    var terrain = engine.terrain;
    var region;
    if (skillId === "climber") {
      if (lemming.abilities.climber) return reject(engine, lemmingId, skillId, "already-owned");
      lemming.abilities.climber = true;
    } else if (skillId === "floater") {
      if (lemming.abilities.floater) return reject(engine, lemmingId, skillId, "already-owned");
      lemming.abilities.floater = true;
    } else if (skillId === "bomber") {
      if (lemming.bomberTicks != null) return reject(engine, lemmingId, skillId, "already-bombing");
      lemming.bomberTicks = Constants.BOMBER_TICKS;
    } else if (skillId === "blocker") {
      if (lemming.state !== "walk" || !isGrounded(terrain, lemming)) return reject(engine, lemmingId, skillId, "requires-grounded-walker");
      lemming.state = "block";
      lemming.vxFp = 0;
      lemming.actionTicks = 0;
    } else if (skillId === "builder") {
      if (lemming.state !== "walk" || !isGrounded(terrain, lemming)) return reject(engine, lemmingId, skillId, "requires-grounded-walker");
      lemming.state = "build";
      lemming.actionTicks = 0;
      lemming.actionProgress = 0;
    } else if (skillId === "basher") {
      region = frontRegion(lemming, 13, -14, 14);
      if (lemming.state !== "walk" || !terrain.anyDestructibleRect(region.x, region.y, region.width, region.height)) {
        return reject(engine, lemmingId, skillId, "requires-destructible-wall");
      }
      lemming.state = "bash";
      lemming.actionTicks = 0;
      lemming.actionProgress = 0;
    } else if (skillId === "miner") {
      region = frontRegion(lemming, 12, -2, 13);
      if (lemming.state !== "walk" || !terrain.anyDestructibleRect(region.x, region.y, region.width, region.height)) {
        return reject(engine, lemmingId, skillId, "requires-destructible-slope");
      }
      lemming.state = "mine";
      lemming.actionTicks = 0;
      lemming.actionProgress = 0;
    } else if (skillId === "digger") {
      if (lemming.state !== "walk" || !terrain.anyDestructibleRect(pixelX(lemming) - 5, pixelY(lemming) + 1, 11, 9)) {
        return reject(engine, lemmingId, skillId, "requires-destructible-floor");
      }
      lemming.state = "dig";
      lemming.actionTicks = 0;
      lemming.actionProgress = 0;
    }

    state.skillStock[skillId] -= 1;
    engine._emit("SKILL_ASSIGNED", { lemmingId: lemmingId, skillId: skillId, remaining: state.skillStock[skillId] });
    return { ok: true, skillId: skillId, remaining: state.skillStock[skillId] };
  }

  function tickBomb(engine, lemming, operations) {
    if (lemming.bomberTicks == null || !isAlive(lemming)) return false;
    lemming.bomberTicks -= 1;
    if (lemming.bomberTicks > 0) {
      if (lemming.bomberTicks % Constants.TICKS_PER_SECOND === 0) {
        engine._emit("BOMBER_COUNTDOWN", { lemmingId: lemming.id, seconds: lemming.bomberTicks / Constants.TICKS_PER_SECOND });
      }
      return false;
    }
    operations.push({
      type: "eraseEllipse",
      cx: pixelX(lemming),
      cy: pixelY(lemming) - 7,
      radiusX: Constants.BOMBER_RADIUS,
      radiusY: Constants.BOMBER_RADIUS,
      sourceId: lemming.id,
      localSequence: 0
    });
    lemming.bomberTicks = null;
    engine._loseLemming(lemming, "bomber");
    engine._emit("BOMBER_EXPLODED", { lemmingId: lemming.id });
    return true;
  }

  function updateAction(engine, lemming, operations) {
    var terrain = engine.terrain;
    var x = pixelX(lemming);
    var y = pixelY(lemming);
    var direction = lemming.direction < 0 ? -1 : 1;
    var region;
    if (["build", "bash", "mine", "dig"].indexOf(lemming.state) < 0) return false;

    lemming.actionTicks = (lemming.actionTicks || 0) + 1;
    if (lemming.actionTicks % Constants.ACTION_PERIOD_TICKS !== 0) return true;

    if (lemming.state === "build") {
      if (lemming.actionProgress >= Constants.BUILDER_STEPS) {
        lemming.state = "walk";
        return false;
      }
      operations.push({
        type: "fillRect",
        x: direction > 0 ? x + 2 : x - 11,
        y: y - 1,
        width: 10,
        // Five pixels keeps consecutive 4 px rises physically connected, so the
        // completed staircase is traversable by followers instead of only its builder.
        height: 5,
        material: Constants.MATERIAL.BUILDER_BRICK,
        preserveSteel: true,
        sourceId: lemming.id,
        localSequence: lemming.actionProgress
      });
      lemming.xFp += direction * Constants.BUILDER_STEP_X * SCALE;
      lemming.yFp -= Constants.BUILDER_STEP_Y * SCALE;
      lemming.actionProgress += 1;
      engine._emit("BUILDER_STEP", { lemmingId: lemming.id, step: lemming.actionProgress });
      return true;
    }

    if (lemming.state === "bash") {
      region = frontRegion(lemming, 13, -14, 14);
      if (!terrain.anyDestructibleRect(region.x, region.y, region.width, region.height)) {
        lemming.state = "walk";
        return false;
      }
      operations.push({
        type: "eraseEllipse",
        cx: x + direction * 8,
        cy: y - 7,
        radiusX: 7,
        radiusY: 7,
        sourceId: lemming.id,
        localSequence: lemming.actionProgress
      });
      lemming.xFp += direction * SCALE;
      lemming.actionProgress += 1;
      return true;
    }

    if (lemming.state === "mine") {
      region = frontRegion(lemming, 12, -2, 13);
      if (!terrain.anyDestructibleRect(region.x, region.y, region.width, region.height)) {
        lemming.state = "fall";
        lemming.fallStartY = y;
        return false;
      }
      operations.push({
        type: "eraseEllipse",
        cx: x + direction * 6,
        cy: y + 5,
        // The diagonal gallery must clear a full character-height corridor so
        // ordinary followers can traverse the miner's authored route.
        radiusX: 8,
        radiusY: 10,
        sourceId: lemming.id,
        localSequence: lemming.actionProgress
      });
      lemming.xFp += direction * SCALE;
      lemming.yFp += SCALE;
      lemming.actionProgress += 1;
      return true;
    }

    if (!terrain.anyDestructibleRect(x - 5, y + 1, 11, 9)) {
      lemming.state = "fall";
      lemming.fallStartY = y;
      return false;
    }
    operations.push({
      type: "eraseEllipse",
      cx: x,
      cy: y + 5,
      radiusX: 5,
      radiusY: 5,
      sourceId: lemming.id,
      localSequence: lemming.actionProgress
    });
    lemming.yFp += SCALE;
    lemming.actionProgress += 1;
    return true;
  }

  Lumenkin.Simulation.Skills = {
    assign: assign,
    tickBomb: tickBomb,
    updateAction: updateAction,
    isAlive: isAlive,
    isGrounded: isGrounded,
    pixelX: pixelX,
    pixelY: pixelY
  };
}(typeof window !== "undefined" ? window : globalThis));
