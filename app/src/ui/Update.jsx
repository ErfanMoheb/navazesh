// A new version: the app looks when it is opened, a window offers it, and the native side fetches and installs it (mac/Update.swift).
import { call } from '../io/shell.js';
import { S, toast, up } from '../state.js';
import { Progress, h } from './kit.jsx';

let asked = false; // the button in the settings was pressed, so "nothing new" is worth saying too
let later = '';
/** looks for a new version. loud: also says when there is none */
export const lookForUpdate = (loud) => {
  asked = !!loud;
  if (loud) toast('Looking for a new version…');
  call('updCheck').catch(() => {});
};
/** e: {s: 'same' | 'new' | 'get' | 'restart' | 'fail', version, notes, p, msg} */
window.__upd = (e) => {
  if (e.s === 'same') return asked && toast('You have the newest version.');
  if (e.s === 'fail') {
    const trying = S.update?.s === 'get';
    up({ update: null });
    return (asked || trying) && toast(e.msg);
  }
  if (e.s === 'new' && !asked && later === e.version) return undefined;
  return up({ toast: '', update: { ...S.update, ...e } });
};
window.__look = () => lookForUpdate(true); // from the menu of the app

export function Update({ u }) {
  if (!u) return null;
  const busy = u.s !== 'new';
  return (
    <div class="veil">
      <section class="panel new" role="dialog" aria-label="Update">
        <h2>
          {busy
            ? u.s === 'get'
              ? 'Getting the new version…'
              : 'Opening the new version…'
            : 'A new version is here'}
        </h2>
        {busy ? (
          <Progress v={u.s === 'get' ? u.p || 0 : 1} />
        ) : (
          <>
            <p>
              Version {u.version}. You have {__VERSION__}.
            </p>
            {u.notes && <p class="say">{u.notes}</p>}
            <button class="cta" onClick={() => call('updInstall')}>
              Update
            </button>
            <button
              class="quiet"
              onClick={() => {
                later = u.version;
                up({ update: null });
              }}
            >
              Later
            </button>
          </>
        )}
      </section>
    </div>
  );
}
