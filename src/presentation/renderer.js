(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Presentation = Lumenkin.Presentation || {};

  var TICKS_PER_SECOND = Lumenkin.Core && Lumenkin.Core.Constants ? Lumenkin.Core.Constants.TICKS_PER_SECOND : 50;
  var FIXED_POINT_SCALE = Lumenkin.Core && Lumenkin.Core.Constants ? Lumenkin.Core.Constants.FIXED_POINT_SCALE : 256;
  var MATERIAL = Lumenkin.Core && Lumenkin.Core.Constants ? Lumenkin.Core.Constants.MATERIAL : { AIR: 0, EARTH: 1, BUILDER_BRICK: 2, STEEL: 128 };
  var TERMINAL_STATES = { dead: true, rescued: true };
  var CHARACTER_SIZE = 58;

  var THEME_COLORS = {
    moonroot: { sky: "#061d24", earth: "#246e5f", steel: "#b8d8cf", glow: "#63e3c8", gold: "#e2b85b" },
    emberglass: { sky: "#1b101b", earth: "#8f4327", steel: "#bda17d", glow: "#ff9747", gold: "#efbd64" },
    tidecrystal: { sky: "#071b35", earth: "#246f8d", steel: "#c1eef0", glow: "#62e2eb", gold: "#e0bd6b" },
    starvault: { sky: "#0c102e", earth: "#604b8a", steel: "#d6c9ec", glow: "#b99be8", gold: "#e3bf71" }
  };

  function clamp(value, minimum, maximum) {
    value = Number(value);
    if (!Number.isFinite(value)) value = minimum;
    return Math.max(minimum, Math.min(maximum, value));
  }

  function number(value, fallback) {
    value = Number(value);
    return Number.isFinite(value) ? value : fallback;
  }

  function now() {
    return root.performance && typeof root.performance.now === "function" ? root.performance.now() : Date.now();
  }

  function normalizeTheme(value) {
    value = String(value || "moonroot").toLowerCase();
    if (value.indexOf("ember") >= 0) return "emberglass";
    if (value.indexOf("tide") >= 0 || value.indexOf("crystal") >= 0) return "tidecrystal";
    if (value.indexOf("star") >= 0 || value.indexOf("vault") >= 0) return "starvault";
    return "moonroot";
  }

  function normalizeRect(item) {
    item = item || {};
    return {
      x: number(item.x, 0),
      y: number(item.y, 0),
      width: Math.max(0, number(item.width == null ? item.w : item.width, 0)),
      height: Math.max(0, number(item.height == null ? item.h : item.height, 0))
    };
  }

  function configureContext(context) {
    if (!context) return context;
    context.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in context) context.imageSmoothingQuality = "high";
    return context;
  }

  function createCanvas(document, width, height) {
    var canvas;
    if (document && typeof document.createElement === "function") {
      canvas = document.createElement("canvas");
    } else if (typeof root.OffscreenCanvas === "function") {
      canvas = new root.OffscreenCanvas(width, height);
    } else {
      throw new Error("Lumenkin renderer requires a Canvas-capable document.");
    }
    canvas.width = Math.max(1, Math.ceil(width));
    canvas.height = Math.max(1, Math.ceil(height));
    configureContext(canvas.getContext("2d"));
    return canvas;
  }

  function isImageReady(record) {
    if (!record || !record.image) return false;
    return Boolean(record.loaded || record.image.complete && (record.image.naturalWidth || record.image.width));
  }

  function AssetLibrary(manifest, onReady) {
    manifest = manifest || root.LUMENKIN_ASSET_MANIFEST || { assets: [] };
    this.manifest = manifest;
    this.onReady = onReady;
    this.entries = Object.create(null);
    this.records = Object.create(null);
    (manifest.assets || []).forEach(function (entry) {
      this.entries[entry.id] = entry;
    }, this);
  }

  AssetLibrary.prototype.entry = function entry(id) {
    return this.entries[id] || null;
  };

  AssetLibrary.prototype.load = function load(id) {
    if (!id) return null;
    if (this.records[id]) return this.records[id];
    var entry = this.entries[id];
    if (!entry) return null;
    var preloaded = this.manifest.images && this.manifest.images[id];
    if (preloaded) {
      this.records[id] = { entry: entry, image: preloaded, loaded: true, failed: false };
      return this.records[id];
    }
    var ImageConstructor = root.Image;
    if (typeof ImageConstructor !== "function") return null;
    var image = new ImageConstructor();
    var record = { entry: entry, image: image, loaded: false, failed: false };
    var self = this;
    image.onload = function () {
      record.loaded = true;
      if (typeof self.onReady === "function") self.onReady(entry);
    };
    image.onerror = function () { record.failed = true; };
    image.decoding = "async";
    image.src = entry.path;
    if (image.complete && (image.naturalWidth || image.width)) record.loaded = true;
    this.records[id] = record;
    return record;
  };

  function Renderer(options) {
    options = options || {};
    if (!options.canvas || typeof options.canvas.getContext !== "function") {
      throw new Error("Lumenkin.Presentation.Renderer requires a canvas.");
    }
    this.canvas = options.canvas;
    this.minimap = options.minimap || null;
    this.document = this.canvas.ownerDocument || root.document || null;
    this.context = configureContext(this.canvas.getContext("2d"));
    this.minimapContext = this.minimap ? configureContext(this.minimap.getContext("2d")) : null;
    this.level = null;
    this.engine = null;
    this.theme = "moonroot";
    this.worldWidth = 1280;
    this.worldHeight = 720;
    this.viewportWidth = 1440;
    this.viewportHeight = 810;
    this.zoom = 1;
    this.pixelRatio = 1;
    this.minimapPixelRatio = 1;
    this.camera = { x: 0, y: 0, targetX: 0 };
    this.hoveredLemmingId = null;
    this.selectedLemmingId = null;
    this.reducedMotion = false;
    this.lastRenderTime = 0;
    this.lastPositionTick = null;
    this.previousPositions = Object.create(null);
    this.currentPositions = Object.create(null);
    this.terminalTimes = Object.create(null);
    this.terrainObject = null;
    this.lastTerrainTick = null;
    this.terrainDirtyFull = true;
    this.brickTiles = Object.create(null);
    this.assets = new AssetLibrary(options.assetManifest, this._assetReady.bind(this));
    this.earthMaskCanvas = null;
    this.brickMaskCanvas = null;
    this.steelMaskCanvas = null;
    this.surfaceMaskCanvas = null;
    this.terrainCanvas = null;
    this.paintScratch = null;
    this._preloadCommonAssets();
    this.resize();
  }

  Renderer.prototype._assetReady = function assetReady(entry) {
    if (entry && entry.path && entry.path.indexOf("assets/terrain/") === 0) this.terrainDirtyFull = true;
  };

  Renderer.prototype._preloadCommonAssets = function preloadCommonAssets() {
    var ids = [
      "lumenkin-idle", "lumenkin-walk", "lumenkin-turn", "lumenkin-spawn", "lumenkin-fall", "lumenkin-float",
      "lumenkin-climb", "lumenkin-block", "lumenkin-build", "lumenkin-bash", "lumenkin-mine", "lumenkin-dig",
      "lumenkin-bomb", "lumenkin-exit", "lumenkin-death-impact", "lumenkin-death-drown", "lumenkin-death-burn", "lumenkin-death-crush",
      "assign-glow", "dig-debris", "bash-debris", "mine-debris", "build-sparkle", "explosion", "rescue-light",
      "impact-dust", "water-splash", "burn-embers", "vanish-poof",
      "crusher", "flame", "spikes", "beast-trap", "water-surface", "lava-surface", "abyss-vignette", "saw", "steam-vent", "danger-mist"
    ];
    ids.forEach(function (id) { this.assets.load(id); }, this);
  };

  Renderer.prototype._preloadTheme = function preloadTheme() {
    var theme = this.theme;
    [
      theme + "-background-far", theme + "-background-mid", theme + "-destructible-fill",
      theme + "-indestructible", theme + "-surface-cap", theme + "-entrance", theme + "-exit",
      "builder-brick-atlas"
    ].forEach(function (id) { this.assets.load(id); }, this);
  };

  Renderer.prototype._logicalSize = function logicalSize(canvas, fallbackWidth, fallbackHeight) {
    var rect = typeof canvas.getBoundingClientRect === "function" ? canvas.getBoundingClientRect() : null;
    var width = rect && rect.width || canvas.clientWidth || fallbackWidth;
    var height = rect && rect.height || canvas.clientHeight || fallbackHeight;
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  };

  Renderer.prototype.resize = function resize() {
    var size = this._logicalSize(this.canvas, this.viewportWidth || 1440, this.viewportHeight || 810);
    this.pixelRatio = clamp(root.devicePixelRatio || 1, 1, 2);
    var pixelWidth = Math.max(1, Math.round(size.width * this.pixelRatio));
    var pixelHeight = Math.max(1, Math.round(size.height * this.pixelRatio));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this.viewportWidth = size.width;
    this.viewportHeight = size.height;
    this.context = configureContext(this.canvas.getContext("2d"));
    if (typeof this.context.setTransform === "function") this.context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    this.zoom = clamp(this.viewportHeight / Math.max(1, this.worldHeight), 0.68, 1.35);

    if (this.minimap) {
      var miniSize = this._logicalSize(this.minimap, 260, 70);
      this.minimapPixelRatio = clamp(root.devicePixelRatio || 1, 1, 2);
      var miniWidth = Math.max(1, Math.round(miniSize.width * this.minimapPixelRatio));
      var miniHeight = Math.max(1, Math.round(miniSize.height * this.minimapPixelRatio));
      if (this.minimap.width !== miniWidth) this.minimap.width = miniWidth;
      if (this.minimap.height !== miniHeight) this.minimap.height = miniHeight;
      this.minimapLogicalWidth = miniSize.width;
      this.minimapLogicalHeight = miniSize.height;
      this.minimapContext = configureContext(this.minimap.getContext("2d"));
      if (typeof this.minimapContext.setTransform === "function") this.minimapContext.setTransform(this.minimapPixelRatio, 0, 0, this.minimapPixelRatio, 0, 0);
    }
    this._clampCamera();
    return { width: this.viewportWidth, height: this.viewportHeight, pixelRatio: this.pixelRatio, zoom: this.zoom };
  };

  Renderer.prototype._maxCameraX = function maxCameraX() {
    return Math.max(0, this.worldWidth - this.viewportWidth / this.zoom);
  };

  Renderer.prototype._clampCamera = function clampCamera() {
    var maximum = this._maxCameraX();
    this.camera.targetX = clamp(this.camera.targetX, 0, maximum);
    this.camera.x = clamp(this.camera.x, 0, maximum);
    this.camera.y = clamp(this.camera.y, 0, Math.max(0, this.worldHeight - this.viewportHeight / this.zoom));
  };

  Renderer.prototype.setLevel = function setLevel(level, engine) {
    this.level = level || null;
    this.engine = engine || null;
    var normalized = engine && engine.level || {};
    var world = level && level.world || {};
    this.worldWidth = Math.max(1, Math.round(number(normalized.width, number(world.width, 1280))));
    this.worldHeight = Math.max(1, Math.round(number(normalized.height, number(world.height, 720))));
    this.theme = normalizeTheme(normalized.themeId || level && (level.themeId || level.theme));
    this.lastPositionTick = null;
    this.previousPositions = Object.create(null);
    this.currentPositions = Object.create(null);
    this.terminalTimes = Object.create(null);
    this.hoveredLemmingId = null;
    this.selectedLemmingId = null;
    this.lastTerrainTick = null;
    this._preloadTheme();
    this._setupTerrainCanvases(engine && engine.terrain);
    this.resize();
    var start = world.cameraStart || {};
    this.camera.x = this.camera.targetX = clamp(number(start.x, 0), 0, this._maxCameraX());
    this.camera.y = number(start.y, 0);
    this._clampCamera();
    return this;
  };

  Renderer.prototype._setupTerrainCanvases = function setupTerrainCanvases(terrain) {
    if (!terrain) return;
    this.terrainObject = terrain;
    this.earthMaskCanvas = createCanvas(this.document, terrain.width, terrain.height);
    this.brickMaskCanvas = createCanvas(this.document, terrain.width, terrain.height);
    this.steelMaskCanvas = createCanvas(this.document, terrain.width, terrain.height);
    this.surfaceMaskCanvas = createCanvas(this.document, terrain.width, terrain.height);
    this.terrainCanvas = createCanvas(this.document, terrain.width, terrain.height);
    this.paintScratch = createCanvas(this.document, 1, 1);
    this.terrainDirtyFull = true;
    this._syncTerrainFull(terrain);
  };

  Renderer.prototype._setMaskPixel = function setMaskPixel(imageData, index, red, green, blue, alpha) {
    var offset = index * 4;
    imageData.data[offset] = red;
    imageData.data[offset + 1] = green;
    imageData.data[offset + 2] = blue;
    imageData.data[offset + 3] = alpha;
  };

  Renderer.prototype._syncTerrainFull = function syncTerrainFull(terrain) {
    if (!terrain || !this.terrainCanvas) return;
    this._syncTerrainRegion(terrain, 0, 0, terrain.width, terrain.height);
    this.terrainDirtyFull = false;
  };

  Renderer.prototype._syncTerrainRegion = function syncTerrainRegion(terrain, x, y, width, height) {
    if (!terrain || !this.earthMaskCanvas) return;
    var left = Math.max(0, Math.floor(x));
    var top = Math.max(0, Math.floor(y));
    var right = Math.min(terrain.width, Math.ceil(x + width));
    var bottom = Math.min(terrain.height, Math.ceil(y + height));
    var regionWidth = right - left;
    var regionHeight = bottom - top;
    if (regionWidth <= 0 || regionHeight <= 0) return;

    var earthContext = configureContext(this.earthMaskCanvas.getContext("2d"));
    var brickContext = configureContext(this.brickMaskCanvas.getContext("2d"));
    var steelContext = configureContext(this.steelMaskCanvas.getContext("2d"));
    var surfaceContext = configureContext(this.surfaceMaskCanvas.getContext("2d"));
    var earthData = earthContext.createImageData(regionWidth, regionHeight);
    var brickData = brickContext.createImageData(regionWidth, regionHeight);
    var steelData = steelContext.createImageData(regionWidth, regionHeight);
    var surfaceData = surfaceContext.createImageData(regionWidth, regionHeight);
    var px;
    var py;
    var local;
    var material;
    var above;
    var depth;
    for (py = top; py < bottom; py += 1) {
      for (px = left; px < right; px += 1) {
        local = (py - top) * regionWidth + (px - left);
        material = terrain.pixels[py * terrain.width + px];
        if (material === MATERIAL.STEEL) this._setMaskPixel(steelData, local, 255, 255, 255, 255);
        else if (material === MATERIAL.BUILDER_BRICK) this._setMaskPixel(brickData, local, 255, 255, 255, 255);
        else if (material !== MATERIAL.AIR) this._setMaskPixel(earthData, local, 255, 255, 255, 255);
        if (material !== MATERIAL.AIR) {
          above = py <= 0 ? MATERIAL.AIR : terrain.pixels[(py - 1) * terrain.width + px];
          if (above === MATERIAL.AIR) {
            for (depth = 0; depth < 5 && py - top + depth < regionHeight; depth += 1) {
              this._setMaskPixel(surfaceData, local + depth * regionWidth, 255, 255, 255, Math.max(90, 255 - depth * 36));
            }
          }
        }
      }
    }
    earthContext.putImageData(earthData, left, top);
    brickContext.putImageData(brickData, left, top);
    steelContext.putImageData(steelData, left, top);
    surfaceContext.putImageData(surfaceData, left, top);
    this._paintTerrainRegion(left, top, regionWidth, regionHeight);
  };

  Renderer.prototype._themeBrickTile = function themeBrickTile() {
    if (this.brickTiles[this.theme]) return this.brickTiles[this.theme];
    var record = this.assets.load("builder-brick-atlas");
    if (!isImageReady(record)) return null;
    var index = ["moonroot", "emberglass", "tidecrystal", "starvault"].indexOf(this.theme);
    var tile = createCanvas(this.document, 256, 256);
    var context = configureContext(tile.getContext("2d"));
    context.drawImage(record.image, index * 256, 0, 256, 256, 0, 0, 256, 256);
    this.brickTiles[this.theme] = tile;
    return tile;
  };

  Renderer.prototype._fillMaskedLayer = function fillMaskedLayer(maskCanvas, assetId, fallback, left, top, width, height, sourceOverride) {
    if (!maskCanvas || !this.paintScratch) return;
    if (this.paintScratch.width !== width) this.paintScratch.width = width;
    if (this.paintScratch.height !== height) this.paintScratch.height = height;
    var context = configureContext(this.paintScratch.getContext("2d"));
    if (typeof context.setTransform === "function") context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, width, height);
    var record = assetId ? this.assets.load(assetId) : null;
    var source = sourceOverride || isImageReady(record) && record.image;
    if (source && typeof context.createPattern === "function") {
      var pattern = context.createPattern(source, "repeat");
      if (pattern) {
        context.save();
        context.translate(-left, -top);
        context.fillStyle = pattern;
        context.fillRect(left, top, width, height);
        context.restore();
      } else {
        context.fillStyle = fallback;
        context.fillRect(0, 0, width, height);
      }
    } else {
      var gradient = typeof context.createLinearGradient === "function" ? context.createLinearGradient(0, 0, 0, height) : null;
      if (gradient) {
        gradient.addColorStop(0, fallback);
        gradient.addColorStop(1, THEME_COLORS[this.theme].sky);
        context.fillStyle = gradient;
      } else {
        context.fillStyle = fallback;
      }
      context.fillRect(0, 0, width, height);
    }
    context.globalCompositeOperation = "destination-in";
    context.drawImage(maskCanvas, left, top, width, height, 0, 0, width, height);
    context.globalCompositeOperation = "source-over";
    configureContext(this.terrainCanvas.getContext("2d")).drawImage(this.paintScratch, 0, 0, width, height, left, top, width, height);
  };

  Renderer.prototype._paintTerrainRegion = function paintTerrainRegion(left, top, width, height) {
    if (!this.terrainCanvas) return;
    var colors = THEME_COLORS[this.theme];
    var context = configureContext(this.terrainCanvas.getContext("2d"));
    context.clearRect(left, top, width, height);
    this._fillMaskedLayer(this.earthMaskCanvas, this.theme + "-destructible-fill", colors.earth, left, top, width, height);
    this._fillMaskedLayer(this.brickMaskCanvas, null, colors.gold, left, top, width, height, this._themeBrickTile());
    this._fillMaskedLayer(this.steelMaskCanvas, this.theme + "-indestructible", colors.steel, left, top, width, height);
    context.save();
    context.globalAlpha = 0.92;
    this._fillMaskedLayer(this.surfaceMaskCanvas, this.theme + "-surface-cap", colors.glow, left, top, width, height);
    context.restore();
  };

  Renderer.prototype._syncDynamicTerrain = function syncDynamicTerrain(engine) {
    var terrain = engine && engine.terrain;
    var state = engine && engine.state;
    if (!terrain || !state) return;
    if (terrain !== this.terrainObject || !this.terrainCanvas) {
      this._setupTerrainCanvases(terrain);
      this.lastTerrainTick = state.tick;
      return;
    }
    if (this.terrainDirtyFull) {
      this._syncTerrainFull(terrain);
      this.lastTerrainTick = state.tick;
      return;
    }
    if (state.tick === this.lastTerrainTick) return;
    (state.lemmings || []).forEach(function (lemming) {
      var active = lemming.state === "build" || lemming.state === "bash" || lemming.state === "mine" || lemming.state === "dig" || lemming.bomberTicks != null || lemming.lossReason === "bomber";
      if (!active) return;
      var x = lemming.xFp / FIXED_POINT_SCALE;
      var y = lemming.yFp / FIXED_POINT_SCALE;
      this._syncTerrainRegion(terrain, x - 48, y - 60, 96, 104);
    }, this);
    this.lastTerrainTick = state.tick;
  };

  Renderer.prototype._syncPositions = function syncPositions(state) {
    if (!state || state.tick === this.lastPositionTick) return;
    this.previousPositions = this.currentPositions;
    this.currentPositions = Object.create(null);
    (state.lemmings || []).forEach(function (lemming) {
      this.currentPositions[lemming.id] = { x: lemming.xFp / FIXED_POINT_SCALE, y: lemming.yFp / FIXED_POINT_SCALE };
      if (!this.previousPositions[lemming.id]) this.previousPositions[lemming.id] = this.currentPositions[lemming.id];
      if (TERMINAL_STATES[lemming.state] && this.terminalTimes[lemming.id] == null) this.terminalTimes[lemming.id] = state.tick;
    }, this);
    this.lastPositionTick = state.tick;
  };

  Renderer.prototype._position = function position(lemming, alpha) {
    var current = this.currentPositions[lemming.id] || { x: lemming.xFp / FIXED_POINT_SCALE, y: lemming.yFp / FIXED_POINT_SCALE };
    var previous = this.previousPositions[lemming.id] || current;
    return { x: previous.x + (current.x - previous.x) * alpha, y: previous.y + (current.y - previous.y) * alpha };
  };

  Renderer.prototype._drawCover = function drawCover(context, record, width, height, panFactor, fallback) {
    if (!isImageReady(record)) {
      var gradient = context.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, fallback || THEME_COLORS[this.theme].sky);
      gradient.addColorStop(1, "#020811");
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
      return;
    }
    var image = record.image;
    var sourceWidth = image.naturalWidth || image.width || record.entry.width;
    var sourceHeight = image.naturalHeight || image.height || record.entry.height;
    var scale = Math.max(width / sourceWidth, height / sourceHeight) * 1.08;
    var drawWidth = sourceWidth * scale;
    var drawHeight = sourceHeight * scale;
    var progress = this._maxCameraX() ? this.camera.x / this._maxCameraX() : 0.5;
    var x = -(drawWidth - width) * clamp(progress * panFactor + (1 - panFactor) * 0.5, 0, 1);
    var y = -(drawHeight - height) * 0.52;
    context.drawImage(image, x, y, drawWidth, drawHeight);
  };

  Renderer.prototype._drawBackgrounds = function drawBackgrounds(context) {
    this._drawCover(context, this.assets.load(this.theme + "-background-far"), this.viewportWidth, this.viewportHeight, 0.34, THEME_COLORS[this.theme].sky);
    var haze = context.createLinearGradient(0, 0, 0, this.viewportHeight);
    haze.addColorStop(0, "rgba(2,8,17,.08)");
    haze.addColorStop(0.66, "rgba(7,20,29,.04)");
    haze.addColorStop(1, "rgba(1,5,10,.38)");
    context.fillStyle = haze;
    context.fillRect(0, 0, this.viewportWidth, this.viewportHeight);
    var mid = this.assets.load(this.theme + "-background-mid");
    if (isImageReady(mid)) {
      context.save();
      context.globalAlpha = 0.72;
      this._drawCover(context, mid, this.viewportWidth, this.viewportHeight, 0.58);
      context.restore();
    }
  };

  Renderer.prototype._frameIndex = function frameIndex(entry, tick, offset) {
    var animation = entry && entry.animation;
    if (!animation) return 0;
    if (this.reducedMotion) return 0;
    var frame = Math.floor((tick + (offset || 0)) * animation.fps / TICKS_PER_SECOND);
    if (animation.loop) return ((frame % animation.frames) + animation.frames) % animation.frames;
    return clamp(frame, 0, animation.frames - 1);
  };

  Renderer.prototype._drawAssetFrame = function drawAssetFrame(context, id, frame, x, y, width, height, flip, opacity) {
    var record = this.assets.load(id);
    if (!isImageReady(record)) return false;
    var entry = record.entry;
    var animation = entry.animation;
    var sx = 0;
    var sy = 0;
    var sw = entry.width;
    var sh = entry.height;
    if (animation) {
      frame = clamp(Math.floor(frame || 0), 0, animation.frames - 1);
      sx = frame % animation.columns * animation.frameWidth;
      sy = Math.floor(frame / animation.columns) * animation.frameHeight;
      sw = animation.frameWidth;
      sh = animation.frameHeight;
    }
    context.save();
    context.globalAlpha = opacity == null ? 1 : opacity;
    if (flip) {
      context.translate(x + width, y);
      context.scale(-1, 1);
      context.drawImage(record.image, sx, sy, sw, sh, 0, 0, width, height);
    } else {
      context.drawImage(record.image, sx, sy, sw, sh, x, y, width, height);
    }
    context.restore();
    return true;
  };

  Renderer.prototype._hazardAsset = function hazardAsset(type) {
    type = String(type || "").toLowerCase();
    if (type === "fire") return "flame";
    if (type === "spike") return "spikes";
    if (type === "trap" || type === "snare" || type === "bear-trap") return "beast-trap";
    if (type === "water") return "water-surface";
    if (type === "lava") return "lava-surface";
    if (type === "abyss") return "abyss-vignette";
    if (type.indexOf("steam") >= 0) return "steam-vent";
    if (type.indexOf("mist") >= 0) return "danger-mist";
    return type || "danger-mist";
  };

  Renderer.prototype._hazardActive = function hazardActive(hazard, tick) {
    if (Lumenkin.Simulation && Lumenkin.Simulation.Hazards && typeof Lumenkin.Simulation.Hazards.activeAt === "function") {
      return Lumenkin.Simulation.Hazards.activeAt(hazard, tick);
    }
    var period = number(hazard.periodTicks, 0);
    if (!period) return hazard.enabled !== false;
    var cycle = ((tick + number(hazard.phaseTicks || hazard.phase, 0)) % period + period) % period;
    return hazard.enabled !== false && cycle < number(hazard.activeTicks, period);
  };

  Renderer.prototype._drawHazards = function drawHazards(context, state, behind) {
    var hazards = this.engine && this.engine.level && this.engine.level.hazards || this.level && this.level.hazards || [];
    hazards.forEach(function (hazard) {
      var type = String(hazard.type || hazard.kind || "hazard").toLowerCase();
      var isBehind = type === "abyss" || type === "water" || type === "lava";
      if (isBehind !== behind) return;
      var rect = normalizeRect(hazard);
      if (!rect.width || !rect.height) return;
      var id = this._hazardAsset(type);
      var record = this.assets.load(id);
      var entry = record && record.entry;
      var frame = this._frameIndex(entry, state.tick, number(hazard.phaseTicks, 0));
      var active = this._hazardActive(hazard, state.tick);
      var opacity = active ? 1 : 0.44;
      if (id === "abyss-vignette") {
        if (!this._drawAssetFrame(context, id, 0, rect.x, rect.y, rect.width, rect.height, false, 0.86)) {
          context.fillStyle = "rgba(5,2,17,.88)";
          context.fillRect(rect.x, rect.y, rect.width, rect.height);
        }
        return;
      }
      if (!this._drawAssetFrame(context, id, frame, rect.x, rect.y, rect.width, rect.height, false, opacity)) {
        context.save();
        context.globalAlpha = opacity;
        context.fillStyle = type === "lava" || type === "fire" ? "#e9562e" : type === "water" ? "#35baca" : "#c8a153";
        context.fillRect(rect.x, rect.y, rect.width, rect.height);
        context.restore();
      }
    }, this);
  };

  Renderer.prototype._drawPortals = function drawPortals(context, state) {
    var entrances = this.engine && this.engine.level && this.engine.level.entrances || [];
    entrances.forEach(function (entrance, index) {
      var id = this.theme + "-entrance";
      var entry = this.assets.entry(id);
      var frame = this._frameIndex(entry, state.tick, index * 7);
      var width = 100;
      var height = 125;
      this._drawAssetFrame(context, id, frame, entrance.x - width / 2, entrance.y - height, width, height, entrance.direction < 0, 1);
    }, this);
    var exits = this.engine && this.engine.level && this.engine.level.exits || this.level && this.level.exits || [];
    exits.forEach(function (exit, index) {
      var rect = normalizeRect(exit);
      var id = this.theme + "-exit";
      var entry = this.assets.entry(id);
      var frame = this._frameIndex(entry, state.tick, index * 11);
      var width = Math.max(96, rect.width * 1.32);
      var height = Math.max(122, rect.height * 1.86);
      this._drawAssetFrame(context, id, frame, rect.x + rect.width / 2 - width / 2, rect.y + rect.height - height, width, height, false, 1);
    }, this);
  };

  Renderer.prototype._lemmingAnimation = function lemmingAnimation(lemming) {
    if (lemming.state === "rescued") return "exit";
    if (lemming.state === "dead") {
      var reason = String(lemming.lossReason || "").toLowerCase();
      if (reason === "water" || reason === "drown") return "death-drown";
      if (reason === "lava" || reason === "fire" || reason === "flame") return "death-burn";
      if (reason === "crusher" || reason === "crush") return "death-crush";
      return "death-impact";
    }
    if (lemming.bomberTicks != null) return "bomb";
    return ["idle", "walk", "turn", "spawn", "fall", "float", "climb", "block", "build", "bash", "mine", "dig"].indexOf(lemming.state) >= 0 ? lemming.state : "idle";
  };

  Renderer.prototype._actionFx = function actionFx(lemming) {
    if (lemming.state === "build") return "build-sparkle";
    if (lemming.state === "bash") return "bash-debris";
    if (lemming.state === "mine") return "mine-debris";
    if (lemming.state === "dig") return "dig-debris";
    if (lemming.state === "rescued") return "rescue-light";
    if (lemming.state !== "dead") return null;
    var reason = String(lemming.lossReason || "").toLowerCase();
    if (reason === "bomber") return "explosion";
    if (reason === "water") return "water-splash";
    if (reason === "lava" || reason === "fire" || reason === "flame") return "burn-embers";
    if (reason === "crusher") return "vanish-poof";
    return "impact-dust";
  };

  Renderer.prototype._drawSelection = function drawSelection(context, lemming, position, state) {
    var selected = String(this.selectedLemmingId) === String(lemming.id);
    var hovered = String(this.hoveredLemmingId) === String(lemming.id);
    if (!selected && !hovered) return;
    var pulse = 1 + Math.sin((state.tick + lemming.id * 3) / 7) * 0.08;
    context.save();
    context.strokeStyle = selected ? "rgba(255,225,145,.98)" : "rgba(105,235,220,.92)";
    context.lineWidth = selected ? 2.4 : 1.6;
    context.shadowColor = selected ? "#f5bf55" : "#4fe2d2";
    context.shadowBlur = selected ? 13 : 9;
    context.beginPath();
    context.ellipse(position.x, position.y - 13, 22 * pulse, 28 * pulse, 0, 0, Math.PI * 2);
    context.stroke();
    context.shadowBlur = 0;
    context.fillStyle = selected ? "rgba(255,225,145,.95)" : "rgba(114,239,224,.92)";
    context.beginPath();
    context.moveTo(position.x, position.y - 49);
    context.lineTo(position.x - 5, position.y - 40);
    context.lineTo(position.x + 5, position.y - 40);
    context.closePath();
    context.fill();
    context.restore();
  };

  Renderer.prototype._drawLemmings = function drawLemmings(context, state, alpha) {
    var lemmings = (state.lemmings || []).slice().sort(function (left, right) {
      return left.yFp - right.yFp || left.id - right.id;
    });
    lemmings.forEach(function (lemming) {
      var position = this._position(lemming, alpha);
      var animationName = this._lemmingAnimation(lemming);
      var id = "lumenkin-" + animationName;
      var entry = this.assets.entry(id);
      var timeBase = TERMINAL_STATES[lemming.state] ? Math.max(0, state.tick - number(this.terminalTimes[lemming.id], state.tick)) : lemming.actionTicks || state.tick + lemming.id * 4;
      var frame = this._frameIndex(entry, timeBase, 0);
      var terminalAge = TERMINAL_STATES[lemming.state] ? Math.max(0, state.tick - number(this.terminalTimes[lemming.id], state.tick)) : 0;
      var opacity = TERMINAL_STATES[lemming.state] ? clamp(1 - Math.max(0, terminalAge - 28) / 38, 0.12, 1) : 1;
      this._drawSelection(context, lemming, position, state);
      if (String(this.selectedLemmingId) === String(lemming.id)) {
        var selectedEntry = this.assets.entry("assign-glow");
        this._drawAssetFrame(context, "assign-glow", this._frameIndex(selectedEntry, state.tick, lemming.id), position.x - 36, position.y - 45, 72, 72, false, 0.9);
      }
      this._drawAssetFrame(context, id, frame, position.x - CHARACTER_SIZE / 2, position.y - CHARACTER_SIZE + 7, CHARACTER_SIZE, CHARACTER_SIZE, lemming.direction < 0, opacity);

      var fxId = this._actionFx(lemming);
      if (fxId) {
        var fxEntry = this.assets.entry(fxId);
        var fxFrame = this._frameIndex(fxEntry, state.tick, lemming.id * 2);
        this._drawAssetFrame(context, fxId, fxFrame, position.x - 34, position.y - 51, 68, 68, lemming.direction < 0, 0.86);
      }
      if (lemming.bomberTicks != null && lemming.state !== "dead") {
        var seconds = Math.max(1, Math.ceil(lemming.bomberTicks / TICKS_PER_SECOND));
        context.save();
        context.fillStyle = "rgba(4,17,25,.88)";
        context.strokeStyle = "#f2c665";
        context.lineWidth = 1.5;
        context.beginPath();
        context.arc(position.x, position.y - 48, 10, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.fillStyle = "#fff0be";
        context.font = "bold 11px Georgia, serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(String(seconds), position.x, position.y - 48.5);
        context.restore();
      }
    }, this);
  };

  Renderer.prototype._drawWorld = function drawWorld(context, state, alpha) {
    context.save();
    context.scale(this.zoom, this.zoom);
    context.translate(-this.camera.x, -this.camera.y);
    this._drawHazards(context, state, true);
    if (this.terrainCanvas) context.drawImage(this.terrainCanvas, 0, 0);
    this._drawPortals(context, state);
    this._drawHazards(context, state, false);
    this._drawLemmings(context, state, alpha);
    context.restore();
  };

  Renderer.prototype._drawMinimap = function drawMinimap(state) {
    var context = this.minimapContext;
    if (!context || !this.minimap) return;
    var width = this.minimapLogicalWidth || 260;
    var height = this.minimapLogicalHeight || 70;
    var scaleX = width / this.worldWidth;
    var scaleY = height / this.worldHeight;
    context.clearRect(0, 0, width, height);
    var gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, THEME_COLORS[this.theme].sky);
    gradient.addColorStop(1, "#02070d");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    if (this.terrainCanvas) {
      context.save();
      context.globalAlpha = 0.82;
      context.drawImage(this.terrainCanvas, 0, 0, this.worldWidth, this.worldHeight, 0, 0, width, height);
      context.restore();
    }
    var entrances = this.engine && this.engine.level && this.engine.level.entrances || [];
    context.fillStyle = "#efbf61";
    entrances.forEach(function (entrance) { context.fillRect(entrance.x * scaleX - 1, entrance.y * scaleY - 4, 3, 5); });
    var exits = this.engine && this.engine.level && this.engine.level.exits || [];
    context.fillStyle = "#67ece0";
    exits.forEach(function (exit) {
      var rect = normalizeRect(exit);
      context.fillRect((rect.x + rect.width / 2) * scaleX - 2, (rect.y + rect.height / 2) * scaleY - 3, 4, 6);
    });
    context.fillStyle = "#f2e6bf";
    (state.lemmings || []).forEach(function (lemming) {
      if (TERMINAL_STATES[lemming.state]) return;
      context.fillRect(lemming.xFp / FIXED_POINT_SCALE * scaleX, lemming.yFp / FIXED_POINT_SCALE * scaleY, 1.5, 1.5);
    });
    context.strokeStyle = "rgba(255,224,144,.95)";
    context.lineWidth = 1;
    context.strokeRect(this.camera.x * scaleX + 0.5, this.camera.y * scaleY + 0.5, Math.min(width - 1, this.viewportWidth / this.zoom * scaleX), Math.min(height - 1, this.viewportHeight / this.zoom * scaleY));
  };

  Renderer.prototype.render = function render(engine, alpha) {
    if (engine) this.engine = engine;
    engine = this.engine;
    if (!engine || !engine.state) return null;
    var state = engine.state;
    alpha = clamp(alpha == null ? 1 : alpha, 0, 1);
    this._syncPositions(state);
    this._syncDynamicTerrain(engine);
    this._clampCamera();
    if (this.reducedMotion) this.camera.x = this.camera.targetX;
    else this.camera.x += (this.camera.targetX - this.camera.x) * 0.22;
    if (Math.abs(this.camera.targetX - this.camera.x) < 0.05) this.camera.x = this.camera.targetX;
    var context = configureContext(this.context);
    if (typeof context.setTransform === "function") context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, this.viewportWidth, this.viewportHeight);
    this._drawBackgrounds(context);
    this._drawWorld(context, state, alpha);
    this._drawMinimap(state);
    this.lastRenderTime = now();
    return { tick: state.tick, cameraX: this.camera.x, zoom: this.zoom, lemmings: (state.lemmings || []).length };
  };

  Renderer.prototype.screenToWorld = function screenToWorld(clientX, clientY) {
    var rect = typeof this.canvas.getBoundingClientRect === "function" ? this.canvas.getBoundingClientRect() : { left: 0, top: 0, width: this.viewportWidth, height: this.viewportHeight };
    var rectWidth = rect.width || this.viewportWidth;
    var rectHeight = rect.height || this.viewportHeight;
    var screenX = (number(clientX, 0) - number(rect.left, 0)) * this.viewportWidth / rectWidth;
    var screenY = (number(clientY, 0) - number(rect.top, 0)) * this.viewportHeight / rectHeight;
    return { x: this.camera.x + screenX / this.zoom, y: this.camera.y + screenY / this.zoom, screenX: screenX, screenY: screenY };
  };

  Renderer.prototype.pickLemming = function pickLemming(clientX, clientY) {
    var state = this.engine && this.engine.state;
    if (!state) return null;
    var point = this.screenToWorld(clientX, clientY);
    var candidates = (state.lemmings || []).filter(function (lemming) { return !TERMINAL_STATES[lemming.state]; }).map(function (lemming) {
      var position = this._position(lemming, 1);
      var dx = point.x - position.x;
      var dy = point.y - (position.y - 17);
      return { lemming: lemming, distance: dx * dx / (24 * 24) + dy * dy / (31 * 31) };
    }, this).filter(function (candidate) { return candidate.distance <= 1; }).sort(function (left, right) {
      return left.distance - right.distance || right.lemming.id - left.lemming.id;
    });
    return candidates.length ? candidates[0].lemming : null;
  };

  Renderer.prototype.setHover = function setHover(lemmingId) {
    this.hoveredLemmingId = lemmingId == null ? null : lemmingId;
    return this;
  };

  Renderer.prototype.setSelection = function setSelection(lemmingId) {
    this.selectedLemmingId = lemmingId == null ? null : lemmingId;
    return this;
  };

  Renderer.prototype.setSettings = function setSettings(settings) {
    this.reducedMotion = Boolean(settings && settings.reducedMotion);
    return this;
  };

  Renderer.prototype.pan = function pan(deltaX) {
    this.camera.targetX = clamp(this.camera.targetX + number(deltaX, 0) / this.zoom, 0, this._maxCameraX());
    return this.camera.targetX;
  };

  Renderer.prototype.home = function home() {
    var world = this.level && this.level.world || {};
    var start = world.cameraStart || {};
    var fallback = this.engine && this.engine.level && this.engine.level.entrances && this.engine.level.entrances[0] ? this.engine.level.entrances[0].x - 100 : 0;
    this.camera.targetX = clamp(number(start.x, fallback), 0, this._maxCameraX());
    return this.camera.targetX;
  };

  Renderer.prototype.destroy = function destroy() {
    this.level = null;
    this.engine = null;
    this.terrainObject = null;
    this.earthMaskCanvas = null;
    this.brickMaskCanvas = null;
    this.steelMaskCanvas = null;
    this.surfaceMaskCanvas = null;
    this.terrainCanvas = null;
    this.paintScratch = null;
    this.previousPositions = Object.create(null);
    this.currentPositions = Object.create(null);
    this.assets.records = Object.create(null);
  };

  Lumenkin.Presentation.Renderer = Renderer;
}(typeof window !== "undefined" ? window : globalThis));
