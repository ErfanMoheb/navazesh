// The first screen: a place to drop a recording, and everything that was written so far.
import { call } from '../io/shell.js';
import { KIT_SIZE, busyPart, kitGet, kitStop, next, open, pick, remove } from '../songs.js';
import { toast, up } from '../state.js';
import { Button, I, Icon, Progress, percent, time, useLayoutEffect, useRef, useS } from './kit.jsx';
import { sizeTo, still } from './roll.js';

/** the first notes of a song, as they fall on the keys */
function Thumb({ p }) {
  const canvas = useRef();
  useLayoutEffect(() => {
    const paint = () => still(sizeTo(canvas.current), p.th);
    paint();
    const o = new ResizeObserver(paint);
    o.observe(canvas.current);
    return () => o.disconnect();
  }, [p.th]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

function Song({ p, busy }) {
  const on = busy?.id === p.id && !busy.full;
  const about = p.err
    ? p.err
    : on
      ? 'Being written'
      : p.todo
        ? 'In the queue'
        : [
            p.artist,
            p.dur && time(p.dur),
            p.key,
            p.mins >= 1 && `${Math.round(p.mins)} min practised`,
          ].filter(Boolean);
  const press = () => {
    if (on) up({ view: 'hearing' });
    else if (p.err) next(p.id);
    else if (p.todo) toast('It is in the queue and starts by itself.');
    else open(p.id);
  };
  return (
    <li>
      <button class={'song' + (p.err ? ' bad' : '')} onClick={press}>
        <span class="pic">
          <Thumb p={p} />
          {on && <i style={`width:${busyPart(busy) * 100}%`} />}
        </span>
        <b>{p.title}</b>
        <small>{Array.isArray(about) ? about.map((x) => <span key={x}>{x}</span>) : about}</small>
      </button>
      {p.err && (
        <span class="two">
          <button onClick={() => next(p.id)}>Try again</button>
          <button onClick={() => remove(p.id)}>Remove</button>
        </span>
      )}
    </li>
  );
}

const APP = 'https://github.com/ErfanMoheb/navazesh';

/* a recording that turns into notes: the picture on the drop zone */
const WAVE = Array.from({ length: 46 }, (_, i) => {
  const swell = Math.sin((i / 46) * Math.PI) * 0.75 + 0.25;
  return (0.35 + 0.65 * Math.abs(Math.sin(i * 1.9) * Math.cos(i * 0.61))) * swell;
});
const LINE = 13; // from one line of the staff to the next
const spot = (n) => 101 - (n * LINE) / 2; // 0 is the lowest line
/** notes under one beam: where they begin, and how high they are */
const TUNE = [
  [446, [1, 3, 2, 4]],
  [554, [5, 7, 6, 8]],
  [668, [3, 1, 2, 0]],
  [776, [4, 6, 5, 7]],
];
function Beamed({ x, notes }) {
  const at = notes.map((n, i) => [x + i * 24, spot(n)]);
  const stemUp = notes.reduce((a, b) => a + b, 0) / notes.length < 4;
  const side = stemUp ? 7.4 : -7.4;
  const end = stemUp ? Math.min(...at.map((a) => a[1])) - 38 : Math.max(...at.map((a) => a[1])) + 38;
  const slope = Math.max(-5, Math.min(5, (at[3][1] - at[0][1]) / 3));
  const beam = (i) => end + (slope * (i - 1.5)) / 1.5;
  const thick = stemUp ? 5.4 : -5.4;
  return (
    <g class="note">
      {at.map(([a, b], i) => (
        <g key={a}>
          <ellipse cx={a} cy={b} rx="8.2" ry="5.9" transform={`rotate(-22 ${a} ${b})`} />
          <path d={`M${a + side} ${b}V${beam(i)}`} />
        </g>
      ))}
      <path
        class="beam"
        d={`M${at[0][0] + side} ${beam(0)}L${at[3][0] + side} ${beam(3)}v${thick}L${at[0][0] + side} ${beam(0) + thick}z`}
      />
    </g>
  );
}
const Picture = () => (
  <svg class="score" viewBox="0 0 900 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {[0, 2, 4, 6, 8].map((n) => (
      <path key={n} d={`M330 ${spot(n)}H900`} class="staff" />
    ))}
    <path d={`M650 ${spot(0)}V${spot(8)}M868 ${spot(0)}V${spot(8)}`} class="staff" />
    {WAVE.map((v, i) => (
      <rect
        key={i}
        x={22 + i * 9}
        y={75 - v * 56}
        width="4"
        height={v * 112}
        rx="2"
        class="wave"
        opacity={i < 34 ? 1 : Math.max(0, 1 - (i - 33) / 12)}
      />
    ))}
    {TUNE.map(([x, notes]) => (
      <Beamed key={x} x={x} notes={notes} />
    ))}
  </svg>
);

function Kit({ s }) {
  return (
    <section class="kit">
      <h2>Add the studio kit</h2>
      <p>
        Takes the piano and the singer out of a full band, writes the complete score of both hands, and plays
        it on a concert grand. The models come straight from the people who made them and are laid out for
        your Mac: {KIT_SIZE[0]} once, {KIT_SIZE[1]} on disk.
      </p>
      {s.kitAt ? (
        <div class="getting">
          <Progress v={s.kitAt.p} />
          <span>
            {percent(s.kitAt.p)} {s.kitAt.what}
          </span>
          <button class="link" onClick={kitStop}>
            Pause
          </button>
        </div>
      ) : (
        <button class="cta" onClick={kitGet}>
          Get the kit
        </button>
      )}
    </section>
  );
}

export function Library() {
  const s = useS();
  const songs = [...s.pieces].sort((a, b) => (b.at || 0) - (a.at || 0));
  return (
    <main class="home">
      <header>
        <h1>
          Navazesh <span lang="fa">نوازش</span>
        </h1>
        <Button i={I.settings} t="Settings" onClick={() => up({ view: 'settings' })} />
      </header>
      {window.__demo ? (
        <button class="drop" onClick={() => call('visit', { url: APP })}>
          <Picture />
          <span>
            <b>This is the demo</b>
            <small>Open a piece below. The Mac app writes down your own recordings.</small>
            <i>Get the Mac app</i>
          </span>
        </button>
      ) : (
        <button class="drop" onClick={pick}>
          <Picture />
          <span>
            <b>Drop a recording here</b>
            <small>It listens, then writes sheet music for your piano: easy, medium and full.</small>
            <i>
              <Icon p={I.add} />
              Choose a file
            </i>
          </span>
        </button>
      )}
      {(s.kit === 'miss' || s.kitAt) && <Kit s={s} />}
      <ul class="songs">
        {songs.map((p) => (
          <Song key={p.id} p={p} busy={s.busy} />
        ))}
      </ul>
      <p class="say">
        {s.kit === 'have'
          ? 'Piano solos come out best. In songs with a band or a singer, the piano is taken out first.'
          : 'Made for piano and instrumental music. With the studio kit it also takes songs with a band and a singer.'}{' '}
        Everything happens on this Mac.
      </p>
    </main>
  );
}
