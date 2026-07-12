(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.UI = Lumenkin.UI || {};
  var SKILLS = ["climber", "floater", "bomber", "blocker", "builder", "basher", "miner", "digger"];

  function Controller(document, canvas, callbacks) {
    this.document = document;
    this.canvas = canvas;
    this.callbacks = callbacks || {};
    this.bound = [];
    this.drag = null;
    this.bind();
  }

  Controller.prototype.listen = function listen(target, type, listener, options) {
    if (!target || typeof target.addEventListener !== "function") return;
    target.addEventListener(type, listener, options);
    this.bound.push({ target: target, type: type, listener: listener, options: options });
  };

  Controller.prototype.isGameActive = function isGameActive() {
    var screen = this.document.querySelector('[data-screen="game"]');
    return Boolean(screen && !screen.hidden && screen.classList.contains("is-active"));
  };

  Controller.prototype.bind = function bind() {
    var self = this;
    this.listen(this.document, "keydown", function (event) {
      var target = event.target;
      var tag = String(target && target.tagName || "").toLowerCase();
      if (tag === "input" || tag === "select" || tag === "textarea" || target && target.isContentEditable) return;
      if (!self.isGameActive()) return;
      if (event.key === "Escape") {
        if (self.callbacks.onEscape) self.callbacks.onEscape();
        return;
      }
      var interactive = target && typeof target.closest === "function" && target.closest("button,a,[role='button']");
      if (interactive) return;
      if (/^[1-8]$/.test(event.key)) {
        event.preventDefault();
        if (self.callbacks.onSkill) self.callbacks.onSkill(SKILLS[Number(event.key) - 1]);
      } else if (event.key === " ") {
        event.preventDefault();
        if (self.callbacks.onPause) self.callbacks.onPause();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        if (self.callbacks.onReleaseDelta) self.callbacks.onReleaseDelta(5);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        if (self.callbacks.onReleaseDelta) self.callbacks.onReleaseDelta(-5);
      } else if (event.key === "ArrowLeft" || event.key.toLowerCase() === "a") {
        event.preventDefault();
        if (self.callbacks.onCameraPan) self.callbacks.onCameraPan(-90);
      } else if (event.key === "ArrowRight" || event.key.toLowerCase() === "d") {
        event.preventDefault();
        if (self.callbacks.onCameraPan) self.callbacks.onCameraPan(90);
      } else if (event.key === "Home") {
        event.preventDefault();
        if (self.callbacks.onCameraHome) self.callbacks.onCameraHome();
      } else if (event.key.toLowerCase() === "n") {
        if (self.callbacks.onNuke) self.callbacks.onNuke();
      }
    });

    this.listen(this.canvas, "pointerdown", function (event) {
      self.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, moved: false };
      if (self.canvas.setPointerCapture && event.pointerId != null) self.canvas.setPointerCapture(event.pointerId);
    });
    this.listen(this.canvas, "pointermove", function (event) {
      if (!self.drag) {
        if (self.callbacks.onHover) self.callbacks.onHover(event.clientX, event.clientY);
        return;
      }
      var delta = event.clientX - self.drag.lastX;
      if (Math.abs(event.clientX - self.drag.x) > 5 || Math.abs(event.clientY - self.drag.y) > 5) self.drag.moved = true;
      self.drag.lastX = event.clientX;
      if (self.drag.moved && self.callbacks.onCameraPan) self.callbacks.onCameraPan(-delta);
    });
    this.listen(this.canvas, "pointerup", function (event) {
      var moved = self.drag && self.drag.moved;
      if (self.canvas.releasePointerCapture && self.drag && self.drag.pointerId != null) {
        try { self.canvas.releasePointerCapture(self.drag.pointerId); } catch (error) {}
      }
      self.drag = null;
      if (!moved && self.callbacks.onSelect) self.callbacks.onSelect(event.clientX, event.clientY);
    });
    this.listen(this.canvas, "pointercancel", function () { self.drag = null; });
    this.listen(this.canvas, "pointerleave", function () {
      if (!self.drag && self.callbacks.onHover) self.callbacks.onHover(null, null);
    });
    this.listen(this.canvas, "wheel", function (event) {
      event.preventDefault();
      if (self.callbacks.onCameraPan) self.callbacks.onCameraPan(event.deltaY > 0 ? 110 : -110);
    }, { passive: false });
  };

  Controller.prototype.destroy = function destroy() {
    this.bound.forEach(function (binding) { binding.target.removeEventListener(binding.type, binding.listener, binding.options); });
    this.bound = [];
  };

  Lumenkin.UI.Input = Object.freeze({
    create: function create(document, canvas, callbacks) { return new Controller(document, canvas, callbacks); },
    skills: SKILLS.slice(),
    Controller: Controller
  });
}(typeof window !== "undefined" ? window : globalThis));
