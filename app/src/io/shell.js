// The only file that talks to the native side. It posts {id, op, ...}; the shell answers with __nativeResolve(id, ok, value).
//
// Events from the shell:
//   __player({id, pos, dur, play, load, rate, err})   while a recording plays
//   __ear({id, step, part})                           while a song is being heard
//   __get({p, what})                                  while the big models are fetched
//   __drop({id, title, artist, dur} | {err})          when a file is dropped on the window
const port = window.webkit?.messageHandlers?.shell;

let count = 0;
const waiting = new Map();
window.__nativeResolve = (id, ok, value) => {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  if (ok) w[0](value);
  else w[1](new Error(value || 'Something went wrong.'));
};

const listeners = new Set();
window.__player = (e) => {
  for (const f of listeners) f(e);
};
export const onPlayer = (f) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** asks the Mac for something. Without a shell (a plain browser) nothing answers; see demo/shell.js for a stand-in */
export const call = (op, o = {}) =>
  port
    ? new Promise((yes, no) => {
        const id = ++count;
        waiting.set(id, [yes, no]);
        port.postMessage(JSON.stringify({ ...o, id, op }));
      })
    : Promise.resolve(null);
