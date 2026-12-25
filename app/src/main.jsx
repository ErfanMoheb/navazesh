// Navazesh: hear a song, play it on your piano. The pages of the Mac app; the native side is in ../../mac.
import { render } from 'preact';
import { call } from './io/shell.js';
import { arrangement, keyName, kit, open, resume, add } from './songs.js';
import { M } from './sound/piano.js';
import { S, change, flush, piece, restore, up } from './state.js';
import { Desk, toLibrary } from './ui/Desk.jsx';
import { Hearing } from './ui/Hearing.jsx';
import { Library } from './ui/Library.jsx';
import { Settings } from './ui/Settings.jsx';
import { Update, lookForUpdate } from './ui/Update.jsx';
import { useEffect, useS } from './ui/kit.jsx';
import { redo, thumb } from './ui/roll.js';

/** the piece that comes with the app: recorded by Frank Levy for Musopen, in the public domain */
const CHOPIN = {
  id: 'nocturne',
  own: true,
  title: 'Nocturne in E-flat major, Op. 9 No. 2',
  artist: 'Frédéric Chopin',
  at: 0,
  lv: 1,
  rate: 1,
  opt: { move: 2 }, // the first bar begins half a bar later than it was heard
};

function theme() {
  const night = matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = S.set.theme === 'dark' || (S.set.theme === 'auto' && night);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  redo();
  call('theme', { dark }).catch(() => {});
}

const VIEWS = { library: Library, hearing: Hearing, desk: Desk, settings: Settings };
function Root() {
  const s = useS();
  useEffect(() => scrollTo(0, 0), [s.view]);
  const View = VIEWS[s.view] || Library;
  return (
    <>
      <View key={s.view === 'desk' ? s.id : s.view} onTheme={theme} />
      <Update u={s.update} />
      {s.toast && (
        <div class="toast" role="status">
          {s.toast}
        </div>
      )}
    </>
  );
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !S.sheet && S.view !== 'library') toLibrary();
});
addEventListener('pagehide', () => {
  if (S.view === 'desk') change(S.id, { pos: M.now() });
  flush();
});
document.addEventListener('visibilitychange', () => document.hidden && flush());
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);

window.__app = { S, M, open, add, up }; // for the tests

await restore();
if (!piece(CHOPIN.id)) S.pieces = [...S.pieces, CHOPIN];
const chopin = piece(CHOPIN.id);
if (!chopin.th) {
  try {
    const A = await arrangement(chopin);
    Object.assign(chopin, { th: thumb(A), key: keyName(A.key), dur: A.full.at(-1).e, bars: A.bars });
  } catch (e) {
    console.error(e);
  }
}
theme();
S.ready = true;
render(<Root />, document.getElementById('app'));
document.fonts?.ready.then(redo).catch(() => {});
call('ready');
kit();
resume();
setTimeout(lookForUpdate, 1500);
