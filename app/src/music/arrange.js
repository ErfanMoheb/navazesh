// The arranger: what was heard in a recording (notes, pedal, beats) -> an easy and a medium version for two hands.
// Pure functions, no screen and no platform: test/arrange.test.mjs runs them.
const med = (a, d = 0) => {
  if (!a.length) return d;
  const s = [...a].sort((x, y) => x - y),
    n = s.length >> 1;
  return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2;
};
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0),
  clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  mod = (a, n) => ((a % n) + n) % n;
/** first index whose value is >= t in a sorted list */
export const from = (a, t, f = (x) => x) => {
  let lo = 0,
    hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (f(a[m]) < t) lo = m + 1;
    else hi = m;
  }
  return lo;
};

/* ---------- the pulse ---------- */
/** the beats as they were found, on one level (no sudden doubling), without holes; period = the length of a beat the piece should be written in */
export function pulse(beat, down, notes, dur, want = 0) {
  if (beat.length < 4) {
    const p = 0.6,
      t0 = notes[0]?.[0] ?? 0;
    return {
      B: Array.from({ length: Math.max(8, Math.ceil((dur - t0) / p) + 1) }, (_, i) => t0 + i * p),
      D: [],
      period: p,
      weak: true,
    };
  }
  const gap = beat.slice(1).map((x, i) => x - beat[i]),
    m0 = med(gap),
    bar = med(
      down
        .slice(1)
        .map((x, i) => x - down[i])
        .filter((x) => x > 0.9 * m0),
      0,
    ),
    on = notes.map((n) => n[0]);
  // half, same or double: a beat of 0.45 to 1.9 s, two to four of them in a bar, and the notes fall on its halves or thirds
  let best = null;
  for (const f of [0.5, 1, 2]) {
    const p = m0 * f,
      n = bar / p,
      r = Math.round(n);
    if (p < 0.28 || p > 2.6) continue;
    let s = p < 0.42 ? (r === 3 && p >= 0.29 ? -0.5 : -2) : p > 2 ? -1 : -Math.abs(Math.log2(p / 0.75)) * 0.3;
    if (bar) s += (r >= 2 && r <= 4 ? 0.6 : r === 1 || r === 6 || r === 8 ? 0.15 : 0) - Math.abs(n - r) * 0.5;
    if (f === 1) s += 0.4;
    const B = lay(p),
      T = timer(B),
      h = notes.map((x) => ({ b: T.pos(x[0]) })),
      g = grids(h);
    s += 2.2 * (1 - Math.min(g.two, g.three));
    if (!best || s > best.s) best = { s, p, B };
  }
  if (!best || want) {
    const p = (best?.p ?? m0) * (want || 1);
    best = { p, B: lay(p) };
  }
  const B = best.B,
    g = B.slice(1).map((x, i) => x - B[i]);
  return { B, D: down, period: med(g, best.p) };
  // between two firm points (downbeats, else beats) stand as many beats as fit the local tempo; between two downbeats always whole bars
  function lay(P) {
    const by = down.length >= 6,
      r = by ? Math.round(bar / P) : 0,
      whole = r >= 2 && r <= 4 && Math.abs(bar / P - r) < 0.4 ? r : 1,
      core = by ? (whole > 1 ? chain(down, bar) : [...down]) : [...beat],
      firm = [...core],
      a0 = core[0],
      z0 = core.at(-1);
    if (beat[0] < firm[0] - 0.4 * P) firm.unshift(beat[0]);
    if (beat.at(-1) > firm.at(-1) + 0.4 * P) firm.push(beat.at(-1));
    const B = [firm[0]];
    let loc = P;
    for (let i = 1; i < firm.length; i++) {
      const a = B.at(-1),
        z = firm[i],
        L = z - a,
        u = a >= a0 - 1e-6 && z <= z0 + 1e-6 ? whole : 1;
      if (L < 0.55 * loc * u) {
        if (u === 1 && L > 0.3 * loc && B.length > 1) B[B.length - 1] = z;
        if (u === 1) continue;
        if (L < 0.4 * loc * u) continue;
      }
      const n = u * Math.max(1, Math.round(L / loc / u));
      for (let k = 1; k <= n; k++) {
        const g = a + (L * k) / n;
        if (k === n) {
          B.push(z);
          break;
        }
        const j = from(beat, g),
          c = [beat[j - 1], beat[j]]
            .filter((x) => x != null && Math.abs(x - g) < (0.3 * L) / n)
            .sort((x, y) => Math.abs(x - g) - Math.abs(y - g))[0];
        B.push(c ?? g);
      }
      loc = clamp(0.7 * loc + (0.3 * L) / n, 0.6 * P, 1.6 * P);
    }
    const g = B.slice(1).map((x, i) => x - B[i]),
      a = med(g.slice(0, 6), P),
      z = med(g.slice(-6), P); // the edges, up to the first and the last note
    while (on.length && B[0] > on[0] + 0.12) B.unshift(B[0] - a);
    const end = Math.max(...notes.map((n) => Math.min(n[1], n[0] + 3)), 0);
    while (B.at(-1) < end) B.push(B.at(-1) + z);
    return B;
  }
}
/** the downbeats that follow each other in whole bars; stray ones are left out */
function chain(D, bar) {
  const best = D.map(() => 1),
    prev = D.map(() => -1);
  for (let i = 1; i < D.length; i++)
    for (let j = i - 1; j >= 0 && D[i] - D[j] < 9 * bar; j--) {
      const L = (D[i] - D[j]) / bar,
        k = Math.round(L);
      if (k < 1) continue;
      const dev = Math.abs(Math.log2(L / k));
      if (dev > 0.6) continue;
      const s = best[j] + 1 - 1.6 * dev - 0.12 * (k - 1);
      if (s > best[i]) {
        best[i] = s;
        prev[i] = j;
      }
    }
  let i = best.indexOf(Math.max(...best));
  const r = [];
  while (i >= 0) {
    r.unshift(D[i]);
    i = prev[i];
  }
  return r.length >= 4 ? r : [...D];
}
export const timer = (B) => {
  const n = B.length - 1;
  return {
    at: (b) =>
      b <= 0
        ? B[0] + b * (B[1] - B[0])
        : b >= n
          ? B[n] + (b - n) * (B[n] - B[n - 1])
          : B[Math.floor(b)] + (b % 1) * (B[Math.floor(b) + 1] - B[Math.floor(b)]),
    pos: (t) => {
      if (t <= B[0]) return (t - B[0]) / (B[1] - B[0]);
      if (t >= B[n]) return n + (t - B[n]) / (B[n] - B[n - 1]);
      const i = from(B, t) - (B[from(B, t)] === t ? 0 : 1);
      return i + (t - B[i]) / (B[i + 1] - B[i]);
    },
  };
};

