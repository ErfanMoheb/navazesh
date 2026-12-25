<p align="center">
  <img src="docs/banner.png" width="100%" alt="Navazesh: a sound wave that turns into the first bars of a Chopin nocturne, as the app wrote them down">
</p>

<p align="center">
  <a href="https://github.com/ErfanMoheb/navazesh/releases/latest/download/Navazesh.zip"><b>Download for Mac</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="https://erfanmoheb.github.io/navazesh/"><b>Try it in the browser</b></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#how-it-works">How it works</a>
</p>

You love a piece of piano music and there is no sheet for it, or the sheet is far too hard. Navazesh listens to the recording and writes it
down three times: an easy version for a beginner, a medium one, and the full score with every note. Then it helps you learn it, at your speed.

Everything happens on your Mac. No account, no upload, no subscription.

<p align="center">
  <img src="docs/film.gif" width="100%" alt="The full score of a nocturne opens like a book, the notes light up as they sound, and the same music falls onto the keys">
</p>

## What you get

<table>
  <tr>
    <td width="50%"><img src="docs/easy.png" alt="The easy version: one tune, one simple left hand"></td>
    <td width="50%"><img src="docs/full.png" alt="The full score of the same nocturne, spread over two pages"></td>
  </tr>
  <tr>
    <td><b>Easy and medium.</b> The tune stays, the left hand becomes simple, the rhythm becomes readable. If you like, it even moves to a key with fewer black keys.</td>
    <td><b>Full.</b> Bars, two hands, voices, ties, triplets, grace notes, clef changes: laid out like a printed book, with pages that turn by themselves.</td>
  </tr>
  <tr>
    <td><img src="docs/both.png" alt="Score above, falling notes and a keyboard below"></td>
    <td><img src="docs/along.png" alt="Choosing what to hear: the piano of the app, the recording, only its piano, or everything without its piano"></td>
  </tr>
  <tr>
    <td><b>See which key.</b> The notes fall onto the keyboard, gold for the right hand and blue for the left. Slow it down, loop two bars, practise one hand.</td>
    <td><b>Play along.</b> The piano is taken out of the recording, so the orchestra or the band waits for you. A singer gets a line above the piano.</td>
  </tr>
</table>

And the rest: a sampled concert grand, the score moving in time with the original recording, a metronome, note names, a night mode, printing and
PDF, MusicXML for MuseScore, Dorico or Sibelius, and MIDI.

## Install

You need a Mac with Apple silicon and macOS 15 or newer.

1. [Download Navazesh.zip](https://github.com/ErfanMoheb/navazesh/releases/latest/download/Navazesh.zip), open it, and move Navazesh to Applications.
2. Open it. This is a free project without a paid Apple developer account, so macOS stops it the first time.
   Go to **System Settings → Privacy & Security**, scroll down, and press **Open Anyway**. You do this once.
3. Drop a recording on the window.

Easy and medium work right away. For the full score, for songs with other instruments, and for the large piano, press **Get the studio kit** in the
app. It fetches 1.1 GB once and keeps 0.7 GB.

New versions install from inside the app. Each one is signed, and the app checks the signature before it changes anything.

## How good is it?

<p align="center">
  <img src="docs/bach.png" width="100%" alt="The first twelve bars of Bach's Prelude in C, written by the app, with the two held voices of the left hand">
</p>

This is Bach's Prelude in C, written by the app from [a recording by Kimiko Ishizaka](https://welltemperedclavier.org) and not touched afterwards. Set
against the edition in [music21](https://github.com/cuthbertLab/music21), all of its 533 notes are in the right place, with the two held voices in the
left hand and all. There is one note too many, and one bar that the pianist plays and the edition leaves out.

Not everything comes out like that. In the Chopin nocturne, where the pianist stretches time freely, 62 of the 71 bars add up exactly; the others need
a look. A piano inside an orchestra is written well enough to play from. In a loud band, expect a sketch. A clear recording of a piano alone is
always the best start, and the easy and medium versions suffer least, because they leave the difficult places out.

On a MacBook Air with M3, the nocturne (four and a half minutes of music) took six and a half minutes from the drop to the finished full score.

## How it works

<p align="center">
  <img src="docs/how-it-works.svg" width="100%" alt="A recording is taken apart when there is more than a piano in it; its notes, beats and singer are heard; an arranger writes the easy and medium versions, a score model writes the full one">
</p>

- **Listening.** [Transkun 2](https://github.com/Yujia-Yan/Transkun) finds the notes and the pedal, [Beat This!](https://github.com/CPJKU/beat_this)
  the beats. Both are Python projects; here they are ONNX graphs with the decoding rewritten in C++ ([engine](engine)).
- **Taking a song apart.** A 53-stem BS-RoFormer runs on the GPU through Core ML. It was rewritten so that 16-bit numbers are enough,
  which makes it small and fast ([models/export_stems.py](models/export_stems.py), [mac/Stems.swift](mac/Stems.swift)).
- **Arranging.** The easy and medium versions are not a model. They are made by rules: find the pulse, the bar line, the key, the tune and the harmony,
  then write what two hands of that level can play ([app/src/music/arrange.js](app/src/music/arrange.js)).
- **The full score.** [Rubato](https://github.com/nctamer/rubato-transcription) (NeurIPS 2026) reads 40 seconds at a time and writes a text of bars and
  note values. Navazesh joins the windows, repairs bars that do not add up, compares every note with what was heard, finds the voices and
  writes MusicXML ([app/src/music/fullscore.js](app/src/music/fullscore.js)).
- **Engraving** is by [Verovio](https://www.verovio.org).

The large models are not in this repository and not in the app. It fetches them from the pages of the people who made them, only the parts it
needs, and lays the numbers out for ONNX Runtime and Core ML on your Mac. Every finished file has to match a known SHA-256. How that works is
described in [models](models).

## Build it yourself

```sh
git clone https://github.com/ErfanMoheb/navazesh.git
cd navazesh
mac/build.sh          # needs Xcode and Node 20 or newer; the app lands in build/
```

The pages run in any browser too, with a small stand-in for the Mac behind them:

```sh
cd app
npm ci
npm test
npm run demo          # http://localhost:8080, with the nocturne and two more pieces
```

```
app/       the pages: library, desk, arranger, full score, piano (JavaScript, Preact)
engine/    from sound to notes, beats, singer and score text (C++, ONNX Runtime)
mac/       the window, the player, taking songs apart, the studio kit, updates (Swift)
models/    how the models were converted, and the recipes for the studio kit (Python)
scripts/   how the piano samples were packed
```

## Privacy

Recordings, scores and notes about your practice stay in `~/Library/Application Support/io.github.erfanmoheb.navazesh`. The app talks to GitHub for
two things: to see whether there is a new version, and to fetch the studio kit when you ask for it. There is no tracking.

Please only write down music that you may write down. A score of a song belongs to the people who wrote the song.

## The name

*Navāzesh* (نوازش) is Persian for a caress. It shares its root with the word for playing an instrument.

## Thanks

To the people behind Rubato, Transkun, Beat This!, Basic Pitch, MVSep Mega, the Salamander Grand Piano, Verovio, ONNX Runtime, and to the pianists
whose recordings are in the public domain. The full list with licences is in [THIRD_PARTY.md](THIRD_PARTY.md).

## Licence

Navazesh is free software under the [GNU Affero General Public License 3.0](LICENSE). © 2026 Erfan Mohebolkhames
