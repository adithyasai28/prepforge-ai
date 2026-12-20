"""Runs quantized LoRA fine-tuning via MLX-LM on Apple M2 (8 GB RAM)."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

CONFIG_PATH = Path("ml/configs/lora_m2_8gb.yaml")


def main():
    if not CONFIG_PATH.exists():
        print(f"Missing config: {CONFIG_PATH}")
        sys.exit(1)

    cmd = [sys.executable, "-m", "mlx_lm.lora", "--config", str(CONFIG_PATH)]
    print("Running:", " ".join(cmd))
    subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()
