# Qwen2.5-3B-Instruct (MLX-LM) Local Pipeline

Optimized for **Apple M2, 8 GB unified memory**.

## 1. Setup Virtual Environment

```bash
python3 -m venv ml/.venv
source ml/.venv/bin/activate
pip install -r ml/requirements.txt
```

## 2. Build & Validate Dataset

```bash
python3 ml/datasets/build_dataset.py
python3 ml/datasets/validate_dataset.py ml/datasets/v1
```

## 3. Fine-Tune LoRA Adapter (Run Offline — Do Not Run Alongside `server.py`)

```bash
python3 ml/train_lora.py
```

Config: `ml/configs/lora_m2_8gb.yaml` (4-bit quantization, rank=4, alpha=8, batch_size=1, max_seq_length=512, lr=1e-4, grad_checkpoint=true).

## 4. Evaluate Base vs Fine-Tuned Per Domain

```bash
python3 ml/evaluate.py
```

## 5. Run Local Inference Server (Port 8001)

```bash
python3 ml/server.py
```

Health check: `curl http://127.0.0.1:8001/health`

The backend (`apps/backend/llm/qwen.ts`) calls `http://127.0.0.1:8001/v1/chat/completions` for `DSA`, `CS_FUNDAMENTALS`, `RESUME`, and `HR` agents. If `ml/server.py` is stopped, those routes explicitly return `503` (never silently mocked).
