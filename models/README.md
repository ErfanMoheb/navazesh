# The models

Navazesh runs seven models. The small ones come with the app, the large ones are fetched when they are wanted.

| File | From | Size | Where |
| --- | --- | --- | --- |
| `ear.onnx`, `score.onnx`, `attr.onnx` | Transkun 2, `export_notes.py` | 29 MB | with the app |
| `beat.onnx` | Beat This!, `export_beat.py` | 41 MB | with the app |
| `voice.onnx` | Basic Pitch, as published | 0.2 MB | with the app |
| `rubato-2/listen.onnx`, `write.onnx`, `words.txt` | Rubato, `export_score.py` | 395 MB | studio kit |
| `stems-1/` | MVSep Mega, `export_stems.py` | 252 MB | studio kit |

`half.py` stores weights as 16-bit floats. They are widened again when a graph is loaded, so nothing is computed with less precision.

## Recipes: large models without handing them on

The checkpoints of Rubato and MVSep Mega are on the release pages of the people who made them. That is where they belong, and where the app gets
them. But a PyTorch checkpoint is not something ONNX Runtime or Core ML can open, and converting it needs Python and gigabytes of packages,
which nobody should have to install to play the piano.

A converted model is mostly the same numbers in another order. So instead of the converted model there is a recipe for it:

1. `recipes.py` compares the finished file with the checkpoint and finds out where every tensor came from: copied, rounded to 16 bit, transposed, or
   folded into the layer before it. The recipe is that list. What is in no checkpoint, the graph itself and a table of sines, is a few megabytes
   and comes along as `<name>.rest`.
2. A checkpoint is a zip whose tensors are not compressed, and GitHub answers requests for a part of a file. The app asks only for the parts that
   the recipe names: 766 of 816 MB of Rubato, 346 of 1369 MB of MVSep Mega.
3. `mac/Recipes.swift` puts the numbers in their places. Every finished file has to match its SHA-256, so it is the same file, bit for bit, that
   the export scripts wrote.

A fetch that was cut off goes on where it stopped.

## Making them again

```sh
# the small models, into models-1/models
python3 export_notes.py && for n in ear score attr; do python3 half.py ${n}32.onnx $n.onnx; done
python3 export_beat.py beat32.onnx && python3 half.py beat32.onnx beat.onnx

# the studio kit
python3 export_score.py …                     # see the top of each script
python3 export_stems.py <mega> kit/stems-1
python3 ../scripts/piano.py <samples> kit/piano-1
python3 recipes.py kit rubato.ckpt mvsep.ckpt salamander-16.bin recipes
```

`models.zip` (the small models and the recipes) and `salamander-16.bin` are on the
[models-1](https://github.com/ErfanMoheb/navazesh/releases/tag/models-1) release page. `mac/build.sh` fetches the first one and checks it.
Checkpoints are pickles: only open the ones you trust.