/** how badly the notes fit a beat cut in two (or four) and in three: 1 = no relation at all */
const grids = (N) => {
  const f = N.map((n) => mod(n.b, 1)),
    e = (g) => mean(f.map((x) => Math.abs(x * g - Math.round(x * g)))) * 4;
  return { two: Math.min(e(2) * 1.04, e(4)), three: Math.min(e(3), e(6) * 1.15) };
};
export const division = (N) => {
  const g = grids(N);
  return g.three < g.two * 0.86 ? 3 : 2;
};
/** beats in a bar and the beat on which the first bar starts, from the downbeats that were found and from where the bass moves */
export function bars(down, T, N, n, div) {
  const at = down.map((d) => Math.round(T.pos(d))).filter((x) => x >= 0 && x <= n),
    set = new Set(at),
    low = Array(n + 1).fill(0);
  for (const x of N)
    if (x.p < 55) {
      const k = Math.round(x.b);
      if (Math.abs(x.b - k) < 0.16 && k >= 0 && k <= n)
        low[k] = Math.max(low[k], ((60 - x.p) / 30) * (x.v / 64));
    }
  const mL = mean(low) || 1;
  let best = null;
  for (const m of [3, 4, 2])
    for (let f = 0; f < m; f++) {
      let hit = 0,
        miss = 0,
        all = 0,
        bass = 0;
      for (let k = f; k <= n; k += m) {
        all++;
        set.has(k) ? hit++ : miss++;
        bass += low[k];
      }
      const other = at.length - hit,
        s = at.length ? (hit - 0.55 * miss - 0.75 * other * (m === 4 ? 0.45 : 1)) / Math.max(all, 1) : 0,
        q = s + 0.12 * (bass / Math.max(all, 1) / mL) + (m === 4 ? 0.22 : 0) - (m === 2 ? 0.05 : 0);
      if (!best || q > best.q) best = { q, m, f };
    }
  return { bpb: best.m === 4 && div === 3 ? 4 : best.m, first: best.f };
}
const KK = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
];
/** {f: sharps (+) or flats (-), minor, tonic} */
export function key(N) {
  const h = Array(12).fill(0);
  for (const n of N) h[n.p % 12] += Math.min(1.5, n.e - n.t + 0.2) * n.v;
  const z = N.slice(-12)
      .filter((n) => n.p < 55)
      .at(-1),
    y0 = N.slice(0, 40)
      .filter((n) => n.p < 58)
      .sort((a, b) => a.t - b.t || a.p - b.p)[0],
    corr = (a, b) => {
      const x = mean(a),
        y = mean(b);
      let s = 0,
        p = 0,
        q = 0;
      a.forEach((v, i) => {
        s += (v - x) * (b[i] - y);
        p += (v - x) ** 2;
        q += (b[i] - y) ** 2;
      });
      return s / Math.sqrt(p * q || 1);
    };
  let best = null;
  for (let t = 0; t < 12; t++)
    for (const m of [0, 1]) {
      const s =
        corr(
          h,
          KK[m].map((_, i) => KK[m][mod(i - t, 12)]),
        ) +
        (z && z.p % 12 === t ? 0.06 : 0) +
        (y0 && y0.p % 12 === t ? 0.05 : 0);
      if (!best || s > best.s) best = { s, t, m };
    }
  const maj = mod(best.t + (best.m ? 3 : 0), 12);
  let f = mod(maj * 7, 12);
  if (f > 6) f -= 12;
  return { f, minor: !!best.m, tonic: best.t };
}

