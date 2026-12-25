"""How the big models get onto a Mac without being handed on by this project.

    python3 recipes.py <kit> <rubato.ckpt> <mvsep.ckpt> <piano pack> <out>

The app fetches the checkpoints from the people who made them and lays the numbers out the way ONNX Runtime and Core ML
want them. A recipe says where every number of the finished file comes from: a list of parts, each with its place in the
finished file and its place in the checkpoint. What belongs to no part (the graph itself, tables of sines) is in <name>.rest.

    <kit>         the finished files: rubato-2/ (export_score.py), stems-1/ (export_stems.py), piano-1/ (../scripts/piano.py)
    <piano pack>  is written here too: all files of piano-1 in one, for the release page

Kinds of parts (see mac/Recipes.swift):
    copy       bytes as they are                     half     32 bit -> 16 bit
    turn       a matrix, transposed, to 16 bit       norm     a convolution with its batch normalisation folded in
    bias       the bias of that convolution          tiny     every row of a matrix as 8 bit
    size       the scale of those rows               scale    16 bit times a factor
"""

import collections
import hashlib
import json
import struct
import sys
import zipfile
from pathlib import Path

import numpy as np
import onnx
import torch

kit, rubato, mvsep, pack, out = map(Path, sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)
SOURCES = {
    'rubato': 'https://github.com/nctamer/rubato-transcription/releases/download/v1/rubato.ckpt',
    'mvsep': 'https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/v1.0.21/'
    'mvsep_mega_model_bs_roformer_53_stems_v1.ckpt',
    'piano': 'https://github.com/ErfanMoheb/navazesh/releases/download/models-1/salamander-16.bin',
}


class Checkpoint:
    """A torch file is a zip in which every tensor lies uncompressed: name -> (array, place in the file)."""

    def __init__(self, path):
        self.at = {}
        with zipfile.ZipFile(path) as z, open(path, 'rb') as f:
            for i in z.infolist():
                assert i.compress_type == 0
                f.seek(i.header_offset + 26)
                name, extra = struct.unpack('<HH', f.read(4))
                self.at[i.filename] = i.header_offset + 30 + name + extra
        whole = torch.load(path, map_location='cpu', weights_only=False, mmap=False)
        weights = whole.get('state_dict', whole)
        # the place of a tensor is found by its first bytes, then by all of them
        raw = np.memmap(path, np.uint8, 'r')
        known = collections.defaultdict(list)
        for name, p in self.at.items():
            if '/data/' in name:
                known[raw[p : p + 16].tobytes()].append(p)
        self.tensors = {}
        for name, t in weights.items():
            a = t.numpy()
            b = np.ascontiguousarray(a).reshape(-1).view(np.uint8)
            fits = (
                (p for p in known[b[:16].tobytes()] if np.array_equal(raw[p : p + b.size], b))
                if b.size >= 16
                else iter(())
            )
            self.tensors[name] = (a, next(fits, None))


def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while block := f.read(1 << 22):
            h.update(block)
    return h.hexdigest()


def half(a):
    return a.astype(np.float16)


class Recipe:
    def __init__(self, name, source):
        self.name, self.source, self.parts = name, source, []
        self.bytes = np.fromfile(kit / name, np.uint8)

    def add(self, at, size, kind, *numbers):
        self.parts.append(
            [int(at), int(size), kind, *(int(n) if float(n).is_integer() else float(n) for n in numbers)]
        )

    def write(self):
        self.parts.sort()
        rest, last = [], 0
        for at, size, *_ in self.parts:
            assert at >= last, 'two parts overlap'
            rest.append(self.bytes[last:at])
            last = at + size
        rest.append(self.bytes[last:])
        rest = np.concatenate(rest)
        short = self.name.replace('/', '-')
        rest.tofile(out / f'{short}.rest')
        print(
            f'{self.name}: {len(self.parts)} parts, {self.bytes.size / 1e6:.1f} MB, of which {rest.size / 1e6:.2f} MB here'
        )
        return {
            'file': self.name,
            'source': self.source,
            'size': int(self.bytes.size),
            'sha256': digest(kit / self.name),
            'parts': self.parts,
        }


