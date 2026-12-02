/* Each tick is one measured patch of wing. The left wing plays the cut backward. */
(() => {
  'use strict';

  const intervals = [0, 2, 3, 5, 7, 9, 12, 14, 15, 19, 21, 24];
  const voices = {
    ember:  { type: 'sine',     attack: .008, tail: .69, partials: [[1, 1], [2.002, .32], [3.87, .17]] },
    lichen: { type: 'triangle', attack: .045, tail: .47, partials: [[1, 1], [1.997, .18], [3.005, .15]] },
    comet:  { type: 'sine',     attack: .130, tail: .98, partials: [[1, 1], [1.006, .31], [3.001, .16]] },
    velvet: { type: 'sine',     attack: .065, tail: .72, partials: [[1, 1], [1.501, .32], [2.01, .16]] },
    tiger:  { type: 'sine',     attack: .003, tail: .28, partials: [[1, 1], [2.42, .39], [4.51, .22]] },
  };

  function frequencyFor(station, value) {
    const degree = Math.min(intervals.length - 1, Math.floor(value * intervals.length));
    return station.root * 2 ** (intervals[degree] / 12);
  }

  function playMark(ctx, destination, station, value, previous, pan, time) {
    const pitch = frequencyFor(station, value);
    const voice = voices[station.slug];
    const accent = .115 + Math.min(.09, Math.abs(value - previous) * .30);
    const tail = voice.tail * (.75 + value * .5);
    const outlet = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (outlet.pan) outlet.pan.value = pan;
    outlet.connect(destination);
    let remaining = voice.partials.length;
    voice.partials.forEach(([ratio, volume], n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const end = time + voice.attack + tail / (1 + n * .40);
      osc.type = n === 0 ? voice.type : 'sine';
      osc.frequency.setValueAtTime(pitch * ratio, time);
      if (station.slug === 'ember' || station.slug === 'tiger') {
        osc.frequency.exponentialRampToValueAtTime(pitch * ratio * .996, end);
      }
      gain.gain.setValueAtTime(.0001, time);
      gain.gain.exponentialRampToValueAtTime(accent * volume, time + voice.attack);
      gain.gain.exponentialRampToValueAtTime(.0001, end);
      osc.connect(gain);
      gain.connect(outlet);
      osc.start(time);
      osc.stop(end + .012);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
        remaining -= 1;
        if (remaining === 0) outlet.disconnect();
      };
    });
  }

  function addEcho(ctx, source, destination) {
    const echo = ctx.createDelay(.8);
    echo.delayTime.value = .246;
    const level = ctx.createGain();
    level.gain.value = .20;
    source.connect(echo);
    echo.connect(level);
    level.connect(destination);
    level.connect(echo);
  }

  class ReceiverSound {
    constructor() {
      this.ctx = null;
      this.active = false;
      this.intent = 0;
      this.events = [];
      this.clarity = 1;
      this.cursor = 0;
      this.next = 0;
    }

    setup() {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('Web Audio is unavailable.');
      const ctx = this.ctx = new Context();
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      this.ink = ctx.createGain();
      this.ink.connect(this.master);
      addEcho(ctx, this.ink, this.master);

      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const samples = noise.getChannelData(0);
      let last = 0;
      let seed = 89104;
      for (let i = 0; i < samples.length; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        last = last * .52 + (seed / 0x100000000 - .5) * .82;
        samples[i] = last;
      }
      const staticSource = ctx.createBufferSource();
      staticSource.buffer = noise;
      staticSource.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = .62;
      this.hiss = ctx.createGain();
      staticSource.connect(filter);
      filter.connect(this.hiss);
      this.hiss.connect(this.master);
      staticSource.start();
      this.mix();
    }

    mix() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.ink.gain.setTargetAtTime(this.clarity ** 1.35, now, .045);
      this.hiss.gain.setTargetAtTime(.0015 + (1 - this.clarity) ** 1.6 * .16, now, .05);
    }

    tune(station, clarity) {
      const changed = station !== this.station;
      this.station = station;
      this.clarity = clarity;
      this.mix();
      if (changed) {
        this.cursor = 0;
        this.events = [];
        if (this.ctx) this.next = this.ctx.currentTime + .075;
      }
    }

    async start() {
      const intent = ++this.intent;
      if (!this.ctx) this.setup();
      await this.ctx.resume();
      if (intent !== this.intent) return false;
      if (this.ctx.state !== 'running') throw new Error('The receiver could not open the audio output.');
      this.active = true;
      this.cursor = 0;
      this.events = [];
      this.next = this.ctx.currentTime + .035;
      this.mix();
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(.65, this.ctx.currentTime, .03);
      this.schedule();
      window.clearInterval(this.clock);
      this.clock = window.setInterval(() => this.schedule(), 36);
      return true;
    }

    stop() {
      const intent = ++this.intent;
      this.active = false;
      this.events = [];
      window.clearInterval(this.clock);
      if (!this.ctx) return;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .02);
      window.setTimeout(() => {
        if (intent === this.intent && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
      }, 155);
    }

    schedule() {
      if (!this.active || !this.station) return;
      const now = this.ctx.currentTime;
      // A stalled tab must never play its missed notes in one burst.
      if (this.next < now - .05) this.next = now + .02;
      this.events = this.events.filter(event => event.time > now - .9);
      const station = this.station;
      const count = station.score.length;
      while (this.next < now + .13) {
        const left = this.cursor >= count;
        const index = left ? count * 2 - this.cursor - 1 : this.cursor;
        const sameInk = index > 0 && Math.abs(station.score[index] - station.score[index-1]) < .02;
        const rest = sameInk && index % 4 === 3;
        if (!rest && this.clarity > .025) {
          const previous = station.score[Math.max(0, index - 1)];
          const pan = (left ? -1 : 1) * (.13 + index / count * .57);
          playMark(this.ctx, this.ink, station, station.score[index], previous, pan, this.next);
        }
        this.events.push({time: this.next, index, left, rest});
        const breath = (this.cursor + 1) % count === 0 ? 1.55 : 1;
        const swing = index % 2 === 0 ? 1.045 : .955;
        this.next += station.step * swing * breath;
        this.cursor = (this.cursor + 1) % (count * 2);
      }
    }

    currentMark() {
      if (!this.active) return null;
      const now = this.ctx.currentTime;
      for (let i = this.events.length - 1; i >= 0; i -= 1) {
        if (this.events[i].time <= now) return this.events[i];
      }
      return null;
    }

    async openPickup() {
      const intent = ++this.intent;
      if (!this.ctx) this.setup();
      await this.ctx.resume();
      if (intent !== this.intent) return false;
      if (this.ctx.state !== 'running') throw new Error('Audio output is unavailable.');
      const now = this.ctx.currentTime;
      this.hiss.gain.setTargetAtTime(0, now, .02);
      this.ink.gain.setTargetAtTime(1, now, .02);
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(.65, now, .015);
      return true;
    }

    touch(station, mark, previous) {
      playMark(this.ctx, this.ink, station, mark.value, previous.value, (mark.x - .5) * 1.6,
        this.ctx.currentTime + .008);
    }

    static pitchName(station, value) {
      const midi = Math.round(69 + 12 * Math.log2(frequencyFor(station, value) / 440));
      const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
      return names[midi % 12] + (Math.floor(midi / 12) - 1);
    }

    static async renderCut(station, marks) {
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const duration = marks.reduce((seconds, mark) => seconds + mark.delay, 0) + 2.5;
      const ctx = new Offline(2, Math.ceil(duration * 44100), 44100);
      const ink = ctx.createGain();
      ink.gain.value = .65;
      ink.connect(ctx.destination);
      addEcho(ctx, ink, ctx.destination);
      let time = .02;
      marks.forEach((mark, i) => {
        time += mark.delay;
        const previous = marks[Math.max(0, i - 1)].value;
        playMark(ctx, ink, station, mark.value, previous, (mark.x - .5) * 1.6, time);
      });
      return ctx.startRendering();
    }
  }

  window.MothSound = ReceiverSound;
})();
