"""Offline MiniLM mean pooling. stdin and stdout contain one batch only."""
import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

root = Path(__file__).parent / ".encoder"
tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
tokenizer.enable_truncation(max_length=256)
tokenizer.enable_padding()
batch = tokenizer.encode_batch(json.load(sys.stdin))
options = ort.SessionOptions()
options.intra_op_num_threads = 2
model = ort.InferenceSession(str(root / "model_quantized.onnx"), options,
                             providers=["CPUExecutionProvider"])
ids = np.array([row.ids for row in batch], dtype=np.int64)
mask = np.array([row.attention_mask for row in batch], dtype=np.int64)
inputs = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
hidden = model.run(None, {x.name: inputs[x.name] for x in model.get_inputs()})[0]
vectors = (hidden * mask[..., None]).sum(1) / mask.sum(1, keepdims=True)
vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
json.dump(vectors.tolist(), sys.stdout, allow_nan=False)
