// The desk: sheet music above, the keyboard below, and everything to practise with.
import { call } from '../io/shell.js';
import { clicks, clockOf, events } from '../music/arrange.js';
import { frame } from '../music/fullscore.js';
import { fifthsAfter } from '../music/score.js';
import { arrangement, fullOf, keyName, shiftOf } from '../songs.js';
import { M, touch } from '../sound/piano.js';
import { S, change, ear, piece, save, toast, up } from '../state.js';
import { Edit, Options, Remove } from './Options.jsx';
import { Sheet } from './Sheet.jsx';
import { WriteFull } from './WriteFull.jsx';
import {
  Button,
  Choice,
  I,
  Icon,
  Stepper,
  percent,
  time,
  useEffect,
  useMemo,
  useRef,
  useS,
  useState,
} from './kit.jsx';
import { draw, sizeTo, under } from './roll.js';

const LEVELS = [
  [1, 'Easy'],
  [2, 'Medium'],
  [0, 'Full'],
];
const VIEWS = [
  ['sheet', 'Book'],
  ['both', 'Score and keys'],
  ['roll', 'Keys'],
];
const HANDS = ['Both', 'Right', 'Left'];
const KEYS = [21, 108]; // a whole piano
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ground = () => (document.documentElement.dataset.theme === 'dark' ? '#1c070d' : '#3b0c17');

/** where the sound comes from: [value, long name, short name] */
const sources = (apart) => [
  ['piano', 'The app’s piano', 'Piano'],
  ['all', 'The recording', 'Recording'],
  ...(apart === 'piano'
    ? [
        ['notes', 'Only its piano', 'Its piano'],
        ['band', 'Without its piano, you play', 'Without piano'],
      ]
    : apart
      ? [
          ['notes', 'Without singer and drums', 'Instruments'],
          ['band', 'Only singer and drums', 'Singer, drums'],
        ]
      : []),
];

/** loads the song, then lays it on the desk */
export function Desk() {
  const s = useS();
  const p = piece();
  const [A, setA] = useState(null); // the arrangement
  const [F, setF] = useState(null); // the full score
  const [error, setError] = useState('');
  const corrections = JSON.stringify(p?.opt || {});
  useEffect(() => {
    let gone = false;
    if (p)
      arrangement(p).then(
        (a) => !gone && setA(a),
        (e) => !gone && setError(e.message),
      );
    return () => {
      gone = true;
    };
  }, [p?.id, corrections]);
  useEffect(() => {
    let gone = false;
    setF(null);
    if (p)
      fullOf(p).then(
        (f) => !gone && setF(f),
        () => {},
      );
    return () => {
      gone = true;
    };
  }, [p?.id, s.wrote]);
  useEffect(() => {
    call('awake', { on: true });
    return () => {
      M.leave();
      call('awake', { on: false });
      save();
    };
  }, []);

  if (!p) return null;
  if (A) return <Player p={p} A={A} F={F} s={s} />;
  return (
    <main class="hear">
      <header>
        <Button i={I.back} t="Back to the library" onClick={toLibrary} />
      </header>
      <h1>{p.title}</h1>
      <p class="say">{error || 'One moment…'}</p>
    </main>
  );
}

export const toLibrary = () => {
  M.leave();
  up({ view: 'library', sheet: '', id: null });
};

