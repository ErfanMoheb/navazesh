// node test/arrange.test.mjs   small made-up pieces with a known answer, and the Chopin that comes with the app
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { arrange, clockOf, events } from '../src/music/arrange.js';
import { easier, fifthsAfter, nameOf, spell, toXml } from '../src/music/score.js';
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
/** chords: one per bar [bass, other notes]; tune: [beat, length, key]; swing of the tempo and of every note */
function piece({ bpb, bpm, chords, tune, lead = 0, wave = 0.05, div = 2 }) {
  const beat = 60 / bpm,
    n = chords.length * bpb,
    T = [1 + rnd() * 0.1];
  for (let i = 1; i <= n + 2; i++) T.push(T[i - 1] + beat * (1 + wave * Math.sin(i / 5)));
  const at = (b) => {
      const i = Math.max(0, Math.min(n + 1, Math.floor(b)));
      return T[i] + (b - i) * (T[i + 1] - T[i]);
    },
    notes = [],
    j = () => rnd() * 0.012;
  chords.forEach(([lo, ...up], k) => {
    for (let b = 0; b < bpb; b++) {
      if (b === 0) notes.push([at(k * bpb) + j(), at(k * bpb + 0.9), lo, 52]);
      for (let q = b === 0 ? 1 : 0; q < div; q++)
        for (const p of up)
          notes.push([at(k * bpb + b + q / div) + j(), at(k * bpb + b + (q + 0.9) / div), p, 38]);
    }
  });
  for (const [b, d, p] of tune) notes.push([at(b) + j(), at(b + d * 0.95), p, 74]);
  notes.sort((a, b) => a[0] - b[0]);
  const beats = T.slice(0, n + 1);
  return { v: 1, dur: T[n + 1], notes, ped: [], beat: beats, down: beats.filter((_, i) => i % bpb === 0) };
}
const jumps = (l) => {
    const e = l.filter((x) => x.p.length);
    return Math.max(0, ...e.slice(1).map((x, i) => Math.abs(x.p[0] - e[i].p[0])));
  },
  span = (l) => Math.max(...l.map((x) => (x.p.length ? x.p.at(-1) - x.p[0] : 0)));
