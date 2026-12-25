"""BS-RoFormer "MVSep Mega", 53 stems (ZFTurbo and MVSep) -> the Core ML model that takes a song apart (mac/Stems.swift).

    pip install torch coremltools pyyaml
    python3 export_stems.py <folder with mega.yaml and mega.ckpt> <out>/stems-1

The checkpoint is a release asset of github.com/ZFTurbo/Music-Source-Separation-Training, v1.0.21.
The network is written here plainly for ten seconds at a time. The spectrum goes in with every band already at length one,
so 16 bit are enough inside, and the masks of eight stems come out. Against the original in 32 bit the difference is -63 dB.
"""

import math
import shutil
import sys
import tempfile
import numpy as np
import coremltools as ct
import torch
import torch.nn as nn
import torch.nn.functional as F
import yaml

C = yaml.load(open(sys.argv[1] + '/mega.yaml'), Loader=yaml.FullLoader)
NAMES = C['training']['instruments']
BANDS = C['model']['freqs_per_bands']
D, H, K = 256, 8, 64


def rot(n):
    f = 1 / (10000 ** (torch.arange(0, K, 2)[: K // 2].float() / K))
    a = torch.arange(n).float()[:, None] * f[None]
    a = a.repeat_interleave(2, -1)
    return a.cos(), a.sin()


class Norm(nn.Module):
    def __init__(s, d):
        super().__init__()
        s.g = nn.Parameter(torch.ones(d))
        s.k = math.sqrt(d)

    def forward(s, x):
        y = x * 0.0625
        return y / torch.sqrt((y * y).sum(-1, keepdim=True) + 1e-6) * (s.g * s.k)


class Att(nn.Module):
    def __init__(s):
        super().__init__()
        s.norm = Norm(D)
        s.qkv = nn.Linear(D, 3 * H * K, bias=False)
        s.gate = nn.Linear(D, H)
        s.out = nn.Linear(H * K, D, bias=False)

    def forward(s, x, c, i):
        B, N, _ = x.shape
        x = s.norm(x)
        q, k, v = s.qkv(x).reshape(B, N, 3, H, K).permute(2, 0, 3, 1, 4).unbind(0)
        turn = lambda z: z * c + torch.stack((-z[..., 1::2], z[..., 0::2]), -1).reshape(B, H, N, K) * i
        o = (
            F.scaled_dot_product_attention(turn(q), turn(k), v)
            * s.gate(x).sigmoid().transpose(1, 2)[..., None]
        )
        return s.out(o.transpose(1, 2).reshape(B, N, H * K))


class Ff(nn.Module):
    def __init__(s):
        super().__init__()
        s.norm = Norm(D)
        s.a = nn.Linear(D, 4 * D)
        s.b = nn.Linear(4 * D, D)

    def forward(s, x):
        return s.b(F.gelu(s.a(s.norm(x))))


class Net(nn.Module):
    def __init__(s, stems, T, ready=False):
        super().__init__()
        s.ready = ready
        s.T, s.S = T, len(stems)
        s.dims = [4 * f for f in BANDS]
        s.bn = nn.ModuleList(Norm(d) for d in s.dims)
        s.bl = nn.ModuleList(nn.Linear(d, D) for d in s.dims)
        s.att = nn.ModuleList(Att() for _ in range(24))
        s.ff = nn.ModuleList(Ff() for _ in range(24))
        s.fin = Norm(D)
        s.ma = nn.ModuleList(nn.ModuleList(nn.Linear(D, 2 * D) for _ in BANDS) for _ in stems)
        s.mb = nn.ModuleList(nn.ModuleList(nn.Linear(2 * D, 2 * d) for d in s.dims) for _ in stems)
        for n, (c, i) in (('t', rot(T)), ('f', rot(len(BANDS)))):
            s.register_buffer('co' + n, c, persistent=False)
            s.register_buffer('si' + n, i, persistent=False)
        W = torch.load(sys.argv[1] + '/mega.ckpt', map_location='cpu', weights_only=True, mmap=True)
        g = lambda k: W[k].float()
        put = lambda p, k: p.data.copy_(g(k))
        for j in range(24):
            p = f'layers.{j // 2}.{j % 2}.layers.0.'
            a, f = s.att[j], s.ff[j]
            put(a.norm.g, p + '0.norm.gamma')
            put(a.qkv.weight, p + '0.to_qkv.weight')
            put(a.gate.weight, p + '0.to_gates.weight')
            put(a.gate.bias, p + '0.to_gates.bias')
            put(a.out.weight, p + '0.to_out.0.weight')
            put(f.norm.g, p + '1.net.0.gamma')
            put(f.a.weight, p + '1.net.1.weight')
            put(f.a.bias, p + '1.net.1.bias')
            put(f.b.weight, p + '1.net.4.weight')
            put(f.b.bias, p + '1.net.4.bias')
        put(s.fin.g, 'final_norm.gamma')
        for b in range(len(BANDS)):
            put(s.bn[b].g, f'band_split.to_features.{b}.0.gamma')
            put(s.bl[b].weight, f'band_split.to_features.{b}.1.weight')
            put(s.bl[b].bias, f'band_split.to_features.{b}.1.bias')
            for m, n in enumerate(stems):
                q = f'mask_estimators.{NAMES.index(n)}.to_freqs.{b}.0.'
                put(s.ma[m][b].weight, q + '0.weight')
                put(s.ma[m][b].bias, q + '0.bias')
                put(s.mb[m][b].weight, q + '2.weight')
                put(s.mb[m][b].bias, q + '2.bias')
        s.eval()

    def forward(s, x):  # [T, 4100]: per bin left re, left im, right re, right im
        x = torch.stack(
            [l(z * (n.g * n.k) if s.ready else n(z)) for l, n, z in zip(s.bl, s.bn, x.split(s.dims, -1))], 1
        )  # T, bands, D
        for j in range(0, 24, 2):
            x = x.transpose(0, 1)
            x = x + s.att[j](x, s.cot, s.sit)
            x = x + s.ff[j](x)
            x = x.transpose(0, 1)
            x = x + s.att[j + 1](x, s.cof, s.sif)
            x = x + s.ff[j + 1](x)
        z = s.fin(x).unbind(1)
        return torch.stack(
            [
                torch.cat([F.glu(b(torch.tanh(a(v))), -1) for a, b, v in zip(A, B, z)], -1)
                for A, B in zip(s.ma, s.mb)
            ],
            0,
        )  # stems, T, 4100


if __name__ == '__main__':
    from pathlib import Path

    T = 862
    n = Net('piano digital-piano keys vocal strings guitar bass drums'.split(), T, ready=True)
    with torch.no_grad():
        j = torch.export.export(n, (torch.randn(T, 4100),), strict=False).run_decompositions({})
    m = ct.convert(
        j,
        outputs=[ct.TensorType(name='m', dtype=np.float32)],
        minimum_deployment_target=ct.target.macOS15,
        compute_precision=ct.precision.FLOAT16,
        compute_units=ct.ComputeUnit.CPU_AND_GPU,
        skip_model_load=True,
    )
    p = Path(tempfile.mkdtemp()) / 'x.mlpackage'
    m.save(str(p))
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for a in (
        'Manifest.json',
        'Data/com.apple.CoreML/model.mlmodel',
        'Data/com.apple.CoreML/weights/weight.bin',
    ):
        shutil.copy(p / a, out / a.split('/')[-1])