# ---------- the score: ONNX, 32 bit numbers become 16 bit ----------
R = Checkpoint(rubato)
floats = {k: v for k, v in R.tensors.items() if v[0].dtype == np.float32}
by_size = collections.defaultdict(list)
for k, (a, _) in floats.items():
    by_size[a.size].append(k)


def find(a):
    """where the numbers of a stored tensor come from: (kind, numbers) or None"""
    wide = a.dtype == np.float32
    make = (lambda x: x) if wide else half
    for k in by_size[a.size]:
        t, at = floats[k]
        if make(t.ravel()[:1])[0] != a.ravel()[0]:
            continue
        if np.array_equal(make(t).ravel(), a.ravel()):
            return ('copy', at) if wide else ('half', at)
        q = np.squeeze(t)
        if q.ndim == 2 and not wide and np.array_equal(half(q).T.ravel(), a.ravel()):
            return 'turn', at, *q.shape
    if a.size >= 64:  # a piece of a tensor
        for t, at in floats.values():
            if t.size <= a.size or t.size % a.size:
                continue
            rows = make(t.ravel()).reshape(-1, a.size)
            hit = np.flatnonzero((rows == a.ravel()).all(1))
            if hit.size:
                return ('copy' if wide else 'half'), at + 4 * a.size * int(hit[0])
    return None


def score(name):
    r = Recipe(f'rubato-2/{name}.onnx', 'rubato')
    data = r.bytes.tobytes()
    model = onnx.load(kit / r.name)
    seen = 0
    for i in model.graph.initializer:
        raw = i.raw_data
        if len(raw) < 128:
            continue
        at = data.index(raw, seen)
        seen = at + len(raw)
        a = onnx.numpy_helper.to_array(i)
        got = None
        if '.conv.depthwise_conv.' in i.name:
            layer = 'encoder.' + i.name[4:].split('.depthwise_conv.')[0] + '.'
            place = [
                floats[layer + n][1]
                for n in (
                    'depthwise_conv.weight',
                    'depthwise_conv.bias',
                    'batch_norm.weight',
                    'batch_norm.bias',
                    'batch_norm.running_mean',
                    'batch_norm.running_var',
                )
            ]
            w, b, g, s, mean, var = (
                floats[k][0]
                for k in floats
                if k.startswith(layer) and ('depthwise' in k or 'batch_norm' in k)
            )
            fold = (g / np.sqrt(var + np.float32(1e-5))).astype(np.float32)
            if '.weight' in i.name:
                assert np.array_equal(half(w * fold[:, None, None]), a)
                got = 'norm', *place, *(w.shape[0], w.shape[2])
            else:
                assert np.array_equal(half(s + (b - mean) * fold), a)
                got = 'bias', *place, w.shape[0], 1
        elif a.dtype == np.int8:
            t, at0 = floats['transf_decoder._embedding.token_embedding.weight']
            size = np.abs(t).max(1, keepdims=True) / np.float32(127)
            assert np.array_equal(np.rint(t / size).astype(np.int8), a)
            got = 'tiny', at0, *t.shape
        elif a.dtype in (np.float16, np.float32):
            got = find(a)
            if got is None and a.size == 8000:
                t, at0 = floats['transf_decoder._embedding.token_embedding.weight']
                assert np.array_equal(half(np.abs(t).max(1) / np.float32(127)), a.ravel())
                got = 'size', at0, *t.shape
        if got:
            r.add(at, len(raw), *got)
        elif a.dtype != np.int64:
            print('  not from the checkpoint:', i.name, a.shape, a.dtype)
    return r.write()


def words():
    """the vocabulary: every word lies as text in the pickle of the checkpoint"""
    r = Recipe('rubato-2/words.txt', 'rubato')
    start, pickle = R.pickle
    at, seen = 0, 0
    for line in r.bytes.tobytes().split(b'\n'):
        text = line.strip(b' ')
        if len(text) >= 3:
            place = pickle.find(text, seen)
            if place >= 0:
                r.add(at + line.index(text), len(text), 'copy', start + place)
                seen = place + len(text)
        at += len(line) + 1
    return r.write()


