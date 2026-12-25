// The sound: a sampled grand piano (Salamander), played ahead of time on the audio clock; and one clock for the piano and for the recording itself.
import { call, onPlayer } from '../io/shell.js';
const N = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'],
  midi = (k) => {
    const m = /^([A-G]s?)(\d)$/.exec(k);
    return N.indexOf(m[1]) + 12 * (+m[2] + 1);
  };
let ac,
  out,
  click,
  layers = null,
  loading = null,
  live = [];
/** a page may make sound only after a click */
const wake = () => {
  ac = ac || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  if (ac.state !== 'running') ac.resume().catch(() => {});
};
async function sound() {
  if (layers) return;
  wake();
  await big();
  loading =
    loading ||
    (async () => {
      const mix = ac.createDynamicsCompressor();
      mix.threshold.value = -12;
      mix.ratio.value = 3;
      mix.connect(ac.destination);
      out = ac.createGain();
      out.gain.value = 1.5;
      out.connect(mix);
      click = ac.createGain();
      click.connect(ac.destination);
      const n = ac.sampleRate * 1.7,
        ir = ac.createBuffer(2, n, ac.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2;
      }
      const rv = ac.createConvolver(),
        wet = ac.createGain();
      rv.buffer = ir;
      wet.gain.value = 0.09;
      out.connect(rv).connect(wet).connect(mix);
      const J = await fetch('data/piano.json').then((r) => r.json()),
        L = [];
      for (const [v, o] of Object.entries(J)) {
        const m = new Map();
        await Promise.all(
          Object.entries(o).map(async ([k, b]) => {
            const s = atob(b),
              u = new Uint8Array(s.length);
            for (let i = 0; i < u.length; i++) u[i] = s.charCodeAt(i);
            const a = await ac.decodeAudioData(u.buffer),
              d = a.getChannelData(0);
            let q = 0,
              top = 0;
            for (let i = 0; i < Math.min(d.length, a.sampleRate * 0.5); i++)
              top = Math.max(top, Math.abs(d[i]));
            while (q < d.length && Math.abs(d[q]) < top * 0.03) q++;
            m.set(midi(k), { a, skip: Math.max(0, q / a.sampleRate - 0.002) });
          }),
        );
        L.push({ v: +v, m, keys: [...m.keys()].sort((x, y) => x - y) });
      }
      layers = L.sort((a, b) => a.v - b.v);
    })();
  try {
    await loading;
  } catch (e) {
    loading = null;
    throw e;
  }
}
/* ---------- the Mac: the whole grand piano, sixteen strengths in stereo. Only what a piece needs is decoded, and only as long as it sounds ---------- */
let grand = null,
  tried = false;
