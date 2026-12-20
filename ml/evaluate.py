"""Compares base Qwen2.5-3B-Instruct vs LoRA fine-tuned adapter per interview domain."""
from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

TEST_PATH = Path("ml/datasets/v1/test.jsonl")
MODEL_ID = "Qwen/Qwen2.5-3B-Instruct"
ADAPTER_PATH = Path("ml/adapters/interviewer-lora")
OUT_PATH = Path("ml/eval/report.json")


def run_eval(use_adapter: bool, rows: list[dict]):
    from mlx_lm import generate, load

    adapter = str(ADAPTER_PATH) if use_adapter and ADAPTER_PATH.exists() else None
    model, tokenizer = load(MODEL_ID, adapter_path=adapter)
    results = defaultdict(list)

    for row in rows:
        cat = row["metadata"]["category"]
        prompt = tokenizer.apply_chat_template(
            row["messages"][:2], tokenize=False, add_generation_prompt=True
        )
        output = generate(model, tokenizer, prompt=prompt, max_tokens=200, verbose=False)
        results[cat].append(
            {
                "topic": row["metadata"]["topic"],
                "difficulty": row["metadata"]["difficulty"],
                "prompt": row["messages"][1]["content"],
                "reference": row["messages"][2]["content"],
                "prediction": output.strip(),
            }
        )
    return dict(results)


def main():
    if not TEST_PATH.exists():
        print("Missing test split. Run ml/datasets/build_dataset.py first.")
        sys.exit(1)

    rows = [json.loads(line) for line in TEST_PATH.read_text(encoding="utf-8").splitlines() if line.strip()]
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)

    report = {
        "base_model": MODEL_ID,
        "adapter_loaded": ADAPTER_PATH.exists(),
        "base": run_eval(False, rows),
        "fine_tuned": run_eval(True, rows) if ADAPTER_PATH.exists() else None,
    }
    OUT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Saved evaluation report -> {OUT_PATH}")


if __name__ == "__main__":
    main()
