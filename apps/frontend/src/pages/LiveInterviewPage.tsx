import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  Bot,
  Code2,
  ExternalLink,
  Lightbulb,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  SkipForward,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { BACKEND_URL, WS_BACKEND_URL } from "@/lib/config";
import { api, CATEGORY_META, getApiError, type InterviewCategory } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceOrb } from "@/components/VoiceOrb";
import { cn } from "@/lib/utils";

type Status = "connecting" | "live" | "ending" | "error";

interface TranscriptMessage {
  id: string;
  type: "Assistant" | "User";
  content: string;
}

interface DsaQuestionRef {
  id: string;
  title: string;
  topic: string;
  difficulty: string;
  sourceUrl?: string;
}

interface DsaState {
  questions: DsaQuestionRef[];
  currentQuestionIndex: number;
  currentStage:
    | "CLARIFY_AND_APPROACH"
    | "CODE"
    | "WALKTHROUGH"
    | "EDGE_CASES"
    | "COMPLEXITY"
    | "DONE";
  totalQuestions: number;
}

const DSA_STAGES = [
  { key: "CLARIFY_AND_APPROACH", label: "1. Clarify & Approach" },
  { key: "CODE", label: "2. Code" },
  { key: "WALKTHROUGH", label: "3. Walkthrough" },
  { key: "EDGE_CASES", label: "4. Edge Cases" },
  { key: "COMPLEXITY", label: "5. Complexity" },
] as const;

function createLevelMeter(ctx: AudioContext, stream: MediaStream) {
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.8;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  return () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i]! - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / data.length) * 3.2);
  };
}

function getRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((t) =>
    MediaRecorder.isTypeSupported(t)
  );
}