const G = { files: new Map(), made: new Map(), want: 0 };
/** true when the big piano is there (it comes with the kit of the Mac version) */
async function big() {
  if (tried) return !!grand;
  tried = true;
  try {
    const r = await fetch('extra/piano-1/index.json');
    if (r.ok) grand = (await r.json()).layers;
  } catch {
    /* the small one */
  }
  return !!grand;
}
export const again = () => {
  tried = false;
};
const place = (p, v) => {
  const i = Math.max(
      0,
      grand.findIndex((l) => v <= l.top),
    ),
    k = grand[i].keys.reduce((a, b) => (Math.abs(b[0] - p) < Math.abs(a[0] - p) ? b : a));
  return [i, k];
};
async function make(i, k, len) {
  const id = i * 128 + k[0],
    old = G.made.get(id);
  if (old && old.len >= len) return old.a ? old : old.p;
  const o = { len, a: old?.a, skip: old?.skip };
  G.made.set(id, o);
  return (o.p = (async () => {
    if (!G.files.has(i))
      G.files.set(
        i,
        fetch('extra/piano-1/' + grand[i].file).then((r) => r.arrayBuffer()),
      );
    const all = await G.files.get(i),
      a = await ac.decodeAudioData(all.slice(k[1], k[1] + k[2])),
      d = a.getChannelData(0);
    let q = 0,
      top = 0;
    for (let j = 0; j < Math.min(d.length, a.sampleRate * 0.5); j++) top = Math.max(top, Math.abs(d[j]));
    while (q < d.length && Math.abs(d[q]) < top * 0.03) q++;
    q = Math.max(0, q - Math.round(a.sampleRate * 0.002));
    const n = Math.min(a.length - q, Math.ceil((len + 1.2) * a.sampleRate)),
      b = ac.createBuffer(a.numberOfChannels, n, a.sampleRate);
    for (let c = 0; c < a.numberOfChannels; c++) {
      const w = b.getChannelData(c);
      a.copyFromChannel(w, c, q);
      for (let j = 0, m = Math.min(n, Math.round(a.sampleRate * 0.25)); j < m; j++) w[n - 1 - j] *= j / m;
    }
    o.a = b;
    o.skip = 0;
    o.end = n < a.length - q ? len + 0.9 : 1e9;
    return o;
  })());
}
/** the samples of a piece, the first notes first */
async function gather(ev, t, rate) {
  const turn = ++G.want,
    need = new Map();
  for (const n of [...ev.filter((n) => n.t >= t - 0.1), ...ev.filter((n) => n.t < t - 0.1)]) {
    const [i, k] = place(n.p, n.v),
      id = i * 128 + k[0],
      len = Math.min(24, ((n.s - n.t) / rate) * 2 ** ((n.p - k[0]) / 12)),
      x = need.get(id);
    if (x) x[2] = Math.max(x[2], len);
    else need.set(id, [i, k, len]);
  }
  const L = [...need.values()].map((x) => [x[0], x[1], [1.5, 3, 6, 12, 25].find((l) => l >= x[2]) || 25]);
  for (const id of [...G.made.keys()]) if (!need.has(id) && G.made.size > 260) G.made.delete(id);
  const first = Promise.all(L.slice(0, 24).map((x) => make(...x)));
  (async () => {
    await first;
    for (let i = 24; i < L.length; i += 6) {
      if (turn !== G.want) return;
      await Promise.all(L.slice(i, i + 6).map((x) => make(...x)));
    }
  })().catch(() => {});
  await first;
}
function tone(p, v, when, len) {
  if (grand) {
    const [i, k] = place(p, v),
      x = G.made.get(i * 128 + k[0]);
    if (x?.a) {
      const l = grand[i],
        lo = i ? grand[i - 1].top : 10,
        mid = (lo + l.top) / 2,
        s = ac.createBufferSource(),
        g = ac.createGain(),
        off = when + Math.max(0.07, len);
      s.buffer = x.a;
      s.playbackRate.value = 2 ** ((p - k[0]) / 12);
      g.gain.setValueAtTime(1.9 * (v / mid) ** 0.9, when);
      g.gain.setTargetAtTime(0, off, p > 88 ? 0.5 : 0.07 + Math.max(0, 60 - p) * 0.003);
      s.connect(g).connect(out);
      s.start(when);
      s.stop(off + (p > 88 ? 2.5 : 0.9));
      live.push([off + 1, g]);
      return;
    }
  }
  const l = layers.reduce((a, b) => (Math.abs(b.v - v) < Math.abs(a.v - v) ? b : a)),
    k = l.keys.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a)),
    x = l.m.get(k),
    s = ac.createBufferSource(),
    f = ac.createBiquadFilter(),
    g = ac.createGain();
  s.buffer = x.a;
  s.playbackRate.value = 2 ** ((p - k) / 12);
  f.type = 'lowpass';
  f.frequency.value = 1400 + v * v * 1.4;
  g.gain.setValueAtTime(Math.min(1.3, (v / l.v) ** 1.1) * (l.v / 88) ** 0.75, when);
  g.gain.setTargetAtTime(0, when + Math.max(0.09, len), 0.12);
  const w = ac.createStereoPanner();
  w.pan.value = Math.max(-0.55, Math.min(0.55, (p - 62) / 60));
  s.connect(f).connect(g).connect(w).connect(out);
  s.start(when, x.skip);
  s.stop(when + Math.max(0.09, len) + 1);
  live.push([when + len + 1, g]);
}
function tick(when, strong) {
  const o = ac.createOscillator(),
    g = ac.createGain();
  o.frequency.value = strong ? 1760 : 1175;
  g.gain.setValueAtTime(strong ? 0.3 : 0.18, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  o.connect(g).connect(click);
  o.start(when);
  o.stop(when + 0.06);
  live.push([when + 0.1, g]);
}
const hush = () => {
  for (const [, g] of live) {
    g.gain.cancelScheduledValues(0);
    g.gain.setTargetAtTime(0, ac.currentTime, 0.025);
  }
  live = [];
};

/** t is always a moment of the recording, in seconds; the piano versions were laid on the same time */
export const M = {
  on: false,
  rate: 1,
  src: 'piano',
  ev: [],
  beats: [],
  t0: 0,
  t1: 1,
  loop: null,
  click: false,
  lead: 0,
  changed: () => {},
  _t: 0,
  _at: 0,
  _i: 0,
  _b: 0,
  _song: '',
  _part: '',
  _wait: 0,
  now() {
    if (!this.on) return this._t;
    const c = this.src === 'song' ? performance.now() / 1000 : ac.currentTime;
    return Math.min(this.t1 + 0.5, this._t + Math.max(0, c - this._at) * this.rate);
  },
  /** beats still to be counted before the music starts */
  counting() {
    return this.on && this.src === 'piano' && ac.currentTime < this._at ? this._at - ac.currentTime : 0;
  },
  set(o) {
    const t = this.now();
    Object.assign(this, o);
    this._t = t;
    this.go(t);
    if (grand && layers && this.on && this.src === 'piano') gather(this.ev, t, this.rate).catch(() => {});
  },
  go(t) {
    // jump
    const lo = this.loop ? this.loop[0] : this.t0,
      hi = this.loop ? this.loop[1] : this.t1;
    t = t < lo - 0.01 || t > hi - 0.03 ? lo : t;
    this._t = t;
    if (this.src === 'song') {
      this._at = performance.now() / 1000;
      if (this._song) call('qSeek', { pos: t });
      return;
    }
    if (ac) this._at = ac.currentTime + (this.on ? 0.05 : 0);
    this._find();
    if (this.on) hush();
  },
  _find() {
    const t = this._t;
    this._i = this.ev.findIndex((n) => n.t >= t - 0.02);
    if (this._i < 0) this._i = this.ev.length;
    this._b = this.beats.findIndex((b) => b.t >= t - 0.02);
    if (this._b < 0) this._b = this.beats.length;
  },
  async play(count) {
    if (this.on) return;
    if (this._t >= (this.loop ? this.loop[1] : this.t1) - 0.05) this._t = this.loop ? this.loop[0] : this.t0;
    if (this.src === 'song') {
      if (this._song !== this.song.id || this._part !== (this.song.part || '')) {
        this._song = this.song.id;
        this._part = this.song.part || '';
        await call('qSet', { item: this.song, part: this._part, pos: this._t, play: true });
        await call('qRate', { rate: this.rate });
      } else {
        await call('qSeek', { pos: this._t });
        await call('qPlay');
      }
      this._at = performance.now() / 1000;
      this.on = true;
      this.changed();
      return;
    }
    wake();
    await sound();
    if (grand) await gather(this.ev, this._t, this.rate);
    if (ac.state !== 'running') await ac.resume();
    this.on = true;
    let wait = 0.08;
    this._find();
    if (count) {
      const b = this.beats[Math.min(this._b, this.beats.length - 1)],
        p = (b?.len || 0.6) / this.rate,
        k = this.count || 4;
      for (let i = 0; i < k; i++) tick(ac.currentTime + 0.08 + i * p, i === 0);
      const lead = b ? (b.t - this._t) / this.rate : 0;
      wait = 0.08 + k * p - lead;
      if (wait < 0.08) wait = 0.08;
    }
    this._at = ac.currentTime + wait;
    this.changed();
  },
  pause() {
    if (!this.on) return;
    this._t = this.now();
    this.on = false;
    if (this.src === 'song') call('qPause');
    else hush();
    this.changed();
  },
  async source(src, song) {
    const go = this.on;
    this.pause();
    this.src = src;
    this.song = song;
    if (go) await this.play();
    this.changed();
  },
  speed(r) {
    const t = this.now();
    this.rate = r;
    this._t = t;
    if (this.src === 'song') {
      this._at = performance.now() / 1000;
      if (this._song) call('qRate', { rate: r });
    } else if (this.on) {
      this._at = ac.currentTime + 0.03;
      this._find();
      hush();
    }
  },
  leave() {
    this.pause();
    if (this._song) {
      call('qSet', {});
      this._song = '';
    }
    this.src = 'piano';
    this.loop = null;
    this._t = 0;
  },
};
onPlayer((e) => {
  if (e.err) M.changed(e.err);
  if (M.src !== 'song' || !M.on || e.id !== M._song || e.load) return;
  if (!e.play) {
    M.on = false;
    M._t = e.pos;
    M.changed();
    return;
  }
  M._t = e.pos;
  M._at = performance.now() / 1000;
});
setInterval(() => {
  if (!M.on) return;
  const t = M.now(),
    hi = M.loop ? M.loop[1] : M.t1;
  if (M.src === 'piano') {
    const far = t + 0.32 * M.rate,
      at = (x) => Math.max(ac.currentTime, M._at + (x - M._t) / M.rate);
    while (M._i < M.ev.length && M.ev[M._i].t < Math.min(far, hi - 0.01)) {
      const n = M.ev[M._i++];
      tone(n.p, n.v, at(n.t), (n.s - n.t) / M.rate);
    }
    while (M._b < M.beats.length && M.beats[M._b].t < Math.min(far, hi - 0.01)) {
      const b = M.beats[M._b++];
      if (M.click) tick(at(b.t), b.first);
    }
    if (live.length > 80) live = live.filter((x) => x[0] > ac.currentTime);
  }
  if (t >= hi) {
    if (M.loop) {
      M._t = M.loop[0];
      if (M.src === 'song') M.go(M.loop[0]);
      else {
        M._at = ac.currentTime + 0.12;
        M._find();
      }
    } else {
      M.pause();
      M._t = M.t0;
      M.changed();
    }
  }
}, 50);
/** one key, touched on the screen */
export async function touch(p) {
  wake();
  await sound();
  if (grand) {
    const [i, k] = place(p, 62);
    await make(i, k, 3);
  }
  if (ac.state !== 'running') await ac.resume();
  tone(p, 62, ac.currentTime + 0.01, 0.7);
}
