// Falling notes over a keyboard, on a canvas.
import { nameOf } from '../music/score.js';
export const black = (p) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
const HAND = ['#f2c14e', '#9fd3e6'],
  FACE = () => getComputedStyle(document.documentElement).getPropertyValue('--face') || 'serif';
let face = '';
export const redo = () => {
  face = '';
};
/** the keys a piece needs, whole octaves at the edges */
export const range = (ev) => {
  let a = 127,
    b = 0;
  for (const n of ev) {
    if (n.p < a) a = n.p;
    if (n.p > b) b = n.p;
  }
  if (a > b) {
    a = 48;
    b = 84;
  }
  a = Math.max(21, a - 2);
  b = Math.min(108, b + 2);
  while (black(a) || ![0, 5].includes(a % 12)) a--;
  while (black(b) || ![4, 11].includes(b % 12)) b++;
  while (b - a < 35) {
    a -= 12;
    if (b - a < 35) b += 12;
  }
  return [Math.max(21, a), Math.min(108, b)];
};
export function sizeTo(cv) {
  const d = Math.min(3, devicePixelRatio || 1),
    r = cv.getBoundingClientRect(),
    g = cv.getContext('2d');
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) {
    cv.width = Math.round(r.width * d);
    cv.height = Math.round(r.height * d);
  }
  g.setTransform(d, 0, 0, d, 0, 0);
  return { g, W: r.width, H: r.height };
}
/** o: {slim: only the keyboard, ev (sorted by t), t, lo, hi, bars: [seconds], names, f, mute: hand whose notes are only shown, loop, win: seconds on screen, count} */
export function draw({ g, W, H }, o) {
  if (!W || !H) return;
  face = face || FACE();
  const { lo, hi, t } = o,
    wh = [];
  for (let p = lo; p <= hi; p++) if (!black(p)) wh.push(p);
  const at = new Map(wh.map((p, i) => [p, i])),
    kw = W / wh.length,
    bw = kw * 0.62,
    kh = keys(H, kw, o.slim),
    y0 = H - kh,
    x = (p) => (black(p) ? (at.get(p - 1) + 1) * kw - bw / 2 : at.get(p) * kw),
    win = o.slim ? 0.01 : o.win || 2.8,
    px = y0 / win,
    down = new Map(),
    tag = [];
  g.fillStyle = o.deep || '#3b0c17';
  g.fillRect(0, 0, W, H);
  if (o.loop) {
    g.fillStyle = '#ffffff12';
    const a = y0 - (o.loop[1] - t) * px,
      b = y0 - (o.loop[0] - t) * px;
    g.fillRect(0, Math.max(0, a), W, Math.max(0, Math.min(y0, b) - Math.max(0, a)));
  }
  g.fillStyle = '#ffffff17';
  for (const p of wh) if (p % 12 === 0) g.fillRect(x(p), 0, 1, y0);
  for (const b of o.bars) {
    const y = y0 - (b - t) * px;
    if (y > 0 && y < y0) {
      g.fillStyle = '#ffffff2e';
      g.fillRect(0, y, W, 1);
    }
  }
  const fs = Math.min(17, Math.max(11, kw * 0.92));
  g.font = `bold ${fs}px ${face}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  for (const pass of [0, 1])
    for (const n of o.ev) {
      if (n.t > t + win) break;
      if (n.e < t || black(n.p) !== !!pass) continue;
      const w = black(n.p) ? bw : kw - 2,
        a = y0 - (n.e - t) * px,
        b = Math.min(y0, y0 - (n.t - t) * px),
        pale = o.mute === n.h;
      if (n.t <= t && !pale) down.set(n.p, n.h);
      if (o.slim) continue;
      g.globalAlpha = pale ? 0.28 : black(n.p) ? 0.84 : 1;
      g.fillStyle = HAND[n.h];
      const l = x(n.p) + (black(n.p) ? 0 : 1),
        hh = Math.max(4, b - a - 2);
      g.beginPath();
      g.roundRect(l, a, w, hh, Math.min(4, w / 3));
      g.fill();
      if (o.names) tag.push([n, l + w / 2, a + hh, pale]);
      g.globalAlpha = 1;
    }
  for (const [n, m, y, pale] of tag) {
    if (y < fs * 0.4) continue;
    const t = nameOf(n.p, o.f),
      q = g.measureText(t).width + 6;
    g.globalAlpha = pale ? 0.4 : 1;
    if (q > (black(n.p) ? bw : kw - 2)) {
      g.fillStyle = HAND[n.h];
      g.beginPath();
      g.roundRect(m - q / 2, y - fs * 1.28, q, fs * 1.28, 3);
      g.fill();
    }
    g.fillStyle = '#26070e';
    g.fillText(t, m, y - fs * 0.32);
  }
  g.globalAlpha = 1;
  for (const p of wh) {
    g.fillStyle = down.has(p) ? HAND[down.get(p)] : '#fff';
    g.beginPath();
    g.roundRect(x(p), y0, kw - 1, kh + 8, 3);
    g.fill();
  }
  g.fillStyle = '#5b1524';
  g.fillRect(0, y0 - 2, W, 3);
  for (let p = lo; p <= hi; p++)
    if (black(p)) {
      g.fillStyle = down.has(p) ? HAND[down.get(p)] : '#1d1115';
      g.beginPath();
      g.roundRect(x(p), y0 + 1, bw, kh * 0.61, 2);
      g.fill();
    }
  g.fillStyle = '#6b1a2c';
  let ls = Math.min(15, Math.max(10, kw * 0.85));
  g.font = `${ls}px ${face}`;
  if (o.names) {
    const q = Math.max(...['C', 'G'].map((z) => g.measureText(z).width));
    if (q > kw - 4) g.font = `${(ls = Math.max(8, (ls * (kw - 4)) / q))}px ${face}`;
  }
  for (const p of wh) if (o.names || p % 12 === 0) g.fillText(nameOf(p, 0), x(p) + kw / 2, H - 6);
  if (o.count) {
    g.fillStyle = '#fff';
    g.font = `bold ${Math.min(96, y0 * 0.6)}px ${face}`;
    g.textBaseline = 'middle';
    g.fillText(o.count, W / 2, y0 / 2);
  }
}
/** which key (or, above the keyboard, null) is under a point; and how many pixels a second takes */
export function under({ W, H }, o, x, y) {
  const wh = [];
  for (let p = o.lo; p <= o.hi; p++) if (!black(p)) wh.push(p);
  const kw = W / wh.length,
    kh = keys(H, kw, o.slim),
    y0 = H - kh;
  if (y < y0) return { key: null, px: y0 / (o.win || 2.8) };
  const i = Math.min(wh.length - 1, Math.floor(x / kw)),
    f = x / kw - i,
    w = wh[i];
  if (y < y0 + kh * 0.61) {
    if (f > 0.69 && black(w + 1) && w < o.hi) return { key: w + 1 };
    if (f < 0.31 && black(w - 1) && w > o.lo) return { key: w - 1 };
  }
  return { key: w };
}
const keys = (H, kw, slim) => (slim ? H - 5 : Math.min(H * 0.38, Math.max(54, Math.min(130, kw * 5.4))));
/** a still picture of a piece for the library: th = [[place 0..1000, key, hand]] */
export function still({ g, W, H }, th) {
  g.fillStyle = '#3b0c17';
  g.fillRect(0, 0, W, H);
  if (!th?.length) return;
  let a = 127,
    b = 0;
  for (const [, p] of th) {
    a = Math.min(a, p);
    b = Math.max(b, p);
  }
  const s = Math.max(24, b - a),
    r = Math.max(2, (H / s) * 1.5);
  for (const [q, p, l] of th) {
    g.fillStyle = HAND[l];
    g.beginPath();
    g.roundRect(
      6 + (q / 1000) * (W - 18),
      6 + (H - 12 - r) * (1 - (p - a) / s),
      Math.max(3, W / 26),
      r,
      r / 2,
    );
    g.fill();
  }
}
export const thumb = (A) => {
  const n = A.full.filter((x) => x.t < A.B[0] + 34),
    a = A.B0,
    z = n.at(-1)?.t || 1,
    k = Math.max(1, Math.ceil(n.length / 110));
  return n
    .filter((_, i) => i % k === 0)
    .map((x) => [Math.round(((x.t - a) / (z - a || 1)) * 1000), x.p, x.h]);
};
