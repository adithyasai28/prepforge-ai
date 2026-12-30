import type { Server } from "http";
import { WebSocketServer, WebSocket } from "ws";

const DEFAULT_TTS_MODEL = "aura-2-thalia-en";
const DEFAULT_STT_MODEL = "nova-3";

export async function synthesizeSpeech(
  text: string,
  model?: string
): Promise<{ audio: ArrayBuffer; contentType: string; model: string }> {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    throw new Error("DEEPGRAM_API_KEY is not configured");
  }

  const chosenModel = (model || process.env.DEEPGRAM_TTS_MODEL || DEFAULT_TTS_MODEL).trim();
  const url = `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(chosenModel)}&encoding=mp3`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Deepgram TTS failed (${response.status}): ${errText}`);
  }

  return {
    audio: await response.arrayBuffer(),
    contentType: response.headers.get("content-type") || "audio/mpeg",
    model: chosenModel,
  };
}

/**
 * Proxies browser microphone audio over WebSocket to Deepgram Nova STT
 * so DEEPGRAM_API_KEY stays strictly on the backend.
 */
export function attachDeepgramSttProxy(server: Server) {
  const wss = new WebSocketServer({ server, path: "/api/v1/voice/stt" });

  wss.on("connection", (clientWs) => {
    const apiKey = process.env.DEEPGRAM_API_KEY;
    if (!apiKey) {
      clientWs.send(
        JSON.stringify({ type: "error", error: "DEEPGRAM_API_KEY is not configured" })
      );
      clientWs.close(1011, "Deepgram not configured");
      return;
    }

    const sttModel = process.env.DEEPGRAM_STT_MODEL || DEFAULT_STT_MODEL;
    const params = new URLSearchParams({
      model: sttModel,
      language: "en",
      smart_format: "true",
      punctuate: "true",
      filler_words: "true",
      interim_results: "true",
      endpointing: "700",
      utterance_end_ms: "1500",
    });

    const dgWs = new WebSocket(`wss://api.deepgram.com/v1/listen?${params.toString()}`, {
      headers: {
        Authorization: `Token ${apiKey}`,
      },
    });

    const pendingChunks: Buffer[] = [];
    let dgReady = false;

    dgWs.on("open", () => {
      dgReady = true;
      for (const chunk of pendingChunks) {
        if (dgWs.readyState === WebSocket.OPEN) {
          dgWs.send(chunk);
        }
      }
      pendingChunks.length = 0;
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: "ready", model: sttModel }));
      }
    });

    dgWs.on("message", (data) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(data.toString());
      }
    });

    dgWs.on("error", (err) => {
      console.error("Deepgram STT WebSocket error:", err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({ type: "error", error: "Deepgram STT connection error" })
        );
        clientWs.close(1011, "Deepgram STT error");
      }
    });

    dgWs.on("close", (code, reason) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(code === 1000 ? 1000 : 1011, reason.toString() || undefined);
      }
    });

    clientWs.on("message", (data, isBinary) => {
      if (!isBinary) {
        const text = data.toString();
        if (text === '{"type":"Finalize"}' || text === '{"type":"CloseStream"}') {
          if (dgWs.readyState === WebSocket.OPEN) dgWs.send(text);
        }
        return;
      }

      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      if (dgReady && dgWs.readyState === WebSocket.OPEN) {
        dgWs.send(buf);
      } else if (pendingChunks.length < 40) {
        pendingChunks.push(buf);
      }
    });

    clientWs.on("close", () => {
      if (dgWs.readyState === WebSocket.OPEN) {
        try {
          dgWs.send(JSON.stringify({ type: "CloseStream" }));
        } catch {
          // ignore
        }
        dgWs.close(1000);
      } else if (dgWs.readyState === WebSocket.CONNECTING) {
        dgWs.terminate();
      }
    });

    clientWs.on("error", (err) => {
      console.error("Client STT WebSocket error:", err);
      if (dgWs.readyState === WebSocket.OPEN || dgWs.readyState === WebSocket.CONNECTING) {
        dgWs.terminate();
      }
    });
  });

  return wss;
}
