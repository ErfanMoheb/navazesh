// node test/fullscore.test.mjs   the full score: text of the model -> bars, voices, MusicXML
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { calm, compose, frame, fullXml, hands, join, mend, scan, voices } from '../src/music/fullscore.js';
import { arrange, clicks, clockOf } from '../src/music/arrange.js';
let n = 0;
const t = (name, f) => {
  f();
  n++;
  console.log('ok  ', name);
};
const bar = (s, k = '4/4k0') => `|${k} ${s}`,
  at = (x) => `<|${x.toFixed(2)}|>`;
/** a small piece: quarters in the right hand, whole notes in the left, half a second a quarter */
const small = (bars, from = 0, pre = '4/4k0') => {
  let s = '';
  for (let b = 0; b < bars; b++) {
    const t0 = from + 2 * b,
      o = b ? 'c3 f4 ' : '';
    s += bar(
      `PL: ${b ? 'c3 ' : ''}C3 PR: ${b ? 'f4 ' : ''}C4${at(t0)} 1/4 c4 D4${at(t0 + 0.5)} 1/4 d4 E4${at(t0 + 1)} 1/4 e4 F4${at(t0 + 1.5)} 1/4 `,
      pre,
    );
  }
  return s;
};
t('scan: bars, notes, seconds', () => {
  const R = scan(small(3));
  assert.equal(R.bars.length, 3);
  assert.equal(R.notes.length, 15);
  assert.equal(R.bars[1].at, R.T);
  assert.ok(R.notes.filter((x) => x.st === 1 && x.m === 60).every((x) => x.off - x.on === R.T / 4));
  assert.equal(new Map(R.sec).get(R.T), 2);
});
t('scan: a chord that is held for a whole bar', () => {
  const R = scan(
    '|4/4k0 PL: C2<|0.00|> PR: G4 1 PL: c2 PR: g4<|4.00|> |4/4k0 PR: C4 1/4 c4 D4 3/4 d4<|8.00|>',
  );
  assert.deepEqual(
    R.bars.map((b) => b.len),
    [R.T, R.T],
  );
  assert.equal(R.notes.find((n) => n.m === 67).off, R.T);
});
t('scan: flats, sharps, grace notes, a missing release', () => {
  const R = scan('|3/4k-2 PR: G4 g4 E-4<|0.10|> 1/4 e-4 F##4<|0.50|> 1/4 f##4 B-4<|1.00|> 1/4 |');
  assert.deepEqual(
    R.notes.map((x) => [x.l, x.a, x.o]),
    [
      ['E', -1, 4],
      ['F', 2, 4],
      ['B', -1, 4],
    ],
  );
  assert.equal(R.notes[0].gr.length, 1);
  assert.equal(R.notes[2].off, (3 * R.T) / 4);
  assert.equal(R.bars[0].key, -2);
});
t('join: two windows meet on a bar line, nothing twice, nothing lost', () => {
  const R = join([
    [0, small(12)],
    [20, small(8)],
  ]);
  assert.equal(R.bars.length, 18);
  assert.equal(R.notes.length, 18 * 5);
  const S = R.sec.map((x) => x[1]);
  assert.ok(S.every((x, i) => !i || x > S[i - 1]));
});
t('join: a window that writes in eighths is brought to the size of the others', () => {
  const half = small(19).replaceAll('1/4', '1/8').replaceAll('4/4k0', '2/4k0');
  const R = calm(
    join([
      [0, small(19)],
      [20, half],
      [40, small(8)],
    ]),
  );
  assert.ok(
    R.bars.every((b) => b.len === R.T),
    R.bars.map((b) => b.len / R.T).join(),
  );
});
t('mend: a bar that is short in the text but not in time', () => {
  const s = small(9).split('|4/4k0 ');
  s[5] = s[5].replace('1/4 d4 E4', '1/8 d4 E4');
  const R = mend(scan(s.join('|4/4k0 ')));
  assert.ok(R.bars.every((b) => b.len === R.T));
});
t('calm: two bars written as one are cut, a key that flickers stays', () => {
  const s = small(8).split('|4/4k0 ').slice(1),
    two = s
      .map((x, i) => (i === 2 ? '|8/4k0 ' : i === 3 ? '' : i === 5 ? '|4/4k-1 ' : '|4/4k0 ') + x)
      .join('');
  const R = calm(scan(two));
  assert.equal(R.bars.length, 8);
  assert.ok(R.bars.every((b) => b.key === 0 && b.top === 4));
});
t('voices: notes of one voice never overlap', () => {
  let r = 7;
  const rnd = (k) => (r = (r * 16807) % 2147483647) % k,
    N = [];
  for (let i = 0; i < 400; i++) {
    const on = rnd(200) * 8;
    N.push({ on, off: on + 8 * (1 + rnd(12)), m: 50 + rnd(30) });
  }
  N.sort((a, b) => a.on - b.on || b.m - a.m);
  voices(N, 64);
  for (let v = 0; v < 4; v++) {
    const l = N.filter((x) => x.v === v);
    for (const a of l) for (const b of l) if (a.on < b.on) assert.ok(a.off <= b.on, 'overlap');
  }
  assert.ok(N.every((x) => x.v >= 0 && x.off > x.on));
});
const V = createRequire(import.meta.url)('verovio');
await new Promise((r) => (V.module.calledRun ? r() : (V.module.onRuntimeInitialized = r)));
const E = JSON.parse(readFileSync('public/data/nocturne.json')),
  W = JSON.parse(readFileSync('public/data/nocturne.full.json')).win,
  F = compose(W, E.notes),
  A = arrange(E);
