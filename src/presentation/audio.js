(function (root) {
  "use strict";

  var Lumenkin = root.Lumenkin = root.Lumenkin || {};
  Lumenkin.Presentation = Lumenkin.Presentation || {};

  function clamp(value, minimum, maximum) {
    value = Number(value);
    if (!Number.isFinite(value)) value = minimum;
    return Math.max(minimum, Math.min(maximum, value));
  }

  function contextConstructor() {
    try {
      return root.AudioContext || root.webkitAudioContext || null;
    } catch (error) {
      return null;
    }
  }

  function AudioController(options) {
    options = options || {};
    this.volume = clamp(options.volume == null ? 70 : options.volume, 0, 100);
    this.Context = contextConstructor();
    this.context = null;
    this.master = null;
    this.compressor = null;
    this.unlocked = false;
    this.destroyed = false;
    this.active = new Set();
    this.cooldowns = Object.create(null);
    this.noiseSequence = 1;
  }

  AudioController.prototype.masterLevel = function masterLevel() {
    var normalized = this.volume / 100;
    return Math.pow(normalized, 1.35) * 0.48;
  };

  AudioController.prototype.setupGraph = function setupGraph() {
    if (!this.context || this.master) return;
    var context = this.context;
    this.master = context.createGain();
    this.master.gain.setValueAtTime(this.masterLevel(), context.currentTime);
    if (typeof context.createDynamicsCompressor === "function") {
      this.compressor = context.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-20, context.currentTime);
      this.compressor.knee.setValueAtTime(18, context.currentTime);
      this.compressor.ratio.setValueAtTime(8, context.currentTime);
      this.compressor.attack.setValueAtTime(0.004, context.currentTime);
      this.compressor.release.setValueAtTime(0.18, context.currentTime);
      this.master.connect(this.compressor);
      this.compressor.connect(context.destination);
    } else {
      this.master.connect(context.destination);
    }
  };

  AudioController.prototype.unlock = function unlock() {
    var self = this;
    if (this.destroyed || !this.Context) return Promise.resolve(false);
    if (!this.context) {
      try {
        this.context = new this.Context();
        this.setupGraph();
      } catch (error) {
        this.Context = null;
        this.context = null;
        return Promise.resolve(false);
      }
    }
    var resumed;
    try {
      resumed = this.context.state !== "running" && this.context.state !== "closed" && typeof this.context.resume === "function" ? this.context.resume() : null;
    } catch (error) {
      return Promise.resolve(false);
    }
    return Promise.resolve(resumed).then(function () {
      self.unlocked = Boolean(self.context && self.context.state !== "closed" && self.context.state !== "suspended");
      return self.unlocked;
    }).catch(function () {
      self.unlocked = false;
      return false;
    });
  };

  AudioController.prototype.setVolume = function setVolume(value) {
    this.volume = clamp(value, 0, 100);
    if (this.master && this.context && this.context.state !== "closed") {
      var now = this.context.currentTime;
      try {
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.masterLevel(), now, 0.018);
      } catch (error) {
        this.master.gain.value = this.masterLevel();
      }
    }
    return this.volume;
  };

  AudioController.prototype.ready = function ready() {
    return Boolean(!this.destroyed && this.unlocked && this.volume > 0 && this.context && this.master && this.context.state === "running");
  };

  AudioController.prototype.canPlay = function canPlay(name, cooldown) {
    if (!this.ready() || this.active.size >= 24) return false;
    var now = this.context.currentTime;
    var previous = this.cooldowns[name];
    if (previous != null && now - previous < Number(cooldown || 0)) return false;
    this.cooldowns[name] = now;
    return true;
  };

  AudioController.prototype.track = function track(nodes, stopNode) {
    var self = this;
    var record = { nodes: nodes, stopNode: stopNode, cleaned: false };
    function cleanup() {
      if (record.cleaned) return;
      record.cleaned = true;
      record.nodes.forEach(function (node) {
        try { node.disconnect(); } catch (error) {}
      });
      self.active.delete(record);
    }
    stopNode.onended = cleanup;
    this.active.add(record);
    return record;
  };

  AudioController.prototype.tone = function tone(spec) {
    if (!this.ready()) return false;
    spec = spec || {};
    var context = this.context;
    var delay = clamp(spec.delay || 0, 0, 1);
    var duration = clamp(spec.duration == null ? 0.1 : spec.duration, 0.025, 0.6);
    var attack = Math.min(duration * 0.4, clamp(spec.attack == null ? 0.008 : spec.attack, 0.002, 0.08));
    var now = context.currentTime + delay;
    var end = now + duration;
    var oscillator = context.createOscillator();
    var gain = context.createGain();
    var filter = null;
    var frequency = clamp(spec.frequency || 440, 35, 4000);
    var endFrequency = clamp(spec.endFrequency == null ? frequency : spec.endFrequency, 35, 4000);
    var amplitude = clamp(spec.gain == null ? 0.08 : spec.gain, 0.001, 0.2);

    oscillator.type = spec.wave || "sine";
    oscillator.frequency.setValueAtTime(frequency, now);
    if (endFrequency !== frequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, end);
    if (spec.detune) oscillator.detune.setValueAtTime(clamp(spec.detune, -1200, 1200), now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(amplitude, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    oscillator.connect(gain);
    if (spec.filter && typeof context.createBiquadFilter === "function") {
      filter = context.createBiquadFilter();
      filter.type = spec.filter.type || "lowpass";
      filter.frequency.setValueAtTime(clamp(spec.filter.frequency || 1800, 80, 12000), now);
      filter.Q.setValueAtTime(clamp(spec.filter.q || 0.7, 0.001, 20), now);
      gain.connect(filter);
      filter.connect(this.master);
    } else {
      gain.connect(this.master);
    }
    this.track(filter ? [oscillator, gain, filter] : [oscillator, gain], oscillator);
    oscillator.start(now);
    oscillator.stop(end + 0.015);
    return true;
  };

  AudioController.prototype.noise = function noise(spec) {
    if (!this.ready() || typeof this.context.createBufferSource !== "function") return false;
    spec = spec || {};
    var context = this.context;
    var delay = clamp(spec.delay || 0, 0, 1);
    var duration = clamp(spec.duration == null ? 0.12 : spec.duration, 0.03, 0.45);
    var now = context.currentTime + delay;
    var end = now + duration;
    var length = Math.max(1, Math.floor(context.sampleRate * duration));
    var buffer = context.createBuffer(1, length, context.sampleRate);
    var data = buffer.getChannelData(0);
    var seed = (0x9e3779b9 ^ this.noiseSequence * 2654435761) >>> 0;
    this.noiseSequence += 1;
    var index;
    for (index = 0; index < data.length; index += 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[index] = ((seed >>> 0) / 2147483648 - 1) * (1 - index / data.length * 0.72);
    }
    var source = context.createBufferSource();
    var filter = context.createBiquadFilter();
    var gain = context.createGain();
    source.buffer = buffer;
    filter.type = spec.filterType || "lowpass";
    filter.frequency.setValueAtTime(clamp(spec.frequency || 900, 80, 10000), now);
    filter.Q.setValueAtTime(clamp(spec.q || 0.8, 0.001, 20), now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(clamp(spec.gain || 0.055, 0.001, 0.16), now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    this.track([source, filter, gain], source);
    source.start(now);
    source.stop(end + 0.01);
    return true;
  };

  AudioController.prototype.pattern = function pattern(notes) {
    var self = this;
    var played = false;
    (notes || []).forEach(function (note) {
      if (self.tone(note)) played = true;
    });
    return played;
  };

  AudioController.prototype.play = function play(name, payload) {
    payload = payload || {};
    if (!this.ready()) return false;
    if (name === "spawn" && this.canPlay(name, 0.07)) {
      return this.tone({ wave: "triangle", frequency: 510, endFrequency: 650, duration: 0.075, gain: 0.045, filter: { frequency: 2200 } });
    }
    if (name === "skill-assigned" && this.canPlay(name, 0.055)) {
      return this.pattern([
        { wave: "sine", frequency: 660, duration: 0.07, gain: 0.055 },
        { wave: "triangle", frequency: 880, duration: 0.085, delay: 0.055, gain: 0.045 }
      ]);
    }
    if (name === "skill-rejected" && this.canPlay(name, 0.12)) {
      return this.tone({ wave: "triangle", frequency: 230, endFrequency: 175, duration: 0.15, gain: 0.052, filter: { frequency: 950 } });
    }
    if (name === "builder" && this.canPlay(name, 0.055)) {
      return this.tone({ wave: "sine", frequency: 760, endFrequency: 980, duration: 0.055, gain: 0.036 });
    }
    if (name === "bomb-tick" && this.canPlay(name, 0.15)) {
      return this.tone({ wave: "triangle", frequency: payload.seconds <= 1 ? 520 : 370, duration: 0.045, gain: 0.045, filter: { frequency: 1400 } });
    }
    if (name === "bomb" && this.canPlay(name, 0.12)) {
      this.noise({ duration: 0.24, gain: 0.095, frequency: 680, q: 1.2 });
      return this.tone({ wave: "sine", frequency: 115, endFrequency: 48, duration: 0.3, gain: 0.11, filter: { frequency: 500 } });
    }
    if (name === "rescue" && this.canPlay(name, 0.075)) {
      return this.pattern([
        { wave: "sine", frequency: 660, duration: 0.08, gain: 0.048 },
        { wave: "sine", frequency: 880, duration: 0.09, delay: 0.055, gain: 0.043 },
        { wave: "triangle", frequency: 1175, duration: 0.12, delay: 0.11, gain: 0.035 }
      ]);
    }
    if (name === "lost" && this.canPlay(name, 0.1)) {
      return this.tone({ wave: "triangle", frequency: 310, endFrequency: 185, duration: 0.18, gain: 0.045, filter: { frequency: 1100 } });
    }
    if (name === "hazard" && this.canPlay(name, 0.08)) {
      this.noise({ duration: 0.13, gain: 0.065, frequency: 1050, q: 1.6 });
      return this.tone({ wave: "sine", frequency: 145, endFrequency: 105, duration: 0.16, gain: 0.06 });
    }
    if (name === "finish-won" && this.canPlay("finish", 0.8)) {
      return this.pattern([
        { wave: "sine", frequency: 523.25, duration: 0.22, gain: 0.055 },
        { wave: "sine", frequency: 659.25, duration: 0.22, delay: 0.07, gain: 0.05 },
        { wave: "triangle", frequency: 783.99, duration: 0.25, delay: 0.14, gain: 0.045 },
        { wave: "sine", frequency: 1046.5, duration: 0.3, delay: 0.25, gain: 0.035 }
      ]);
    }
    if (name === "finish-lost" && this.canPlay("finish", 0.8)) {
      return this.pattern([
        { wave: "triangle", frequency: 329.63, duration: 0.18, gain: 0.045 },
        { wave: "sine", frequency: 277.18, duration: 0.2, delay: 0.1, gain: 0.042 },
        { wave: "sine", frequency: 220, duration: 0.25, delay: 0.2, gain: 0.04 }
      ]);
    }
    if (name === "ui-click" && this.canPlay(name, 0.025)) {
      return this.tone({ wave: "sine", frequency: 620, endFrequency: 700, duration: 0.045, gain: 0.035 });
    }
    if (name === "ui-select" && this.canPlay(name, 0.04)) {
      return this.pattern([
        { wave: "sine", frequency: 580, duration: 0.05, gain: 0.035 },
        { wave: "sine", frequency: 760, duration: 0.06, delay: 0.035, gain: 0.03 }
      ]);
    }
    if (name === "ui-confirm" && this.canPlay(name, 0.08)) {
      return this.pattern([
        { wave: "triangle", frequency: 610, duration: 0.07, gain: 0.042 },
        { wave: "sine", frequency: 830, duration: 0.1, delay: 0.05, gain: 0.04 }
      ]);
    }
    if (name === "ui-danger" && this.canPlay(name, 0.1)) {
      return this.tone({ wave: "triangle", frequency: 205, endFrequency: 135, duration: 0.17, gain: 0.055, filter: { frequency: 850 } });
    }
    if (name === "ui-pause" && this.canPlay(name, 0.08)) {
      return this.tone({ wave: "sine", frequency: 440, endFrequency: 330, duration: 0.09, gain: 0.038 });
    }
    if (name === "ui-resume" && this.canPlay(name, 0.08)) {
      return this.tone({ wave: "sine", frequency: 330, endFrequency: 440, duration: 0.09, gain: 0.038 });
    }
    return false;
  };

  AudioController.prototype.handleEvents = function handleEvents(events) {
    if (!this.ready() || !Array.isArray(events)) return 0;
    var hazardVictims = Object.create(null);
    var bombVictims = Object.create(null);
    events.forEach(function (event) {
      if (event && event.type === "HAZARD_TRIGGERED") hazardVictims[event.lemmingId] = true;
      if (event && event.type === "BOMBER_EXPLODED") bombVictims[event.lemmingId] = true;
    });
    var played = 0;
    var self = this;
    events.forEach(function (event) {
      if (!event || !event.type) return;
      var name = null;
      if (event.type === "LEMMING_SPAWNED") name = "spawn";
      else if (event.type === "SKILL_ASSIGNED") name = "skill-assigned";
      else if (event.type === "SKILL_REJECTED") name = "skill-rejected";
      else if (event.type === "BUILDER_STEP") name = "builder";
      else if (event.type === "BOMBER_COUNTDOWN") name = "bomb-tick";
      else if (event.type === "BOMBER_EXPLODED") name = "bomb";
      else if (event.type === "LEMMING_RESCUED") name = "rescue";
      else if (event.type === "HAZARD_TRIGGERED") name = "hazard";
      else if (event.type === "LEMMING_LOST" && !hazardVictims[event.lemmingId] && !bombVictims[event.lemmingId]) name = "lost";
      else if (event.type === "LEVEL_FINISHED") name = event.won ? "finish-won" : "finish-lost";
      if (name && self.play(name, event)) played += 1;
    });
    return played;
  };

  AudioController.prototype.playUi = function playUi(name) {
    var self = this;
    var aliases = {
      click: "ui-click",
      open: "ui-click",
      back: "ui-click",
      select: "ui-select",
      confirm: "ui-confirm",
      danger: "ui-danger",
      nuke: "ui-danger",
      pause: "ui-pause",
      resume: "ui-resume"
    };
    var sound = aliases[name] || (String(name || "").indexOf("ui-") === 0 ? String(name) : "ui-click");
    if (this.ready()) return Promise.resolve(this.play(sound));
    return this.unlock().then(function (unlocked) { return unlocked ? self.play(sound) : false; });
  };

  AudioController.prototype.destroy = function destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unlocked = false;
    var context = this.context;
    this.active.forEach(function (record) {
      record.cleaned = true;
      try { record.stopNode.onended = null; } catch (error) {}
      try { record.stopNode.stop(context ? context.currentTime : 0); } catch (error) {}
      record.nodes.forEach(function (node) {
        try { node.disconnect(); } catch (error) {}
      });
    });
    this.active.clear();
    if (this.master) {
      try { this.master.disconnect(); } catch (error) {}
    }
    if (this.compressor) {
      try { this.compressor.disconnect(); } catch (error) {}
    }
    if (context && context.state !== "closed" && typeof context.close === "function") {
      try { context.close(); } catch (error) {}
    }
    this.context = null;
    this.master = null;
    this.compressor = null;
  };

  Lumenkin.Presentation.Audio = Object.freeze({
    create: function create(options) { return new AudioController(options); },
    Controller: AudioController
  });
}(typeof window !== "undefined" ? window : globalThis));
