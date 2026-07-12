(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Core = Lumenkin.Core || {};

  var Constants = {
    TICKS_PER_SECOND: 50,
    FIXED_POINT_SCALE: 256,
    WALK_SPEED_FP: 256,
    CLIMB_SPEED_FP: 256,
    GRAVITY_FP: 64,
    MAX_FALL_SPEED_FP: 768,
    FLOATER_SPEED_FP: 192,
    SAFE_FALL_PIXELS: 128,
    FLOATER_OPEN_PIXELS: 12,
    LEMMING_HALF_WIDTH: 3,
    LEMMING_HEIGHT: 15,
    WALK_STEP_UP_PIXELS: 12,
    ENTRANCE_FOOT_OFFSET: 79,
    BOMBER_TICKS: 150,
    BOMBER_RADIUS: 18,
    BUILDER_STEPS: 12,
    BUILDER_STEP_X: 8,
    BUILDER_STEP_Y: 4,
    ACTION_PERIOD_TICKS: 4,
    MATERIAL: {
      AIR: 0,
      EARTH: 1,
      BUILDER_BRICK: 2,
      STEEL: 128
    },
    SKILL_IDS: [
      "climber",
      "floater",
      "bomber",
      "blocker",
      "builder",
      "basher",
      "miner",
      "digger"
    ],
    ACTIVE_STATES: [
      "walk",
      "fall",
      "float",
      "climb",
      "block",
      "build",
      "bash",
      "mine",
      "dig"
    ],
    TERMINAL_STATES: ["dead", "rescued"]
  };

  Object.freeze(Constants.MATERIAL);
  Object.freeze(Constants.SKILL_IDS);
  Object.freeze(Constants.ACTIVE_STATES);
  Object.freeze(Constants.TERMINAL_STATES);
  Object.freeze(Constants);

  Lumenkin.Core.Constants = Constants;
}(typeof window !== "undefined" ? window : globalThis));
