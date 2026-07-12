(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};

  Lumenkin.version = Lumenkin.version || "0.1.0";
  Lumenkin.Core = Lumenkin.Core || {};
  Lumenkin.Data = Lumenkin.Data || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};

  Lumenkin.invariant = Lumenkin.invariant || function invariant(condition, message) {
    if (!condition) {
      throw new Error(message || "Lumenkin invariant failed.");
    }
  };
}(typeof window !== "undefined" ? window : globalThis));