function sound(A) {
  // rules that hold for every piece
  for (const lv of [1, 2]) {
    const { rh, lh } = A.lv[lv];
    assert(
      rh.every((x) => x.p.length === 1),
      'one note at a time on the right',
    );
    assert(
      rh.every((x, i) => !i || x.s >= rh[i - 1].s + rh[i - 1].d - 1e-6),
      'the tune does not overlap',
    );
    assert(jumps(lh) <= 14, 'left hand jumps ' + jumps(lh));
    assert(span(lh) <= (lv === 1 ? 10 : 12), 'span');
    for (const x of lh)
      for (const m of rh)
        if (x.p.length && m.s < x.s + x.d - 1e-6 && m.s + m.d > x.s + 1e-6 && lv === 1)
          assert(x.p.at(-1) < m.p[0] || m.p[0] < 60, 'hands stay apart');
    const xml = toXml(A, lv, { names: true }),
      bar = A.bpb * (A.div === 3 ? 36 : 24);
    for (const [, m] of xml.matchAll(/<measure number="[1-9]\d*">(.*?)<\/measure>/g)) {
      const [r, l] = m
        .split('<backup>')
        .map((h) =>
          [...h.matchAll(/<note>(?!<chord)(.*?)<duration>(\d+)<\/duration>/g)].reduce((a, x) => a + +x[2], 0),
        );
      assert.equal(r, bar, 'bar is full on the right');
      assert.equal(l, bar, 'bar is full on the left');
    }
  }
  assert(
    A.lv[1].rh.length <= A.lv[2].rh.length &&
      A.lv[1].lh.filter((x) => x.p.length).length <= A.lv[2].lh.length,
    'easy is easier',
  );
  const c = clockOf(A);
  for (const b of [0, 1.5, 7.25]) assert(Math.abs(c.pos(c.at(b)) - b) < 1e-6);
  for (const lv of [0, 1, 2]) {
    const e = events(A, lv, 0);
    assert(e.every((n, i) => n.e > n.t && (!i || n.t >= e[i - 1].t)));
  }
}
const C = [48, 55, 60, 64],
  F = [41, 57, 60, 65],
  G = [43, 55, 59, 62],
  am = [45, 57, 60, 64],
  scale = (k, l) => l.map(([b, d, p]) => [b, d, p + k]);
{
  const t = [];
  [76, 79, 77, 74, 72, 76, 74, 79].forEach((p, i) => t.push([i * 3, 2, p], [i * 3 + 2, 1, p - 2 + (i % 2)]));
  const A = arrange(piece({ bpb: 3, bpm: 132, chords: [C, C, F, G, C, am, G, C], tune: t }));
  assert.equal(A.bpb, 3);
  assert.equal(A.key.f, 0);
  assert.equal(A.key.minor, false);
  assert.equal(A.bars, 8);
  assert.equal(A.lv[1].rh[0].p[0], 76);
  sound(A);
}
{
  const ch = [C, am, F, G, C, am, F, C].map((x) => x.map((p) => p + 3)),
    t = [];
  [79, 76, 77, 74, 72, 76, 81, 72].forEach((p, i) =>
    t.push([i * 4, 1.5, p + 3], [i * 4 + 1.5, 0.5, p + 1], [i * 4 + 2, 2, p + 3]),
  );
  const A = arrange(piece({ bpb: 4, bpm: 84, chords: ch, tune: t }));
  assert.equal(A.bpb, 4);
  assert.equal(A.div, 2);
  assert.equal(A.key.f, -3);
  assert.equal(A.bars, 8);
  sound(A);
  const B = arrange(piece({ bpb: 4, bpm: 84, chords: ch, tune: t }), { bpb: 2, move: 1 });
  assert.equal(B.bpb, 2);
  sound(B);
}
{
  const ch = [
      [45, 52, 57, 60],
      [38, 53, 57, 62],
      [40, 52, 56, 59],
      [45, 52, 57, 60],
      [41, 53, 57, 60],
      [38, 53, 57, 62],
      [40, 52, 56, 59],
      [45, 52, 57, 60],
    ],
    t = [];
  [72, 74, 71, 69, 77, 74, 71, 69].forEach((p, i) =>
    t.push(
      [i * 4, 1, p],
      [i * 4 + 1, 1 / 3, p + 2],
      [i * 4 + 4 / 3, 1 / 3, p],
      [i * 4 + 5 / 3, 1 / 3, p - 1],
      [i * 4 + 2, 2, p],
    ),
  );
  const A = arrange(piece({ bpb: 4, bpm: 52, chords: ch, tune: t, div: 3 }));
  assert.equal(A.div, 3, 'thirds');
  assert.equal(A.key.minor, true);
  assert.equal(A.key.f, 0);
  sound(A);
}
{
  assert.equal(arrange({ v: 1, dur: 10, notes: [], ped: [], beat: [], down: [] }), null);
  const A = arrange({
    v: 1,
    dur: 6,
    notes: [
      [1, 2, 60, 60],
      [2, 3, 64, 60],
      [3, 4, 67, 60],
    ],
    ped: [],
    beat: [],
    down: [],
  });
  sound(A);
}
{
  const A = arrange(JSON.parse(readFileSync('public/data/nocturne.json')));
  assert.deepEqual([A.bpb, A.div, A.key.f, A.key.minor], [4, 3, -3, false]);
  assert(A.start <= 0 && A.start > -A.bpb, 'a pick-up is shorter than a bar');
  sound(A);
  assert.equal(easier(-3)[0], -3);
  assert.equal(fifthsAfter(-3, -3), 0);
  assert.equal(nameOf(63, -3), 'E♭');
  assert.deepEqual(spell(66, 1), ['F', 1, 4]);
}
console.log('all good');
