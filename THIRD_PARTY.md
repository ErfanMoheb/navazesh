# What Navazesh stands on

Navazesh is written by Erfan Mohebolkhames and is free software under the [AGPL-3.0](LICENSE).
It would not exist without the work below. Thank you.

## Models that come with the app

| Model | What it does here | By | Licence |
| --- | --- | --- | --- |
| [Transkun 2](https://github.com/Yujia-Yan/Transkun) | hears every note: when it begins, when it ends, how strong | Yujia Yan, Zhiyao Duan | MIT |
| [Beat This!](https://github.com/CPJKU/beat_this) | hears beats and bar lines | Francesco Foscarin, Jan Schlüter, Gerhard Widmer | MIT |
| [Basic Pitch](https://github.com/spotify/basic-pitch) | hears the melody of a singer | Spotify | Apache-2.0 |

They are converted to ONNX by the scripts in [models](models). The numbers are the same.

## The studio kit

These are too large to come with the app, so it fetches them when you ask for them, from the pages of the people who made them.

| Model | What it does here | By | Licence |
| --- | --- | --- | --- |
| [Rubato](https://github.com/nctamer/rubato-transcription) | writes the full score | Nazif Can Tamer, Victoria Ebert, Guang Yang, Noah A. Smith | AGPL-3.0, code and weights |
| [MVSep Mega](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21), a BS-RoFormer | takes a song apart into its instruments | Roman Solovyev (ZFTurbo) and MVSep | code MIT; no licence is stated for the weights, so they are not handed on here |
| [Salamander Grand Piano](https://sfzinstruments.github.io/pianos/salamander) | the sound of the piano: sixteen strengths, recorded on a Yamaha C5 | Alexander Holm | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), repacked without changes to the sound |

A smaller selection of the Salamander samples, three strengths in mono, comes with the app (`app/public/data/piano.json`).

`app/src/music/fullscore.js` turns what Rubato writes into bars and voices. How it finds the voices follows the converter that comes with Rubato.

## Recordings

| Recording | Played by | From | Status |
| --- | --- | --- | --- |
| Chopin, Nocturne in E-flat major, Op. 9 No. 2 | Frank Levy | [Musopen](https://musopen.org), via Wikimedia Commons | public domain |
| Bach, Prelude in C major, BWV 846 | Kimiko Ishizaka | [Open Well-Tempered Clavier](https://welltemperedclavier.org), via Wikimedia Commons | CC0 |
| Rachmaninoff, Piano Concerto No. 2, second movement | performers not named | [Musopen](https://musopen.org), via Wikimedia Commons | public domain |

The nocturne comes with the app. The other two are only in the demo.

## Code

| Project | Licence |
| --- | --- |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime), Microsoft | MIT |
| [Verovio](https://www.verovio.org), RISM Digital Center: engraves the notes | LGPL-3.0, used unchanged as `verovio.js` in the app |
| [Preact](https://preactjs.com), Jason Miller | MIT |
| [esbuild](https://esbuild.github.io), Evan Wallace: only to build | MIT |

## Fonts

| Font | Licence |
| --- | --- |
| Tinos, The Tinos Project Authors | SIL Open Font License 1.1 |
| Noto Naskh Arabic, The Noto Project Authors | SIL Open Font License 1.1 |

## Notices

Transkun, Copyright (c) 2021 Yujia Yan<br>
Beat This!, Copyright (c) 2024 Institute of Computational Perception, JKU Linz, Austria<br>
ONNX Runtime, Copyright (c) Microsoft Corporation<br>
Preact, Copyright (c) 2015-present Jason Miller<br>
Music-Source-Separation-Training, Copyright (c) 2024 Roman Solovyev (ZFTurbo)

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Basic Pitch, Copyright 2022 Spotify AB, is under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).
The LGPL-3.0 adds permissions to the GPL-3.0, whose text is part of the [AGPL-3.0](LICENSE) in all but section 13; both are at [gnu.org/licenses](https://www.gnu.org/licenses/).

Fonts:

```
Copyright 2026 The Tinos Project Authors (https://github.com/googlefonts/tinos)
Copyright 2022 The Noto Project Authors (https://github.com/notofonts/arabic)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
