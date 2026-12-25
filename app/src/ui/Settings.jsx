import { call } from '../io/shell.js';
import { save, up } from '../state.js';
import { lookForUpdate } from './Update.jsx';
import { Button, Choice, I, Row, useS } from './kit.jsx';

const visit = (url) => call('visit', { url });
const Link = ({ to, children }) => (
  <button class="link" onClick={() => visit(to)}>
    {children}
  </button>
);
const MADE = [
  ['Notes and pedal', 'Transkun', 'Yujia Yan, Zhiyao Duan', 'https://github.com/Yujia-Yan/Transkun'],
  ['Beats and bars', 'Beat This!', 'Foscarin, Schlüter, Widmer', 'https://github.com/CPJKU/beat_this'],
  [
    'The full score',
    'Rubato',
    'Tamer, Ebert, Yang, Smith',
    'https://github.com/nctamer/rubato-transcription',
  ],
  [
    'Instruments apart',
    'BS-RoFormer, 53 stems',
    'ZFTurbo and MVSep',
    'https://github.com/ZFTurbo/Music-Source-Separation-Training',
  ],
  ['The singer', 'Basic Pitch', 'Spotify', 'https://github.com/spotify/basic-pitch'],
  ['Engraving', 'Verovio', 'RISM Digital Center', 'https://www.verovio.org'],
  ['The piano', 'Salamander Grand', 'Alexander Holm', 'https://sfzinstruments.github.io/pianos/salamander'],
];

export function Settings({ onTheme }) {
  const s = useS();
  return (
    <main class="home set">
      <header>
        <Button i={I.back} t="Back to the library" onClick={() => up({ view: 'library' })} />
        <h1>Settings</h1>
      </header>
      <div class="lab">Appearance</div>
      <Choice
        v={s.set.theme}
        o={[
          ['light', 'Paper'],
          ['dark', 'Night'],
          ['auto', 'Like the Mac'],
        ]}
        label="Appearance"
        on={(k) => {
          s.set.theme = k;
          save();
          onTheme();
          up();
        }}
      />
      <Row
        t="Look for a new version"
        s={`This is version ${__VERSION__}. Your library stays where it is.`}
        onClick={() => lookForUpdate(true)}
      />
      <h2>What to expect</h2>
      <p>
        The clearer the piano, the better the notes. A piano solo comes out almost complete; in a dense mix a
        few notes hide behind the other instruments.
      </p>
      <p>
        Sometimes a bar line sits on the wrong beat. Open the song, choose “Correct the score” and move it
        with one button.
      </p>
      <p>
        The full score is written from the sound alone. Most of it is right, but it is a very good ear, not
        the composer’s manuscript.
      </p>
      <h2>Made with</h2>
      <dl class="made">
        {MADE.map(([what, name, who, url]) => (
          <div key={name}>
            <dt>{what}</dt>
            <dd>
              <Link to={url}>{name}</Link>
              <small>{who}</small>
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Navazesh is free software under the AGPL-3.0.{' '}
        <Link to="https://github.com/ErfanMoheb/navazesh">Source code on GitHub</Link>
      </p>
    </main>
  );
}