function Player({ p, A, F, s }) {
  const set = s.set;
  const level = p.lv ?? 1;
  const X = level ? null : F; // the full score, when it is the one on the desk
  const written = level > 0 || !!X;
  const shift = shiftOf(p, A);
  const fifths = level ? fifthsAfter(A.key.f, shift) : X ? X.key : A.key.f;
  const rate = p.rate || 1;
  const hands = p.hands || 0; // 0 both, 1 right, 2 left

  const T = useMemo(() => frame(A, X, clockOf(A), clicks), [A, X]); // bars, beats and seconds
  const notes = useMemo(() => (X ? X.full : events(A, level, shift)), [A, X, level, shift]);
  const heard = useMemo(() => (hands ? notes.filter((n) => n.h === hands - 1) : notes), [notes, hands]);
  const barLines = useMemo(() => Array.from({ length: T.n + 1 }, (_, i) => T.at(i)), [T]);
  const t0 = Math.min(T.t0, A.full[0]?.t ?? 0);
  const t1 = Math.max(
    T.at(T.n),
    A.full.reduce((m, n) => Math.max(m, Math.min(n.e, n.t + 4)), 0),
  );

  const LOOP = X ? 'loopF' : 'loop'; // the full score has bars of its own
  const loop = p[LOOP] && p[LOOP][1] < T.n ? p[LOOP] : null;
  const loopTime = loop ? [T.at(loop[0]), T.at(loop[1] + 1)] : null;
  const marked = loop ? loop.map((x) => x + T.off) : null;

  const put = (o) => change(p.id, o);
  const song = { id: p.id, title: p.title, artist: p.artist };
  const showSheet = written && set.show !== 'roll';
  const showRoll = !written || set.show !== 'sheet';
  const book = showSheet && !showRoll;

  const [parts, setParts] = useState(null); // what the song is made of, when it was taken apart
  const [pages, setPages] = useState(null); // [first page that is open, how many are open, all]
  const [strip, setStrip] = useState(''); // speed | loop | source
  const [, redraw] = useState(0);
  const sheet = useRef(null);
  const canvas = useRef();
  const slider = useRef();
  const barText = useRef();
  const clockText = useRef();
  const sliding = useRef(false);
  const loopStart = useRef(null);
  const opened = useRef(false);
  const picture = useRef(); // what the canvas shows at the moment
  const draws = useRef(0);
  draws.current++;
  const live = useRef({}); // the newest values, for the loop that runs with the screen
  live.current = { notes, hands, loopTime, set, fifths, written, T, t0, t1, slim: book, barLines };

  useEffect(() => {
    if (!p.own) ear(p).then(setParts, () => {});
  }, [p.id, A]);
  const apart = parts?.song && parts.song.kind !== 'solo' ? parts.song.kind : '';

  // the clock of the music hears of everything that changes while it runs
  useEffect(() => {
    M.changed = (e) => {
      if (typeof e === 'string') toast(e);
      redraw((x) => x + 1);
    };
    M.set({ ev: heard, beats: T.beats, t0, t1, loop: loopTime, count: T.count, click: set.click });
    if (opened.current) return;
    opened.current = true;
    M.rate = rate;
    M.go(p.pos > t0 && p.pos < t1 - 2 ? p.pos : loopTime ? loopTime[0] : t0);
    redraw((x) => x + 1);
  }, [heard, T, loop, set.click]);
  useEffect(() => {
    sheet.current?.mark(marked);
  }, [loop, level, shift, X]);

  // runs with the screen: keyboard, lit notes, moving line, slider
  useEffect(() => {
    let id = 0;
    let before = performance.now();
    let practised = 0;
    let last = '';
    let bar = '';
    let clock = '';
    const practise = () => change(p.id, { mins: (piece(p.id)?.mins || 0) + practised / 60000, pos: M.now() });
    const step = () => {
      id = requestAnimationFrame(step);
      const v = live.current;
      const t = M.now();
      const now = performance.now();
      const c = canvas.current;
      const state = `${t} ${draws.current} ${c?.clientWidth} ${c?.clientHeight} ${!!sheet.current} ${document.documentElement.dataset.theme}`;
      if (!M.on && state === last) {
        before = now;
        return; // nothing moves while it is paused, so nothing is drawn
      }
      last = state;
      if (M.on) {
        practised += now - before;
        if (practised > 15000) {
          practise();
          practised = 0;
        }
      }
      before = now;
      if (c) {
        const wait = M.counting();
        const beat = (v.T.beats[Math.min(M._b, v.T.beats.length - 1)]?.len || 0.6) / M.rate;
        const count = wait > 0.05 && M.lead ? clamp(M.count - Math.ceil(wait / beat) + 1, 1, M.count) : '';
        picture.current = {
          slim: v.slim,
          ev: v.notes,
          t,
          lo: KEYS[0],
          hi: KEYS[1],
          bars: v.written ? v.barLines : [],
          names: v.set.names,
          f: v.fifths,
          mute: v.hands ? 2 - v.hands : -1,
          loop: v.loopTime,
          count: String(count),
          deep: ground(),
        };
        draw(sizeTo(c), picture.current);
      }
      if (sheet.current) {
        sheet.current.light(t, M.on || t > v.t0 + 0.05);
        if (M.on) sheet.current.follow(false, t);
        sheet.current.cursor(t);
      }
      if (slider.current && !sliding.current) {
        const q = Math.round(((t - v.t0) / (v.t1 - v.t0)) * 1000);
        if (+slider.current.value !== q) {
          slider.current.value = q;
          slider.current.style.setProperty('--p', q / 10 + '%');
        }
      }
      const b = 'Bar ' + v.T.name(clamp(v.T.barAt(t), 0, v.T.n - 1));
      if (b !== bar && barText.current) barText.current.textContent = bar = b;
      const x = time(t - v.t0);
      if (x !== clock && clockText.current) clockText.current.textContent = clock = x;
    };
    step();
    return () => {
      cancelAnimationFrame(id);
      practise();
    };
  }, [p.id]);

  const barAt = (t) => clamp(T.barAt(t), 0, T.n - 1);
  /** jumps to a moment; while a loop is being chosen, a click chooses its first and then its last bar */
  const go = (t) => {
    if (strip !== 'loop') {
      M.go(t);
      sheet.current?.follow(true, t);
      return;
    }
    const b = barAt(t);
    const a = loopStart.current;
    put({ [LOOP]: a === null ? [b, b] : [Math.min(a, b), Math.max(a, b)] });
    loopStart.current = a === null ? b : null;
  };
  const toggle = () => {
    if (M.on) {
      M.pause();
      put({ pos: M.now() });
      return;
    }
    M.lead = set.count ? 1 : 0;
    M.play(!!set.count).catch(() => toast('The sound did not start. Press play once more.'));
  };
  const show = (x) => {
    loopStart.current = null;
    setStrip(strip === x ? '' : x);
    if (x !== 'loop' || strip === 'loop' || loop) return;
    const b = barAt(M.now());
    put({ [LOOP]: [b, Math.min(T.n - 1, b + 3)] });
  };
  const speed = (r) => {
    r = clamp(Math.round(r * 20) / 20, 0.4, 1);
    put({ rate: r });
    M.speed(r);
  };
  const edge = (i, d) => {
    const l = [...loop];
    l[i] = clamp(l[i] + d, 0, T.n - 1);
    if (l[0] > l[1]) l[1 - i] = l[i];
    put({ [LOOP]: l });
  };

  useEffect(() => {
    const key = (e) => {
      const typing = /INPUT/.test(e.target.tagName) && e.target.type !== 'range';
      if (typing || e.metaKey || e.ctrlKey || S.sheet) return;
      const range = e.target.type === 'range';
      const act = {
        Space: toggle,
        ArrowLeft: !range && (() => go(T.at(clamp(barAt(M.now()) - 1, 0, T.n - 1)))),
        ArrowRight: !range && (() => go(T.at(clamp(barAt(M.now()) + 1, 0, T.n - 1)))),
        PageDown: book && (() => sheet.current?.turn(1)),
        PageUp: book && (() => sheet.current?.turn(-1)),
        KeyL: () => (loop ? put({ [LOOP]: null }) : show('loop')),
        KeyH: () => put({ hands: (hands + 1) % 3 }),
        Minus: () => speed(rate - 0.05),
        Equal: () => speed(rate + 0.05),
      }[e.code];
      if (!act) return;
      e.preventDefault();
      act();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  // the falling notes can be pulled up and down, and a key can be pressed
  const drag = useRef(null);
  const down = (e) => {
    const r = canvas.current.getBoundingClientRect();
    const hit = under(sizeTo(canvas.current), picture.current, e.clientX - r.left, e.clientY - r.top);
    if (hit.key != null) {
      touch(hit.key).catch(() => {});
      return;
    }
    canvas.current.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, t: M.now(), px: hit.px, on: M.on, moved: false };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientY - d.y) > 6) {
      d.moved = true;
      if (d.on) M.pause();
    }
    if (d.moved) M.go(clamp(d.t + (e.clientY - d.y) / d.px, t0, t1 - 0.1));
  };
  const lift = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      toggle();
      return;
    }
    sheet.current?.follow(true, M.now());
    if (d.on) {
      M.lead = 0;
      M.play();
    }
  };

  const from = M.src === 'song' ? M.song?.part || 'all' : 'piano';
  const choices = sources(apart);
  const listen = (k) =>
    M.source(k === 'piano' ? 'piano' : 'song', { ...song, part: k === 'all' || k === 'piano' ? '' : k });
  const loopName = loop && [T.name(loop[0]), T.name(loop[1])];

  return (
    <main class={'desk' + (showSheet && showRoll ? '' : ' one')}>
      <header>
        <Button i={I.back} t="Back to the library" onClick={toLibrary} />
        <h1>
          {p.title}
          <small>
            {p.artist && <span>{p.artist}</span>}
            <span>{X ? X.name : keyName(A.key, shift)}</span>
          </small>
        </h1>
        {written && (
          <Choice
            v={set.show}
            o={VIEWS}
            label="View"
            on={(k) => {
              set.show = k;
              save();
              up();
            }}
          />
        )}
        <Choice
          v={level}
          o={LEVELS}
          label="Version"
          on={(k) => {
            put({ lv: k });
            set.level = k;
            save();
          }}
        />
        <Button i={I.more} t="View, corrections, print and export" onClick={() => up({ sheet: 'options' })} />
      </header>

      <div class="stage">
        {showSheet && (
          <Sheet
            A={A}
            F={X}
            level={level}
            shift={shift}
            names={set.names}
            zoom={set.zoom}
            book={book}
            voice={set.voice !== false}
            api={sheet}
            onPage={(first, open, all) => setPages([first, open, all])}
            onTime={go}
            onReady={() => {
              draws.current++;
              sheet.current?.mark(marked);
              sheet.current?.follow(true, M.now());
            }}
          />
        )}
        {!written && <WriteFull p={p} s={s} />}
        {book && pages && pages[2] > pages[1] && <Pages at={pages} turn={(d) => sheet.current?.turn(d)} />}
        {(showRoll || book) && (
          <canvas
            class={book ? 'roll slim' : 'roll'}
            ref={canvas}
            role="img"
            aria-label="Notes falling on the keys of a piano"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={lift}
            onPointerCancel={() => {
              drag.current = null;
            }}
          />
        )}
      </div>

      <footer>
        {strip === 'speed' && (
          <div class="strip">
            <Button i={I.minus} t="Slower" onClick={() => speed(rate - 0.05)} />
            <input
              type="range"
              min="40"
              max="100"
              step="5"
              value={rate * 100}
              style={`--p:${(rate * 100 - 40) / 0.6}%`}
              aria-label="Speed"
              onInput={(e) => speed(e.target.value / 100)}
            />
            <Button i={I.add} t="Faster" onClick={() => speed(rate + 0.05)} />
          </div>
        )}
        {strip === 'loop' && loop && (
          <div class="strip lo">
            <p>{showSheet ? 'Click the first bar, then the last.' : 'Which bars?'}</p>
            <Stepper
              t="From"
              v={loopName[0]}
              less={() => edge(0, -1)}
              more={() => edge(0, 1)}
              first={!loop[0]}
              last={loop[0] >= T.n - 1}
            />
            <Stepper
              t="to"
              v={loopName[1]}
              less={() => edge(1, -1)}
              more={() => edge(1, 1)}
              first={!loop[1]}
              last={loop[1] >= T.n - 1}
            />
            <button
              class="link"
              onClick={() => {
                put({ [LOOP]: null });
                setStrip('');
              }}
            >
              No loop
            </button>
          </div>
        )}
        {strip === 'source' && (
          <div class="strip src">
            <Choice v={from} o={choices} label="Sound" on={listen} />
          </div>
        )}
        <div class="seek">
          <b ref={barText} />
          <input
            ref={slider}
            type="range"
            min="0"
            max="1000"
            aria-label="Position"
            onPointerDown={() => {
              sliding.current = true;
            }}
            onInput={(e) => {
              e.target.style.setProperty('--p', e.target.value / 10 + '%');
              M.go(t0 + ((t1 - t0) * e.target.value) / 1000);
            }}
            onChange={() => {
              sliding.current = false;
              sheet.current?.follow(true, M.now());
            }}
            onPointerUp={() => {
              sliding.current = false;
            }}
          />
          <b ref={clockText} />
        </div>
        <div class="keys">
          <button aria-expanded={strip === 'speed'} onClick={() => show('speed')}>
            <b>{percent(rate)}</b>
            <small>Speed</small>
          </button>
          <button class={hands ? 'on' : ''} onClick={() => put({ hands: (hands + 1) % 3 })}>
            <b>{HANDS[hands]}</b>
            <small>Hands</small>
          </button>
          <button class="go" aria-label={M.on ? 'Pause' : 'Play'} onClick={toggle}>
            <Icon p={M.on ? I.pause : I.play} s={34} />
          </button>
          <button class={loop ? 'on' : ''} aria-expanded={strip === 'loop'} onClick={() => show('loop')}>
            <b>{!loop ? 'Off' : loop[0] === loop[1] ? loopName[0] : loopName.join(' to ')}</b>
            <small>Loop</small>
          </button>
          <button
            class={from === 'piano' ? '' : 'on'}
            aria-expanded={apart ? strip === 'source' : undefined}
            onClick={() => (apart ? show('source') : listen(from === 'piano' ? 'all' : 'piano'))}
          >
            <b>{choices.find(([k]) => k === from)?.[2]}</b>
            <small>Sound</small>
          </button>
        </div>
      </footer>

      {s.sheet === 'options' && (
        <Options p={p} A={A} F={X} parts={parts} level={level} shift={shift} set={set} put={put} />
      )}
      {s.sheet === 'edit' && <Edit p={p} A={A} put={put} />}
      {s.sheet === 'remove' && <Remove p={p} />}
    </main>
  );
}

function Pages({ at: [first, open, all], turn }) {
  const both = open > 1 && first + 1 < all;
  return (
    <nav class="turn" aria-label="Pages">
      <Button i={I.left} t="Page back" disabled={!first} onClick={() => turn(-1)} />
      <span>{both ? `Pages ${first + 1} and ${first + 2} of ${all}` : `Page ${first + 1} of ${all}`}</span>
      <Button i={I.right} t="Page on" disabled={first + open >= all} onClick={() => turn(1)} />
    </nav>
  );
}
