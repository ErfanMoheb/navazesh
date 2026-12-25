// The panels over the desk: what is shown, print and export, corrections, removing a song.
import { saveMidi, saveXml } from '../io/export.js';
import { print } from '../io/print.js';
import { keyName, rehear, remove, shiftOf } from '../songs.js';
import { M } from '../sound/piano.js';
import { S, save, toast, up } from '../state.js';
import { verovio } from './Sheet.jsx';
import { Choice, Panel, Row, Stepper, Switch, percent, useState } from './kit.jsx';

const PARTS = {
  keys: 'piano and keyboards',
  vocal: 'singer',
  strings: 'strings',
  guitar: 'guitar',
  bass: 'bass',
  drums: 'drums',
  rest: 'other',
};
const madeOf = (share) =>
  Object.keys(PARTS)
    .filter((k) => share[k] >= 0.03)
    .sort((a, b) => share[b] - share[a])
    .map((k) => `${PARTS[k]} ${percent(share[k])}`)
    .join(', ');

export function Options({ p, A, F, parts, level, shift, set, put }) {
  const [printing, setPrinting] = useState(false);
  const written = level > 0 || !!F;
  const share = parts?.song?.share;
  const easier = shiftOf({ ...p, easy: true, lv: 1 }, A);
  const keep = (o) => {
    Object.assign(set, o);
    save();
    up();
  };
  const score = {
    F,
    level,
    shift,
    voice: set.voice !== false,
    title: p.title,
    artist: p.artist,
    sung: parts?.voice,
  };
  const exportAs = (f) =>
    f(A, score).then(
      (ok) => ok && up({ sheet: '' }),
      (e) => toast(e.message),
    );
  const paper = async () => {
    setPrinting(true);
    const version = F ? 'Full score' : level === 1 ? 'Easy version' : 'Medium version';
    try {
      await print(verovio, A, {
        ...score,
        names: set.names,
        line: [p.artist, version, keyName(A.key, shift)].filter(Boolean).join(', '),
      });
      up({ sheet: '' });
    } catch (e) {
      toast(e.message || 'It could not be printed.');
    }
    setPrinting(false);
  };
  return (
    <Panel t="Score and view">
      {!p.own && S.kit === 'have' && (
        <>
          <div class="lab">Write the notes from</div>
          <Choice
            v={p.like || ''}
            o={[
              ['', 'Automatic'],
              ['piano', 'The piano'],
              ['band', 'The band'],
              ['all', 'Everything'],
            ]}
            label="Write the notes from"
            on={(k) => k !== (p.like || '') && rehear(p.id, k)}
          />
          {share ? (
            <p class="say">In this song: {madeOf(share)}.</p>
          ) : (
            <Row
              t="Take the instruments apart"
              s="This song was heard before the studio kit came. It is heard once more, more closely."
              onClick={() => rehear(p.id, '')}
            />
          )}
        </>
      )}
      <Switch
        t="Note names"
        s="C, D, E next to every note"
        v={set.names}
        on={() => keep({ names: !set.names })}
      />
      {easier !== 0 && (
        <Switch
          t="Easier key"
          s={`${keyName(A.key, easier)} in place of ${keyName(A.key)}, with far fewer black keys`}
          v={p.easy}
          on={() => put({ easy: !p.easy })}
        />
      )}
      {F?.song?.length > 0 && (
        <Switch
          t="Line of the singer"
          s="The melody that is sung, above the piano"
          v={set.voice !== false}
          on={() => keep({ voice: set.voice === false })}
        />
      )}
      <Switch t="Metronome" v={set.click} on={() => keep({ click: !set.click })} />
      <Switch
        t="Count in"
        s={`${A.bpb} beats before it starts`}
        v={set.count}
        on={() => keep({ count: !set.count })}
      />
      <Stepper
        t="Size of the notes"
        v={percent(set.zoom)}
        less={() => keep({ zoom: Math.max(0.7, +(set.zoom - 0.1).toFixed(1)) })}
        more={() => keep({ zoom: Math.min(1.6, +(set.zoom + 0.1).toFixed(1)) })}
        first={set.zoom <= 0.7}
        last={set.zoom >= 1.6}
      />
      <Row t="Correct the score" s="Title, bar lines and beats" onClick={() => up({ sheet: 'edit' })} />
      <Row
        t={printing ? 'Getting ready…' : 'Print or save as PDF'}
        s={written ? 'This version, on A4' : 'The full score has to be written first'}
        disabled={!written || printing}
        onClick={paper}
      />
      {written && (
        <>
          <Row
            t="Export for MuseScore"
            s="MusicXML opens in MuseScore, Sibelius, Finale and Dorico"
            onClick={() => exportAs(saveXml)}
          />
          <Row t="Export MIDI" s="For a digital piano or a music studio" onClick={() => exportAs(saveMidi)} />
        </>
      )}
      {!p.own && <Row t="Remove this song" onClick={() => up({ sheet: 'remove' })} />}
    </Panel>
  );
}

export function Edit({ p, A, put }) {
  const o = p.opt || {};
  const correct = (x) => put({ opt: { ...o, ...x }, loop: null });
  const move = (d) => correct({ move: ((o.move || 0) + d + A.bpb) % A.bpb });
  return (
    <Panel t="Correct the score">
      <label class="field">
        <span>Title</span>
        <input
          value={p.title}
          maxLength={80}
          onChange={(e) => put({ title: e.target.value.trim() || p.title })}
        />
      </label>
      <p class="say">
        Switch the metronome on and listen: its louder click belongs on the first beat of every bar.
        {!(p.lv ?? 1) &&
          ' These corrections change the easy and the medium version. The full score stays as it was heard.'}
      </p>
      <div class="lab">Beats in a bar</div>
      <Choice
        v={A.bpb}
        o={[
          [2, '2'],
          [3, '3'],
          [4, '4'],
        ]}
        label="Beats in a bar"
        on={(k) => correct({ bpb: k, move: 0 })}
      />
      <div class="lab">The bar begins</div>
      <div class="two">
        <button onClick={() => move(-1)}>One beat earlier</button>
        <button onClick={() => move(1)}>One beat later</button>
      </div>
      <div class="lab">A beat is divided into</div>
      <Choice
        v={A.div}
        o={[
          [2, 'Two'],
          [3, 'Three'],
        ]}
        label="A beat is divided into"
        on={(k) => correct({ div: k })}
      />
      <div class="lab">Pace of the beats</div>
      <Choice
        v={o.tempo || 1}
        o={[
          [2, 'Half'],
          [1, 'Automatic'],
          [0.5, 'Double'],
        ]}
        label="Pace of the beats"
        on={(k) => correct({ tempo: k === 1 ? 0 : k, move: 0 })}
      />
      <button
        class="quiet"
        disabled={!Object.values(o).some(Boolean)}
        onClick={() => put({ opt: {}, loop: null })}
      >
        Back to automatic
      </button>
    </Panel>
  );
}

export function Remove({ p }) {
  return (
    <Panel t="Remove this song?">
      <p>“{p.title}” and its scores leave the library. Your own file stays where it is.</p>
      <button
        class="cta"
        onClick={() => {
          M.leave();
          up({ view: 'library', sheet: '', id: null });
          remove(p.id);
        }}
      >
        Remove
      </button>
      <button class="quiet" onClick={() => up({ sheet: '' })}>
        Keep it
      </button>
    </Panel>
  );
}
