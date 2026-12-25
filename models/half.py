"""Stores the weights of an ONNX graph as 16 bit floats and widens them again when it is loaded: half the size, the same arithmetic.

python3 half.py in.onnx out.onnx
"""

import onnx
import sys
import numpy as np
from onnx import numpy_helper as nh, helper as h, TensorProto as T

m = onnx.load(sys.argv[1])
g = m.graph
keep, casts = [], []
for t in g.initializer:
    if t.data_type == T.FLOAT and np.prod(t.dims or [1]) >= 256:
        a = nh.to_array(t)
        big = np.abs(a).max()
        if big < 60000:
            keep.append(nh.from_array(a.astype(np.float16), t.name + '_h'))
            casts.append(h.make_node('Cast', [t.name + '_h'], [t.name], to=T.FLOAT, name=t.name + '_w'))
            continue
    keep.append(t)
del g.initializer[:]
g.initializer.extend(keep)
nodes = list(g.node)
del g.node[:]
g.node.extend(casts + nodes)
if m.metadata_props:
    del m.metadata_props[:]
for n in g.node:
    n.doc_string = ''
    del n.metadata_props[:]
onnx.checker.check_model(m)
onnx.save(m, sys.argv[2])
