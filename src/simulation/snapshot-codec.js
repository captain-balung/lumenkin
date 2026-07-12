(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var TerrainMask = Lumenkin.Simulation.TerrainMask;

  function clonePlain(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function encodeMask(mask) {
    Lumenkin.invariant(mask instanceof TerrainMask, "SnapshotCodec.encodeMask requires a TerrainMask.");
    var parts = [];
    var pixels = mask.pixels;
    var index = 0;
    var value;
    var count;
    while (index < pixels.length) {
      value = pixels[index];
      count = 1;
      while (index + count < pixels.length && pixels[index + count] === value && count < 1679615) count += 1;
      parts.push(count.toString(36) + "." + value.toString(36));
      index += count;
    }
    return {
      width: mask.width,
      height: mask.height,
      encoding: "rle-base36-v1",
      data: parts.join(",")
    };
  }

  function decodeMask(encoded) {
    Lumenkin.invariant(encoded && encoded.encoding === "rle-base36-v1", "Unsupported terrain snapshot encoding.");
    var length = Number(encoded.width) * Number(encoded.height);
    Lumenkin.invariant(Number.isInteger(length) && length > 0, "Terrain snapshot dimensions are invalid.");
    var pixels = new Uint8Array(length);
    var offset = 0;
    var runs = encoded.data ? encoded.data.split(",") : [];
    runs.forEach(function (run) {
      var pair = run.split(".");
      var count = parseInt(pair[0], 36);
      var value = parseInt(pair[1], 36);
      Lumenkin.invariant(pair.length === 2 && Number.isInteger(count) && count > 0, "Terrain snapshot contains an invalid run.");
      Lumenkin.invariant(Number.isInteger(value) && value >= 0 && value <= 255, "Terrain snapshot contains an invalid material.");
      Lumenkin.invariant(offset + count <= pixels.length, "Terrain snapshot overflows its dimensions.");
      pixels.fill(value, offset, offset + count);
      offset += count;
    });
    Lumenkin.invariant(offset === pixels.length, "Terrain snapshot does not fill its dimensions.");
    return new TerrainMask(Number(encoded.width), Number(encoded.height), pixels);
  }

  function encodeEngine(engine) {
    return {
      schemaVersion: 1,
      engineVersion: Lumenkin.version,
      levelId: engine.state.levelId,
      levelHash: engine.state.levelHash,
      state: clonePlain(engine.state),
      terrain: encodeMask(engine.terrain),
      commandQueue: clonePlain(engine._commandQueue),
      nextCommandSequence: engine._nextCommandSequence
    };
  }

  Lumenkin.Simulation.SnapshotCodec = {
    encodeMask: encodeMask,
    decodeMask: decodeMask,
    encodeEngine: encodeEngine,
    clonePlain: clonePlain
  };
}(typeof window !== "undefined" ? window : globalThis));
