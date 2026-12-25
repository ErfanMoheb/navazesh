"""Rubato (Tamer, Ebert, Yang, Smith, NeurIPS 2026, AGPL-3.0) -> the two ONNX graphs that engine/full.cpp runs, and words.txt.

    pip install "git+https://github.com/nctamer/rubato-transcription.git@v1.0.1" onnx onnxruntime onnx-ir onnxscript
    python3 export_score.py <folder of the project> <rubato.ckpt> <out>        then half.py for both graphs

listen.onnx  audio [1, 640000] (40 s at 16 kHz, zeros after the end), n [1] true samples
             -> ck, cv [4, 8, Te, 128]: keys and values of the cross attention, m [1, 1, 1, Te]: mask
write.onnx   ids [1, S], at [1]: place of the first id, boxes with what was written so far, the memory of listen.onnx
             -> the next token, and what has to go into the boxes
"""

import math
import sys
import torch
import torch.nn as nn
import torch.nn.functional as F
import os

sys.path.insert(0, sys.argv[1])
CKPT = os.path.abspath(sys.argv[2])
os.makedirs(sys.argv[3], exist_ok=True)
os.chdir(sys.argv[3])
from rubato import Rubato

NEG = -10000.0
R = Rubato.load(CKPT, device='cpu')
M = R.model
D = M.transf_decoder
LS = list(D._decoder.layers)
NH, HD = 8, 128
SC = math.sqrt(math.sqrt(HD))


class Pt(
    nn.Module
):  # a convolution of width 1 is a matrix product: written so, its weights can be stored small
    def __init__(s, c):
        super().__init__()
        s.l = nn.Linear(c.in_channels, c.out_channels, bias=c.bias is not None)
        s.l.weight.data = c.weight.data[:, :, 0].clone()
        s.l.bias.data = c.bias.data.clone()

    def forward(s, x):
        return s.l(x.transpose(1, 2)).transpose(1, 2)


for L in M.encoder.layers:
    L.conv.pointwise_conv1 = Pt(L.conv.pointwise_conv1)
    L.conv.pointwise_conv2 = Pt(L.conv.pointwise_conv2)


