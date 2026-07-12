(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var Constants = Lumenkin.Core.Constants;
  var MATERIAL = Constants.MATERIAL;

  function emptyChange() {
    return { x: 0, y: 0, width: 0, height: 0, changed: 0 };
  }

  function ChangeTracker() {
    this.minX = Infinity;
    this.minY = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
    this.changed = 0;
  }

  ChangeTracker.prototype.add = function add(x, y) {
    this.minX = Math.min(this.minX, x);
    this.minY = Math.min(this.minY, y);
    this.maxX = Math.max(this.maxX, x);
    this.maxY = Math.max(this.maxY, y);
    this.changed += 1;
  };

  ChangeTracker.prototype.result = function result() {
    if (!this.changed) return emptyChange();
    return {
      x: this.minX,
      y: this.minY,
      width: this.maxX - this.minX + 1,
      height: this.maxY - this.minY + 1,
      changed: this.changed
    };
  };

  function TerrainMask(width, height, pixels) {
    Lumenkin.invariant(Number.isInteger(width) && width > 0, "TerrainMask width must be a positive integer.");
    Lumenkin.invariant(Number.isInteger(height) && height > 0, "TerrainMask height must be a positive integer.");
    this.width = width;
    this.height = height;
    if (pixels != null) {
      Lumenkin.invariant(pixels.length === width * height, "TerrainMask pixel data has the wrong length.");
      this.pixels = new Uint8Array(pixels);
    } else {
      this.pixels = new Uint8Array(width * height);
    }
  }

  TerrainMask.prototype.inBounds = function inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  };

  TerrainMask.prototype.index = function index(x, y) {
    return y * this.width + x;
  };

  TerrainMask.prototype.get = function get(x, y) {
    x = Math.floor(x);
    y = Math.floor(y);
    return this.inBounds(x, y) ? this.pixels[this.index(x, y)] : MATERIAL.AIR;
  };

  TerrainMask.prototype.isSolid = function isSolid(x, y) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || x >= this.width || y < 0) return true;
    if (y >= this.height) return false;
    return this.pixels[this.index(x, y)] !== MATERIAL.AIR;
  };

  TerrainMask.prototype.isDestructible = function isDestructible(x, y) {
    var material = this.get(x, y);
    return material !== MATERIAL.AIR && material !== MATERIAL.STEEL;
  };

  TerrainMask.prototype.isSteel = function isSteel(x, y) {
    return this.get(x, y) === MATERIAL.STEEL;
  };

  TerrainMask.prototype.set = function set(x, y, material, options) {
    x = Math.floor(x);
    y = Math.floor(y);
    material = Number(material);
    if (!this.inBounds(x, y) || !Number.isInteger(material) || material < 0 || material > 255) return false;
    var index = this.index(x, y);
    if (options && options.preserveSteel && this.pixels[index] === MATERIAL.STEEL) return false;
    if (this.pixels[index] === material) return false;
    this.pixels[index] = material;
    return true;
  };

  TerrainMask.prototype.fillRect = function fillRect(x, y, width, height, material, options) {
    var left = Math.max(0, Math.floor(x));
    var top = Math.max(0, Math.floor(y));
    var right = Math.min(this.width, Math.ceil(x + width));
    var bottom = Math.min(this.height, Math.ceil(y + height));
    var tracker = new ChangeTracker();
    var px;
    var py;
    for (py = top; py < bottom; py += 1) {
      for (px = left; px < right; px += 1) {
        if (this.set(px, py, material, options)) tracker.add(px, py);
      }
    }
    return tracker.result();
  };

  TerrainMask.prototype.fillEllipse = function fillEllipse(cx, cy, radiusX, radiusY, material, options) {
    radiusX = Math.max(0, Math.floor(radiusX));
    radiusY = Math.max(0, Math.floor(radiusY));
    if (!radiusX || !radiusY) return emptyChange();
    var left = Math.max(0, Math.floor(cx - radiusX));
    var right = Math.min(this.width - 1, Math.ceil(cx + radiusX));
    var top = Math.max(0, Math.floor(cy - radiusY));
    var bottom = Math.min(this.height - 1, Math.ceil(cy + radiusY));
    var rx2 = radiusX * radiusX;
    var ry2 = radiusY * radiusY;
    var limit = rx2 * ry2;
    var tracker = new ChangeTracker();
    var px;
    var py;
    var dx;
    var dy;
    for (py = top; py <= bottom; py += 1) {
      dy = py - cy;
      for (px = left; px <= right; px += 1) {
        dx = px - cx;
        if (dx * dx * ry2 + dy * dy * rx2 <= limit && this.set(px, py, material, options)) {
          tracker.add(px, py);
        }
      }
    }
    return tracker.result();
  };

  TerrainMask.prototype.eraseRect = function eraseRect(x, y, width, height) {
    var left = Math.max(0, Math.floor(x));
    var top = Math.max(0, Math.floor(y));
    var right = Math.min(this.width, Math.ceil(x + width));
    var bottom = Math.min(this.height, Math.ceil(y + height));
    var tracker = new ChangeTracker();
    var px;
    var py;
    for (py = top; py < bottom; py += 1) {
      for (px = left; px < right; px += 1) {
        if (this.isDestructible(px, py) && this.set(px, py, MATERIAL.AIR)) tracker.add(px, py);
      }
    }
    return tracker.result();
  };

  TerrainMask.prototype.eraseEllipse = function eraseEllipse(cx, cy, radiusX, radiusY) {
    radiusX = Math.max(0, Math.floor(radiusX));
    radiusY = Math.max(0, Math.floor(radiusY));
    if (!radiusX || !radiusY) return emptyChange();
    var left = Math.max(0, Math.floor(cx - radiusX));
    var right = Math.min(this.width - 1, Math.ceil(cx + radiusX));
    var top = Math.max(0, Math.floor(cy - radiusY));
    var bottom = Math.min(this.height - 1, Math.ceil(cy + radiusY));
    var rx2 = radiusX * radiusX;
    var ry2 = radiusY * radiusY;
    var limit = rx2 * ry2;
    var tracker = new ChangeTracker();
    var px;
    var py;
    var dx;
    var dy;
    for (py = top; py <= bottom; py += 1) {
      dy = py - cy;
      for (px = left; px <= right; px += 1) {
        dx = px - cx;
        if (dx * dx * ry2 + dy * dy * rx2 <= limit && this.isDestructible(px, py) && this.set(px, py, MATERIAL.AIR)) {
          tracker.add(px, py);
        }
      }
    }
    return tracker.result();
  };

  TerrainMask.prototype.anyDestructibleRect = function anyDestructibleRect(x, y, width, height) {
    var left = Math.max(0, Math.floor(x));
    var top = Math.max(0, Math.floor(y));
    var right = Math.min(this.width, Math.ceil(x + width));
    var bottom = Math.min(this.height, Math.ceil(y + height));
    var px;
    var py;
    for (py = top; py < bottom; py += 1) {
      for (px = left; px < right; px += 1) {
        if (this.isDestructible(px, py)) return true;
      }
    }
    return false;
  };

  TerrainMask.prototype.count = function count(predicate) {
    var total = 0;
    var index;
    for (index = 0; index < this.pixels.length; index += 1) {
      if (predicate ? predicate(this.pixels[index], index) : this.pixels[index] !== MATERIAL.AIR) total += 1;
    }
    return total;
  };

  TerrainMask.prototype.clone = function clone() {
    return new TerrainMask(this.width, this.height, this.pixels);
  };

  Lumenkin.Simulation.TerrainMask = TerrainMask;
  Lumenkin.TerrainMask = TerrainMask;
}(typeof window !== "undefined" ? window : globalThis));
