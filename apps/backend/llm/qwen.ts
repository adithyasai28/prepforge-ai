import axios from "axios";

export interface QwenMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class QwenUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QwenUnavailableError";
  }
}

export type QwenProviderMode = "openrouter" | "mlx";

export function getQwenProvider(): QwenProviderMode {
  const mode = (process.env.QWEN_PROVIDER || "openrouter").toLowerCase();
  return mode === "mlx" ? "mlx" : "openrouter";
}

export function getQwenModelId(): string {
  if (getQwenProvider() === "mlx") {
    return process.env.QWEN_MODEL_ID || "Qwen/Qwen2.5-3B-Instruct";
  }
  return process.env.QWEN_OPENROUTER_MODEL || "qwen/qwen-2.5-72b-instruct";
}

export function getQwenBaseUrl(): string {
  return (process.env.QWEN_MLX_URL || "http://127.0.0.1:8001").replace(/\/$/, "");
}

export async function checkQwenHealth(): Promise<{
  available: boolean;
  provider: QwenProviderMode;
  model?: string;
  adapterLoaded?: boolean;
  error?: string;
}> {
  const provider = getQwenProvider();
  const model = getQwenModelId();

  if (provider === "openrouter") {
    const hasKey = Boolean(process.env.OPENROUTER_API_KEY);
    return {
      available: hasKey,
      provider,
      model,
      error: hasKey ? undefined : "OPENROUTER_API_KEY is not configured",
    };
  }

  try {
    const res = await axios.get(`${getQwenBaseUrl()}/health`, { timeout: 2000 });
    return {
      available: res.data?.status === "ok",
      provider,
      model: res.data?.model || model,
      adapterLoaded: Boolean(res.data?.adapter_loaded),
      error: res.data?.error || undefined,
    };
  } catch (err) {
    return {
      available: false,
      provider,
      model,
      error: err instanceof Error ? err.message : "Qwen MLX server unreachable",
    };
  }
}

export async function callQwenChat(
  messages: QwenMessage[],
  options?: { temperature?: number; maxTokens?: number }
): Promise<{ content: string; model: string }> {
  const provider = getQwenProvider();
  const model = getQwenModelId();

  if (provider === "openrouter") {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      throw new QwenUnavailableError(
        "OPENROUTER_API_KEY is not configured in apps/backend/.env for Qwen API access."
      );
    }

    try {
      const res = await axios.post(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          model,
          messages,
          temperature: options?.temperature ?? 0.4,
          max_tokens: options?.maxTokens ?? 512,
        },
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": "http://localhost:3000",
            "X-Title": "PrepForge AI Interviewer",
          },
          timeout: 60000,
        }
      );

      const content = res.data?.choices?.[0]?.message?.content;
      if (!content || typeof content !== "string") {
        throw new Error(`OpenRouter Qwen (${model}) returned an empty response`);
      }

      return {
        content: content.trim(),
        model: String(res.data?.model || model),
      };
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const detail = err.response?.data?.error?.message || err.message;
        throw new Error(`Qwen API request failed (${model}): ${detail}`);
      }
      throw err;
    }
  }

  // Optional local MLX mode when QWEN_PROVIDER=mlx
  const baseUrl = getQwenBaseUrl();
  try {
    const res = await axios.post(
      `${baseUrl}/v1/chat/completions`,
      {
        messages,
        temperature: options?.temperature ?? 0.4,
        max_tokens: options?.maxTokens ?? 400,
      },
      { timeout: (options?.maxTokens ?? 400) > 1024 ? 180000 : 60000 }
    );

    const content = res.data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") {
      throw new Error("Qwen MLX returned an empty response");
    }

    return {
      content: content.trim(),
      model: String(res.data?.model || model),
    };
  } catch (err) {
    if (axios.isAxiosError(err)) {
      if (err.code === "ECONNREFUSED" || err.code === "ENOTFOUND" || err.response?.status === 503) {
        throw new QwenUnavailableError(
          `Qwen2.5-3B-Instruct local MLX server is not running at ${baseUrl}. Start it with: python3 ml/server.py`
        );
      }
      const detail = err.response?.data?.detail || err.message;
      throw new Error(`Qwen MLX request failed: ${detail}`);
    }
    throw err;
  }
}
