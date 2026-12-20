"""
Local MLX-LM inference server for Qwen2.5-3B-Instruct (4-bit + optional LoRA adapter).
Optimized for Apple M2 (8 GB unified memory): loads one resident model instance
and serializes generation requests to avoid memory spikes.

Run:
  source ml/.venv/bin/activate
  python ml/server.py
"""
from __future__ import annotations

import asyncio
import os
import time
import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

MODEL_ID = os.getenv("QWEN_MODEL_ID", "Qwen/Qwen2.5-3B-Instruct")
ADAPTER_PATH = os.getenv("QWEN_ADAPTER_PATH", "ml/adapters/interviewer-lora")
HOST = os.getenv("QWEN_HOST", "127.0.0.1")
PORT = int(os.getenv("QWEN_PORT", "8001"))

app = FastAPI(title="AI Interviewer Qwen MLX Server")
_gen_lock = asyncio.Lock()
_model = None
_tokenizer = None
_adapter_loaded = False
_load_error: Optional[str] = None


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatCompletionRequest(BaseModel):
    model: Optional[str] = None
    messages: List[ChatMessage]
    max_tokens: int = Field(default=384, ge=16, le=1024)
    temperature: float = Field(default=0.4, ge=0.0, le=1.5)


def _load_model():
    global _model, _tokenizer, _adapter_loaded, _load_error
    if _model is not None:
        return
    try:
        from mlx_lm import load

        adapter = ADAPTER_PATH if Path(ADAPTER_PATH).exists() else None
        _model, _tokenizer = load(MODEL_ID, adapter_path=adapter)
        _adapter_loaded = adapter is not None
        _load_error = None
    except Exception as exc:
        _load_error = str(exc)
        raise


@app.on_event("startup")
def startup():
    try:
        _load_model()
        print(f"Loaded {MODEL_ID} (adapter_loaded={_adapter_loaded})")
    except Exception as exc:
        print(f"Warning: Could not preload MLX model: {exc}")


@app.get("/health")
def health():
    return {
        "status": "ok" if _model is not None else "degraded",
        "model": MODEL_ID,
        "adapter_path": ADAPTER_PATH,
        "adapter_loaded": _adapter_loaded,
        "error": _load_error,
    }


@app.post("/v1/chat/completions")
async def chat_completions(req: ChatCompletionRequest):
    if _model is None or _tokenizer is None:
        raise HTTPException(
            status_code=503,
            detail=f"Qwen MLX model is not loaded: {_load_error or 'mlx_lm unavailable'}",
        )

    async with _gen_lock:
        try:
            from mlx_lm import generate
            from mlx_lm.sample_utils import make_sampler

            prompt = _tokenizer.apply_chat_template(
                [m.model_dump() for m in req.messages],
                tokenize=False,
                add_generation_prompt=True,
            )
            sampler = make_sampler(temp=req.temperature)
            text = await asyncio.to_thread(
                generate,
                _model,
                _tokenizer,
                prompt=prompt,
                max_tokens=req.max_tokens,
                sampler=sampler,
                verbose=False,
            )
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Generation failed: {exc}")

    return {
        "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": f"{MODEL_ID}+lora" if _adapter_loaded else MODEL_ID,
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text.strip()},
                "finish_reason": "stop",
            }
        ],
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT)
