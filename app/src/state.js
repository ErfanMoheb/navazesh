// State: what is kept between runs (state.json and one ear.json per song) and what is only on screen.
import { call } from './io/shell.js';

export const S = {
  ready: false,
  view: 'library', // library | hearing | desk | settings
  id: null, // the song on the desk
  pieces: [],
  busy: null, // the song that is being heard: {id, step, part, full, get}
  toast: '',
  update: null, // a new version that is offered or being fetched
  sheet: '', // the panel that is open over the desk
  kit: '', // 'have' | 'miss': the big models
  kitAt: null, // progress while they are being fetched: {p, what}
  set: {
    theme: 'light',
    level: 1,
    zoom: 1,
    names: false,
    show: 'sheet', // sheet (open book) | both | roll (keyboard only)
    click: false,
    count: false,
    voice: true,
  },
};

const subs = new Set();
let due = false;
export const sub = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};
/** changes the state and redraws once, however often it is called in one go */
export const up = (o) => {
  if (o) Object.assign(S, o);
  if (due) return;
  due = true;
  queueMicrotask(() => {
    due = false;
    for (const f of subs) f();
  });
};
export const toast = (t) => {
  up({ toast: t });
  clearTimeout(toast.t);
  toast.t = setTimeout(() => up({ toast: '' }), 3800);
};

let timer = 0;
const write = () =>
  call('save', {
    name: 'state.json',
    text: JSON.stringify({ app: 'navazesh', v: 1, set: S.set, pieces: S.pieces }),
  }).catch(() => {});
export const save = () => {
  clearTimeout(timer);
  timer = setTimeout(write, 300);
};
export const flush = () => {
  clearTimeout(timer);
  return write();
};
export async function restore() {
  try {
    const j = JSON.parse((await call('load', { name: 'state.json' })) || '{}');
    if (j.set) S.set = { ...S.set, ...j.set };
    if (Array.isArray(j.pieces)) S.pieces = j.pieces;
  } catch {
    // first run
  }
}

export const piece = (id = S.id) => S.pieces.find((p) => p.id === id);
export const change = (id, o) => {
  S.pieces = S.pieces.map((p) => (p.id === id ? { ...p, ...o } : p));
  save();
  up();
};

const ears = new Map();
const load = async (name) => JSON.parse((await call('load', { name }).catch(() => null)) || 'null');
/** what was heard in a song: notes, pedal, beats; with the big models also its instruments (song) and the singer (voice) */
export async function ear(p) {
  if (ears.has(p.id)) return ears.get(p.id);
  let j;
  if (p.own) {
    j = await fetch(`data/${p.id}.json`).then((r) => r.json());
  } else {
    j = await load(`p/${p.id}/ear.json`);
    if (!j) throw new Error('What was heard in this song is missing. Remove it and add it again.');
    j.song = await load(`p/${p.id}/song.json`);
    if (j.song?.voice) j.voice = (await load(`p/${p.id}/voice.json`))?.notes;
  }
  ears.set(p.id, j);
  if (ears.size > 6) ears.delete(ears.keys().next().value);
  return j;
}
export const forget = (id) => ears.delete(id);
