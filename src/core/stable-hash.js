(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Core = Lumenkin.Core || {};

  function stableStringify(value) {
    if (value === null || typeof value !== "object") {
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new TypeError("StableHash cannot serialize a non-finite number.");
      }
      return JSON.stringify(value);
    }
    if (ArrayBuffer.isView(value)) {
      return "[" + Array.prototype.join.call(value, ",") + "]";
    }
    if (Array.isArray(value)) {
      return "[" + value.map(stableStringify).join(",") + "]";
    }
    return "{" + Object.keys(value).sort().map(function (key) {
      return JSON.stringify(key) + ":" + stableStringify(value[key]);
    }).join(",") + "}";
  }

  function hashString(value) {
    var text = String(value);
    var hash = 2166136261 >>> 0;
    var index;
    for (index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return ("00000000" + hash.toString(16)).slice(-8);
  }

  function hashValue(value) {
    return hashString(stableStringify(value));
  }

  Lumenkin.Core.StableHash = {
    stringify: stableStringify,
    string: hashString,
    value: hashValue
  };
}(typeof window !== "undefined" ? window : globalThis));