/** every measure holds in every voice exactly what its bar holds */
const even = (xml) => {
  for (const m of xml.split('<measure').slice(1)) {
    const back = [...m.matchAll(/<backup><duration>(\d+)/g)].map((x) => +x[1]);
    if (!back.length) continue;
    const parts = m.split(/<backup>.*?<\/backup>/);
    for (const p of parts) {
      let s = 0;
      for (const x of p.split('<note').slice(1))
        if (!x.includes('<grace') && !x.includes('<chord/>')) s += +/<duration>(\d+)/.exec(x)[1];
      assert.equal(s, back[0]);
    }
  }
};
t('Chopin, op. 9 no. 2: three flats, a pick-up, the notes that are heard', () => {
  assert.equal(F.key, -3);
  assert.equal(F.bars[0].n, 0);
  const right = F.bars.slice(1, -1).filter((b) => b.top === 6 && b.bot === 8 && b.len === b.nom);
  assert.ok(right.length > 0.85 * F.bars.length, String(right.length));
  let hit = 0;
  for (const h of E.notes)
    if (F.notes.some((x) => [x, ...x.gr].some((g) => g.m === h[2]) && Math.abs(F.secs(x.on) - h[0]) < 0.2))
      hit++;
  assert.ok(hit / E.notes.length > 0.92, String(hit / E.notes.length));
});
for (const [name, o] of [
  ['as it is', {}],
  ['with names', { names: true }],
  ['in another key', { shift: 2 }],
])
  t('sheet music, ' + name, () => {
    const x = fullXml(F, o);
    even(x);
    const k = new V.toolkit();
    k.setOptions({ scale: 40, pageWidth: 2000, breaks: 'auto' });
    assert.ok(k.loadData(x));
    const T = k.renderToTimemap({ includeMeasures: true });
    assert.equal(T.filter((e) => e.measureOn).length, F.bars.length);
    let last = -1;
    for (const e of T) {
      const s = F.at(e.qstamp);
      assert.ok(s >= last - 1e-6, 'time runs back');
      last = s;
    }
    assert.ok(T.reduce((s, e) => s + (e.on?.length || 0), 0) > 430);
    if (o.names) assert.ok(x.includes('<lyric'));
  });
t('bars for the player', () => {
  const c = clockOf(A),
    a = frame(A, null, c, clicks),
    f = frame(A, F, c, clicks);
  assert.equal(f.n, F.bars.length);
  assert.equal(f.count, 2);
  for (let i = 0; i < f.n; i++) assert.equal(f.barAt(f.at(i) + 0.05), i);
  assert.equal(a.barAt(a.at(3) + 0.05), 3);
  assert.equal(f.name(0), '1');
  assert.ok(f.beats.every((b, i, l) => !i || b.t > l[i - 1].t));
});
t('hands from the staves', () => {
  const H = hands(F, A.full);
  assert.equal(H.length, A.full.length);
  const part = (l, h) => l.filter((x) => x.h === h).length / l.length;
  assert.ok(
    part(
      H.filter((x) => x.p > 74),
      0,
    ) > 0.94,
  );
  assert.ok(
    part(
      H.filter((x) => x.p < 50),
      1,
    ) > 0.97,
  );
});
t('nothing written: no score', () => {
  assert.equal(compose([[0, '']], []), null);
  assert.equal(compose([], []), null);
});
console.log(n, 'tests passed');