/* ---------- the tune ---------- */
/** the top voice, without the accompaniment that shows through its gaps */
export function tune(N) {
  const near = (i, a, b, f) => {
    for (let j = i; j >= 0 && N[j].t > N[i].t - a; j--) if (j !== i && f(N[j])) return true;
    for (let j = i + 1; j < N.length && N[j].t < N[i].t + b; j++) if (f(N[j])) return true;
    return false;
  };
  const M = N.filter((n, i) => {
    const d = n.e - n.t,
      lim = n.t + Math.max(0.1, 0.35 * d),
      over = [];
    near(i, 14, 0.061, (m) => {
      if (m.p > n.p && m.t <= n.t + 0.06 && m.e > lim) over.push(m);
      return false;
    });
    return !over.length || (n.v >= 60 && d >= 0.3 && over.every((m) => m.t < n.t - 0.4 && m.p - n.p <= 12));
  });
  return M.filter((n) => {
    const a = from(M, n.t - 4, (x) => x.t),
      b = from(M, n.t + 4, (x) => x.t),
      w = M.slice(a, b),
      v = med(
        w.map((x) => x.v),
        50,
      ),
      c = med(
        w.filter((x) => x.v >= Math.min(50, v)).map((x) => x.p),
        n.p,
      );
    return !(n.p < c - 8 && n.v < 55 && near(N.indexOf(n), 0.12, 0.12, () => true));
  });
}
/** grace notes, turns and trills become the one note they decorate */
export function plain(M) {
  const G = [];
  for (const n of M) G.length && n.t - G.at(-1).at(-1).t < 0.17 ? G.at(-1).push(n) : G.push([n]);
  const out = [];
  for (const g of G) {
    if (g.length === 1) {
      out.push({ ...g[0] });
      continue;
    }
    const tot = {};
    for (const n of g) tot[n.p] = (tot[n.p] || 0) + n.e - n.t;
    const p = +Object.keys(tot).reduce((a, b) => (tot[b] > tot[a] ? b : a)),
      own = g.filter((n) => n.p === p).reduce((a, b) => (b.e - b.t > a.e - a.t ? b : a)),
      L = own.e - own.t,
      rest = Math.max(0, ...g.filter((n) => n !== own).map((n) => n.e - n.t));
    if (g.length === 2 && own !== g.at(-1) && rest > 0.12) {
      out.push(...g.map((x) => ({ ...x })));
      continue;
    }
    if (g.length > 3 && g.length < 7 && Math.max(...g.map((n) => n.p)) - Math.min(...g.map((n) => n.p)) > 7) {
      out.push(...g.map((x) => ({ ...x })));
      continue;
    } // a run, not an ornament
    out.push({
      ...own,
      b: g.length >= 7 ? g[0].b : own === g.at(-1) || L > 2.2 * rest ? own.b : mean(g.map((n) => n.b)),
      v: Math.max(...g.map((n) => n.v)),
      tr: g.length >= 7,
    });
  }
  return out;
}
/** the tune on a grid of `grid` steps to a beat, one note to a step, held until the next one unless it really stops */
export function melody(MEL, grid, last, div, step = 9) {
  const S = new Map();
  for (const n of MEL) {
    let q = Math.round(n.b * grid);
    if (n.pick) q = -Math.max(1, Math.round(grid / div));
    if (q >= last * grid) continue;
    const w = (n.e - n.t + 0.15) * Math.max(4, n.v - 20) * (1 - 0.8 * Math.min(1, Math.abs(n.b * grid - q)));
    if (!S.has(q) || w > S.get(q)[0]) S.set(q, [w, n]);
  }
  let qs = [...S.keys()].sort((a, b) => a - b);
  const R = [];
  // a quick note between two beats goes when it only passes by or is weaker than its neighbours
  if (step < 0.4 && grid > 1)
    qs = qs.filter((q, i) => {
      if (mod(q, grid) === 0 || !i || i === qs.length - 1 || q < 0) return true;
      const a = qs[i - 1],
        b = qs[i + 1];
      if (b - q > 1 || q - a > 1) return true;
      const [w, n] = S.get(q),
        [x, l] = S.get(a),
        [y, r] = S.get(b),
        up = Math.sign(n.p - l.p);
      return !(
        (up === Math.sign(r.p - n.p) && Math.abs(r.p - l.p) <= 5) ||
        n.p === l.p ||
        w < (0.75 * (x + y)) / 2
      );
    });
  qs.forEach((q, i) => {
    const n = S.get(q)[1],
      nx = i + 1 < qs.length ? qs[i + 1] : last * grid;
    if (R.length && R.at(-1).p === n.p && (n.tr || (n.v < 45 && n.e - n.t < 0.15))) {
      R.at(-1).d = (nx - R.at(-1).q) / grid;
      return;
    }
    let len = nx - q;
    const real = Math.max(1, Math.ceil((n.sb - n.b) * grid - 0.25));
    if (len > 2 * grid && real < 0.6 * len)
      len = Math.min(len, Math.ceil(real / grid) * grid - mod(q, grid) || grid);
    R.push({ q, s: q / grid, d: Math.max(1, len) / grid, p: n.p, v: n.v });
  });
  for (let i = 1; i + 1 < R.length; i++) {
    const a = R[i - 1].p,
      b = R[i].p,
      c = R[i + 1].p;
    if (Math.abs(b - a) > 12 && Math.abs(b - c) > 12 && Math.sign(b - a) === Math.sign(b - c))
      R[i].p += b > a ? -12 : 12;
  } // one stray octave
  return R.map(({ q, ...x }) => x);
}

