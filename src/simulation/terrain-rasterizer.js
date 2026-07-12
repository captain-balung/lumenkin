(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Simulation = Lumenkin.Simulation || {};
  var TerrainMask = Lumenkin.Simulation.TerrainMask;
  var MATERIAL = Lumenkin.Core.Constants.MATERIAL;

  function materialId(value) {
    if (Number.isInteger(value)) return value;
    switch (String(value || "earth").toLowerCase()) {
      case "air": return MATERIAL.AIR;
      case "earth":
      case "terrain":
      case "destructible": return MATERIAL.EARTH;
      case "brick":
      case "builder":
      case "builder-brick": return MATERIAL.BUILDER_BRICK;
      case "steel":
      case "indestructible": return MATERIAL.STEEL;
      default: throw new Error("Unknown terrain material: " + value);
    }
  }

  function pointX(point) {
    return Array.isArray(point) ? Number(point[0]) : Number(point.x);
  }

  function pointY(point) {
    return Array.isArray(point) ? Number(point[1]) : Number(point.y);
  }

  function fillPolygon(mask, points, material) {
    Lumenkin.invariant(Array.isArray(points) && points.length >= 3, "A terrain polygon needs at least three points.");
    var minY = Math.max(0, Math.floor(Math.min.apply(null, points.map(pointY))));
    var maxY = Math.min(mask.height - 1, Math.ceil(Math.max.apply(null, points.map(pointY))));
    var y;
    var index;
    var next;
    var x1;
    var y1;
    var x2;
    var y2;
    var intersections;
    var start;
    var end;
    for (y = minY; y <= maxY; y += 1) {
      intersections = [];
      for (index = 0; index < points.length; index += 1) {
        next = (index + 1) % points.length;
        x1 = pointX(points[index]);
        y1 = pointY(points[index]);
        x2 = pointX(points[next]);
        y2 = pointY(points[next]);
        if (y1 === y2 || y < Math.min(y1, y2) || y >= Math.max(y1, y2)) continue;
        intersections.push(Math.floor(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)));
      }
      intersections.sort(function (left, right) { return left - right; });
      for (index = 0; index + 1 < intersections.length; index += 2) {
        start = intersections[index];
        end = intersections[index + 1];
        mask.fillRect(start, y, end - start + 1, 1, material);
      }
    }
  }

  function applyOperation(mask, operation) {
    var shapeSpec = operation.shape && typeof operation.shape === "object" ? operation.shape : operation;
    var shape = String(shapeSpec.type || operation.shape || operation.kind || "rect").toLowerCase();
    var material;
    if (String(operation.op || "add").toLowerCase() === "subtract" || operation.collision === "empty") {
      material = MATERIAL.AIR;
    } else if (operation.collision === "steel") {
      material = MATERIAL.STEEL;
    } else if (operation.collision === "destructible") {
      material = MATERIAL.EARTH;
    } else {
      material = materialId(operation.material);
    }
    var count;
    var direction;
    var index;
    var stepWidth;
    var stepHeight;
    if (shape === "rect" || shape === "rectangle") {
      mask.fillRect(shapeSpec.x, shapeSpec.y, shapeSpec.width == null ? shapeSpec.w : shapeSpec.width, shapeSpec.height == null ? shapeSpec.h : shapeSpec.height, material);
      return;
    }
    if (shape === "ellipse" || shape === "circle") {
      mask.fillEllipse(
        shapeSpec.cx == null ? shapeSpec.x : shapeSpec.cx,
        shapeSpec.cy == null ? shapeSpec.y : shapeSpec.cy,
        shapeSpec.radiusX == null ? (shapeSpec.rx == null ? shapeSpec.radius : shapeSpec.rx) : shapeSpec.radiusX,
        shapeSpec.radiusY == null ? (shapeSpec.ry == null ? shapeSpec.radius : shapeSpec.ry) : shapeSpec.radiusY,
        material
      );
      return;
    }
    if (shape === "polygon" || shape === "slope") {
      fillPolygon(mask, shapeSpec.points, material);
      return;
    }
    if (shape === "stairs") {
      count = Math.max(1, Math.floor(shapeSpec.count || shapeSpec.steps || 1));
      direction = Number(shapeSpec.direction) < 0 ? -1 : 1;
      stepWidth = Math.max(1, Math.floor(shapeSpec.stepWidth || 8));
      stepHeight = Math.max(1, Math.floor(shapeSpec.stepHeight || 4));
      for (index = 0; index < count; index += 1) {
        mask.fillRect(
          Number(shapeSpec.x) + direction * index * stepWidth,
          Number(shapeSpec.y) - index * stepHeight,
          stepWidth,
          stepHeight * (index + 1),
          material
        );
      }
      return;
    }
    throw new Error("Unknown terrain shape: " + shape);
  }

  function dimensions(level) {
    var world = level.world || {};
    var terrain = level.terrain || {};
    return {
      width: Number(world.width || terrain.width || level.width),
      height: Number(world.height || terrain.height || level.height)
    };
  }

  function compile(level) {
    var size = dimensions(level);
    Lumenkin.invariant(Number.isInteger(size.width) && size.width > 0, "Level world width is invalid.");
    Lumenkin.invariant(Number.isInteger(size.height) && size.height > 0, "Level world height is invalid.");
    var mask = new TerrainMask(size.width, size.height);
    var terrain = level.terrain || {};
    var operations = terrain.operations || terrain.ops || [];
    operations.forEach(function (operation) { applyOperation(mask, operation); });
    return mask;
  }

  Lumenkin.Simulation.TerrainRasterizer = {
    compile: compile,
    applyOperation: applyOperation,
    fillPolygon: fillPolygon,
    materialId: materialId
  };
}(typeof window !== "undefined" ? window : globalThis));
