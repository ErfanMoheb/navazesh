// An arrangement -> sheet music (MusicXML text for Verovio), and the way back from the drawn notes to their time.
import { NAME, LET, PC, STAND, mark as markOf } from './spell.js';
export const fifthsAfter = (f, shift) => {
  let x = f + ((shift * 7) % 12);
  while (x > 6) x -= 12;
  while (x < -6) x += 12;
  return x;
};
/** the shortest way to a key without (or almost without) black keys: [half tones, sharps or flats after it] */
export function easier(f) {
  const pc = (((f * 7) % 12) + 12) % 12,
    s = pc > 6 ? 12 - pc : -pc;
  return [s, 0];
}
/** how a key is written in a piece with f sharps (+) or flats (-): [letter, alteration, octave] */
export function spell(p, f) {
  for (let q = f - 3; q < f + 9; q++) {
    const i = q + 1,
      l = LET[((i % 7) + 7) % 7],
      a = Math.floor(i / 7);
    if ((((PC[l] + a - p) % 12) + 12) % 12 === 0) return [l, a, Math.floor((p - a) / 12) - 1];
  }
  return ['C', 0, 4];
}
export const nameOf = (p, f) => {
  const [l, a] = spell(p, f);
  return NAME[l] + (a > 0 ? '♯' : a < 0 ? '♭' : '');
};
/** Verovio sets Latin text only: it gets a stand-in of the same width, and named() puts the real name in its place */
const BACK = Object.fromEntries(Object.entries(STAND).map(([k, v]) => [v, NAME[k]]));
const mark = (p, f) => {
  const [l, a] = spell(p, f);
  return markOf({ l, a });
};
export const named = (svg) =>
  svg.replace(
    />(Do|Re|Mi|Fa|So|La|Ti)([zb]?)</g,
    (_, n, a) => ` class="nm">${BACK[n]}${a === 'z' ? '♯' : a === 'b' ? '♭' : ''}<`,
  );