/* ---------- harmony and the left hand ---------- */
export const CH = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  maj7: [0, 4, 7, 11],
  m7b5: [0, 3, 6, 10],
  sus4: [0, 5, 7],
};
export function harmony(N, isTune, k, len) {
  const W = Array(12).fill(0),
    i0 = from(N, k - 4 * len, (n) => n.b);
  let lo = null,
    any = 0;
  for (let i = i0; i < N.length && N[i].b < k + len - 0.08; i++) {
    const n = N[i];
    if (n.b < k - 0.12) {
      if (n.sb > k + 0.5 * len && !isTune.has(n)) W[n.p % 12] += 0.15;
      continue;
    }
    const L = (n.sb - n.b) / len,
      t = isTune.has(n);
    W[n.p % 12] += ((t ? 0.45 * Math.min(1, 1.3 * L) : Math.min(1, 0.4 + L)) * (n.v - 5)) / 45;
    if (!t) {
      any++;
      if (n.b < k + 0.2 * Math.max(1, len) && (lo === null || n.p < lo)) lo = n.p;
    }
  }
  if (lo === null)
    for (let i = i0; i < N.length && N[i].b < k + len - 0.1; i++)
      if (N[i].b >= k - 0.12 && !isTune.has(N[i]) && (lo === null || N[i].p < lo)) lo = N[i].p;
  if (lo !== null) W[lo % 12] += 0.6;
  let best = null;
  const lack = 0.35;
  for (let r = 0; r < 12; r++)
    for (const q in CH) {
      const pcs = CH[q].map((x) => (r + x) % 12);
      let s = -0.28 * pcs.length + (q === '' || q === 'm' || q === '7' ? 0.1 : q === 'sus4' ? -0.25 : 0);
      for (let p = 0; p < 12; p++) s += pcs.includes(p) ? W[p] - (W[p] < 0.15 ? lack : 0) : -0.9 * W[p];
      if (lo !== null && lo % 12 === r) s += 0.35;
      if (!best || s > best.s) best = { s, r, q, pcs };
    }
  return { r: best.r, q: best.q, pcs: best.pcs, lo: lo !== null ? lo % 12 : best.r, W, any };
}
const nearest = (pc, ref, lo, hi) => {
  let b = null;
  for (let p = lo; p <= hi; p++)
    if (p % 12 === pc && (b === null || Math.abs(p - ref) < Math.abs(b - ref))) b = p;
  return b;
};
const CUTS = {
  2: [[2], [1, 1]],
  3: [[3], [2, 1], [1, 2], [1, 1, 1]],
  4: [[4], [2, 2], [3, 1], [2, 1, 1], [1, 1, 2], [1, 1, 1, 1]],
};
/** where the harmony changes inside every bar: as few chords as explain what is heard */
function chords(N, isTune, o, dear) {
  const { bpb, last, period } = o,
    one = [];
  for (let k = 0; k < last; k++) one.push(harmony(N, isTune, k, 1));
  const R = [],
    cost = dear * Math.max(0.55, Math.min(2.2, 1.1 / period));
  for (let k = 0; k < last; k += bpb) {
    let best = null;
    for (const cut of CUTS[bpb] || [[bpb]]) {
      let at = k,
        s = -cost * (cut.length - 1),
        L = [];
      for (const u of cut) {
        const c = u === 1 ? one[at] : harmony(N, isTune, at, u);
        for (let j = at; j < at + u; j++) {
          const W = one[j].W,
            all = W.reduce((x, y) => x + y, 0);
          if (all < 0.3) continue;
          let g = 0;
          for (let p = 0; p < 12; p++) g += c.pcs.includes(p) ? W[p] : -W[p];
          s += g / all + (one[j].any && one[j].lo === c.lo ? 0.25 : 0);
        }
        L.push({ s: at, d: u, c });
        at += u;
      }
      if (!best || s > best.s) best = { s, L };
    }
    R.push(...best.L);
  }
  return R;
}
function left(level, mel, N, isTune, o) {
  const { bpb, div, period } = o,
    out = [],
    acc = N.filter((n) => !isTune.has(n)),
    dense = acc.length / Math.max(1, new Set(acc.map((n) => Math.floor(n.b + 0.1))).size);
  let ref = 51,
    pair = null,
    prev = null;
  for (const { s: k, d: U, c } of chords(N, isTune, o, level === 1 ? 0.35 : 0.3)) {
    if (!c.any) {
      // nothing new below: what still rings is held, otherwise a rest
      const o0 = out.at(-1),
        ring = prev && acc.some((n) => n.b < k && n.b > k - 3 * bpb && n.sb > k + 0.45 * U);
      if (ring && level === 1 && o0?.p.length && o0.d < 2 * bpb) o0.d += U;
      else if (ring || (prev && mod(k, bpb) !== 0))
        out.push({
          s: k,
          d: U,
          p: level === 1 || !pair ? prev : [prev[0], ...pair.filter((p) => p > prev[0])],
          v: 34,
        });
      else {
        prev = null;
        out.push({ s: k, d: U, p: [], v: 0 });
      }
      continue;
    }
    let lo = nearest(c.lo, ref, 43, 57);
    if (prev && Math.abs(lo - prev[0]) > 9) {
      const q = nearest(c.lo, prev[0], 41, 58);
      if (Math.abs(q - prev[0]) < Math.abs(lo - prev[0])) lo = q;
    }
    ref = 0.5 * lo + 25.5;
    const top = Math.min(84, ...mel.filter((m) => m.s < k + U && m.s + m.d > k).map((m) => m.p)) - 1,
      third = CH[c.q].map((x) => (c.r + x) % 12),
      want = {};
    third.forEach((pc, i) => {
      want[pc] = (i === 1 ? 1 : i === 3 ? 0.75 : i === 2 ? 0.55 : 0.4) + 0.1 * Math.min(2, c.W[pc] / U);
    });
    const span = level === 1 ? 10 : 12,
      all = [];
    for (let p = lo + 3; p <= Math.min(lo + span, top); p++) if (p % 12 in want) all.push(p);
    const tones = all.some((p) => p % 12 !== c.lo) ? all.filter((p) => p % 12 !== c.lo) : all;
    if (level === 1) {
      let t = null,
        b = -9;
      for (const p of tones) {
        const s =
          want[p % 12] - (p - lo < 5 && lo < 50 ? 0.35 : 0) - (pair ? 0.02 * Math.abs(p - pair[0]) : 0);
        if (s > b) {
          b = s;
          t = p;
        }
      }
      if (t !== null) pair = [t];
      prev = t !== null ? [lo, t] : [lo];
      out.push({ s: k, d: U, p: prev, v: 44 });
      continue;
    }
    prev = [lo];
    const two = [];
    for (const a of tones) for (const b of tones) if (b - a >= 3 && b - a <= 9) two.push([a, b]);
    if (!two.length) {
      if (tones.length) two.push([tones.at(-1)]);
      else {
        out.push({ s: k, d: U, p: [lo], v: 46 });
        pair = null;
        continue;
      }
    }
    const choose = (t0, t1) => {
        const now = new Set();
        for (let i = from(N, t0, (n) => n.b); i < N.length && N[i].b < t1; i++)
          if (!isTune.has(N[i])) now.add(N[i].p % 12);
        let b = -99,
          r = two[0];
        for (const x of two) {
          const s =
            x.reduce((a, p) => a + want[p % 12] + (now.has(p % 12) ? 0.45 : 0), 0) -
            (pair && pair.length === x.length
              ? 0.05 * x.reduce((a, p, i) => a + Math.abs(p - pair[i]), 0)
              : 0) -
            (x[0] < 50 ? 0.25 : 0);
          if (s > b) {
            b = s;
            r = x;
          }
        }
        pair = r;
        return r;
      },
      put = (at, d, p, v) => out.push({ s: at, d, p, v });
    if (dense < 1.3) {
      put(k, U, [lo, ...choose(k - 0.1, k + U)], 44);
      continue;
    } // held chords stay held chords
    if (div === 3) {
      for (let b = k; b < k + U; b++) {
        put(b, 1 / 3, [lo], 48);
        for (let j = 1; j < 3; j++)
          put(b + j / 3, 1 / 3, choose(b + j / 3 - 0.14, b + j / 3 + 0.14), j === 1 ? 36 : 38);
      }
      continue;
    }
    if (bpb !== 3 && period / 2 >= 0.33) {
      for (let b = k; b < k + U;) {
        const w = b + 1 < k + U ? 2 : 1,
          x = choose(b - 0.1, b + w - 0.1);
        if (w === 2 && x.length === 2) {
          [lo, x[0], x[1], x[0]].forEach((p, i) => put(b + i / 2, 0.5, [p], i ? 38 : 48));
          b += 2;
        } else {
          put(b, 0.5, [lo], 48);
          put(b + 0.5, 0.5, x, 38);
          b++;
        }
      }
      continue;
    } // a broken chord in eighths
    const x = choose(k - 0.1, k + U);
    for (let j = 0; j < U; j++) {
      const strong = bpb === 3 ? (k + j) % 3 === 0 || j === 0 : j === 0 || (j === 2 && bpb === 4);
      put(k + j, 1, strong ? [lo] : x, strong ? 48 : 38);
    } // bass, chord, bass, chord
  }
  if (level !== 1) return out;
  const j = [];
  for (const x of out) {
    const y = j.at(-1),
      bar = (v) => Math.floor(v / bpb);
    if (y && y.p.join() === x.p.join() && bar(y.s) === bar(x.s) && (bpb !== 4 || y.s % 2 === 0)) y.d += x.d;
    else j.push({ ...x });
  }
  return j;
}

