// While a song is being heard: what happens, how far it is, how long it still takes.
import { busyPart, cancel } from '../songs.js';
import { piece, up } from '../state.js';
import { Button, I, Icon, percent, useEffect, useS, useState } from './kit.jsx';

const SOLO = [
  ['Opening the recording', 1],
  ['Listening for every note', 2],
  ['Finding the beat', 3],
  ['Writing the easy and the medium version', 4],
];
const BAND = [
  ['Opening the recording', 1],
  ['Taking the instruments and the singer apart', 5],
  ['Listening for every note', 2],
  ['Finding the beat and the melody of the singer', 3],
  ['Writing the easy and the medium version', 4],
];
const isBlack = (i) => [0, 1, 3, 4, 5].includes(i % 7);
const left = (seconds) =>
  seconds > 75
    ? `about ${Math.round(seconds / 60)} minutes left`
    : seconds > 25
      ? 'less than a minute left'
      : 'almost done';

export function Hearing() {
  const s = useS();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const b = s.busy;
  const p = b && piece(b.id);
  if (!p) return <main class="hear" />;

  const at = busyPart(b);
  const passed = b.t0 ? (performance.now() - b.t0) / 1000 : 0;
  const rest = passed && at - b.k0 > 0.05 ? (passed * (1 - at)) / (at - b.k0) : 0;
  const steps = s.kit === 'have' ? BAND : SOLO;
  const now = Math.max(
    0,
    steps.findIndex(([, n]) => n === (b.step === 6 ? 3 : b.step)),
  );
  return (
    <main class="hear">
      <header>
        <Button i={I.back} t="Back to the library" onClick={() => up({ view: 'library' })} />
      </header>
      <h1>{p.title}</h1>
      <div
        class="kb"
        role="progressbar"
        aria-valuenow={Math.round(at * 100)}
        aria-valuemin="0"
        aria-valuemax="100"
      >
        {Array.from({ length: 28 }, (_, i) => (
          <i key={i} class={(i / 28 < at ? 'on' : '') + (isBlack(i) && i < 27 ? ' b' : '')} />
        ))}
      </div>
      <p class="big" aria-live="polite">
        {percent(at)}
        {rest > 4 && <small>{left(rest)}</small>}
      </p>
      <ol>
        {steps.map(([t], i) => (
          <li key={t} class={i < now ? 'did' : i === now ? 'now' : ''}>
            {i < now ? <Icon p={I.check} s={20} /> : <em>{i + 1}</em>}
            {t}
          </li>
        ))}
      </ol>
      <p class="say">
        Everything happens on this Mac and your file stays here. You can go back to the library, it goes on by
        itself.
      </p>
      <button class="quiet" onClick={cancel}>
        {b.again ? 'Stop, and keep the version from before' : 'Stop'}
      </button>
    </main>
  );
}
