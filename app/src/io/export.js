// What goes out to other programs: MusicXML for MuseScore and the like, MIDI for a digital piano.
import { call } from './shell.js';
import { events, clicks } from '../music/arrange.js';
import { fullXml } from '../music/fullscore.js';
import { toXml } from '../music/score.js';
const esc = (s) =>
  String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const xmlOf = (A, { F, level, shift, voice, title, artist }) =>
  (F ? fullXml(F, { voice }) : toXml(A, level, { shift })).replace(
    /(<score-partwise[^>]*>)/,
    `$1<work><work-title>${esc(title)}</work-title></work><identification>${artist ? `<creator type="composer">${esc(artist)}</creator>` : ''}<encoding><software>Navazesh</software></encoding></identification>`,
  );
/** ev: {t, e, p, v, h} in seconds; beats: [{t, len}] give the tempo, so another program shows bars and beats. Two hands on two tracks */
export function midi(ev, beats, count, lines = []) {
  const Q = 480,
    B = beats.filter((b, i) => !i || b.t > beats[i - 1].t + 0.05),
    pos = (t) => {
      if (!B.length) return t * Q * 2;
      let a = 0,
        z = B.length;
      while (a < z) {
        const m = (a + z) >> 1;
        if (B[m].t <= t) a = m + 1;
        else z = m;
      }
      const i = Math.max(0, a - 1),
        b = B[i],
        len = (B[i + 1]?.t ?? b.t + b.len) - b.t || 0.5;
      return (i + (t - b.t) / len) * Q;
    };
  const lead = Math.max(0, -Math.floor(Math.min(0, ...ev.map((n) => pos(n.t))) / Q)) * Q,
    vl = (n) => {
      const r = [n & 127];
      while ((n >>= 7)) r.unshift((n & 127) | 128);
      return r;
    },
    be = (n, k) => Array.from({ length: k }, (_, i) => (n >> (8 * (k - 1 - i))) & 255);
  const track = (E) => {
    E.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let t = 0;
    const d = [];
    for (const [at, , ...m] of E) {
      const x = Math.max(t, Math.round(at));
      d.push(...vl(x - t), ...m);
      t = x;
    }
    d.push(0, 255, 47, 0);
    return [77, 84, 114, 107, ...be(d.length, 4), ...d];
  };
  const head = [[0, 0, 255, 88, 4, Math.min(12, count || 4), 2, 24, 8]];
  B.forEach((b, i) => {
    const len = (B[i + 1]?.t ?? b.t + b.len) - b.t;
    if (len > 0.05) head.push([i ? lead + i * Q : 0, 1, 255, 81, 3, ...be(Math.round(len * 1e6), 3)]);
  });
  const notes = (l, ch, prog) =>
    track([
      [0, 0, 192 | ch, prog],
      ...l.flatMap((n) => {
        const a = lead + pos(n.t),
          z = Math.max(a + 20, lead + pos(n.e));
        return [
          [a, 2, 144 | ch, n.p, Math.max(1, Math.min(127, n.v))],
          [z, 1, 128 | ch, n.p, 0],
        ];
      }),
    ]);
  const T = [
    track(head),
    notes(
      ev.filter((n) => n.h === 0),
      0,
      0,
    ),
    notes(
      ev.filter((n) => n.h === 1),
      1,
      0,
    ),
    ...lines.map((l) => notes(l, 2, 52)),
  ];
  return new Uint8Array([77, 84, 104, 100, 0, 0, 0, 6, 0, 1, ...be(T.length, 2), ...be(Q, 2), ...T.flat()]);
}
const b64 = (u) => {
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
export const saveXml = (A, o) => call('saveAs', { name: o.title + '.musicxml', text: xmlOf(A, o) });
export const saveMidi = (A, o) => {
  const ev = o.F ? o.F.full : events(A, o.level, o.shift),
    v = o.F && o.voice && o.sung?.length ? [o.sung.map(([t, e, p, v]) => ({ t, e, p, v }))] : [];
  return call('saveAs', {
    name: o.title + '.mid',
    b64: b64(midi(ev, o.F ? o.F.beats : clicks(A), o.F ? o.F.bars.at(-1).top : A.bpb, v)),
  });
};
