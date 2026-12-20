"""Validates JSONL splits for schema integrity, deduplication, and topic leakage."""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

DATASET_DIR = Path(sys.argv[1] if len(sys.argv) > 1 else "ml/datasets/v1")


def validate():
    seen_prompts = set()
    topics_by_split = {}
    errors = []

    for split in ("train", "valid", "test"):
        path = DATASET_DIR / f"{split}.jsonl"
        if not path.exists():
            errors.append(f"Missing split file: {path}")
            continue

        counts = Counter()
        split_topics = set()
        with path.open("r", encoding="utf-8") as f:
            for idx, line in enumerate(f, start=1):
                try:
                    row = json.loads(line)
                except json.JSONDecodeError as exc:
                    errors.append(f"{split}:{idx} invalid JSON: {exc}")
                    continue

                msgs = row.get("messages")
                meta = row.get("metadata")
                if not isinstance(msgs, list) or len(msgs) < 3:
                    errors.append(f"{split}:{idx} requires >= 3 messages")
                    continue
                if [m.get("role") for m in msgs[:3]] != ["system", "user", "assistant"]:
                    errors.append(f"{split}:{idx} roles must start with system, user, assistant")
                if any(not str(m.get("content", "")).strip() for m in msgs):
                    errors.append(f"{split}:{idx} contains empty message content")

                key = (meta.get("category"), msgs[1]["content"], msgs[2]["content"])
                if key in seen_prompts:
                    errors.append(f"{split}:{idx} duplicate example detected")
                seen_prompts.add(key)

                counts[meta.get("category", "UNKNOWN")] += 1
                if meta.get("topic"):
                    split_topics.add(meta["topic"])

        topics_by_split[split] = split_topics
        print(f"[{split}] total={sum(counts.values())} categories={dict(counts)}")

    for a, b in (("train", "valid"), ("train", "test"), ("valid", "test")):
        overlap = topics_by_split.get(a, set()) & topics_by_split.get(b, set())
        if overlap:
            errors.append(f"Topic leakage between {a} and {b}: {sorted(overlap)}")

    if errors:
        print("\nVALIDATION FAILED:")
        for e in errors:
            print(f" - {e}")
        sys.exit(1)

    print("\nVALIDATION PASSED: 0 errors, 0 duplicates, 0 topic leakage.")


if __name__ == "__main__":
    validate()
