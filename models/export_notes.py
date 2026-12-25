"""Transkun 2.0 (Yujia Yan, MIT) -> the three ONNX graphs that engine/ear.cpp runs.

    pip install transkun onnx onnxscript
    python3 export_notes.py        writes ear32.onnx, score32.onnx and attr32.onnx here; then half.py for each of them

ear.onnx    wave [2, 705600] (16 s of stereo at 44.1 kHz) -> ctx [90, 691, 256]
score.onnx  ctx [P, 691, 256] -> s [P, 691, 691] (end, begin): how likely a note lasts from here to there
attr.onnx   x [N, 768] -> strength [N], fine timing [N, 2], and whether the note begins and ends inside the window [N, 2]
"""

import torch
import math
import sys
import os

if not hasattr(torch.jit, 'script'):
    torch.jit.script = lambda f=None, *a, **k: f if f is not None else (lambda g: g)
import moduleconf
import transkun
import torch.nn.functional as F
from transkun.Util import makeFrame

P = os.path.dirname(transkun.__file__) + '/pretrained/2.0'


def load():
    cm = moduleconf.parseFromFile(P + '.conf')
    conf = cm['Model'].config
    m = cm['Model'].module.TransKun(conf=conf)
    c = torch.load(P + '.pt', map_location='cpu')
    m.load_state_dict(c.get('best_state_dict', c.get('state_dict')), strict=False)
    m.eval()
    m.backbone.useGradientCheckpoint = False
    return m


def attend(s, query, key=None, value=None):  # the same attention with one batch axis, which ONNX knows
    key = query if key is None else key
    value = key if value is None else value
    sh = query.shape
    L = sh[-2]
    Lk = key.shape[-2]
    f = (
        lambda x, w, l: (x.reshape(-1, l, x.shape[-1]) @ w)
        .reshape(-1, l, s.num_heads, s.head_dim)
        .transpose(1, 2)
    )
    q, k, v = f(query, s.q_proj_weight, L), f(key, s.k_proj_weight, Lk), f(value, s.v_proj_weight, Lk)
    a = torch.softmax(q @ k.transpose(-1, -2) / math.sqrt(s.head_dim), -1)
    return s.out_proj((a @ v).transpose(1, 2).reshape(-1, L, s.num_heads * s.head_dim)).reshape(sh)


N, HOP, WIN = 705600, 1024, 4096


class Ear(torch.nn.Module):
    def __init__(s, m):
        super().__init__()
        s.m = m
        fx = m.framewiseFeatureExtractor
        sp = fx.spectrogramExtractor
        s.register_buffer('wins', torch.cat([sp.win.unsqueeze(0), sp.winGen.get().detach().t()], 0))
        s.register_buffer('fb', fx.freq2mels)
        s.eps = fx.eps
        s.register_buffer('idx', torch.tensor(m.targetMIDIPitch))
        nF = math.ceil(N / HOP) + 1
        s.nF = nF
        s.l = WIN // 2
        s.r = (nF - 1) * HOP + WIN // 2 - N

    def forward(s, wave):
        x = F.pad(wave, (s.l, s.r))
        h = x.reshape(2, -1, HOP)
        f = torch.cat([h[:, i : i + s.nF] for i in range(4)], -1)  # [2, 691, 4096]
        mu = f.mean()
        sd = ((f - mu).pow(2).sum() / (f.numel() - 1)).sqrt()
        f = (f - mu) / (sd + 1e-8)
        T = []
        for w in range(s.wins.shape[0]):
            z = torch.view_as_real(torch.fft.rfft(f * s.wins[w], norm='backward'))
            p = z.pow(2).sum(-1).mean(0) / WIN  # [691, 2049]
            T.append(p @ s.fb)
        mel = torch.stack(T, -1)
        mel = ((mel + s.eps).log() - math.log(s.eps)) / (-math.log(s.eps))  # [691, 229, 6]
        return s.m.backbone(mel.unsqueeze(0), outputIndices=s.idx)[0]


class Score(torch.nn.Module):
    def __init__(s, m):
        super().__init__()
        s.map = m.scorer.map[0]
        s.d = m.scorer.size * m.scorer.expansionFactor
        i = torch.arange(691)
        s.register_buffer('len', (i.unsqueeze(1) - i.unsqueeze(0)).abs().float())

    def forward(s, ctx):
        q, k, d = s.map(ctx).split([s.d, s.d, 1], -1)
        return (q / math.sqrt(s.d)) @ k.transpose(-1, -2) * s.len + d * torch.eye(691)


class Attr(torch.nn.Module):
    def __init__(s, m):
        super().__init__()
        s.v = m.velocityPredictor
        s.o = m.refinedOFPredictor

    def forward(s, x):
        val, pres = s.o(x).chunk(2, -1)
        return s.v(x).argmax(-1), val, pres


if __name__ == '__main__':
    torch.set_grad_enabled(False)
    m = load()
    m0 = load()
    import transkun.LayersTransformer as LT

    for x in m.modules():
        if isinstance(x, LT.MultiHeadAttentionKernel):
            x.forward = attend.__get__(x)
    ear, sc, at = Ear(m).eval(), Score(m).eval(), Attr(m).eval()
    w = torch.randn(2, N) * 0.05
    c = ear(w)
    fr = makeFrame(w, HOP, WIN)
    _, ctx = m0.processFramesBatch(fr.unsqueeze(0))
    print('ear against the original', (c - ctx[0]).abs().max(), ctx.abs().mean())
    crf, _ = m0.processFramesBatch(fr.unsqueeze(0))
    S = sc(c)
    print('score', (S[40] - crf.score[..., 40]).abs().max(), S.abs().mean())
    o = dict(opset_version=20, dynamo=True, external_data=False)
    torch.onnx.export(ear, (w,), 'ear32.onnx', input_names=['wave'], output_names=['ctx'], **o)
    torch.onnx.export(sc, (c[:10],), 'score32.onnx', input_names=['ctx'], output_names=['s'], **o)
    n = torch.export.Dim('n', min=1, max=100000)
    torch.onnx.export(
        at,
        (torch.randn(5, 768),),
        'attr32.onnx',
        input_names=['x'],
        output_names=['vel', 'of', 'here'],
        dynamic_shapes=({0: n},),
        **o
    )
