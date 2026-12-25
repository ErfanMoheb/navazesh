"""
The small piano that comes with the app, from the Salamander Grand Piano (Alexander Holm, CC BY 3.0): three strengths,
one key out of three, mono. The app spreads the keys from left to right itself (app/src/sound/piano.js).

    npm install @audio-samples/piano-velocity{4,8,12}
    python3 piano_small.py <folder with node_modules/@audio-samples> <out>/piano.json
"""

import base64
import glob
import json
import os
import re
import subprocess
import sys

N = 'C Cs D Ds E F Fs G Gs A As B'.split()
R = {}
for v, vel in ((4, 40), (8, 61), (12, 92)):
    o = {}
    for f in sorted(glob.glob(f'{sys.argv[1]}/node_modules/@audio-samples/piano-velocity{v}/audio/*.ogg')):
        k = os.path.basename(f).split('v')[0].replace('#', 's')
        m = re.match(r'([A-G]s?)(\d)$', k)
        if not m:
            print('?', f)
            continue
        p = N.index(m[1]) + 12 * (int(m[2]) + 1)
        d = 6 if p < 60 else 5 if p < 72 else 3.6 if p < 84 else 2.4
        o[k] = base64.b64encode(
            subprocess.run(
                [
                    'ffmpeg',
                    '-v',
                    'error',
                    '-i',
                    f,
                    '-af',
                    f'afade=t=out:st={d - 1.2}:d=1.2',
                    '-t',
                    str(d),
                    '-ac',
                    '1',
                    '-ar',
                    '44100',
                    '-c:a',
                    'libmp3lame',
                    '-b:a',
                    '64k',
                    '-f',
                    'mp3',
                    '-map_metadata',
                    '-1',
                    '-',
                ],
                capture_output=True,
                check=True,
            ).stdout
        ).decode()
    R[vel] = o
    print(vel, len(o))
json.dump(R, open(sys.argv[2], 'w'), separators=(',', ':'))
