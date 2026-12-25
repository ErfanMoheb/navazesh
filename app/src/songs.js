// What happens to a song: it comes in, is heard, and becomes an easy, a medium and a full version.
import { call } from './io/shell.js';
import { arrange } from './music/arrange.js';
import { compose, hands } from './music/fullscore.js';
import { easier, fifthsAfter, nameOf } from './music/score.js';
import { again } from './sound/piano.js';
import { S, change, ear, forget, piece, save, toast, up } from './state.js';
import { thumb } from './ui/roll.js';

const arrangements = new Map();
const scores = new Map();
const keepFew = (map, k, v, most) => {
  map.set(k, v);
  if (map.size > most) map.delete(map.keys().next().value);
  return v;
};

/** the easy and medium arrangement of a piece, with what was corrected by hand */
export async function arrangement(p) {
  const k = p.id + JSON.stringify(p.opt || {});
  if (arrangements.has(k)) return arrangements.get(k);
  const A = arrange(await ear(p), p.opt || {});
  if (!A) throw new Error('No notes were found in this file.');
  return keepFew(arrangements, k, A, 8);
}

export const keyName = (k, shift = 0) =>
  `${nameOf(((k.tonic + shift + 120) % 12) + 60, fifthsAfter(k.f, shift))} ${k.minor ? 'minor' : 'major'}`;
export const shiftOf = (p, A) => (p.easy && p.lv ? easier(A.key.f)[0] : 0);

/* ---------- the big models: fetched once, when they are wanted ---------- */
const SCORE = ['listen.onnx', 'write.onnx', 'words.txt'].map((f) => 'rubato-2/' + f);
const STEMS = ['Manifest.json', 'model.mlmodel', 'weight.bin'].map((f) => 'stems-1/' + f);
const PIANO = ['index.json', ...Array.from({ length: 16 }, (_, i) => `v${i + 1}.bin`)].map(
  (f) => 'piano-1/' + f,
);
const KIT = [...PIANO, ...SCORE, ...STEMS];
/** gigabytes that are fetched, and that stay */
export const KIT_SIZE = ['1.1 GB', '0.7 GB'];

export async function kit() {
  const s = await call('fullState', { files: KIT }).catch(() => null);
  if (s?.busy) {
    // the page was loaded anew while the kit is on its way
    up({ kitAt: S.kitAt || { p: 0, what: '' } });
    setTimeout(kit, 1000);
    return;
  }
  up({ kit: s ? (s.have ? 'have' : 'miss') : '', kitAt: null });
}
export async function kitGet() {
  if (S.kitAt) return;
  up({ kitAt: { p: 0, what: '' } });
  try {
    await call('fullGet', { files: KIT });
    again();
    up({ kit: 'have' });
    toast('The studio kit is ready.');
    due.push(...S.pieces.filter((p) => !p.own && !p.todo && !p.err).map((p) => p.id));
  } catch (e) {
    toast(e.message);
  }
  up({ kitAt: null });
}
export const kitStop = () => call('fullStop').catch(() => {});
window.__get = (e) => {
  if (S.kitAt) up({ kitAt: e });
};

/* ---------- the full score: written once for every song, by a model of its own ---------- */
const due = [];
/** the full score of a piece, or null when it is not written yet */
export async function fullOf(p) {
  if (scores.has(p.id)) return scores.get(p.id);
  const A = await arrangement(p);
  const text = p.own
    ? await fetch(`data/${p.id}.full.json`).then((r) => r.text())
    : await call('load', { name: `p/${p.id}/full.json` }).catch(() => null);
  if (!text) return null;
  const heard = await ear(p);
  const F = compose(JSON.parse(text).win, heard.notes, heard.voice);
  if (!F) return null;
  F.name = keyName(A.key);
  F.full = hands(F, A.full);
  return keepFew(scores, p.id, F, 6);
}
/** writes it, when the models are there. ask: the button was pressed, so it is written anew */
export async function write(id, ask = false) {
  if (S.busy || !piece(id) || (scores.has(id) && !ask)) return;
  const have = (await call('fullState', { files: SCORE }).catch(() => null))?.have;
  if (S.busy || !have) return;
  change(id, { fullErr: '' });
  up({ busy: { id, full: true, step: 4, part: 0 } });
  try {
    const ok = await call('songFull', { song: id, files: SCORE });
    scores.delete(id);
    if (ok && !(await fullOf(piece(id)))) throw new Error('No notes for two hands were found in this file.');
    up({ busy: null, ...(ok ? { wrote: (S.wrote || 0) + 1 } : {}) });
    if (!ok) change(id, { fullErr: 'stop' });
    else if (S.view !== 'desk' || S.id !== id)
      toast(`The full score of “${piece(id)?.title || ''}” is ready.`);
  } catch (e) {
    up({ busy: null });
    change(id, { fullErr: e.message });
  }
  next(null, true);
}
/** songs that were just heard get their full score when nothing else waits */
const rest = () => {
  while (due.length && !S.busy) {
    const id = due.shift();
    if (!piece(id)) continue;
    write(id);
    return;
  }
};

