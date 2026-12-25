"""The Salamander Grand Piano (Alexander Holm, CC BY 3.0) for the studio kit: sixteen strengths, thirty keys, stereo, as published.

    npm install @audio-samples/piano-velocity{1..16}
    python3 piano.py <folder with node_modules/@audio-samples> <out>/piano-1

One file for every strength, and index.json with the places of the keys.
"""

import glob
import json
import os
import re
import sys

N = 'C C# D D# E F F# G G# A A# B'.split()
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
J = {'v': 1, 'layers': []}
TOP = [
    26,
    34,
    36,
    43,
    46,
    50,
    56,
    64,
    72,
    80,
    87,
    94,
    104,
    112,
    120,
    127,
]  # the strongest touch of every layer, from the makers' own table
for v in range(1, 17):
    keys, data = [], b''
    for f in glob.glob(f'{sys.argv[1]}/node_modules/@audio-samples/piano-velocity{v}/audio/*.ogg'):
        m = re.match(r'([A-G]#?)(\d)v', os.path.basename(f))
        b = open(f, 'rb').read()
        keys.append([N.index(m[1]) + 12 * (int(m[2]) + 1), len(data), len(b)])
        data += b
    open(f'{out}/v{v}.bin', 'wb').write(data)
    J['layers'].append({'file': f'v{v}.bin', 'top': TOP[v - 1], 'keys': sorted(keys)})
    assert len(keys) == 30
json.dump(J, open(f'{out}/index.json', 'w'))
print(sum(os.path.getsize(f'{out}/{f}') for f in os.listdir(out)) / 1e6, 'MB')