const TYPE = {
  3: ['32nd', 0],
  6: ['16th', 0],
  9: ['16th', 1],
  12: ['eighth', 0],
  18: ['eighth', 1],
  24: ['quarter', 0],
  36: ['quarter', 1],
  48: ['half', 0],
  72: ['half', 1],
  96: ['whole', 0],
  144: ['whole', 1],
};
const beams = { eighth: 1, '16th': 2, '32nd': 3 };
/** a stretch of one bar cut into note values that never hide a beat */
function cuts(x, y, beat, bpb) {
  const r = [],
    free = Object.keys(TYPE)
      .map(Number)
      .sort((a, b) => b - a);
  while (x < y) {
    const on = x % beat === 0,
      b = x / beat;
    let z;
    if (on) {
      const left = Math.floor((y - x) / beat);
      z =
        left >= 4 && b % 4 === 0
          ? x + 4 * beat
          : left >= 3 && bpb === 3 && b === 0 && TYPE[3 * beat]
            ? x + 3 * beat
            : left >= 2 && (b % 2 === 0 || bpb === 3)
              ? x + 2 * beat
              : left >= 1
                ? x + beat
                : y;
    } else z = Math.min(y, (Math.floor(x / beat) + 1) * beat);
    if (!TYPE[z - x]) z = x + free.find((v) => v <= z - x);
    r.push([x, z]);
    x = z;
  }
  return r;
}
export function toXml(A, level, { shift = 0, names = false } = {}) {
  const Q = 24,
    beat = A.div === 3 ? 36 : 24,
    bar = A.bpb * beat,
    f = fifthsAfter(A.key.f, shift),
    pick = Math.round(-A.start * beat),
    base = {};
  for (const l of LET) base[l] = 0;
  for (let i = 0; i < Math.abs(f); i++) base[f > 0 ? LET[i] : LET[6 - i]] = Math.sign(f);
  const bars = [];
  if (pick) bars.push([-pick, 0, 0]);
  for (let i = 0; i < A.bars; i++) bars.push([i * bar, (i + 1) * bar, i + 1]);
  const part = (ev, staff) => {
    // -> one list of note elements for every bar
    let i = 0,
      before = new Set();
    const E = ev
      .map((x) => ({
        a: Math.round(x.s * beat),
        z: Math.round((x.s + x.d) * beat),
        p: x.p.map((p) => p + shift),
      }))
      .filter((x) => x.z > x.a);
    return bars.map(([s, e], bi) => {
      const L = [],
        off = bi === 0 && pick ? bar - pick : 0;
      let t = s;
      const add = (a, z, p, tin, tout) => {
        const c = cuts(a - s + off, z - s + off, beat, A.bpb);
        c.forEach(([u, w], k) =>
          L.push({ at: u, n: w - u, p, tin: k > 0 || tin, tout: k < c.length - 1 || tout }),
        );
      };
      while (i < E.length && E[i].z <= s) i++;
      for (let j = i; j < E.length && E[j].a < e; j++) {
        const x = E[j],
          a = Math.max(x.a, s),
          z = Math.min(x.z, e);
        if (a > t) add(t, a, [], false, false);
        add(a, z, x.p, x.p.length && x.a < s, x.p.length && x.z > e);
        t = z;
      }
      if (t < e) add(t, e, [], false, false);
      const full = L.length && L.every((x) => !x.p.length);
      if (full && !off) {
        L.length = 0;
        L.push({ at: 0, n: bar, p: [], whole: true });
      }
      // beams: by the beat, two beats together when there are only eighths
      const eighths = A.div === 2 && A.bpb === 4,
        win = (x) => {
          const b = Math.floor(x.at / beat);
          if (!eighths) return b;
          const h = b >> 1,
            all = L.filter((y) => Math.floor(y.at / beat) >> 1 === h);
          return all.every((y) => y.p.length && y.n === 12) ? 'h' + h : b;
        };
      for (let j = 0; j < L.length;) {
        const lv = (x) => (x.p.length ? beams[TYPE[x.n]?.[0]] || 0 : 0);
        if (!lv(L[j])) {
          j++;
          continue;
        }
        let k = j;
        while (k + 1 < L.length && lv(L[k + 1]) && win(L[k + 1]) === win(L[j])) k++;
        if (k > j)
          for (let q = j; q <= k; q++) {
            L[q].bm = [];
            for (let v = 1; v <= lv(L[q]); v++) {
              const l = q > j && lv(L[q - 1]) >= v,
                r = q < k && lv(L[q + 1]) >= v;
              L[q].bm.push(
                l && r ? 'continue' : l ? 'end' : r ? 'begin' : q > j ? 'backward hook' : 'forward hook',
              );
            }
          }
        j = k + 1;
      }
      // accidentals: only where they change something, and once more in the next bar where one is taken back
      const now = {},
        alt = new Set();
      for (const x of L)
        x.w = x.p.map((p) => {
          const [l, a, o] = spell(p, f),
            k = l + o,
            was = k in now ? now[k] : base[l];
          let show = null;
          if (!x.tin && (a !== was || (before.has(k) && !(k in now) && a === base[l]))) show = a;
          if (!x.tin || a !== was) now[k] = a;
          if (a !== base[l]) alt.add(k);
          return { l, a, o, show };
        });
      before = alt;
      return L.map((x) => {
        if (!x.p.length)
          return `<note><rest${x.whole ? ' measure="yes"' : ''}/><duration>${x.n}</duration><voice>${staff}</voice>${x.whole ? '' : `<type>${TYPE[x.n][0]}</type>${TYPE[x.n][1] ? '<dot/>' : ''}`}<staff>${staff}</staff></note>`;
        return x.w
          .map(
            (w, q) =>
              `<note>${q ? '<chord/>' : ''}<pitch><step>${w.l}</step>${w.a ? `<alter>${w.a}</alter>` : ''}<octave>${w.o}</octave></pitch><duration>${x.n}</duration>${x.tin ? '<tie type="stop"/>' : ''}${x.tout ? '<tie type="start"/>' : ''}<voice>${staff}</voice><type>${TYPE[x.n][0]}</type>${TYPE[x.n][1] ? '<dot/>' : ''}${w.show === null ? '' : `<accidental>${w.show > 0 ? 'sharp' : w.show < 0 ? 'flat' : 'natural'}</accidental>`}<staff>${staff}</staff>${q ? '' : (x.bm || []).map((b, v) => `<beam number="${v + 1}">${b}</beam>`).join('')}${x.tin || x.tout ? `<notations>${x.tin ? '<tied type="stop"/>' : ''}${x.tout ? '<tied type="start"/>' : ''}</notations>` : ''}${
                names && !q && !x.tin
                  ? [...x.p]
                      .reverse()
                      .map(
                        (p, v) =>
                          `<lyric number="${v + 1}"><syllabic>single</syllabic><text>${mark(p, f)}</text></lyric>`,
                      )
                      .join('')
                  : ''
              }</note>`,
          )
          .join('');
      }).join('');
    });
  };
  const R = part(A.lv[level].rh, 1),
    L = part(A.lv[level].lh, 2),
    time =
      A.div === 3
        ? `<beats>${A.bpb * 3}</beats><beat-type>8</beat-type>`
        : `<beats>${A.bpb}</beats><beat-type>4</beat-type>`;
  return `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1">${bars.map(([s, e, n], i) => `<measure number="${n}"${n ? '' : ' implicit="yes"'}>${i ? '' : `<attributes><divisions>${Q}</divisions><key><fifths>${f}</fifths></key><time>${time}</time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>`}${R[i]}<backup><duration>${e - s}</duration></backup>${L[i]}${i === bars.length - 1 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : ''}</measure>`).join('')}</part></score-partwise>`;
}
export const LOOK = {
  header: 'none',
  footer: 'none',
  font: 'Bravura',
  svgHtml5: false,
  svgViewBox: true,
  breaks: 'auto',
  lyricSize: 4.2,
  lyricTopMinMargin: 2,
  spacingLinear: 0.27,
  justifyVertically: false,
};
/** qstamp of Verovio -> beats of the arrangement */
export const beatsOf = (A) => (q) => q / (A.div === 3 ? 1.5 : 1) + A.start;