/** a broken chord that runs through both hands, as in a prelude by Bach: where the left hand has nothing to play, or the right hand would go
    below it, it takes the low notes */
function share({ rh, lh }, bpb) {
  const half = bpb % 2 ? bpb : bpb / 2;
  const right = new Set(rh);
  const shared = [];
  for (const rest of lh) {
    const end = rest.s + rest.d;
    const inside = rh.filter((x) => x.s > rest.s - 1e-6 && x.s < end - 1e-6);
    const pitch = inside.map((x) => x.p[0]);
    const lowest = Math.min(...pitch);
    const low = inside.filter((x) => x.p[0] < 60 || (x.p[0] === 60 && mod(x.s + 1e-6, half) < 1e-3));
    if (
      !low.length ||
      rest.p[0] <= lowest ||
      low.length === inside.length ||
      Math.max(...pitch) - lowest < 7
    ) {
      shared.push(rest);
      continue;
    }
    let at = rest.s;
    low.forEach((x, i) => {
      if (x.s > at + 1e-6) shared.push({ s: at, d: x.s - at, p: [], v: 0 });
      // it rings until the next one, but not over the middle of the bar
      const middle = (Math.floor((x.s + 1e-6) / half) + 1) * half;
      at = Math.min(low[i + 1]?.s ?? end, middle, end);
      shared.push({ s: x.s, d: at - x.s, p: x.p, v: 44 });
      right.delete(x);
    });
    if (at < end - 1e-6) shared.push({ s: at, d: end - at, p: [], v: 0 });
  }
  return { rh: [...right], lh: shared };
}

