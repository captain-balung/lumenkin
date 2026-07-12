(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var Constants = Lumenkin.Core.Constants;
  var SCALE = Constants.FIXED_POINT_SCALE;

  function normalizedRect(item) {
    return {
      x: Number(item.x || 0),
      y: Number(item.y || 0),
      width: Number(item.width == null ? item.w : item.width) || 0,
      height: Number(item.height == null ? item.h : item.height) || 0
    };
  }

  function activeAt(hazard, tick) {
    var period = Number(hazard.periodTicks || 0);
    if (!period) return hazard.enabled !== false;
    var activeTicks = Math.max(0, Math.min(period, Number(hazard.activeTicks == null ? period : hazard.activeTicks)));
    var phase = Number(hazard.phaseTicks || hazard.phase || 0);
    var cycle = ((tick + phase) % period + period) % period;
    return hazard.enabled !== false && cycle < activeTicks;
  }

  function overlapsLemming(item, lemming) {
    var rect = normalizedRect(item);
    var x = Math.floor(lemming.xFp / SCALE);
    var feetY = Math.floor(lemming.yFp / SCALE);
    var left = x - Constants.LEMMING_HALF_WIDTH;
    var right = x + Constants.LEMMING_HALF_WIDTH;
    var top = feetY - Constants.LEMMING_HEIGHT;
    var bottom = feetY;
    return right >= rect.x && left < rect.x + rect.width && bottom >= rect.y && top < rect.y + rect.height;
  }

  function typeOf(hazard) {
    return String(hazard.type || hazard.kind || "hazard").toLowerCase();
  }

  function lethalReason(hazard, tick, lemming) {
    if (!activeAt(hazard, tick) || !overlapsLemming(hazard, lemming)) return null;
    var type = typeOf(hazard);
    if (["water", "lava", "abyss", "spikes", "spike", "fire", "flame", "crusher", "snare", "trap", "bear-trap"].indexOf(type) >= 0) {
      return type;
    }
    return hazard.lethal === false ? null : type;
  }

  function firstLethal(hazards, tick, lemming) {
    var ordered = (hazards || []).slice().sort(function (left, right) {
      return String(left.id || "").localeCompare(String(right.id || ""));
    });
    var index;
    var reason;
    for (index = 0; index < ordered.length; index += 1) {
      reason = lethalReason(ordered[index], tick, lemming);
      if (reason) return { hazard: ordered[index], reason: reason };
    }
    return null;
  }

  Lumenkin.Simulation.Hazards = {
    activeAt: activeAt,
    overlapsLemming: overlapsLemming,
    lethalReason: lethalReason,
    firstLethal: firstLethal,
    normalizedRect: normalizedRect
  };
}(typeof window !== "undefined" ? window : globalThis));
