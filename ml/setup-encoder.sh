#!/bin/sh
set -eu
cd "$(dirname "$0")"
python3 -m venv .encoder
.encoder/bin/python -m pip install -q onnxruntime==1.22.1 tokenizers==0.21.4 numpy==2.2.6
base=https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9
for file in tokenizer.json onnx/model_quantized.onnx; do
  target=".encoder/${file##*/}"
  curl --retry 3 -fsSL "$base/$file" -o "$target.part"
  mv "$target.part" "$target"
done