/** ear = {dur, notes: [[on, off, pitch, velocity]], ped: [[from, to]], beat, down, voice: what a singer sings, like notes}; opt: what was changed by hand {bpb, div, move, tempo} */
export function arrange(ear, opt = {}) {
  const raw = ear.notes.filter((n) => n[3] > 8),
    P = pulse(ear.beat, ear.down, raw, ear.dur, opt.tempo || 0),
    T0 = timer(P.B);
  let i = 0;
  const ped = ear.ped || [],
    N0 = raw
      .map(([t, e, p, v]) => {
        while (i + 1 < ped.length && ped[i + 1][0] < t - 20) i++;
        let s = e;
        for (let j = i; j < ped.length && ped[j][0] <= e; j++)
          if (ped[j][1] >= e) {
            s = Math.min(ped[j][1], t + 6);
            break;
          }
        return { t, e, s: Math.max(s, e), p, v, b: T0.pos(t) };
      })
      .sort((a, b) => a.t - b.t || a.p - b.p);
  if (!N0.length) return null;
  const div = opt.div || division(N0),
    n = P.B.length - 1,
    a = bars(P.D, T0, N0, n, div),
    bpb = opt.bpb || a.bpb;
  let first = opt.bpb && opt.bpb !== a.bpb ? mod(a.first, bpb) : a.first;
  first = mod(first + (opt.move || 0), bpb);
  // bar 1 is the first bar in which something starts; what comes before it in less than half a bar is the pick-up
  const b0 = N0[0].b;
  while (first + bpb <= b0 + 0.12) first += bpb;
  if (first - b0 > 0.12 && first - b0 >= bpb / 2) first -= bpb;
  const early = N0.filter((x) => x.b < first - 0.12);
  const B = P.B.slice();
  if (first < 0) {
    const g = B[1] - B[0];
    for (let k = 0; k < -first; k++) B.unshift(B[0] - g);
    first = 0;
  }
  const BB = B.slice(first),
    pre = first ? B.slice(0, first) : [];
  const at = timer(BB),
    T = pre.length
      ? { at: (b) => (b >= 0 ? at.at(b) : timer(B).at(b + first)), pos: (t) => timer(B).pos(t) - first }
      : at;
  const N = N0.map((x) => ({ ...x, b: T.pos(x.t), be: T.pos(x.e), sb: T.pos(x.s) }));
  if (early.length === 1) N[0].pick = true;
  const last = Math.max(bpb, Math.ceil((Math.max(...N.map((x) => x.b)) + 0.3) / bpb) * bpb),
    K = opt.key != null ? { ...key(N), f: opt.key } : key(N),
    sings = (ear.voice || [])
      .filter((x) => x[1] - x[0] > 0.06)
      .map(([t, e, p, v]) => ({ t, e, s: e, p, v: Math.max(v, 62), b: T.pos(t), be: T.pos(e), sb: T.pos(e) }))
      .filter((x) => x.b > -bpb),
    // the singer has the tune; where he is silent for more than a bar, the piano has it
    quiet = (x) => {
      const i = from(sings, x.b - 1e-6, (y) => y.b),
        a = sings[i - 1],
        z = sings[i];
      return (!a || x.b - a.sb > 0.3) && (!z || z.b - x.b > 0.6) && (z ? z.b : 1e9) - (a ? a.sb : -1e9) > bpb;
    },
    T1 = sings.length ? tune(N).filter(quiet) : tune(N),
    isTune = new Set(T1),
    MEL = sings.length ? [...plain(T1), ...plain(sings)].sort((a, b) => a.b - b.b) : plain(T1);
  const g1 = P.period / div >= 0.2 ? div : div === 2 ? 1 : 3,
    g2 = P.period / (2 * div) >= 0.13 ? 2 * div : div,
    o = { bpb, div, last, period: P.period },
    lv = {};
  for (const [k, g] of [
    [1, g1],
    [2, g2],
  ]) {
    const rh = melody(MEL, g, last, div, k === 1 ? P.period / g : 9),
      hi = med(rh.map((x) => x.p)),
      low = hi > 86 ? -12 : hi < (sings.length ? 64 : 58) ? 12 : 0;
    if (low) for (const x of rh) x.p += low;
    lv[k] = share({ rh: rh.map((x) => ({ ...x, p: [x.p] })), lh: left(k, rh, N, isTune, o) }, bpb);
  }
  // in the full version the left hand has the accompaniment, and the low notes of a line that runs through both hands
  const alone = isTune.size > 0.9 * N.length;
  const start = Math.min(0, ...lv[1].rh.map((x) => x.s), ...lv[2].rh.map((x) => x.s));
  while (BB.length < last + 1) BB.push(2 * BB.at(-1) - BB.at(-2));
  return {
    v: 1,
    bpb,
    div,
    key: K,
    period: P.period,
    bars: last / bpb,
    start,
    B: BB,
    B0: pre.length ? pre.at(-1) : BB[0] - (BB[1] - BB[0]),
    full: N.map((x) => ({
      t: x.t,
      e: x.e,
      s: x.s,
      p: x.p,
      v: x.v,
      h: x.p >= 60 || (isTune.has(x) && !alone) ? 0 : 1,
    })),
    lv,
    auto: { bpb: a.bpb, div: division(N0), key: key(N).f },
  };
}
/** seconds <-> beats of a finished arrangement (beat 0 = the first bar line) */
export const clockOf = (A) => {
  const t = timer(A.B),
    g = A.B[0] - A.B0;
  return {
    at: (b) => (b < 0 ? A.B[0] + b * g : t.at(b)),
    pos: (s) => (s < A.B[0] ? (s - A.B[0]) / g : t.pos(s)),
  };
};

