// The full score of a recording: the text the score model wrote down (Rubato: bars, two staves, note values, seconds) -> clean bars, voices, and sheet music.
// Pure functions, no screen and no platform: test/fullscore.test.mjs runs them.
import { LET, PC, mark } from './spell.js';
const med = (a, d = 0) => {
  if (!a.length) return d;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};
const gcd = (a, b) => {
    while (b) [a, b] = [b, a % b];
    return a;
  },
  lcm = (a, b) => (a / gcd(a, b)) * b,
  odd = (n) => {
    while (n && n % 2 === 0) n /= 2;
    return n;
  },
  two = (n) => n > 0 && Number.isInteger(Math.log2(n));
const STEP = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 },
  dia = (n) => STEP[n.l] + 7 * n.o;

/* ---------- the text ---------- */
/** text -> {T: ticks of a whole note, bars: [{at, len, top, bot, key}], notes: [{st, on, off, l, a, o, m, tr, ac, sc, gr}], sec: [[tick, seconds]]} */
const ticks = (text) => {
  let T = 128;
  for (const m of String(text).matchAll(/\d+\/(\d+)/g)) {
    const d = +m[1];
    if (d > 0 && d <= 1024) {
      const t = lcm(T, d);
      if (t < 1e8) T = t;
    }
  }
  return T;
};
export function scan(text, T = ticks(text)) {
  const raw = String(text).split(/\s+/).filter(Boolean);
  const bars = [],
    notes = [],
    sec = new Map(),
    open = { 1: new Map(), 2: new Map() },
    count = { 1: 0, 2: 0 };
  let clock = 0,
    st = 1,
    top = 4,
    bot = 4,
    key = 0,
    last = -1;
  const names = [...new Set(raw.map((t) => /^([A-Za-z]\w*):/.exec(t)?.[1]).filter(Boolean))],
    staff = (n) => (n === 'PR' ? 1 : n === 'PL' ? 2 : names.indexOf(n) === 0 ? 2 : 1);
  const shut = (n, at) => {
    n.off = at;
    const l = open[n.st].get(n.m);
    if (l === n) open[n.st].delete(n.m);
  };
  for (const t of raw) {
    const s = /<\|(\d+(?:\.\d+)?)\|>/.exec(t),
      w = t.replace(/<\|[^|]*\|>/g, '');
    let m;
    if (w) {
      if (w[0] === '|') {
        m = /^\|(?:(\d+)\/(\d+))?/.exec(w);
        if (m[1] && +m[1] > 0 && [1, 2, 4, 8, 16, 32].includes(+m[2])) {
          top = +m[1];
          bot = +m[2];
        }
        const k = /k(-?\d+)/.exec(w);
        if (k && Math.abs(+k[1]) <= 7) key = +k[1];
        const b = bars.at(-1);
        if (b && b.at === clock) Object.assign(b, { top, bot, key });
        else bars.push({ at: clock, len: 0, top, bot, key });
      } else if ((m = /^([A-Za-z]\w*):$/.exec(w))) st = staff(m[1]);
      else if ((m = /^(\d+)(?:\/(\d+))?$/.exec(w))) {
        // how long until the next note: 1/8, or 1 for a whole bar of four
        const by = +(m[2] || 1);
        const d = +m[1] / by;
        if (d > 0 && d <= 4 && by <= 1024 && (T * +m[1]) % by === 0) clock += (T * +m[1]) / by;
      } else if ((m = /^([A-Ga-g])(#{1,2}|-{1,2})?(-?\d+)(.*)$/.exec(w))) {
        const l = m[1].toUpperCase(),
          a = (m[2] || '').length * (m[2]?.[0] === '-' ? -1 : 1),
          o = +m[3],
          p = 12 * (o + 1) + PC[l] + a;
        if (p < 21 || p > 108) continue;
        if (m[1] === l) {
          const was = open[st].get(p);
          if (was) {
            if (was.on === clock) continue;
            shut(was, clock);
          }
          if (clock !== last) {
            last = clock;
          }
          if (count.at !== clock + ':' + st) {
            count.at = clock + ':' + st;
            count[st]++;
          }
          for (const n of open[st].values())
            if (count[st] - n.c > 8 && clock - n.on > (1.4 * T * top) / bot) shut(n, n.next || clock); // its release never came
          for (const n of open[st].values()) if (!n.next && n.on < clock) n.next = clock;
          const n = {
            st,
            on: clock,
            off: -1,
            l,
            a,
            o,
            m: p,
            tr: /tr/.test(m[4]),
            ac: m[4].includes('>'),
            sc: m[4].includes('.'),
            gr: [],
            c: count[st],
          };
          notes.push(n);
          open[st].set(p, n);
        } else {
          const n = open[st].get(p) || open[3 - st].get(p);
          if (n) shut(n, clock);
        }
      }
    }
    if (s && !(sec.has(clock) && sec.get(clock) <= +s[1])) sec.set(clock, +s[1]);
  }
  for (const n of notes) {
    if (n.off < 0) n.off = n.next || clock;
    delete n.c;
    delete n.next;
  }
  if (!bars.length || (notes.length && notes[0].on < bars[0].at))
    bars.unshift({ at: 0, len: 0, top, bot, key });
  bars.forEach((b, i) => {
    b.len = (bars[i + 1]?.at ?? clock) - b.at;
  });
  // a note without length is a grace note of what follows it
  const real = notes.filter((n) => n.off > n.on),
    by = { 1: real.filter((n) => n.st === 1), 2: real.filter((n) => n.st === 2) };
  for (const g of notes)
    if (g.off <= g.on) {
      const h = by[g.st]
        .filter((n) => n.on >= g.on && n.on < g.on + T / 4)
        .sort((a, b) => a.on - b.on || b.m - a.m)[0];
      if (h && h.gr.length < 6) h.gr.push(g);
    }
  let t = -1;
  const S = [...sec].sort((a, b) => a[0] - b[0]).filter(([, x]) => (x > t ? ((t = x), true) : false));
  return { T, bars: bars.filter((b) => b.len > 0), notes: real, sec: S, end: clock };
}

/* ---------- the windows of the model become one piece ---------- */
/** one window may write in eighths what the next one writes in sixteenths: how much every window has to be stretched so that all agree */
function even(R, start) {
  const e = [0];
  for (let i = 1; i < R.length; i++) {
    const rate = (R, s, a, z) => {
        const p = R.sec.filter((x) => x[1] + s >= a && x[1] + s <= z);
        return p.length > 5 ? (p.at(-1)[0] - p[0][0]) / (p.at(-1)[1] - p[0][1]) : 0;
      },
      a = start[i] + 1,
      z = start[i - 1] + 38,
      u = rate(R[i - 1], start[i - 1], a, z),
      v = rate(R[i], start[i], a, z),
      k = u && v ? Math.log2(u / v) : 0;
    e.push(e[i - 1] + (Math.abs(k - Math.round(k)) < 0.2 && Math.abs(k) < 2.5 ? Math.round(k) : 0));
  }
  const n = {};
  for (const x of e) n[x] = (n[x] || 0) + 1;
  const base = +Object.keys(n).sort((a, b) => n[b] - n[a] || Math.abs(a) - Math.abs(b))[0];
  return e.map((x) => 2 ** Math.max(-2, Math.min(2, x - base)));
}
const stretch = (R, k) =>
  k === 1
    ? R
    : {
        ...R,
        end: R.end * k,
        sec: R.sec.map(([t, x]) => [t * k, x]),
        notes: R.notes.map((n) => ({ ...n, on: n.on * k, off: n.off * k })),
        bars: R.bars.map((b) => {
          let top = b.top * k,
            bot = b.bot;
          while (top % 1 && bot < 32) {
            top *= 2;
            bot *= 2;
          }
          return { ...b, at: b.at * k, len: b.len * k, top: Math.max(1, Math.round(top)), bot };
        }),
      };
/** the model hears 40 seconds at a time, a new window every 20: every bar is there twice. The better one is taken (whole, and with the notes the ear heard), and the change from one window to the next falls on a bar line both agree on */
export function join(W, heard = []) {
  const T = 4 * lcm(ticks(W.map((w) => w[1]).join(' ')), 3),
    H = [...heard].filter((n) => n[3] > 20).sort((a, b) => a[0] - b[0]);
  const raw = W.map(([, text]) => scan(text, T)),
    size = even(
      raw,
      W.map((w) => w[0]),
    );
  const P = W.map(([s], i) => {
    const R = stretch(raw[i], size[i]),
      S = new Map(R.sec);
    let from = 0;
    const bars = R.bars.map((b, j) => {
      const L = (T * b.top) / b.bot,
        end = b.at + b.len;
      let t = S.get(b.at);
      if (t === undefined) {
        const z = R.sec.filter((x) => x[0] > b.at)[0],
          a = R.sec.filter((x) => x[0] < b.at).at(-1);
        t = z && a ? a[1] + ((z[1] - a[1]) * (b.at - a[0])) / (z[0] - a[0]) : z ? z[1] : (a?.[1] ?? 0);
      }
      return {
        ...b,
        i,
        j,
        t: s + t,
        bad: b.len === L ? 0 : 1,
        n: R.notes.filter((n) => n.on >= b.at && n.on < end),
      };
    });
    bars.forEach((b, j) => {
      b.z = bars[j + 1]?.t ?? s + (R.sec.at(-1)?.[1] ?? 0);
      if (!H.length) return;
      while (from < H.length && H[from][0] < b.t - 0.08) from++;
      const now = [];
      for (let k = from; k < H.length && H[k][0] < b.z - 0.06; k++) now.push(H[k]);
      let hit = 0;
      const left = [...now];
      for (const n of b.n) {
        const t = s + (S.get(n.on) ?? -99);
        const k = left.findIndex((x) => x[2] === n.m && Math.abs(x[0] - t) < 0.12);
        if (k >= 0) {
          hit++;
          left.splice(k, 1);
        }
      }
      b.miss = now.length + b.n.length ? 1 - (2 * hit) / (now.length + b.n.length) : 0;
    });
    return { s, R, bars };
  });
  const all = P.flatMap((p) =>
    p.bars.map((b, j) => ({
      ...b,
      cost:
        2 * b.bad +
        4 * (b.miss || 0) +
        (b.t - p.s > 26 ? 0.4 : 0) +
        (p.s > 0 && j === 0 ? 4 : 0) +
        (j === p.bars.length - 1 && p.s + 41 < P.at(-1).s + 60 && P.length > p.bars[0]?.i + 1 ? 6 : 0),
    })),
  ).sort((a, b) => a.t - b.t || a.i - b.i);
  if (!all.length) return null;
  const id = new Map(all.map((b, k) => [b.i + ':' + b.j, k]));
  all.forEach((b) => {
    b.g = b.i === 0 && b.j === 0 ? b.cost : b.cost + 3 * b.t;
    b.up = -1;
  }); // starting late costs what is left out
  for (let k = 0; k < all.length; k++) {
    const b = all[k];
    if (b.j) {
      const a = all[id.get(b.i + ':' + (b.j - 1))];
      if (a && a.g + b.cost < b.g) {
        b.g = a.g + b.cost;
        b.up = id.get(a.i + ':' + a.j);
      }
    }
    for (let q = 0; q < all.length; q++) {
      const a = all[q];
      if (a.i === b.i || a.t >= b.t || a.z > b.t + 0.35) continue;
      const d = Math.abs(a.z - b.t),
        c = a.g + b.cost + (d < 0.1 ? 1 : d < 0.35 ? 4 : 10 + 3 * d) + (a.i > b.i ? 0.2 : 0);
      if (c < b.g) {
        b.g = c;
        b.up = q;
      }
    }
  }
  const Z = Math.max(...P.map((p) => p.s + (p.R.sec.at(-1)?.[1] ?? 0)));
  let k = all.reduce((m, b, i) => (b.g + 3 * (Z - b.z) < all[m].g + 3 * (Z - all[m].z) ? i : m), 0);
  const way = [];
  while (k >= 0) {
    way.unshift(all[k]);
    k = all[k].up;
  }
  const bars = [],
    notes = [],
    sec = [];
  let at = 0;
  way.forEach((b, w) => {
    const { R, s } = P[b.i],
      d = at - b.at,
      end = b.at + b.len;
    bars.push({ at, len: b.len, top: b.top, bot: b.bot, key: b.key });
    for (const n of b.n) notes.push({ ...n, on: n.on + d, off: n.off + d });
    for (const [t, x] of R.sec) if (t >= b.at && t < end) sec.push([t + d, x + s]);
    if (w === way.length - 1 || way[w + 1].i !== b.i)
      for (const [t, x] of R.sec) if (t === end) sec.push([t + d, x + s]);
    at += b.len;
  });
  sec.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let t = -1,
    last = -1;
  const S = sec.filter(([a, x]) => (a > last && x > t ? ((t = x), (last = a), true) : false));
  return { T, bars, notes, sec: S, end: at, miss: way.reduce((s, b) => s + (b.miss || 0), 0) / way.length };
}
/** a bar that is a little short or long in the text but not in time: the stretch that was written wrong gets its right length */
export function mend(R) {
  const { T } = R;
  let moved = 0;
  const S = new Map(R.sec),
    len = R.bars.map((b) => {
      const a = S.get(b.at),
        z = S.get(b.at + b.len);
      return a !== undefined && z !== undefined ? z - a : null;
    }),
    L = (b) => (T * b.top) / b.bot;
  let N = R.notes,
    sec = R.sec;
  const bars = [];
  R.bars.forEach((b0, i) => {
    const b = { ...b0, at: b0.at + moved };
    bars.push(b);
    const d = L(b) - b.len;
    if (
      !d ||
      (!i && b.len < 0.6 * L(b)) ||
      i === R.bars.length - 1 ||
      Math.abs(d) > L(b) / 2.9 ||
      len[i] === null
    )
      return;
    const near = [];
    for (let j = Math.max(0, i - 5); j <= Math.min(R.bars.length - 1, i + 5); j++)
      if (j !== i && len[j] !== null && R.bars[j].len === L(R.bars[j]) && L(R.bars[j]) === L(b))
        near.push(len[j]);
    if (near.length < 3 || Math.abs(len[i] / med(near) - 1) > 0.17) return;
    const v = len[i] / L(b),
      p = sec.filter((x) => x[0] >= b.at && x[0] <= b.at + b.len);
    let best = null;
    for (let k = 0; k + 1 < p.length; k++) {
      const n = p[k + 1][0] - p[k][0],
        s = p[k + 1][1] - p[k][1];
      if (n + d <= 0) continue;
      const g = Math.abs(s - n * v) - Math.abs(s - (n + d) * v);
      if (!best || g > best.g) best = { g, at: p[k + 1][0] };
    }
    if (!best || best.g < Math.abs(d) * v * 0.3) return;
    const x = best.at;
    N = N.map((n) => ({ ...n, on: n.on >= x ? n.on + d : n.on, off: n.off >= x ? n.off + d : n.off }));
    sec = sec.map(([t, s]) => [t >= x ? t + d : t, s]);
    b.len += d;
    moved += d;
  });
  return { ...R, bars, notes: N, sec, end: R.end + moved };
}

/* ---------- bars and keys that jump about are calmed ---------- */
export function calm(R) {
  const { T } = R,
    L = (b) => (T * b.top) / b.bot,
    sum = {};
  for (const b of R.bars) {
    const k = b.top + '/' + b.bot;
    sum[k] = (sum[k] || 0) + b.len;
  }
  const main = Object.keys(sum)
      .sort((a, b) => sum[b] - sum[a])[0]
      ?.split('/')
      .map(Number) || [4, 4],
    M = (T * main[0]) / main[1];
  let B = [];
  for (const b of R.bars) {
    const k = L(b) / M;
    if (k > 1 && Number.isInteger(k) && b.len <= M) {
      B.push({ ...b, top: main[0], bot: main[1] });
      continue;
    }
    if (
      k > 1 &&
      k <= 4 &&
      Number.isInteger(k) &&
      b.len > M &&
      sum[main.join('/')] > sum[b.top + '/' + b.bot]
    ) {
      for (let x = 0; x < b.len; x += M)
        B.push({ at: b.at + x, len: Math.min(M, b.len - x), top: main[0], bot: main[1], key: b.key });
    } else B.push({ ...b });
  }
  // two halves of one bar, written apart where two windows of the model met
  for (let i = 1; i + 1 < B.length; i++) {
    const a = B[i],
      b = B[i + 1];
    if (a.len < L(a) && b.len < L(b) && a.len + b.len === L(a)) {
      a.len += b.len;
      B.splice(i + 1, 1);
    }
  }
  // half bars of the main meter in pairs
  for (let i = 0; i < B.length;) {
    const k = M / L(B[i]);
    if (k > 1 && k <= 4 && Number.isInteger(k) && B[i].len === L(B[i])) {
      let j = i;
      while (j < B.length && L(B[j]) === L(B[i]) && B[j].len === L(B[j])) j++;
      if ((j - i) % k === 0) {
        const r = [];
        for (let q = i; q < j; q += k)
          r.push({ at: B[q].at, len: M, top: main[0], bot: main[1], key: B[q].key });
        B.splice(i, j - i, ...r);
        i += r.length;
        continue;
      }
      i = j;
      continue;
    }
    i++;
  }
  // the key: the one that needs the fewest signs beside the notes; it stays unless a new one lasts
  const K = [...new Set(B.map((b) => b.key))]
    .flatMap((k) => [k - 1, k, k + 1])
    .filter((k, i, l) => Math.abs(k) <= 7 && l.indexOf(k) === i);
  {
    let c = K.map(() => 0),
      i0 = 0;
    const back = [],
      alt = K.map((k) =>
        Object.fromEntries([...LET].map((l, i) => [l, k > 0 && i < k ? 1 : k < 0 && i >= 7 + k ? -1 : 0])),
      ),
      wrong = B.map(() => K.map(() => 0));
    for (const n of R.notes) {
      while (i0 + 1 < B.length && B[i0 + 1].at <= n.on) i0++;
      K.forEach((_, i) => {
        if (alt[i][n.l] !== n.a) wrong[i0][i]++;
      });
    }
    B.forEach((b, j) => {
      const m = Math.min(...c),
        i1 = c.indexOf(m),
        p = [];
      c = K.map((k, i) => {
        const stay = c[i] <= m + 6;
        p.push(stay ? i : i1);
        return (stay ? c[i] : m + 6) + Math.min(3, wrong[j][i] * 0.4) + (k === b.key ? 0 : 0.12);
      });
      back.push(p);
    });
    let i = c.indexOf(Math.min(...c));
    for (let j = B.length - 1; j >= 0; j--) {
      B[j].key = K[i];
      i = back[j][i];
    }
  }
  if (B.length > 2 && B[0].len < L(B[1]) && B[0].len < L(B[0]))
    Object.assign(B[0], { top: B[1].top, bot: B[1].bot, key: B[1].key }); // the pick-up belongs to the bars after it
  // what a reader sees: a short first bar is a pick-up, any other short bar is filled with a rest
  const whole = (x) => Math.ceil(x / (T / 16) - 1e-9) * (T / 16);
  B.forEach((b, i) => {
    b.nom = L(b);
    b.show = i === 0 && b.len < b.nom ? whole(b.len) : whole(Math.max(b.len, b.nom));
    b.pick = i === 0 && b.show < b.nom;
  });
  let q = 0,
    n = B[0]?.pick ? 0 : 1;
  for (const b of B) {
    b.q = q;
    q += (b.show * 4) / T;
    b.n = n++;
  }
  return { ...R, bars: B, main };
}

/* ---------- voices of a staff ---------- */
const PROX = 0.01,
  CONT = -3,
  FRESH = 5,
  RANK = 3,
  TEX = 3;
/** every note gets a voice (0 to 3); notes of one voice never overlap. A search that keeps the eight best ways, as in Rubato's own converter */
export function voices(N, T) {
  const G = [];
  for (const n of N) {
    const g = G.at(-1);
    g && g.on === n.on ? g.l.push(n) : G.push({ on: n.on, l: [n] });
  }
  let beam = [{ c: 0, s: [null, null, null, null], h: null }];
  for (const g of G) {
    const C = [...Map.groupBy(g.l, (n) => n.off)]
      .map(([off, l]) => ({
        off,
        l,
        top: Math.max(...l.map((n) => n.m)),
        sum: l.reduce((a, n) => a + n.m, 0),
      }))
      .sort((a, b) => b.top - a.top);
    while (C.length > 4) {
      const x = C.pop(),
        y = C.at(-1);
      y.l.push(...x.l);
      y.sum += x.sum;
      y.off = Math.min(y.off, x.off);
      for (const n of y.l) n.off = y.off;
    }
    const next = [];
    for (const b of beam) {
      const put = (i, c, s, used, w) => {
        if (i === C.length) {
          next.push({ c, s, h: { up: b.h, w } });
          return;
        }
        const k = C[i],
          q = k.l.length;
        for (let v = 0; v < 4; v++) {
          if (used & (1 << v)) continue;
          const o = s[v];
          if (o && o.off > g.on) continue;
          let x = v * 0.001 + RANK * Math.abs(v - i);
          if (!o) x += FRESH;
          else {
            const gap = ((g.on - o.off) / T) * 4;
            x +=
              PROX * Math.abs(k.sum / q - o.sum / o.n) +
              (gap <= 0 ? CONT : gap < 1 ? CONT * (1 - gap) : 0) +
              (k.off - g.on === o.d ? -0.1 : 0) +
              (gap > 0 && q > 1 !== o.ch ? TEX : 0);
          }
          const z = [...s];
          z[v] = { off: k.off, sum: (o?.sum || 0) + k.sum, n: (o?.n || 0) + q, d: k.off - g.on, ch: q > 1 };
          put(i + 1, c + x, z, used | (1 << v), [...w, v]);
        }
      };
      put(0, b.c, b.s, 0, []);
    }
    if (!next.length) {
      // more than four at once: the ones that ring longest give way
      const b = beam[0],
        s = [...b.s],
        w = [];
      let used = 0;
      C.forEach((k) => {
        let v = -1;
        for (let j = 0; j < 4; j++)
          if (!(used & (1 << j)) && (v < 0 || (s[j]?.off ?? -1) < (s[v]?.off ?? -1))) v = j;
        const o = s[v];
        if (o && o.off > g.on)
          for (const n of N)
            if (n.v === undefined && n.on < g.on && n.off > g.on && n.off === o.off && !n.cut) n.cut = g.on;
        used |= 1 << v;
        s[v] = { off: k.off, sum: k.sum, n: k.l.length, d: k.off - g.on, ch: k.l.length > 1 };
        w.push(v);
      });
      next.push({ c: b.c + 20, s, h: { up: b.h, w } });
    }
    next.sort((a, b) => a.c - b.c);
    beam = next.filter((x) => x.c < next[0].c + 4).slice(0, 8);
    g.C = C;
  }
  let h = beam[0].h;
  for (let i = G.length - 1; i >= 0; i--) {
    G[i].C.forEach((k, j) => {
      for (const n of k.l) n.v = h.w[j];
    });
    h = h.up;
  }
  for (const n of N)
    if (n.cut) {
      n.off = n.cut;
      delete n.cut;
    }
  return N;
}

/* ---------- note values ---------- */
const NAME = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd', '64th', '128th'];
/** a length in whole notes -> [name, dots, flags] or null */
const plain = (x) => {
  if (x === 3) return null;
  for (const [d, f] of [
    [0, 1],
    [1, 1.5],
    [2, 1.75],
  ]) {
    const k = -Math.log2(x / f),
      r = Math.round(k);
    if (Math.abs(k - r) < 1e-6 && r >= 0 && r < 8 && (d < 2 || r < 4))
      return [NAME[r], d, Math.max(0, r - 2)];
  }
  return null;
};
/** where a value a to z (parts of a whole note, from the bar line) has to be cut so that the beats stay visible */
function cuts(a, z, m) {
  const E = 1e-9,
    { beat, half, len } = m,
    on = (x, g) => Math.abs(x / g - Math.round(x / g)) < 1e-6,
    r = [];
  let n = 0;
  const go = (a, z) => {
    const d = z - a,
      p = plain(d);
    if (d < E || n++ > 40) return;
    const within = Math.floor(a / beat + 1e-6) === Math.ceil(z / beat - 1e-6) - 1;
    if (p) {
      if (
        within &&
        (on(a, 2 ** Math.floor(Math.log2(d) + 1e-9)) ||
          d < beat / 4 + E ||
          (m.simple && p[1] === 0 && on(a, d / 2)) ||
          (m.simple && p[1] === 1 && on(z, beat)) ||
          (!m.simple && on(a, 0.125) && p[1] < 2))
      ) {
        r.push([a, z]);
        return;
      }
      if (!within && on(a, beat) && p[1] < 2) {
        if (
          a < E ||
          (on(z, beat) && !(half && a < half - E && z > half + E)) ||
          (m.simple && p[1] === 1 && !(half && a < half - E && z > half + E))
        ) {
          r.push([a, z]);
          return;
        }
      }
      if (
        !within &&
        m.simple &&
        p[1] === 0 &&
        on(a, beat / 2) &&
        Math.abs(d - beat) < E &&
        !(half && a < half - E && z > half + E)
      ) {
        r.push([a, z]);
        return;
      } // a quarter off the beat
    }
    // the strongest point inside
    if (half && a < half - E && z > half + E) {
      go(a, half);
      go(half, z);
      return;
    }
    let g = beat;
    while (g > 1 / 512) {
      const lo = (Math.floor(a / g + 1e-6) + 1) * g,
        hi = (Math.ceil(z / g - 1e-6) - 1) * g;
      if (lo < z - E) {
        const c = on(a, g) && hi > a + E ? hi : lo;
        go(a, c);
        go(c, z);
        return;
      }
      g = g === beat && !m.simple ? beat / 3 : g / 2;
    }
    r.push([a, z]);
  };
  go(a, z);
  return r;
}
/** one voice in one bar -> written pieces [{at, d, n, type, dots, flags, tup, i}]; seg = [{a, z, n}] in ticks from the bar line, without holes */
function write(seg, T, m) {
  const o = odd(T),
    bin = (x) => x % o === 0,
    out = [],
    B = m.beat * T,
    push = (a, z, s, tup, first, last, w) => {
      const p = plain(((z - a) / T) * (tup ? tup.m / tup.n : 1)) || ['128th', 0, 5];
      out.push({ at: a, d: z - a, s, type: p[0], dots: p[1], flags: p[2], tup, tin: !first, tout: !last, w });
    };
  const binary = (s) => {
    const c = cuts(s.a / T, s.z / T, m);
    c.forEach(([x, y], i) =>
      push(Math.round(x * T), Math.round(y * T), s, null, i === 0 && !s.tin, i === c.length - 1 && !s.tout),
    );
  };
  const tuplet = (run) => {
    const a0 = run[0].a,
      w = run.at(-1).z - a0;
    let g = w;
    for (const s of run) {
      g = gcd(g, s.a - a0);
      g = gcd(g, s.z - s.a);
    }
    const M = odd(w / g) > 1 ? odd(w / g) : 3;
    let n = 2 ** Math.floor(Math.log2(M));
    for (const c of [n, (3 * n) / 4, (3 * n) / 2, M - 1, 2 * n])
      if (Number.isInteger(c) && c > 0 && c < 2 * M && c !== M && plain(((g / T) * M) / c)?.[1] === 0) {
        n = c;
        break;
      }
    const fit = run.every((s) => {
      const p = plain((((s.z - s.a) / T) * M) / n);
      return p && p[1] < 2;
    });
    if (w > B + 0.5 && !(fit && w <= T / 2 + 0.5 && w % B === 0 && a0 % B === 0)) {
      // too long for one bracket: beat by beat
      const parts = [];
      for (const s of run) {
        let a = s.a;
        while (a < s.z) {
          const e = Math.min(s.z, (Math.floor(a / B + 1e-9) + 1) * B);
          parts.push({ ...s, a, z: e, tin: s.tin || a > s.a, tout: s.tout || e < s.z });
          a = e;
        }
      }
      all(parts, true);
      return;
    }
    const id = { m: w / g === 2 * M && M === 3 ? 6 : M, n: w / g === 2 * M && M === 3 ? 4 : n, k: a0 },
      U = [];
    for (const s of run) {
      let a = s.a - a0;
      const z = s.z - a0;
      while (a < z) {
        let v = z - a;
        const ok = (x) => {
          const p = plain(((x / T) * M) / n);
          return p && p[1] < 2;
        };
        if (!ok(v)) {
          v = g;
          for (let x = g; x < z - a; x *= 2) if (a % x === 0 || a === 0) v = x;
          if (!ok(v)) v = z - a;
        }
        U.push([a + a0, a + v + a0, s, a + a0 === s.a && !s.tin, a + v === z && !s.tout]);
        a += v;
      }
    }
    U.forEach((u, i) => {
      push(u[0], u[1], u[2], { ...id, first: i === 0, last: i === U.length - 1 }, u[3], u[4]);
    });
  };
  const all = (S, cut) => {
    for (let i = 0; i < S.length;) {
      if (bin(S[i].a) && bin(S[i].z)) {
        binary(S[i]);
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < S.length && !bin(S[j].z) && !(cut && S[j].z % B === 0)) j++;
      const run = S.slice(i, j + 1);
      if (!bin(run[0].a) || !bin(run.at(-1).z)) {
        for (const s of run) push(s.a, s.z, s, null, !s.tin, !s.tout);
      } else tuplet(run);
      i = j + 1;
    }
  };
  all(seg, false);
  return out;
}

/* ---------- clefs: where the staff needs few extra lines ---------- */
const CLEF = { G: [30, 38], F: [18, 26], G8: [37, 45], F8: [11, 19] };
function clefs(bars, st) {
  const K = st === 1 ? ['G', 'F', 'G8'] : ['F', 'G', 'F8'],
    cost = (l, k) => {
      const [a, z] = CLEF[k];
      let s = 0;
      for (const n of l) {
        const d = dia(n),
          x = Math.max(0, (a - d) / 2, (d - z) / 2);
        s += Math.max(0, x - (k.length > 1 ? 0 : 1)) ** 1.4;
      }
      return (
        (s / Math.max(3, l.length)) * Math.min(3, l.length) + (k.length > 1 ? 0.9 : k === K[0] ? 0 : 0.35)
      );
    };
  let c = K.map((_, i) => (i ? 3 : 0));
  const back = [];
  for (const l of bars) {
    const m = Math.min(...c),
      i0 = c.indexOf(m),
      p = [];
    c = K.map((k, i) => {
      const stay = c[i] <= m + 3.2;
      p.push(stay ? i : i0);
      return (stay ? c[i] : m + 3.2) + (l.length ? cost(l, k) : 0);
    });
    back.push(p);
  }
  let i = c.indexOf(Math.min(...c));
  const r = Array(bars.length);
  for (let j = bars.length - 1; j >= 0; j--) {
    r[j] = K[i];
    i = back[j][i];
  }
  return r;
}

/** a key of the piano as it is written in a key signature */
const called = (m, key) => {
  for (let q = key - 3; q < key + 9; q++) {
    const i = q + 1,
      l = LET[((i % 7) + 7) % 7],
      a = Math.floor(i / 7);
    if ((((PC[l] + a - m) % 12) + 12) % 12 === 0) return { l, a, o: Math.floor((m - a) / 12) - 1 };
  }
};
/* ---------- the singer: a line above the piano ---------- */
/** what he sings ([on, off, key, strength] in seconds) on the bars of the score: every beat in sixteenths or in thirds, whichever fits better */
function sung(R, voice, tick) {
  const { T, bars } = R,
    end = bars.at(-1).at + bars.at(-1).len,
    V = [...voice]
      .sort((a, b) => a[0] - b[0])
      .map(([a, z, m]) => ({ a: tick(a), z: tick(z), m }))
      .filter((n) => n.a > bars[0].at - T / 32 && n.a < end - T / 16),
    out = [];
  let i = 0;
  for (const b of bars) {
    const u = (b.top % 3 === 0 && b.top > 3 && b.bot >= 8 ? 3 / b.bot : 1 / b.bot) * T,
      comp = b.top % 3 === 0 && b.top > 3 && b.bot >= 8;
    for (let x = b.at; x < b.at + b.len - 1; x += u) {
      const l = [];
      while (i < V.length && V[i].a < Math.min(x + u, b.at + b.len) - u / 8 / 1.01) l.push(V[i++]);
      if (!l.length) continue;
      const G = comp ? [u / 6, u / 3] : [u / 4, u / 2, u / 3],
        bad = G.map(
          (g, k) =>
            (l.reduce((s, n) => s + ((n.a - x) / g - Math.round((n.a - x) / g)) ** 2 * (g / u) ** 2, 0) /
              l.length) *
              400 +
            (comp ? [0.15, 0][k] : [0.12, 0, l.length < 3 ? 1.5 : 0.3][k]) +
            (new Set(l.map((n) => Math.round((n.a - x) / g))).size < l.length ? 2 : 0),
        ),
        g = G[bad.indexOf(Math.min(...bad))];
      for (const n of l) {
        n.q = Math.round(Math.max(b.at, x + Math.round((n.a - x) / g) * g));
        n.g = g;
        out.push(n);
      }
    }
  }
  const up =
      med(
        out.map((n) => n.m),
        65,
      ) < 58
        ? 12
        : 0,
    N = [];
  for (const n of out) {
    const p = N.at(-1);
    if (p && p.q === n.q) {
      if (n.z - n.a > p.z - p.a) N[N.length - 1] = n;
    } else N.push(n);
  }
  return N.map((n, k) => {
    const nx = N[k + 1]?.q ?? end,
      len = Math.max(n.g, Math.round((n.z - n.q) / n.g) * n.g);
    let off = Math.min(nx, n.q + len);
    if (nx - off < T / 7) off = nx;
    const b = bars.findLast((b) => b.at <= n.q) || bars[0];
    return {
      st: 1,
      v: 0,
      on: n.q,
      off: Math.round(Math.min(off, end)),
      ...called(n.m + up, b.key),
      m: n.m + up,
      tr: false,
      ac: false,
      sc: false,
      gr: [],
    };
  }).filter((n) => n.off > n.on);
}

/* ---------- notes the ear heard clearly and the model left out ---------- */
function fill(R, heard, secs, tick) {
  const { T, notes: N } = R,
    all = N.flatMap((n) => [n, ...n.gr.map((g) => ({ m: g.m, on: n.on }))]).map((n) => ({
      m: n.m,
      t: secs(n.on),
      free: true,
    })),
    miss = [];
  for (const h of [...heard].sort((a, b) => b[3] - a[3])) {
    const w = all
      .filter((x) => x.free && x.m === h[2] && Math.abs(x.t - h[0]) < 0.16)
      .sort((a, b) => Math.abs(a.t - h[0]) - Math.abs(b.t - h[0]))[0];
    if (w) w.free = false;
    else if (h[3] >= 36) miss.push(h);
  }
  const on = [...new Set(N.map((n) => n.on))].sort((a, b) => a - b),
    at = on.map(secs),
    name = called;
  let k = 0;
  const side = (m, t) => {
    const d = [1, 2].map((st) => {
      const l = N.filter((n) => n.st === st && n.on <= t + T && n.off >= t - T);
      if (!l.length) return 99;
      const now = l.filter((n) => n.on <= t && n.off > t),
        z = now.length ? now : l;
      const lo = Math.min(...z.map((n) => n.m)),
        hi = Math.max(...z.map((n) => n.m));
      return m > hi ? m - hi : m < lo ? lo - m : 0;
    });
    return d[0] === d[1] ? (m >= 60 ? 1 : 2) : d[0] < d[1] ? 1 : 2;
  };
  const put = (h, x, off, st) => {
    const b = R.bars.findLast((b) => b.at <= x) || R.bars[0];
    if (
      off <= x ||
      N.some((n) => n.m === h[2] && n.on <= x && n.off > x && n.st === st && (n.on === x || n.off <= x))
    )
      return;
    for (const n of N) if (n.st === st && n.m === h[2] && n.on < x && n.off > x) n.off = x;
    N.push({
      st,
      on: x,
      off,
      ...name(h[2], b.key),
      m: h[2],
      tr: false,
      ac: false,
      sc: false,
      gr: [],
      add: true,
    });
    k++;
  };
  for (const h of miss.sort((a, b) => a[0] - b[0])) {
    const len = h[1] - h[0];
    if (len < 0.04) continue;
    let i = 0;
    at.forEach((t, j) => {
      if (Math.abs(t - h[0]) < Math.abs(at[i] - h[0])) i = j;
    });
    const x = on[i];
    if (Math.abs(at[i] - h[0]) < 0.055) {
      // it belongs to a chord
      const l = N.filter((n) => n.on === x),
        near = [...l].sort((a, b) => Math.abs(a.m - h[2]) - Math.abs(b.m - h[2]))[0],
        c = l.filter((n) => n.st === near.st).map((n) => n.m),
        fits = Math.max(h[2], ...c) - Math.min(h[2], ...c) <= 14;
      if (l.some((n) => n.m === h[2]) || (len < 0.09 && h[3] < 55)) continue;
      const st = fits ? near.st : 3 - near.st,
        y = l.find((n) => n.st === st);
      put(
        h,
        x,
        fits
          ? near.off
          : y
            ? y.off
            : Math.min(
                on.find((t) => t > x && N.some((n) => n.st === st && n.on === t)) ?? x + T / 4,
                x + T / 2,
              ),
        st,
      );
      continue;
    }
    const j = at.findIndex((t) => t > h[0]);
    if (j >= 0 && at[j] - h[0] < (len < 0.2 ? 0.3 : 0.23) && len < 0.24) {
      const n = N.filter((n) => n.on === on[j] && Math.abs(n.m - h[2]) <= 7).sort(
        (a, b) => Math.abs(a.m - h[2]) - Math.abs(b.m - h[2]),
      )[0];
      if (n && n.gr.some((g) => g.m === h[2]) && !n.gr.some((g) => g.t && g.m !== h[2])) continue;
      if (n && n.m !== h[2] && n.gr.length < 4) {
        n.gr.push({
          ...name(h[2], (R.bars.findLast((b) => b.at <= n.on) || R.bars[0]).key),
          m: h[2],
          on: n.on,
          t: h[0],
        });
        k++;
        continue;
      }
    }
    const t = tick(h[0]),
      g = T / 16,
      q = Math.round(t / g) * g;
    if (Math.abs(secs(q) - h[0]) > 0.06 || len < 0.2 || h[3] < 45) continue;
    const st = side(h[2], q),
      nx = on.find((t) => t > q && N.some((n) => n.st === st && n.on === t)) ?? q + T / 4;
    put(h, q, Math.min(nx, q + T / 2), st);
  }
  for (const n of N) if (n.gr.some((g) => g.t)) n.gr.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  return k;
}

/* ---------- all together ---------- */
/** what the model wrote ([[second, text]] or one text) and the notes the ear heard -> the score: bars, notes with their voices, and the way between places in the score and seconds */
export function compose(text, heard, voice) {
  const J = typeof text === 'string' ? scan(text) : join(text, heard);
  if (!J) return null;
  const R = calm(mend(J));
  if (!R.notes.length || !R.bars.length) return null;
  const { T, bars, sec } = R;
  // silence before the first and after the last note does not need bars of its own
  const lo = Math.min(...R.notes.map((n) => n.on)),
    hi = Math.max(...R.notes.map((n) => n.on));
  let i0 = bars.findIndex((b) => b.at + b.len > lo),
    i1 = bars.findLastIndex((b) => b.at <= hi);
  if (i0 < 0) i0 = 0;
  bars.splice(i1 + 1);
  bars.splice(0, i0);
  const q0 = bars[0].q,
    z = bars.at(-1).at + bars.at(-1).len;
  if (i0) {
    let n = 1;
    for (const b of bars) {
      b.q -= q0;
      b.n = n++;
      b.pick = false;
    }
  }
  const slope = (() => {
    const g = sec.slice(1).map((x, i) => (x[1] - sec[i][1]) / (x[0] - sec[i][0]));
    return med(g, 2 / T);
  })();
  const secs = (t) => {
    let a = 0,
      b = sec.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (sec[m][0] <= t) a = m + 1;
      else b = m;
    }
    if (!sec.length) return t * slope;
    if (!a) return Math.max(0, sec[0][1] - (sec[0][0] - t) * slope);
    const [t0, s0] = sec[a - 1];
    return a === sec.length ? s0 + (t - t0) * slope : s0 + ((t - t0) * (sec[a][1] - s0)) / (sec[a][0] - t0);
  };
  const tick = (x) => {
    if (!sec.length) return x / slope;
    let a = 0;
    while (a < sec.length && sec[a][1] <= x) a++;
    if (!a) return sec[0][0] - (sec[0][1] - x) / slope;
    const [t0, s0] = sec[a - 1];
    return a === sec.length ? t0 + (x - s0) / slope : t0 + ((x - s0) * (sec[a][0] - t0)) / (sec[a][1] - s0);
  };
  const N = R.notes.filter((n) => n.on >= bars[0].at && n.on < z);
  for (const n of N) n.off = Math.min(n.off, z);
  if (heard?.length)
    for (const n of N) {
      // a note that is written over more than a bar, but was let go long before
      const b = bars.findLast((b) => b.at <= n.on);
      if (n.off - n.on <= 1.15 * b.nom) continue;
      const t = secs(n.on),
        h = heard.filter((x) => x[2] === n.m && Math.abs(x[0] - t) < 0.16)[0];
      if (h && secs(n.off) - t < 3 * (h[1] - h[0]) + 0.5) continue;
      const z = h ? tick(h[1]) : n.on + T / 4;
      n.off = Math.min(
        n.off,
        N.reduce(
          (m, x) => (x.st === n.st && x.on > n.on && x.on >= z - T / 32 && x.on < m ? x.on : m),
          n.on + b.nom,
        ),
      );
    }
  R.notes = N;
  const added = heard?.length ? fill(R, heard, secs, tick) : 0;
  N.sort((a, b) => a.on - b.on || b.m - a.m);
  {
    const on = new Map();
    for (const n of N) {
      const k = n.st + ':' + n.on;
      on.has(k) ? on.get(k).push(n) : on.set(k, [n]);
    }
    for (const n of [...N]) {
      if (n.off - n.on > T / 24 || secs(n.off) - secs(n.on) > 0.12) continue;
      const me = on.get(n.st + ':' + n.on),
        to = on.get(n.st + ':' + n.off),
        before = on.get(n.st + ':' + (n.on - (n.off - n.on)));
      if (
        !to ||
        !me ||
        me.length > 2 ||
        before?.some((x) => x.off === n.on) ||
        to.some((x) => x.off - x.on <= n.off - n.on)
      )
        continue;
      const h = to.reduce((a, b) => (Math.abs(b.m - n.m) < Math.abs(a.m - n.m) ? b : a));
      if (Math.abs(h.m - n.m) > 12 || h.gr.length > 3) continue;
      h.gr.push(...n.gr, n);
      n.gr = [];
      n.gone = true;
      for (const p of N) if (p.st === n.st && p.off === n.on) p.off = n.off;
    }
  }
  for (let i = N.length - 1; i >= 0; i--) if (N[i].gone) N.splice(i, 1);
  for (const st of [1, 2])
    voices(
      N.filter((n) => n.st === st),
      T,
    );
  const times = [...bars.map((b) => secs(b.at)), secs(z)],
    beatOf = (b) => (b.top % 3 === 0 && b.top > 3 && b.bot >= 8 ? 3 / b.bot : 1 / b.bot),
    beats = [];
  for (const b of bars) {
    const u = beatOf(b) * T;
    for (let x = 0; x < b.len - 1; x += u) {
      const t = secs(b.at + x);
      beats.push({ t, first: x === 0 && !b.pick, len: secs(Math.min(b.at + x + u, z)) - t });
    }
  }
  const song = voice?.length ? sung({ T, bars }, voice, tick) : [];
  return {
    T,
    bars,
    notes: N,
    song,
    miss: J.miss,
    added,
    times,
    beats,
    secs,
    key: med(bars.map((b) => b.key)),
    at: (q) => {
      let i = bars.length - 1;
      while (i > 0 && bars[i].q > q + 1e-6) i--;
      const b = bars[i];
      return secs(b.at + Math.min(b.len, Math.max(0, ((q - b.q) * T) / 4)));
    },
    tempo: beatOf(bars.at(-1)) === 3 / 8 ? 3 / 8 : beatOf(bars.at(-1)),
  };
}
/** the score -> MusicXML for Verovio; shift moves it to another key, names writes the names under the notes */
export function fullXml(F, { shift = 0, names = false, voice = true } = {}) {
  const P = [part(F, [1, 2], shift, names)];
  if (voice && F.song?.length) P.unshift(part({ ...F, notes: F.song, alone: true }, [1], shift, false));
  const id = (i) => 'P' + (i + 1);
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>${P.map((_, i) => `<score-part id="${id(i)}"><part-name/></score-part>`).join('')}</part-list>${P.map((x, i) => `<part id="${id(i)}">${x}</part>`).join('')}</score-partwise>`;
}
function part(F, ST, shift, names) {
  const { T, bars, notes } = F,
    dk = (() => {
      if (!shift) return 0;
      const n = bars.map((b) => b.key);
      let x = (shift * 7) % 12;
      while (med(n) + x > 6) x -= 12;
      while (med(n) + x < -6) x += 12;
      return x;
    })();
  const spell = (n) => {
      if (!shift) return n;
      const i = LET.indexOf(n.l) + 7 * n.a + dk,
        l = LET[((i % 7) + 7) % 7],
        a = Math.floor(i / 7),
        m = n.m + shift;
      return { ...n, l, a, m, o: Math.round((m - a - PC[l]) / 12) - 1 };
    },
    N = notes.map((n) => ({ ...n, ...pick(spell(n)), gr: n.gr.map((g) => ({ ...g, ...pick(spell(g)) })) }));
  const inBar = (b, st) => N.filter((n) => n.st === st && n.on < b.at + b.len && n.off > b.at),
    all = bars.map((b) => ST.map((st) => inBar(b, st))),
    C = ST.map((st) =>
      F.alone
        ? all.map(() => 'G')
        : clefs(
            all.map((x) => x[st - 1]),
            st,
          ),
    ),
    before = [new Set(), new Set()];
  let sig = '',
    key = null;
  const cl = [null, null],
    oct = [false, false];
  const xml = bars
    .map((b, bi) => {
      const fifths = b.key + dk,
        base = {};
      for (const l of LET) base[l] = 0;
      for (let i = 0; i < Math.abs(fifths); i++) base[fifths > 0 ? LET[i] : LET[6 - i]] = Math.sign(fifths);
      const comp = b.top % 3 === 0 && b.top > 3 && b.bot >= 8,
        beat = comp ? 3 / b.bot : 1 / b.bot,
        nom = b.top / b.bot,
        off = b.pick ? b.nom - b.show : 0,
        m = { beat, simple: !comp, len: nom, half: Math.round(nom / beat) === 4 ? nom / 2 : 0 };
      const body = ST.map((st) => {
        const l = all[bi][st - 1],
          V = [...Map.groupBy(l, (n) => n.v)]
            .map(([, x]) => x)
            .sort(
              (x, y) => y.reduce((s, n) => s + n.m, 0) / y.length - x.reduce((s, n) => s + n.m, 0) / x.length,
            );
        let P = [];
        V.forEach((x, vi) => {
          const seg = [];
          let t = 0;
          const rest = (a, z) => {
            const cover = V.some((y, j) => j !== vi && y.some((n) => n.on - b.at <= a && n.off - b.at >= z));
            seg.push({ a: a + off, z: z + off, n: [], hide: vi > 0 || cover });
          };
          const g = [...Map.groupBy(x, (n) => n.on)].sort((p, q) => p[0] - q[0]);
          for (const [on, c] of g) {
            const a = Math.max(0, on - b.at),
              z = Math.min(b.len, Math.min(...c.map((n) => n.off)) - b.at);
            if (a > t) rest(t, a);
            if (z <= a) continue;
            seg.push({
              a: a + off,
              z: z + off,
              n: c.sort((p, q) => p.m - q.m),
              tin: on < b.at,
              tout: Math.min(...c.map((n) => n.off)) > b.at + b.len,
            });
            t = z;
          }
          if (t < b.show) rest(t, b.show);
          const w = write(seg, T, m);
          for (const p of w) {
            p.v = vi;
            p.at -= off;
          }
          P.push(w);
        });
        if (!V.length) P = [null];
        // beams
        const unit = (w) => {
          if (comp || !(b.bot === 4 || b.bot === 2)) return comp ? beat * T : nom * T;
          const e = (x) => x.s.n.length && x.type === 'eighth' && !x.tup && !x.dots,
            wide = b.bot === 2 || b.top % 4 === 0 || b.top === 2 ? T / 2 : T / 4;
          return (x) => {
            const h = Math.floor((x.at + off) / wide);
            return wide > T / 4 &&
              w.filter((y) => Math.floor((y.at + off) / wide) === h).every((y) => e(y) || !y.flags)
              ? 'h' + h
              : Math.floor((x.at + off) / (T / 4));
          };
        };
        for (const w of P) {
          if (!w) continue;
          const u = unit(w),
            id = typeof u === 'function' ? u : (x) => Math.floor((x.at + off) / u + 1e-9),
            fl = (x) => (x.s.n.length ? x.flags : 0);
          for (let j = 0; j < w.length;) {
            if (!fl(w[j])) {
              j++;
              continue;
            }
            let k = j;
            while (k + 1 < w.length && fl(w[k + 1]) && id(w[k + 1]) === id(w[j])) k++;
            if (k > j)
              for (let q = j; q <= k; q++) {
                w[q].bm = [];
                for (let v = 1; v <= fl(w[q]); v++) {
                  const a = q > j && fl(w[q - 1]) >= v,
                    z = q < k && fl(w[q + 1]) >= v;
                  w[q].bm.push(
                    a && z ? 'continue' : a ? 'end' : z ? 'begin' : q > j ? 'backward hook' : 'forward hook',
                  );
                }
              }
            j = k + 1;
          }
        }
        // accidentals: for the whole staff in the order of time
        const now = {},
          alt = new Set(),
          was = before[st - 1],
          sign = (n, tied) => {
            const k = n.l + n.o,
              c = k in now ? now[k] : base[n.l];
            let show = null;
            if (!tied && (n.a !== c || (was.has(k) && !(k in now) && n.a === base[n.l]))) show = n.a;
            if (!tied || n.a !== c) now[k] = n.a;
            if (n.a !== base[n.l]) alt.add(k);
            return show;
          };
        const named = new Set(),
          text = new Map();
        for (const p of P.filter(Boolean)
          .flat()
          .filter((p) => p.s.n.length)
          .sort((x, y) => x.at - y.at || x.v - y.v)) {
          if (!p.tin) p.gr = p.s.n.flatMap((n) => n.gr).map((g) => ({ ...g, show: sign(g, false) }));
          p.w = p.s.n.map((n) => ({ ...n, show: sign(n, p.tin) }));
          if (names && !p.tin && !named.has(p.at)) {
            named.add(p.at);
            text.set(
              p,
              l.filter((n) => n.on === b.at + p.at).sort((x, y) => y.m - x.m),
            );
          }
        }
        before[st - 1] = alt;
        const head = (n) =>
            `<pitch><step>${n.l}</step>${n.a ? `<alter>${n.a}</alter>` : ''}<octave>${n.o}</octave></pitch>`,
          acc = (x) =>
            x === null
              ? ''
              : `<accidental>${{ 2: 'double-sharp', 1: 'sharp', 0: 'natural', '-1': 'flat', '-2': 'flat-flat' }[x]}</accidental>`,
          D = 960,
          dur = (p) => Math.round(((p.at + p.d) * 4 * D) / T) - Math.round((p.at * 4 * D) / T),
          tail = Math.round((b.show * 4 * D) / T);
        const line = P.map((w, vi) => {
          const no = (st - 1) * 4 + vi + 1;
          if (!w)
            return `<note><rest measure="yes"/><duration>${tail}</duration><voice>${no}</voice>${b.pick || b.show !== b.nom ? `<type>quarter</type>` : ''}<staff>${st}</staff></note>`;
          if (vi === 0 && w.every((p) => !p.s.n.length) && !b.pick)
            return `<note><rest measure="yes"/><duration>${tail}</duration><voice>${no}</voice><staff>${st}</staff></note>`;
          return w
            .map((p) => {
              const tm = p.tup
                  ? `<time-modification><actual-notes>${p.tup.m}</actual-notes><normal-notes>${p.tup.n}</normal-notes></time-modification>`
                  : '',
                tn = p.tup
                  ? (p.tup.first ? '<tuplet type="start" bracket="yes" number="1"/>' : '') +
                    (p.tup.last ? '<tuplet type="stop" number="1"/>' : '')
                  : '',
                dots = '<dot/>'.repeat(p.dots);
              if (!p.s.n.length)
                return `<note${p.s.hide ? ' print-object="no"' : ''}><rest/><duration>${dur(p)}</duration><voice>${no}</voice><type>${p.type}</type>${dots}${tm}<staff>${st}</staff>${tn ? `<notations>${tn}</notations>` : ''}</note>`;
              const G = p.gr || [],
                gr = G.map(
                  (g, i) =>
                    `<note><grace${G.length === 1 ? ' slash="yes"' : ''}/>${head(g)}<voice>${no}</voice><type>${G.length > 1 ? '16th' : 'eighth'}</type>${acc(g.show)}<staff>${st}</staff>${G.length > 1 ? [1, 2].map((v) => `<beam number="${v}">${i === 0 ? 'begin' : i === G.length - 1 ? 'end' : 'continue'}</beam>`).join('') : ''}</note>`,
                ).join('');
              const t = text.get(p);
              return (
                gr +
                p.w
                  .map((n, q) => {
                    const art =
                        !p.tin && !q
                          ? [
                              p.s.n.some((x) => x.sc) ? '<staccato/>' : '',
                              p.s.n.some((x) => x.ac) ? '<accent/>' : '',
                            ].join('')
                          : '',
                      tr = !p.tin && n.tr ? '<ornaments><trill-mark/></ornaments>' : '',
                      not =
                        (p.tin ? '<tied type="stop"/>' : '') +
                        (p.tout ? '<tied type="start"/>' : '') +
                        (q ? '' : tn) +
                        (art ? `<articulations>${art}</articulations>` : '') +
                        tr;
                    return `<note>${q ? '<chord/>' : ''}${head(n)}<duration>${dur(p)}</duration>${p.tin ? '<tie type="stop"/>' : ''}${p.tout ? '<tie type="start"/>' : ''}<voice>${no}</voice><type>${p.type}</type>${dots}${acc(n.show)}${tm}<staff>${st}</staff>${q ? '' : (p.bm || []).map((x, v) => `<beam number="${v + 1}">${x}</beam>`).join('')}${not ? `<notations>${not}</notations>` : ''}${t && !q ? t.map((x, v) => `<lyric number="${v + 1}"><syllabic>single</syllabic><text>${mark(x)}</text></lyric>`).join('') : ''}</note>`;
                  })
                  .join('')
              );
            })
            .join('');
        }).join(`<backup><duration>${tail}</duration></backup>`);
        const k = C[st - 1][bi],
          up = k === 'G8' || k === 'F8',
          more = C[st - 1][bi + 1] === k,
          dir = (t) =>
            `<direction placement="${st === 1 ? 'above' : 'below'}"><direction-type><octave-shift type="${t}" size="8" number="${st}"/></direction-type><staff>${st}</staff></direction>`;
        let a = '',
          z = '';
        if (up && !oct[st - 1]) {
          a = dir(st === 1 ? 'down' : 'up');
          oct[st - 1] = true;
        }
        if (up && !more) {
          z = dir('stop');
          oct[st - 1] = false;
        }
        return a + line + z;
      });
      const s = b.top + '/' + b.bot,
        at = [];
      if (!bi) at.push('<divisions>960</divisions>');
      if (fifths !== key) {
        key = fifths;
        at.push(`<key><fifths>${fifths}</fifths></key>`);
      }
      if (s !== sig) {
        sig = s;
        at.push(`<time><beats>${b.top}</beats><beat-type>${b.bot}</beat-type></time>`);
      }
      if (!bi && ST.length > 1) at.push('<staves>2</staves>');
      ST.forEach((_, i) => {
        const k = C[i][bi][0];
        if (k !== cl[i]) {
          cl[i] = k;
          at.push(`<clef number="${i + 1}"><sign>${k}</sign><line>${k === 'G' ? 2 : 4}</line></clef>`);
        }
      });
      return `<measure number="${b.n}"${b.pick ? ' implicit="yes"' : ''}>${at.length ? `<attributes>${at.join('')}</attributes>` : ''}${body.join(`<backup><duration>${Math.round((b.show * 3840) / T)}</duration></backup>`)}${bi === bars.length - 1 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : ''}</measure>`;
    })
    .join('');
  return xml;
}
const pick = ({ l, a, o, m }) => ({ l, a, o, m });

/* ---------- for the player ---------- */
/** the notes that were heard, with the hand the score gives them */
export function hands(F, full) {
  const by = new Map();
  for (const n of F.notes)
    for (const x of [n, ...n.gr]) {
      const k = x.m;
      by.has(k) || by.set(k, []);
      by.get(k).push([F.secs(n.on), n.st - 1]);
    }
  const at = F.notes.map((n) => [F.secs(n.on), n.m, n.st - 1]).sort((a, b) => a[0] - b[0]);
  let i = 0;
  return full.map((n) => {
    const w = by
      .get(n.p)
      ?.filter((x) => Math.abs(x[0] - n.t) < 0.2)
      .sort((a, b) => Math.abs(a[0] - n.t) - Math.abs(b[0] - n.t))[0];
    if (w) return { ...n, h: w[1] };
    while (i < at.length && at[i][0] < n.t - 0.6) i++;
    let b = null;
    for (let j = i; j < at.length && at[j][0] < n.t + 0.6; j++) {
      const d = Math.abs(at[j][1] - n.p) + 4 * Math.abs(at[j][0] - n.t);
      if (!b || d < b[0]) b = [d, at[j][2]];
    }
    return b ? { ...n, h: b[1] } : { ...n };
  });
}
/** bars, beats and seconds, the same for a full score (F) and for an arrangement (A, with its clock c) */
export function frame(A, F, c, clicks) {
  if (!F)
    return {
      n: A.bars,
      t0: c.at(A.start),
      at: (i) => c.at(i * A.bpb),
      barAt: (t) => Math.floor(c.pos(t + 0.02) / A.bpb),
      off: A.start < 0 ? 1 : 0,
      beats: clicks(A),
      count: A.bpb,
      name: (i) => String(i + 1),
    };
  const T = F.times,
    per = {};
  let k = 0;
  for (const b of F.beats) {
    if (b.first) {
      per[k] = (per[k] || 0) + 1;
      k = 0;
    }
    k++;
  }
  const count = Math.min(6, +Object.keys(per).sort((a, b) => per[b] - per[a])[0] || 4);
  return {
    n: F.bars.length,
    t0: T[0],
    at: (i) => T[Math.max(0, Math.min(T.length - 1, i))],
    barAt: (t) => {
      let a = 0,
        b = T.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (T[m] <= t + 0.02) a = m + 1;
        else b = m;
      }
      return a - 1;
    },
    off: 0,
    beats: F.beats,
    count,
    name: (i) => String(Math.max(1, F.bars[Math.max(0, Math.min(F.bars.length - 1, i))].n)),
  };
}
