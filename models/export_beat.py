"""
Beat This! (Foscarin, Schlüter, Widmer, MIT) -> the ONNX graph that finds beats and downbeats in engine/ear.cpp.

    pip install beat-this onnx onnxscript
    python3 export_beat.py <out>/beat.onnx        then half.py

beat.onnx  the size of the spectrum [1, T, 513] -> how likely every frame is a beat [T], a downbeat [T]
"""

import sys

import numpy as np
import onnxruntime as ort
import torch
from beat_this.inference import load_model
from beat_this.preprocessing import LogMelSpect

torch.set_grad_enabled(False)
m = load_model('final0').eval()
sp = LogMelSpect().spect_class
fb = sp.mel_scale.fb  # [513, 128]


class Beat(torch.nn.Module):
    def __init__(s):
        super().__init__()
        s.m = m
        s.register_buffer('fb', fb)

    def forward(s, mag):
        r = s.m(torch.log1p(1000 * (mag @ s.fb)))
        return r['beat'][0], r['downbeat'][0]


mag = torch.rand(1, 1500, 513) * 0.01
b, d = Beat()(mag)
torch.onnx.export(
    Beat().eval(),
    (mag,),
    sys.argv[1],
    input_names=['mag'],
    output_names=['beat', 'down'],
    opset_version=20,
    dynamo=True,
    external_data=False,
)
s = ort.InferenceSession(sys.argv[1])
r = s.run(None, {'mag': mag.numpy()})
print('largest difference', np.abs(r[0] - b.numpy()).max(), 'of', np.abs(b.numpy()).max())