/** what has to sound and fall on the screen: t, e = where the key is held, s = where the sound ends, p = key, v = strength, h = hand (0 right, 1 left) */
export function events(A, level, shift) {
  if (!level) return A.full.map((n) => ({ ...n }));
  const c = clockOf(A),
    r = [];
  for (const [h, L] of [
    [0, A.lv[level].rh],
    [1, A.lv[level].lh],
  ])
    for (const x of L) {
      const a = c.at(x.s),
        e = c.at(x.s + x.d) - 0.02,
        s = h ? c.at(Math.floor(x.s + 1e-6) + Math.max(1, Math.round(x.d))) : e;
      for (const p of x.p)
        r.push({
          t: a,
          e: Math.max(a + 0.05, e),
          s: Math.max(s, e),
          p: p + shift,
          v: Math.min(110, x.v + (h ? 0 : 8)),
          h,
        });
    }
  return r.sort((x, y) => x.t - y.t || x.p - y.p);
}
export function clicks(A) {
  const r = [];
  for (let k = Math.ceil(A.start - 1e-6); k < A.bars * A.bpb; k++) {
    const c = clockOf(A),
      t = c.at(k);
    r.push({ t, first: ((k % A.bpb) + A.bpb) % A.bpb === 0, len: c.at(k + 1) - t });
  }
  return r;
}