# ---------- instruments apart: the weight file of Core ML, 16 bit ----------
def stems():
    r = Recipe('stems-1/weight.bin', 'mvsep')
    S = Checkpoint(mvsep)
    # the first numbers tell almost every tensor from the others
    known = collections.defaultdict(list)
    for k, (a, place) in S.tensors.items():
        b = a.ravel()
        if b.size < 2:
            continue
        known[b.size, b[:8].tobytes()].append((b, place, None))
        q = np.float32(np.sqrt(b.size))
        if a.ndim == 1:
            known[b.size, half(b[:8].astype(np.float32) * q).tobytes()].append((b, place, q))
    p = 64
    while p < r.bytes.size:
        magic, kind = struct.unpack('<II', r.bytes[p : p + 8].tobytes())
        size, at = struct.unpack('<QQ', r.bytes[p + 8 : p + 24].tobytes())
        assert magic == 0xDEADBEEF
        p = (at + size + 63) // 64 * 64
        if kind != 1:
            continue
        a = r.bytes[at : at + size].view(np.float16)
        for b, place, q in known[a.size, a[:8].tobytes()]:
            if np.array_equal(a, b if q is None else half(b.astype(np.float32) * q)):
                r.add(at, size, *(('copy', place) if q is None else ('scale', place, q)))
                break
        else:
            if a.any():
                print('  not from the checkpoint:', at, size, a[:3])
    return r.write()


def small(name):
    r = Recipe(name, 'mvsep')
    return r.write()


# ---------- the grand piano: our own pack ----------
def piano():
    made, at = [], 0
    with open(pack, 'wb') as f:
        for p in sorted((kit / 'piano-1').iterdir()):
            r = Recipe(f'piano-1/{p.name}', 'piano')
            r.add(0, r.bytes.size, 'copy', at)
            f.write(r.bytes.tobytes())
            at += r.bytes.size
            made.append(r.write())
    for m in made:
        (out / f"{m['file'].replace('/', '-')}.rest").unlink()
    return made


files = [
    *piano(),
    score('listen'),
    score('write'),
    words(),
    small('stems-1/Manifest.json'),
    small('stems-1/model.mlmodel'),
    stems(),
]

# what has to be fetched: neighbours are joined, so that a checkpoint of which only a part is needed comes in few pieces
BYTES = {'copy': 1, 'half': 2, 'turn': 2, 'tiny': 4, 'scale': 1, 'size': None, 'norm': None, 'bias': None}
sources = {}
for s, path in (('piano', pack), ('rubato', rubato), ('mvsep', mvsep)):
    need = []
    for f in files:
        if f['source'] != s:
            continue
        for _, size, kind, *n in f['parts']:
            if kind in ('norm', 'bias'):
                need += [(n[0], n[6] * n[7] * 4 if kind == 'norm' else n[6] * 36)] + [
                    (x, n[6] * 4) for x in n[1:6]
                ]
            elif kind == 'size':
                need.append((n[0], n[1] * n[2] * 4))
            else:
                need.append((n[0], size * BYTES[kind]))
    ranges = []
    for a, size in sorted(need):
        if ranges and a <= ranges[-1][1] + (1 << 20):
            ranges[-1][1] = max(ranges[-1][1], a + size)
        else:
            ranges.append([a, a + size])
    total = sum(b - a for a, b in ranges)
    sources[s] = {'url': SOURCES[s], 'size': path.stat().st_size, 'sha256': digest(path), 'ranges': ranges}
    print(f'{s}: {total / 1e6:.0f} of {path.stat().st_size / 1e6:.0f} MB in {len(ranges)} ranges')
(out / 'recipes.json').write_text(
    json.dumps({'v': 1, 'sources': sources, 'files': files}, separators=(',', ':'))
)