class Bits(
    nn.Module
):  # the first convolutions eat a gigabyte when they see 40 seconds at once: here they go in pieces, with the same result
    def __init__(s, c, step=126):
        super().__init__()
        s.c = c
        s.step = step

    def forward(s, x, lengths):
        T = x.shape[1]
        Te = 1001
        cur = [lengths.clone().float()]
        for _ in range(3):
            cur.append((cur[-1] - 1) // 2 + 1)
        out = []
        for a in range(0, Te, s.step):
            b = min(Te, a + s.step)
            i0 = 8 * (a - 1) if a else 0
            i1 = min(T, 8 * b + 8)
            y = x[:, i0:i1].unsqueeze(1)
            lv = 0
            M = lambda y, lv: (torch.arange(y.shape[2]) + i0 // 2**lv < cur[lv].long()).to(y.dtype)[
                None, None, :, None
            ]
            for layer in s.c.conv:
                y = layer(y * M(y, lv))
                lv += isinstance(layer, nn.Conv2d) and layer.stride != (1, 1)
            y = y * M(y, lv)
            y = y[:, :, 1 if a else 0 :]
            y = y[:, :, : b - a]
            out.append(y.transpose(1, 2).reshape(1, b - a, -1))
        return s.c.out(torch.cat(out, 1)), cur[3].long()


class Near(nn.Module):  # the attention of the encoder, one head after the other: a tenth of the memory
    def __init__(s, a):
        super().__init__()
        s.a = a

    def forward(s, x, mask, pos):
        a = s.a
        T = x.shape[1]
        ok = ~mask[0].all(0)
        sf = a.s_d_k
        q = a.linear_q(x)[0].view(T, a.h, a.d_k).transpose(0, 1)
        k = a.linear_k(x)[0].view(T, a.h, a.d_k).permute(1, 2, 0)
        v = a.linear_v(x)[0].view(T, a.h, a.d_k).transpose(0, 1)
        p = a.linear_pos(pos)[0].view(2 * T - 1, a.h, a.d_k).permute(1, 2, 0)
        col = torch.where(ok, 0.0, NEG)[None]
        out = []
        for h in range(a.h):
            bd = torch.matmul((q[h] + a.pos_bias_v[h]) / sf, p[h])
            bd = F.pad(bd, (1, 0)).view(2 * T, T)[1 : T * 2].reshape(T, 2 * T - 1)[:, :T]
            w = torch.softmax(torch.matmul((q[h] + a.pos_bias_u[h]) / sf, k[h]) + bd + col, -1)
            out.append(torch.matmul(w, v[h]))
        return a.linear_out((torch.cat(out, 1) * ok[:, None].to(x.dtype))[None])


class Listen(nn.Module):
    def __init__(s):
        super().__init__()
        s.enc = M.encoder
        f0 = torch.randn(1, 8001, 229)
        A = s.enc.pre_encode(f0, torch.tensor([7003]))
        B = Bits(s.enc.pre_encode)(f0, torch.tensor([7003]))
        print('pieces', float((A[0] - B[0]).abs().max()), A[1], B[1])
        s.enc.pre_encode = Bits(s.enc.pre_encode)
        y0 = torch.randn(1, 1001, 512)
        ok = (torch.arange(1001) < 880)[None]
        mk = ~(ok.unsqueeze(1) & ok.unsqueeze(2))
        pe = s.enc.rel_pos_emb(1001, 'cpu', torch.float32)
        L0 = s.enc.layers[3].self_attn
        print('heads', float((L0(y0, mk, pe) - Near(L0)(y0, mk, pe)).abs().max()))
        for L in s.enc.layers:
            L.self_attn = Near(L.self_attn)
        s.proj = M.encoder_decoder_proj
        s.L = nn.ModuleList(LS)
        f = M.preprocessor.featurizer
        s.f = f
        s.register_buffer('fb', f.fb[0].t().clone())
        s.register_buffer('win', f.window.clone())

    def feats(s, x, n):
        f = s.f
        N = x.shape[1]
        seq = torch.div(n, f.hop, rounding_mode='floor')
        mask = torch.arange(N)[None] < n[:, None]
        x = torch.cat((x[:, :1], x[:, 1:] - f.preemph * x[:, :-1]), 1) * mask.to(x.dtype)
        x = F.pad(x, (512, 512))
        fr = x[0].unfold(0, 1024, 80) * s.win[None]  # [T, 1024]
        S = torch.view_as_real(torch.fft.rfft(fr, dim=-1)).pow(2).sum(-1)  # power
        mel = torch.log(torch.matmul(S, s.fb) + 2.0**-24)  # [T, 229]
        T = mel.shape[0]
        v = (torch.arange(T) < seq).to(mel.dtype)[:, None]
        c = v.sum(0, keepdim=True)
        mean = (mel * v).sum(0, keepdim=True) / c
        std = torch.sqrt((((mel - mean) * v) ** 2).sum(0, keepdim=True) / (c - 1.0)) + 1e-5
        return ((mel - mean) / std * v).t()[None], seq

    def forward(s, x, n):
        ft, seq = s.feats(x, n)
        h, ln = s.enc(ft, seq)
        e = s.proj(h)
        Te = e.shape[1]
        ok = (torch.arange(Te)[None] < ln[:, None]).to(e.dtype)
        e = e * ok[..., None]
        ck, cv = [], []
        for L in s.L:
            a = L.second_sub_layer
            ck.append(a.key_net(e).view(Te, NH, HD).transpose(0, 1) / SC)
            cv.append(a.value_net(e).view(Te, NH, HD).transpose(0, 1))
        return (*ck, *cv, ((1.0 - ok) * NEG).view(1, 1, Te))


class Write(nn.Module):
    """what was written lies outside in fixed boxes [8, C, 128] (keys and values of every layer); the graph never copies them. at = how much of a box is full"""

    def __init__(s):
        super().__init__()
        s.emb = D._embedding
        s.L = nn.ModuleList(LS)
        s.ln = D._decoder.final_layer_norm
        s.head = M.log_softmax.mlp.layer0
        w = D._embedding.token_embedding.weight.data
        sc = w.abs().amax(1, keepdim=True) / 127
        s.register_buffer('small', torch.round(w / sc).to(torch.int8))
        s.register_buffer('size', sc)
        s.register_buffer('where', D._embedding.position_embedding.pos_enc[:4096].half().clone())

    def forward(s, ids, at, k0, k1, k2, k3, v0, v1, v2, v3, ck0, ck1, ck2, ck3, cv0, cv1, cv2, cv3, m):
        k, v, ck, cv = (k0, k1, k2, k3), (v0, v1, v2, v3), (ck0, ck1, ck2, ck3), (cv0, cv1, cv2, cv3)
        S = ids.shape[1]
        C = k0.shape[1]
        pos = at + torch.arange(S)
        h = s.small[ids[0]].float() * s.size[ids[0]] + s.where[pos].float()
        h = s.emb.layer_norm(h)
        K1, V1 = [], []
        old = torch.where(torch.arange(C) < at, 0.0, NEG).view(1, 1, C).expand(1, S, C)
        new = torch.where(torch.arange(S)[None] <= torch.arange(S)[:, None], 0.0, NEG)[None]
        mask = torch.cat((old, new), 2)
        for i, L in enumerate(s.L):
            a, c, f = L.first_sub_layer, L.second_sub_layer, L.third_sub_layer
            x = L.layer_norm_1(h)
            q = (a.query_net(x) / SC).view(S, NH, HD).permute(1, 2, 0)
            kn = (a.key_net(x) / SC).view(S, NH, HD).transpose(0, 1)
            vn = a.value_net(x).view(S, NH, HD).transpose(0, 1)
            K1.append(kn)
            V1.append(vn)
            w = torch.softmax(
                torch.cat((torch.matmul(k[i], q).transpose(1, 2), torch.matmul(kn, q).transpose(1, 2)), 2)
                + mask,
                -1,
            )
            h = h + a.out_projection(
                (torch.matmul(w[:, :, :C], v[i]) + torch.matmul(w[:, :, C:], vn))
                .transpose(0, 1)
                .reshape(S, NH * HD)
            )
            x = L.layer_norm_2(h)
            q = (c.query_net(x) / SC).view(S, NH, HD).permute(1, 2, 0)
            w = torch.softmax(torch.matmul(ck[i], q).transpose(1, 2) + m, -1)
            h = h + c.out_projection(torch.matmul(w, cv[i]).transpose(0, 1).reshape(S, NH * HD))
            h = h + f(L.layer_norm_3(h))
        return s.head(s.ln(h[-1:])).argmax(-1), torch.stack(K1), torch.stack(V1)  # [4, 8, S, 128]


if __name__ == '__main__':
    import json

    lis, wri = Listen().eval(), Write().eval()
    x, n = torch.randn(1, 640000) * 0.01, torch.tensor([640000])
    ln = [f'{a}{i}' for a in ('ck', 'cv') for i in range(4)] + ['m']
    bn = [f'{a}{i}' for a in ('k', 'v') for i in range(4)]
    with torch.no_grad():
        o = lis(x, n)
        torch.onnx.export(
            lis,
            (x, n),
            'listen.onnx',
            input_names=['x', 'n'],
            output_names=ln,
            opset_version=18,
            dynamo=True,
            external_data=False,
            optimize=True,
        )
        box = [torch.zeros(8, 40, 128) for _ in bn]
        torch.onnx.export(
            wri,
            (torch.tensor([R.prompts['score']]), torch.tensor([3]), *box, *o),
            'write.onnx',
            input_names=['ids', 'at'] + bn + ln,
            output_names=['id', 'k', 'v'],
            opset_version=18,
            dynamo=True,
            external_data=False,
            dynamic_shapes=[{1: 'S'}, None] + [{1: 'C'}] * 8 + [None] * 9,
        )
    json.dump(
        dict(pieces=R.tokenizer.pieces, types=R.tokenizer.types, prompt=R.prompts['score'], eos=R.eos),
        open('vocab.json', 'w'),
        ensure_ascii=False,
    )
    V = json.load(open('vocab.json'))
    L = []
    for p, t in zip(V['pieces'], V['types']):
        s = '' if t in (2, 3, 6) else p.replace('\u2581', ' ')
        L.append(s if all(32 <= ord(c) < 127 for c in s) else '')
    open('words.txt', 'w').write(
        '\n'.join([' '.join(map(str, [V['eos'], *V['prompt']]))] + L) + '\n'
    )  # first line: the end, the prompt