export function LiveInterviewPage() {
  const { interviewId } = useParams();
  const navigate = useNavigate();

  const [status, setStatus] = useState<Status>("connecting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [category, setCategory] = useState<InterviewCategory>("GITHUB");
  const [seniorityTitle, setSeniorityTitle] = useState("SDE 1");
  const [difficulty, setDifficulty] = useState("INTERMEDIATE");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [maxQuestions, setMaxQuestions] = useState(5);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [dsaState, setDsaState] = useState<DsaState | null>(null);
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [sending, setSending] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [listening, setListening] = useState(false);
  const [userVoiceActive, setUserVoiceActive] = useState(false);
  const [aiLevel, setAiLevel] = useState(0);
  const [userLevel, setUserLevel] = useState(0);

  const startedRef = useRef<string | null>(null);
  const mutedRef = useRef(muted);
  const aiSpeakingRef = useRef(aiSpeaking);
  const listeningRef = useRef(listening);
  const userVoiceActiveRef = useRef(userVoiceActive);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const sttSocketRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const userStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const userMeterRef = useRef<(() => number) | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalizedRef = useRef("");
  const latestTranscriptRef = useRef("");
  const baseDraftRef = useRef("");
  const rafRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  mutedRef.current = muted;
  aiSpeakingRef.current = aiSpeaking;
  listeningRef.current = listening;
  userVoiceActiveRef.current = userVoiceActive;

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopSpeech = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAiSpeaking(false);
    setAiLevel(0);
  }, []);

  const speakText = useCallback(
    async (text: string) => {
      stopSpeech();
      if (mutedRef.current || !text.trim()) return;
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      try {
        const res = await fetch(`${BACKEND_URL}/api/v1/voice/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`TTS ${res.status}`);
        const blob = await res.blob();
        if (controller.signal.aborted || mutedRef.current) return;

        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onplay = () => setAiSpeaking(true);
        audio.onended = () => {
          URL.revokeObjectURL(url);
          audioUrlRef.current = null;
          audioRef.current = null;
          setAiSpeaking(false);
          setAiLevel(0);
        };
        audio.onerror = () => {
          setAiSpeaking(false);
          setAiLevel(0);
        };
        await audio.play();
      } catch {
        if (controller.signal.aborted || mutedRef.current) return;
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          const u = new SpeechSynthesisUtterance(text);
          u.lang = "en-US";
          u.onstart = () => setAiSpeaking(true);
          u.onend = () => setAiSpeaking(false);
          u.onerror = () => setAiSpeaking(false);
          window.speechSynthesis.speak(u);
        }
      } finally {
        if (ttsAbortRef.current === controller) ttsAbortRef.current = null;
      }
    },
    [stopSpeech]
  );

  const stopMic = useCallback(() => {
    clearSilenceTimer();
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    const ws = sttSocketRef.current;
    sttSocketRef.current = null;
    if (ws) {
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "CloseStream" }));
        } catch {
          // ignore
        }
      }
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000);
      }
    }
    userStreamRef.current?.getTracks().forEach((t) => t.stop());
    userStreamRef.current = null;
    userMeterRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setListening(false);
    setUserVoiceActive(false);
    setUserLevel(0);
  }, [clearSilenceTimer]);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    stopSpeech();
    stopMic();
  }, [stopMic, stopSpeech]);

  useEffect(() => {
    const tick = (time: number) => {
      if (aiSpeakingRef.current) {
        setAiLevel(
          Math.min(1, 0.28 + Math.abs(Math.sin(time * 0.008)) * 0.35 + Math.abs(Math.sin(time * 0.019)) * 0.18)
        );
      } else {
        setAiLevel(0);
      }

      if (userMeterRef.current) {
        setUserLevel(userMeterRef.current());
      } else if (userVoiceActiveRef.current) {
        setUserLevel(Math.min(1, 0.28 + Math.abs(Math.sin(time * 0.009)) * 0.36));
      } else if (listeningRef.current) {
        setUserLevel(0.1 + Math.abs(Math.sin(time * 0.004)) * 0.08);
      } else {
        setUserLevel(0);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cleanup();
  }, [cleanup]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTranscript, sending]);

  const startOrResume = useCallback(async () => {
    if (!interviewId) return;
    setStatus("connecting");
    setErrorMessage(null);
    try {
      const res = await api.post(`/api/v1/interviews/${interviewId}/start`, {});
      const data = res.data;
      setCategory((data.category || "GITHUB") as InterviewCategory);
      setDifficulty(data.difficulty || "INTERMEDIATE");
      if (data.seniorityTitle) setSeniorityTitle(data.seniorityTitle);
      setQuestionIndex(data.currentQuestionIndex || 1);
      setMaxQuestions(data.maxQuestions || 5);
      if (data.dsaState) setDsaState(data.dsaState);

      if (data.resumed && Array.isArray(data.transcript)) {
        setMessages(
          data.transcript.map((m: any) => ({
            id: m.id,
            type: m.type,
            content: m.content,
          }))
        );
      } else {
        setMessages([
          { id: data.messageId || crypto.randomUUID(), type: "Assistant", content: data.reply },
        ]);
        void speakText(data.reply);
      }
      setStatus("live");
    } catch (err) {
      const msg = getApiError(err, "Could not start the interview session.");
      setErrorMessage(msg);
      setStatus("error");
      toast.error(msg);
    }
  }, [interviewId, speakText]);

  useEffect(() => {
    if (!interviewId || startedRef.current === interviewId) return;
    startedRef.current = interviewId;
    void startOrResume();
  }, [interviewId, startOrResume]);

  const sendAction = useCallback(
    async (action: "ANSWER" | "HINT" | "SKIP", overrideText?: string, overrideCode?: string) => {
      if (!interviewId || sending || status !== "live") return;
      const submittedCode = (overrideCode ?? "").trim();
      const text =
        action === "ANSWER"
          ? (overrideText ?? draft).trim() || (submittedCode ? "Here is my code solution." : "")
          : overrideText?.trim() || "";
      if (action === "ANSWER" && !text && !submittedCode) return;

      clearSilenceTimer();
      if (listeningRef.current) stopMic();
      stopSpeech();

      const tempId = `user-${Date.now()}`;
      const displayText =
        action === "HINT"
          ? "Could I get a hint?"
          : action === "SKIP"
            ? "Skipped this question."
            : submittedCode
              ? `${text}\n\n\`\`\`\n${submittedCode}\n\`\`\``
              : text;

      setMessages((prev) => [...prev, { id: tempId, type: "User", content: displayText }]);
      if (action === "ANSWER") {
        setDraft("");
        setLiveTranscript("");
        finalizedRef.current = "";
        latestTranscriptRef.current = "";
        baseDraftRef.current = "";
      }
      setSending(true);

      try {
        const res = await api.post(`/api/v1/interviews/${interviewId}/message`, {
          action,
          message: text,
          ...(submittedCode ? { code: submittedCode } : {}),
          clientTurnId: crypto.randomUUID(),
        });
        setQuestionIndex(res.data.currentQuestionIndex ?? questionIndex);
        if (res.data.difficulty) setDifficulty(res.data.difficulty);
        if (res.data.dsaState) {
          const prevIdx = dsaState?.currentQuestionIndex;
          const nextIdx = res.data.dsaState.currentQuestionIndex;
          setDsaState(res.data.dsaState);
          if (typeof prevIdx === "number" && nextIdx !== prevIdx) {
            setCode("");
          }
        }
        setMessages((prev) => [
          ...prev,
          { id: res.data.messageId || crypto.randomUUID(), type: "Assistant", content: res.data.reply },
        ]);
        void speakText(res.data.reply);
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (action === "ANSWER" && !submittedCode) setDraft(text);
        toast.error(getApiError(err, "Failed to send response"));
      } finally {
        setSending(false);
      }
    },
    [clearSilenceTimer, draft, dsaState?.currentQuestionIndex, interviewId, questionIndex, sending, speakText, status, stopMic, stopSpeech]
  );

  async function toggleMic() {
    if (listening) {
      const captured = latestTranscriptRef.current.trim();
      stopMic();
      if (captured) void sendAction("ANSWER", captured);
      return;
    }

    stopSpeech();
    clearSilenceTimer();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      toast.error("Microphone permission denied.");
      return;
    }

    userStreamRef.current = stream;
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      userMeterRef.current = createLevelMeter(ctx, stream);
    } catch {
      userMeterRef.current = null;
    }

    baseDraftRef.current = draft.trim();
    finalizedRef.current = "";
    latestTranscriptRef.current = baseDraftRef.current;
    setLiveTranscript(baseDraftRef.current);

    const ws = new WebSocket(`${WS_BACKEND_URL}/api/v1/voice/stt`);
    sttSocketRef.current = ws;
    setListening(true);

    const mimeType = getRecorderMimeType();
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorderRef.current = rec;
    rec.addEventListener("dataavailable", (e) => {
      if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) ws.send(e.data);
    });

    ws.onopen = () => {
      if (recorderRef.current === rec && rec.state === "inactive") rec.start(250);
    };

    ws.onmessage = (e) => {
      try {
        const payload = JSON.parse(e.data);
        if (payload.type === "error") {
          toast.error(payload.error || "Deepgram STT error");
          stopMic();
          return;
        }
        if (payload.type === "UtteranceEnd") {
          const toSend = latestTranscriptRef.current.trim();
          if (toSend) {
            stopMic();
            void sendAction("ANSWER", toSend);
          }
          return;
        }
        const chunk: string = (payload.channel?.alternatives?.[0]?.transcript || "").trim();
        if (chunk) {
          setUserVoiceActive(true);
          if (payload.is_final) {
            finalizedRef.current = [finalizedRef.current, chunk].filter(Boolean).join(" ");
          }
          const combined = [baseDraftRef.current, finalizedRef.current, payload.is_final ? "" : chunk]
            .filter(Boolean)
            .join(" ");
          latestTranscriptRef.current = combined;
          setLiveTranscript(combined);
          setDraft(combined);
          clearSilenceTimer();
          silenceTimerRef.current = setTimeout(() => {
            const toSend = latestTranscriptRef.current.trim();
            stopMic();
            if (toSend) void sendAction("ANSWER", toSend);
          }, 1800);
        } else if (payload.speech_final) {
          setUserVoiceActive(false);
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      toast.error("Could not connect to Deepgram STT proxy.");
      stopMic();
    };
    ws.onclose = () => {
      if (sttSocketRef.current === ws) stopMic();
    };
  }

  async function endInterview() {
    setStatus("ending");
    cleanup();
    if (interviewId) {
      api.post(`/api/v1/interviews/${interviewId}/complete`, {}).catch(() => {});
    }
    navigate(`/result/${interviewId}`);
  }

  const meta = CATEGORY_META[category] ?? CATEGORY_META.GITHUB;
  const userSpeaking = listening && (userVoiceActive || userLevel > 0.06) && !aiSpeaking;
  const isDsa = category === "DSA" && dsaState !== null;
  const activeDsaQ = isDsa
    ? dsaState.questions[dsaState.currentQuestionIndex] ?? dsaState.questions[0]
    : null;
  const activeStageIndex = isDsa
    ? DSA_STAGES.findIndex((s) => s.key === dsaState.currentStage)
    : -1;

  function handleCodeKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${code.slice(0, start)}  ${code.slice(end)}`;
      setCode(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  }

  return (
    <main className="flex h-screen w-screen flex-col overflow-hidden bg-[#08090D] text-[#F4F5FA]">
      <header className="flex items-center justify-between border-b border-[#272B38] bg-[#101218] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className={cn("rounded-full border px-2.5 py-0.5 font-mono text-[10px]", meta.badge)}>
            {meta.shortTitle}
          </span>
          <span className="font-mono text-[11px] text-[#9298A8]">{seniorityTitle}</span>
          <span className="hidden font-mono text-[11px] text-[#9298A8] sm:inline">
            • Q {Math.min(questionIndex, maxQuestions)}/{maxQuestions}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden rounded-full border border-[#272B38] bg-[#171A23] px-2.5 py-0.5 font-mono text-[10px] text-[#43D9E8] sm:inline">
            Deepgram Aura-2 + Nova-3
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setMuted((prev) => {
                if (!prev) stopSpeech();
                return !prev;
              });
            }}
            className="text-[#9298A8] hover:text-[#F4F5FA]"
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </Button>
        </div>
      </header>

      {/* DSA Stage Stepper */}
      {isDsa && status === "live" && (
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#272B38] bg-[#0C0E14] px-5 py-2">
          <span className="mr-2 shrink-0 font-mono text-[10px] font-semibold text-[#8B7CFF]">
            Q{dsaState.currentQuestionIndex + 1}/{dsaState.totalQuestions}
          </span>
          {DSA_STAGES.map((stage, idx) => {
            const done = dsaState.currentStage === "DONE" || (activeStageIndex !== -1 && idx < activeStageIndex);
            const active = stage.key === dsaState.currentStage;
            return (
              <span
                key={stage.key}
                className={cn(
                  "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px]",
                  active
                    ? "border-[#8B7CFF] bg-[#8B7CFF]/20 text-[#F4F5FA]"
                    : done
                      ? "border-[#42C98B]/40 bg-[#42C98B]/10 text-[#42C98B]"
                      : "border-[#272B38] bg-[#101218] text-[#9298A8]"
                )}
              >
                {stage.label}
              </span>
            );
          })}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col items-center overflow-hidden px-4 py-5 sm:px-6">
        {status === "connecting" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[#9298A8]">
            <Loader2 className="size-7 animate-spin text-[#8B7CFF]" />
            <p className="text-sm">Initializing {meta.title}…</p>
          </div>
        ) : status === "error" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="max-w-md rounded-xl border border-[#FF647C]/30 bg-[#FF647C]/10 px-4 py-3 text-sm text-[#FF647C]">
              {errorMessage}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => navigate("/")}>
                Back to dashboard
              </Button>
              <Button
                onClick={() => void startOrResume()}
                className="bg-[#8B7CFF] text-[#08090D]"
              >
                Retry
              </Button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "grid min-h-0 w-full flex-1 gap-4 overflow-hidden",
              isDsa ? "max-w-7xl grid-cols-1 lg:grid-cols-2" : "max-w-3xl grid-cols-1"
            )}
          >
            {/* Left / Main Transcript Column */}
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
              <div className="flex shrink-0 items-center justify-center gap-10 sm:gap-20">
                <VoiceOrb
                  level={aiLevel}
                  speaking={aiSpeaking}
                  label="Interviewer"
                  sublabel={sending ? "Thinking…" : muted ? "Muted" : meta.shortTitle}
                  icon={Bot}
                  accent="violet"
                />
                <VoiceOrb
                  level={userLevel}
                  speaking={userSpeaking}
                  label="You"
                  sublabel={listening ? "Mic on (Nova-3)" : "Type or click mic"}
                  icon={User}
                  accent="emerald"
                />
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-[#272B38] bg-[#101218] p-4">
                {messages.map((m) => {
                  const isAi = m.type === "Assistant";
                  return (
                    <div
                      key={m.id}
                      className={cn("flex gap-3", isAi ? "justify-start" : "flex-row-reverse")}
                    >
                      <div
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-full text-white",
                          isAi
                            ? "bg-gradient-to-br from-[#8B7CFF] to-indigo-600"
                            : "bg-gradient-to-br from-[#42C98B] to-teal-600"
                        )}
                      >
                        {isAi ? <Bot className="size-3.5" /> : <User className="size-3.5" />}
                      </div>
                      <div
                        className={cn(
                          "max-w-[82%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                          isAi
                            ? "rounded-tl-sm border border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
                            : "rounded-tr-sm bg-[#8B7CFF] text-[#08090D]"
                        )}
                      >
                        {m.content}
                      </div>
                    </div>
                  );
                })}

                {listening && (
                  <div className="flex flex-row-reverse gap-3">
                    <div className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#42C98B] to-teal-600 text-white">
                      <Mic className="size-3.5 animate-pulse" />
                    </div>
                    <div className="max-w-[82%] whitespace-pre-wrap rounded-2xl rounded-tr-sm border border-[#42C98B]/40 bg-[#42C98B]/15 px-4 py-2.5 text-sm italic text-[#F4F5FA]">
                      {liveTranscript || "Listening via Deepgram… speak your answer"}
                    </div>
                  </div>
                )}

                {sending && (
                  <div className="flex items-center gap-3">
                    <div className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#8B7CFF] to-indigo-600 text-white">
                      <Bot className="size-3.5" />
                    </div>
                    <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-[#272B38] bg-[#171A23] px-4 py-2.5 text-sm text-[#9298A8]">
                      <Loader2 className="size-3.5 animate-spin" />
                      Thinking…
                    </div>
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </div>
            </div>

            {/* Right Column: Assigned DB Question + Plain Text Code Editor (DSA only) */}
            {isDsa && activeDsaQ && (
              <div className="flex min-h-0 flex-col gap-3 overflow-hidden rounded-2xl border border-[#272B38] bg-[#101218] p-4">
                <div className="shrink-0 rounded-xl border border-[#272B38] bg-[#171A23] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] font-semibold text-[#8B7CFF]">
                        {activeDsaQ.id}
                      </span>
                      <span className="rounded-full border border-[#43D9E8]/30 bg-[#43D9E8]/10 px-2 py-0.5 font-mono text-[10px] text-[#43D9E8]">
                        {activeDsaQ.topic}
                      </span>
                      <span className="rounded-full border border-[#F5B85C]/30 bg-[#F5B85C]/10 px-2 py-0.5 font-mono text-[10px] uppercase text-[#F5B85C]">
                        {activeDsaQ.difficulty}
                      </span>
                    </div>
                    {activeDsaQ.sourceUrl && (
                      <a
                        href={activeDsaQ.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[#9298A8] hover:text-[#43D9E8]"
                      >
                        Reference <ExternalLink className="size-3" />
                      </a>
                    )}
                  </div>
                  <h2 className="mt-2 text-base font-semibold text-[#F4F5FA]">
                    {activeDsaQ.title}
                  </h2>
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#272B38] bg-[#08090D]">
                  <div className="flex items-center justify-between border-b border-[#272B38] bg-[#171A23] px-3 py-2">
                    <span className="flex items-center gap-1.5 font-mono text-[11px] text-[#F4F5FA]">
                      <Code2 className="size-3.5 text-[#43D9E8]" />
                      Code Editor
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[#9298A8]">
                        {code.split("\n").length} lines
                      </span>
                      <button
                        type="button"
                        onClick={() => setCode("")}
                        className="text-[11px] text-[#9298A8] hover:text-[#FF647C]"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <textarea
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    onKeyDown={handleCodeKeyDown}
                    spellCheck={false}
                    placeholder={`// Write your solution for "${activeDsaQ.title}" here...\n// Use Tab to indent. Click "Submit Code" when ready.`}
                    className="min-h-[180px] flex-1 resize-none bg-[#08090D] p-3.5 font-mono text-xs leading-relaxed text-[#F4F5FA] placeholder:text-[#9298A8]/50 focus:outline-none"
                  />
                  <div className="flex items-center justify-between border-t border-[#272B38] bg-[#101218] px-3 py-2.5">
                    <span className="text-[11px] text-[#9298A8]">
                      {dsaState.currentStage === "CODE"
                        ? "Ready for your code submission!"
                        : "Explain approach first, then submit code when prompted."}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      disabled={sending || status !== "live" || !code.trim()}
                      onClick={() => void sendAction("ANSWER", draft || undefined, code)}
                      className="gap-1.5 bg-[#42C98B] text-[#08090D] hover:bg-[#52D99B]"
                    >
                      {sending ? <Loader2 className="size-3.5 animate-spin" /> : <Code2 className="size-3.5" />}
                      Submit Code
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t border-[#272B38] bg-[#101218] px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2">
            <Button
              type="button"
              variant={listening ? "default" : "outline"}
              size="icon"
              onClick={() => void toggleMic()}
              disabled={status !== "live" || sending}
              className="shrink-0 rounded-full"
            >
              {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </Button>
            <Input
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (!listening) baseDraftRef.current = e.target.value;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendAction("ANSWER");
                }
              }}
              placeholder={listening ? "Listening via Deepgram…" : "Type your answer or click mic…"}
              disabled={status !== "live" || sending}
              className="flex-1 border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
            />
            <Button
              type="button"
              onClick={() => void sendAction("ANSWER")}
              disabled={status !== "live" || sending || !draft.trim()}
              className="shrink-0 gap-1.5 bg-[#8B7CFF] text-[#08090D] hover:bg-[#9D90FF]"
            >
              {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void sendAction("HINT")}
              disabled={status !== "live" || sending}
              className="gap-1.5 border-[#272B38] bg-[#171A23] text-[#F5B85C]"
            >
              <Lightbulb className="size-3.5" />
              Hint
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void sendAction("SKIP")}
              disabled={status !== "live" || sending}
              className="gap-1.5 border-[#272B38] bg-[#171A23] text-[#9298A8]"
            >
              <SkipForward className="size-3.5" />
              Skip
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void endInterview()}
              disabled={status === "ending"}
              className="gap-1.5 rounded-full px-4"
            >
              <PhoneOff className="size-3.5" />
              End
            </Button>
          </div>
        </div>
      </footer>
    </main>
  );
}