/* ---------- a new song ---------- */
/** how far the work is, 0 to 1. Steps: 1 open, 5 instruments apart, 2 notes, 3 beats, 6 singer, 4 arrangement */
export const busyPart = (b) => {
  if (b.apart && b.step !== 1) {
    if (b.step === 5) return 0.02 + 0.5 * b.part;
    if (b.step === 2) return 0.52 + 0.4 * b.part;
    if (b.step === 3) return 0.92 + 0.04 * b.part;
    return b.step === 6 ? 0.96 + 0.03 * b.part : 0.99;
  }
  if (b.step <= 1) return 0.02;
  return b.step === 2 ? 0.02 + 0.86 * b.part : 0.88 + 0.12 * b.part; // hearing the notes takes most of the time
};
window.__ear = (e) => {
  const b = S.busy;
  if (!b || b.id !== e.id) return;
  if (b.full) {
    if (e.step === 4) up({ busy: { ...b, part: e.part } });
    return;
  }
  if (e.step === 5) e.apart = true;
  const at = busyPart({ apart: b.apart, ...e });
  if (e.step === 2 && b.step === 5 && b.part < 0.2) b.t0 = 0; // the song was a piano after all: the clock starts anew
  const first = !b.t0 && e.step >= 2 && !(e.step === 5 && e.part < 0.08);
  up({ busy: { ...b, ...e, ...(first ? { t0: performance.now(), k0: at } : {}) } });
};

export function add(r) {
  up({ toast: '' });
  if (!r) return;
  if (r.dur && r.dur < 5) {
    call('songDrop', { song: r.id });
    toast('This recording is too short.');
    return;
  }
  const p = {
    id: r.id,
    title: r.title || 'Untitled',
    artist: r.artist || '',
    dur: r.dur || 0,
    todo: true,
    at: Date.now(),
    lv: S.set.level,
    rate: 1,
  };
  S.pieces = [p, ...S.pieces];
  save();
  if (!S.busy) {
    next(r.id);
    return;
  }
  up();
  toast('Added to the queue. It starts when the other song is done.');
}
export async function pick() {
  try {
    add(await call('songPick'));
  } catch (e) {
    toast(e.message);
  }
}
window.__coming = () => {
  clearTimeout(toast.t);
  up({ toast: 'Copying the recording…' });
};
window.__drop = (r) => (r.err ? toast(r.err) : add(r));

/** starts the song `id`, or the oldest one that still waits */
export async function next(id, quiet) {
  if (S.busy) return;
  const p = id ? piece(id) : [...S.pieces].reverse().find((x) => x.todo && !x.err);
  if (!p) {
    rest();
    return;
  }
  change(p.id, { err: '' });
  up({ busy: { id: p.id, step: 0, part: 0, t0: 0 }, ...(quiet ? {} : { view: 'hearing' }) });
  try {
    const ok = quiet === 'there' || (await call('songHear', { song: p.id }));
    if (!ok) {
      up({ busy: null });
      if (piece(p.id)) remove(p.id);
      if (S.view === 'hearing') up({ view: 'library' });
      next(null, true);
      return;
    }
    up({ busy: { ...S.busy, step: 4, part: 0 } });
    await new Promise((r) => setTimeout(r, 40));
    forget(p.id);
    const heard = await ear(p);
    if (heard.notes.length < 16)
      throw new Error('No clear piano in this file. Try a piano recording or an instrumental.');
    const A = await arrangement(p);
    change(p.id, { todo: false, err: '', dur: heard.dur, th: thumb(A), key: keyName(A.key), bars: A.bars });
    due.push(p.id);
    const here = S.view === 'hearing';
    up({ busy: null });
    if (here) open(p.id);
    else toast(`“${p.title}” is ready.`);
  } catch (e) {
    up({ busy: null });
    change(p.id, { err: e.message });
    if (S.view === 'hearing') up({ view: 'library' });
    toast(e.message);
  }
  if (quiet !== 'there') next(null, true);
}
/** hears a song once more, with another idea of what to listen to; nothing changes when it is stopped */
export async function rehear(id, like) {
  if (S.busy) {
    toast('Wait until the song at work is done.');
    return;
  }
  up({ sheet: '', view: 'hearing', busy: { id, step: 0, part: 0, t0: 0, again: true } });
  let ok = false;
  try {
    ok = await call('songHear', { song: id, like });
    if (ok) {
      forget(id);
      for (const k of [...arrangements.keys()]) if (k.startsWith(id)) arrangements.delete(k);
      scores.delete(id);
      const A = await arrangement({ ...piece(id), opt: {} });
      change(id, {
        th: thumb(A),
        key: keyName(A.key),
        bars: A.bars,
        loop: null,
        loopF: null,
        fullErr: '',
        like,
        opt: {},
      });
      due.push(id);
    }
  } catch (e) {
    toast(e.message);
  }
  const here = S.view === 'hearing';
  up({ busy: null });
  if (here) open(id);
  else if (ok) toast(`“${piece(id)?.title || ''}” was written anew.`);
  if (!here) next(null, true);
}
export const cancel = () => call('songStop').catch(() => {});
export function remove(id) {
  S.pieces = S.pieces.filter((p) => p.id !== id);
  forget(id);
  scores.delete(id);
  save();
  up();
  call('songDrop', { song: id }).catch(() => {});
}
export function open(id) {
  change(id, { at: Date.now() });
  up({ id, view: 'desk', sheet: '' });
}
/** after a restart: a song that was finished while the page was away is taken in, one that was cut off starts again */
export async function resume() {
  const waiting = S.pieces.filter((p) => p.todo && !p.err);
  const now = await call('songState').catch(() => null);
  if (now?.step === 4 && piece(now.id)) {
    write(now.id);
    return;
  }
  if (!waiting.length) return;
  for (const p of waiting) {
    if (now && now.id === p.id) continue;
    const j = await call('load', { name: `p/${p.id}/ear.json` }).catch(() => null);
    if (j) await next(p.id, 'there');
  }
  if (now && piece(now.id)) next(now.id, true);
  else next(null, true);
}
