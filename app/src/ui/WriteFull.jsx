// The full version before its score exists: says what is missing, and writes it.
import { cancel, kitGet, write } from '../songs.js';
import { change } from '../state.js';
import { Progress, percent, useEffect } from './kit.jsx';

export function WriteFull({ p, s }) {
  const b = s.busy;
  const mine = b?.full && b.id === p.id;
  const error = p.fullErr && p.fullErr !== 'stop' ? p.fullErr : '';
  useEffect(() => {
    if (!b && !p.fullErr && !p.own && s.kit === 'have') write(p.id);
  }, [p.id, !!b, s.kit]);
  return (
    <div class="whole">
      {mine ? (
        <>
          <b>Writing the full score, {percent(b.part)}</b>
          <Progress v={b.part} />
          <p>Every note of both hands, the way it was played. Until then the notes fall on the keys.</p>
          <button class="link" onClick={cancel}>
            Stop
          </button>
        </>
      ) : b ? (
        <p>Another song is at work. This one is next.</p>
      ) : s.kit === 'have' ? (
        <>
          <p>{error || 'The full score of this song is not written yet.'}</p>
          <button
            class="cta"
            onClick={() => {
              change(p.id, { fullErr: '' });
              write(p.id, true);
            }}
          >
            Write the full score
          </button>
        </>
      ) : s.kitAt ? (
        <>
          <b>Getting the studio kit, {percent(s.kitAt.p)}</b>
          <Progress v={s.kitAt.p} />
        </>
      ) : (
        <>
          <p>The full score is written by the studio kit. It is fetched once and stays on this Mac.</p>
          <button class="cta" onClick={kitGet}>
            Get the kit
          </button>
        </>
      )}
    </div>
  );
}
