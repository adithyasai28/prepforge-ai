import { SpeechTracker } from "@/lib/speech";
import { Whiteboard, blank, type Drawing, type DesignState } from "@/components/Whiteboard";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  ExternalLink,
  Lightbulb,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  SkipForward,
  Square,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { BACKEND_URL, WS_BACKEND_URL } from "@/lib/config";
import { api, CATEGORY_META, getApiError, isAdminUser, type InterviewCategory } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceOrb } from "@/components/VoiceOrb";
import { cn } from "@/lib/utils";

type Status = "connecting" | "live" | "ending" | "error";

interface TranscriptMessage {
  id: string;
  type: "Assistant" | "User";
  content: string;
  isCheckIn?: boolean;
}

interface DsaQuestionRef {
  contract?: string;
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

interface SubtitleState {
  messageId: string;
  fullText: string;
  visibleText: string;
  phase: "preparing" | "speaking";
}

interface WeightedToken {
  text: string;
  endWeight: number;
}

function buildWeightedTokens(text: string): { tokens: WeightedToken[]; totalWeight: number } {
  const parts = text.match(/\S+\s*/g) || [];
  let acc = 0;
  const tokens: WeightedToken[] = parts.map((part) => {
    const trimmed = part.trim();
    // Base weight proportional to word length + slight natural pause on punctuation
    let w = Math.max(1.5, trimmed.length * 0.45);
    if (/[.!?]$/.test(trimmed)) w += 3.2;
    else if (/[,;:]$/.test(trimmed)) w += 1.6;
    if (part.includes("\n")) w += 1.8;
    acc += w;
    return { text: part, endWeight: acc };
  });
  return { tokens, totalWeight: acc || 1 };
}

function sliceByProgress(
  tokens: WeightedToken[],
  totalWeight: number,
  progress: number
): string {
  if (progress <= 0) return "";
  if (progress >= 1) return tokens.map((t) => t.text).join("");
  const target = progress * totalWeight;
  let out = "";
  for (const t of tokens) {
    out += t.text;
    if (t.endWeight >= target) break;
  }
  return out.trimEnd();
}

const CHECK_IN_DELAY_MS = 20_000;

function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " code snippet ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitIntoSpeechChunks(text: string): string[] {
  const cleaned = cleanForSpeech(text);
  if (!cleaned) return [];
  // Split at sentence endings while keeping punctuation attached
  const raw = cleaned.match(/[^.!?\n]+[.!?]+(?:\s+|$)|[^.!?\n]+$/g) || [cleaned];
  const chunks: string[] = [];
  for (const part of raw) {
    const t = part.trim();
    if (!t) continue;
    // Keep very short chunks like "Sure!" or "Hello!" separate so voice starts fast & word sync is exact
    // Only break very long clauses (> 140 chars) at commas/semicolons for tight per-chunk duration sync
    if (t.length > 140) {
      const subParts = t.match(/[^,;]+[,;]+(?:\s+|$)|[^,;]+$/g) || [t];
      let buf = "";
      for (const s of subParts) {
        const st = s.trim();
        if (!st) continue;
        if (buf && (buf + " " + st).length > 110) {
          chunks.push(buf);
          buf = st;
        } else {
          buf = buf ? `${buf} ${st}` : st;
        }
      }
      if (buf) chunks.push(buf);
    } else {
      chunks.push(t);
    }
  }
  return chunks;
}

function buildHumanCheckIn(
  category: InterviewCategory | null,
  dsaStage?: DsaState["currentStage"]
): string {
  if (category === "DSA") {
    switch (dsaStage) {
      case "CODE":
        return "Take your time—coding live takes real focus. Would you like me to clarify anything about the problem, give you a quick hint, or keep quiet while you work through it?";
      case "WALKTHROUGH":
        return "Whenever you're ready, feel free to trace your code on a tiny example. Should I repeat what I'm looking for, or point you to a good line to start with?";
      case "EDGE_CASES":
        return "No rush at all—edge cases can be sneaky. Want a small nudge on what kind of tricky inputs to check?";
      case "COMPLEXITY":
        return "Take a moment to work through the Big-O. Should I repeat the question, or give you a hint on how to count the work inside your loop or recursion?";
      default:
        return "Take your time—no rush at all. Would you like me to repeat or rephrase the problem, or would a quick hint help get your approach going?";
    }
  }
  switch (category) {
    case "SYSTEM_DESIGN":
      return "Take your time thinking through the architecture. Would you like me to repeat the prompt, or should we break it down starting with the core requirements?";
    case "CS_FUNDAMENTALS":
      return "No worries if you need a moment to recall that. Would you like me to repeat the question, or rephrase it with a quick real-world example?";
    case "GITHUB":
      return "Take your time thinking back to that project. Should I repeat the question, or would you like to talk about a different part of your repo?";
    case "RESUME":
      return "No rush thinking back to that experience. Want me to repeat the question, or focus on another detail from your resume?";
    case "HR":
      return "Take your time thinking of a good example—there's no rush. Would you like me to repeat the question, or help frame it using Situation, Task, Action, and Result?";
    default:
      return "Take your time—no rush at all. Would you like me to repeat the question, or offer a quick hint?";
  }
}

function getDraftStorageKey(interviewId: string): string {
  return `prepforge:interview-draft:${interviewId}`;
}

function getRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((t) =>
    MediaRecorder.isTypeSupported(t)
  );
}

export function LiveInterviewPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const { interviewId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const initialCategory =
    (location.state as { category?: InterviewCategory } | null)?.category ?? null;

  const [status, setStatus] = useState<Status>("connecting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [category, setCategory] = useState<InterviewCategory | null>(initialCategory);
  const [seniorityTitle, setSeniorityTitle] = useState("SDE 1");
  const [difficulty, setDifficulty] = useState("INTERMEDIATE");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [maxQuestions, setMaxQuestions] = useState(5);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [dsaState, setDsaState] = useState<DsaState | null>(null);
  const [design,setDesign] = useState<DesignState>();
  const [drawing,setDrawing] = useState<Drawing>(blank);
  const [mobileBoard,showBoard] = useState(false);
  const boardKey = "prepforge:whiteboard:"+user?.id+":"+interviewId;
  const [testReport, setTestReport] = useState<string>("");
  const [code, setCode] = useState("");
  const [draft, setDraft] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [sending, setSending] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [subtitleState, setSubtitleState] = useState<SubtitleState | null>(null);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [muted, setMuted] = useState(false);
  const [listening, setListening] = useState(false);
  const [userVoiceActive, setUserVoiceActive] = useState(false);
  const [silenceSeconds, setSilenceSeconds] = useState(0);
  const [aiLevel, setAiLevel] = useState(0);
  const [userLevel, setUserLevel] = useState(0);

  const startedRef = useRef<string | null>(null);
  const allowExitRef = useRef(false);
  const speechSessionRef = useRef(0);
  const lastActivityAtRef = useRef(Date.now());
  const checkedInForTurnRef = useRef(false);
  const categoryRef = useRef(category);
  const dsaStateRef = useRef(dsaState);
  const sendingRef = useRef(sending);
  const statusRef = useRef(status);
  const subtitleStateRef = useRef(subtitleState);
  const mutedRef = useRef(muted);
  const aiSpeakingRef = useRef(aiSpeaking);
  const listeningRef = useRef(listening);
  const userVoiceActiveRef = useRef(userVoiceActive);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const subtitleRafRef = useRef<number | null>(null);
  const subtitleFallbackTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sttSocketRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const userStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const userMeterRef = useRef<(() => number) | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalizedRef = useRef("");
  const speech = useRef(new SpeechTracker());
  const [followUp,setFollowUp] = useState(false);
  useEffect(() => { speech.current.reset(); }, [interviewId]);
  const latestTranscriptRef = useRef("");
  const baseDraftRef = useRef("");
  const rafRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  categoryRef.current = category;
  dsaStateRef.current = dsaState;
  sendingRef.current = sending;
  statusRef.current = status;
  subtitleStateRef.current = subtitleState;
  mutedRef.current = muted;
  aiSpeakingRef.current = aiSpeaking;
  listeningRef.current = listening;
  userVoiceActiveRef.current = userVoiceActive;

  // Restore any unsaved draft/code for this interview on reload
  useEffect(() => {
    if (!interviewId) return;
    try {
      const raw = localStorage.getItem(getDraftStorageKey(interviewId));
      if (!raw) return;
      const saved = JSON.parse(raw) as { draft?: string; code?: string };
      if (typeof saved.draft === "string" && saved.draft) {
        setDraft(saved.draft);
        baseDraftRef.current = saved.draft;
      }
      if (typeof saved.code === "string" && saved.code) {
        setCode(saved.code);
      }
    } catch {
      // ignore corrupted storage
    }
  }, [interviewId]);

  // Persist unsaved draft/code locally so page reloads never lose candidate typing
  useEffect(() => {
    if (!interviewId || status !== "live") return;
    try {
      if (!draft && !code) {
        localStorage.removeItem(getDraftStorageKey(interviewId));
      } else {
        localStorage.setItem(
          getDraftStorageKey(interviewId),
          JSON.stringify({ draft, code })
        );
      }
    } catch {
      // ignore quota errors
    }
  }, [code, draft, interviewId, status]);

  // Warn before reloading/closing tab during an active interview
  useEffect(() => {
    if (status !== "live") return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowExitRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [status]);

  // Intercept browser Back button while interview is live
  useEffect(() => {
    if (status !== "live") return;
    window.history.pushState({ interviewGuard: true }, "");
    const handlePopState = () => {
      if (allowExitRef.current) return;
      window.history.pushState({ interviewGuard: true }, "");
      setShowLeaveModal(true);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [status]);

  const clearSubtitleTimers = useCallback(() => {
    if (subtitleRafRef.current) {
      cancelAnimationFrame(subtitleRafRef.current);
      subtitleRafRef.current = null;
    }
    if (subtitleFallbackTimerRef.current) {
      clearInterval(subtitleFallbackTimerRef.current);
      subtitleFallbackTimerRef.current = null;
    }
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopSpeech = useCallback(() => {
    speechSessionRef.current += 1;
    clearSubtitleTimers();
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
    setSubtitleState(null);
  }, [clearSubtitleTimers]);

  const speakChunkWithBrowser = useCallback(
    (
      chunkText: string,
      prefix: string,
      messageId: string | undefined,
      sessionId: number,
      signal: AbortSignal
    ): Promise<void> => {
      return new Promise((resolve) => {
        if (
          signal.aborted ||
          mutedRef.current ||
          speechSessionRef.current !== sessionId ||
          typeof window === "undefined" ||
          !("speechSynthesis" in window)
        ) {
          resolve();
          return;
        }
        const { tokens, totalWeight } = buildWeightedTokens(chunkText);
        const u = new SpeechSynthesisUtterance(chunkText);
        u.lang = "en-US";
        let gotBoundary = false;

        u.onstart = () => {
          if (speechSessionRef.current !== sessionId) return;
          setAiSpeaking(true);
          if (messageId) {
            const estMs = Math.max(700, tokens.length * 350);
            const startedAt = Date.now();
            subtitleFallbackTimerRef.current = setInterval(() => {
              if (gotBoundary || signal.aborted || speechSessionRef.current !== sessionId) {
                clearSubtitleTimers();
                return;
              }
              const progress = Math.min(1, (Date.now() - startedAt) / estMs);
              const spoken = sliceByProgress(tokens, totalWeight, progress);
              setSubtitleState((prev) =>
                prev && prev.messageId === messageId
                  ? { ...prev, visibleText: prefix ? `${prefix} ${spoken}` : spoken, phase: "speaking" }
                  : prev
              );
              if (progress >= 1) clearSubtitleTimers();
            }, 60);
          }
        };

        u.onboundary = (event) => {
          if (!messageId || speechSessionRef.current !== sessionId || event.charIndex === undefined) {
            return;
          }
          gotBoundary = true;
          const endIdx = Math.min(chunkText.length, event.charIndex + (event.charLength || 1));
          const nextSpace = chunkText.indexOf(" ", endIdx);
          const sliceEnd = nextSpace === -1 ? chunkText.length : nextSpace;
          const spoken = chunkText.slice(0, sliceEnd);
          setSubtitleState((prev) =>
            prev && prev.messageId === messageId
              ? { ...prev, visibleText: prefix ? `${prefix} ${spoken}` : spoken, phase: "speaking" }
              : prev
          );
        };

        u.onend = () => {
          clearSubtitleTimers();
          resolve();
        };
        u.onerror = () => {
          clearSubtitleTimers();
          resolve();
        };
        window.speechSynthesis.speak(u);
      });
    },
    [clearSubtitleTimers]
  );

  const speakText = useCallback(
    async (text: string, messageId?: string, options?: { isCheckIn?: boolean }) => {
      stopSpeech();
      if (mutedRef.current || !text.trim()) {
        setSubtitleState(null);
        lastActivityAtRef.current = Date.now();
        return;
      }

      const sessionId = speechSessionRef.current;
      const controller = new AbortController();
      ttsAbortRef.current = controller;

      const chunks = splitIntoSpeechChunks(text);
      if (chunks.length === 0) {
        setSubtitleState(null);
        return;
      }

      if (messageId) {
        setSubtitleState({
          messageId,
          fullText: text,
          visibleText: "",
          phase: "preparing",
        });
      }

      // Kick off fetching TTS audio chunks with parallel lookahead so chunk 1 starts fast
      // and chunk N+1 is already downloaded before chunk N finishes playing.
      const fetchAudioBlob = async (chunkText: string): Promise<Blob | null> => {
        try {
          const res = await fetch(`${BACKEND_URL}/api/v1/voice/tts`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: chunkText }),
            signal: controller.signal,
          });
          if (!res.ok) return null;
          return await res.blob();
        } catch {
          return null;
        }
      };

      const blobPromises: Promise<Blob | null>[] = chunks.map((c, idx) =>
        idx === 0 ? fetchAudioBlob(c) : Promise.resolve(null)
      );

      let spokenSoFar = "";
      try {
        for (let i = 0; i < chunks.length; i++) {
          if (controller.signal.aborted || mutedRef.current || speechSessionRef.current !== sessionId) {
            return;
          }

          // Prefetch next chunk in parallel while we fetch/play current chunk
          if (i + 1 < chunks.length) {
            blobPromises[i + 1] = fetchAudioBlob(chunks[i + 1]!);
          }

          const chunkText = chunks[i]!;
          const blob = await blobPromises[i];

          if (controller.signal.aborted || mutedRef.current || speechSessionRef.current !== sessionId) {
            return;
          }

          if (blob) {
            const url = URL.createObjectURL(blob);
            audioUrlRef.current = url;
            const audio = new Audio(url);
            audioRef.current = audio;
            const { tokens, totalWeight } = buildWeightedTokens(chunkText);

            await new Promise<void>((resolve) => {
              let settled = false;
              const finish = () => {
                if (settled) return;
                settled = true;
                clearSubtitleTimers();
                if (audioUrlRef.current === url) {
                  URL.revokeObjectURL(url);
                  audioUrlRef.current = null;
                } else {
                  URL.revokeObjectURL(url);
                }
                if (audioRef.current === audio) audioRef.current = null;
                resolve();
              };

              const syncLoop = () => {
                if (
                  controller.signal.aborted ||
                  speechSessionRef.current !== sessionId ||
                  audioRef.current !== audio
                ) {
                  finish();
                  return;
                }
                if (messageId && Number.isFinite(audio.duration) && audio.duration > 0) {
                  // Slight lead/trail trim so first word shows right as speech starts, never before
                  const lead = Math.min(0.05, audio.duration * 0.04);
                  const effective = Math.max(0.1, audio.duration - lead - Math.min(0.08, audio.duration * 0.06));
                  const progress = Math.max(0, Math.min(1, (audio.currentTime - lead) / effective));
                  const spoken = sliceByProgress(tokens, totalWeight, progress);
                  const combined = spokenSoFar ? (spoken ? `${spokenSoFar} ${spoken}` : spokenSoFar) : spoken;
                  setSubtitleState((prev) =>
                    prev && prev.messageId === messageId
                      ? { ...prev, visibleText: combined, phase: "speaking" }
                      : prev
                  );
                }
                if (!audio.paused && !audio.ended) {
                  subtitleRafRef.current = requestAnimationFrame(syncLoop);
                }
              };

              audio.onplay = () => {
                if (speechSessionRef.current !== sessionId) {
                  audio.pause();
                  finish();
                  return;
                }
                setAiSpeaking(true);
                if (messageId) {
                  setSubtitleState((prev) =>
                    prev && prev.messageId === messageId ? { ...prev, phase: "speaking" } : prev
                  );
                  subtitleRafRef.current = requestAnimationFrame(syncLoop);
                }
              };
              audio.onended = finish;
              audio.onerror = finish;
              audio.play().catch(async () => {
                finish();
                await speakChunkWithBrowser(chunkText, spokenSoFar, messageId, sessionId, controller.signal);
              });
            });
          } else {
            await speakChunkWithBrowser(chunkText, spokenSoFar, messageId, sessionId, controller.signal);
          }

          spokenSoFar = spokenSoFar ? `${spokenSoFar} ${chunkText}` : chunkText;
          if (messageId && speechSessionRef.current === sessionId && !controller.signal.aborted) {
            setSubtitleState((prev) =>
              prev && prev.messageId === messageId
                ? { ...prev, visibleText: spokenSoFar, phase: "speaking" }
                : prev
            );
          }
        }
      } finally {
        if (ttsAbortRef.current === controller) ttsAbortRef.current = null;
        if (speechSessionRef.current === sessionId) {
          clearSubtitleTimers();
          setAiSpeaking(false);
          setAiLevel(0);
          setSubtitleState(null);
          // Start 20s idle countdown AFTER interviewer finishes speaking
          lastActivityAtRef.current = Date.now();
          if (!options?.isCheckIn) {
            checkedInForTurnRef.current = false;
          }
        }
      }
    },
    [clearSubtitleTimers, speakChunkWithBrowser, stopSpeech]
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

  const wrapped = !!design && questionIndex > maxQuestions;
  // 20-second human silence check-in: never interrupts active speech or typing,
  // gently asks if the candidate wants the question repeated or a hint after 20s of silence.
  useEffect(() => {
    if(wrapped) return;
    const id = setInterval(() => {
      if (
        statusRef.current !== "live" ||
        sendingRef.current ||
        aiSpeakingRef.current ||
        subtitleStateRef.current !== null ||
        checkedInForTurnRef.current
      ) {
        setSilenceSeconds(0);
        return;
      }

      const elapsedMs = Date.now() - lastActivityAtRef.current;
      setSilenceSeconds(Math.floor(elapsedMs / 1000));

      if (elapsedMs >= CHECK_IN_DELAY_MS) {
        checkedInForTurnRef.current = true;
        lastActivityAtRef.current = Date.now();
        setSilenceSeconds(0);

        // Gently pause mic? No — keep listening if they paused mid-answer unless they want to send,
        // wait: avoid TTS echoing into an open mic; briefly stop mic ONLY if user is completely silent for 20s
        // while keeping their captured draft safe so they don't lose a single word.
        if (listeningRef.current) {
          stopMic();
        }

        const checkInText = buildHumanCheckIn(
          categoryRef.current,
          dsaStateRef.current?.currentStage
        );
        const checkInId = `checkin-${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          { id: checkInId, type: "Assistant", content: checkInText, isCheckIn: true },
        ]);
        void speakText(checkInText, checkInId, { isCheckIn: true });
      }
    }, 1000);

    return () => clearInterval(id);
  }, [speakText, stopMic, wrapped]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveTranscript, sending, subtitleState?.visibleText]);

  const startOrResume = useCallback(async () => {
    if (!interviewId) return;
    setStatus("connecting");
    setErrorMessage(null);
    try {
      const res = await api.post(`/api/v1/interviews/${interviewId}/start`, {});
      const data = res.data;

      // If user reloaded or navigated back to an already finished/evaluating interview, go to results
      if (data.status === "Done" || data.status === "Evaluating") {
        allowExitRef.current = true;
        navigate(`/result/${interviewId}`, { replace: true });
        return;
      }

      setCategory((data.category || "GITHUB") as InterviewCategory);
      setDifficulty(data.difficulty || "INTERMEDIATE");
      if (data.seniorityTitle) setSeniorityTitle(data.seniorityTitle);
      setQuestionIndex(data.currentQuestionIndex || 1);
      setMaxQuestions(data.maxQuestions || 5);
      if (data.dsaState) setDsaState(data.dsaState);
      setDesign(data.design);
      setFollowUp(!!data.followUp);
      if (data.design) {
        let saved = data.design.drawing ?? blank;
        try {
          const raw = localStorage.getItem(boardKey);
          if (raw) {
            const draft = JSON.parse(raw);
            if(Array.isArray(draft?.nodes)&&Array.isArray(draft?.edges)) saved=draft;
          }
        } catch { /* Use the server snapshot. */ }
        setDrawing(saved);
      }

      if (data.resumed && Array.isArray(data.transcript)) {
        setMessages(
          data.transcript.map((m: any) => ({
            id: m.id,
            type: m.type,
            content: m.content,
          }))
        );
        setSubtitleState(null);
        lastActivityAtRef.current = Date.now();
        checkedInForTurnRef.current = false;
        toast.success("Interview resumed where you left off.");
      } else {
        const msgId = data.messageId || crypto.randomUUID();
        setMessages([{ id: msgId, type: "Assistant", content: data.reply }]);
        checkedInForTurnRef.current = false;
        void speakText(data.reply, msgId);
      }
      setStatus("live");
    } catch (err) {
      const msg = getApiError(err, "Could not start the interview session.");
      setErrorMessage(msg);
      setStatus("error");
      toast.error(msg);
    }
  }, [interviewId, navigate, speakText, boardKey]);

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
      lastActivityAtRef.current = Date.now();
      checkedInForTurnRef.current = false;
      setSilenceSeconds(0);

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
          ...(design ? { drawing } : {}),
          ...(action === "ANSWER" && { speech: speech.current.summary() }),
          ...(submittedCode ? { code: submittedCode } : {}),
          clientTurnId: crypto.randomUUID(),
        });
        if(design){
          try {
            if(localStorage.getItem(boardKey) === JSON.stringify(drawing)) localStorage.removeItem(boardKey);
          } catch { /* The submitted diagram is on the server. */ }
          showBoard(false);
        }
        if (res.data.tests) {
          const { passed, total, errors, example } = res.data.tests;
          setTestReport(`Last submission · ${passed}/${total} passed${errors ? " · " + errors + " execution errors" : ""}${example ? " · " + example : ""}`);
        }
        if(action!=="HINT") speech.current.reset();
        if(action==="SKIP") {
          setDraft("");
          setLiveTranscript("");
        }
        setFollowUp(!!res.data.followUp);
        setQuestionIndex(res.data.currentQuestionIndex ?? questionIndex);
        if (res.data.difficulty) setDifficulty(res.data.difficulty);
        if (res.data.dsaState) {
          const prevIdx = dsaState?.currentQuestionIndex;
          const nextIdx = res.data.dsaState.currentQuestionIndex;
          setDsaState(res.data.dsaState);
          if (typeof prevIdx === "number" && nextIdx !== prevIdx) {
            setTestReport("");
            setCode("");
          }
        }
        const msgId = res.data.messageId || crypto.randomUUID();
        setMessages((prev) => [
          ...prev,
          { id: msgId, type: "Assistant", content: res.data.reply },
        ]);
        void speakText(res.data.reply, msgId);
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (action === "ANSWER" && !submittedCode) setDraft(text);
        toast.error(getApiError(err, "Failed to send response"));
      } finally {
        setSending(false);
      }
    },
    [boardKey, design, drawing, clearSilenceTimer, draft, dsaState?.currentQuestionIndex, interviewId, questionIndex, sending, speakText, status, stopMic, stopSpeech]
  );

  function finishSpeakingAndSend() {
    const captured = (latestTranscriptRef.current || draft).trim();
    stopMic();
    if (captured) {
      void sendAction("ANSWER", captured);
    }
  }

  function pauseMicKeepDraft() {
    stopMic();
    lastActivityAtRef.current = Date.now();
    setSilenceSeconds(0);
  }

  function repeatLastQuestion() {
    const lastReal = [...messages]
      .reverse()
      .find((m) => m.type === "Assistant" && !m.isCheckIn);
    if (!lastReal) return;
    lastActivityAtRef.current = Date.now();
    checkedInForTurnRef.current = false;
    setSilenceSeconds(0);
    if (listeningRef.current) stopMic();
    void speakText(lastReal.content, lastReal.id, { isCheckIn: true });
  }

  async function toggleMic() {
    if (listening) {
      finishSpeakingAndSend();
      return;
    }

    stopSpeech();
    clearSilenceTimer();
    lastActivityAtRef.current = Date.now();
    setSilenceSeconds(0);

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

    speech.current.start();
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
          toast.error(payload.error || "Speech recognition error");
          stopMic();
          return;
        }
        if (payload.type === "UtteranceEnd") {
          // Do NOT auto-submit — candidates often pause to think mid-answer!
          setUserVoiceActive(false);
          return;
        }
        const chunk: string = (payload.channel?.alternatives?.[0]?.transcript || "").trim();
        if (chunk) {
          setUserVoiceActive(true);
          lastActivityAtRef.current = Date.now();
          setSilenceSeconds(0);
          speech.current.add(payload.channel.alternatives[0].words, !!payload.is_final);
          if (payload.is_final) {
            finalizedRef.current = [finalizedRef.current, chunk].filter(Boolean).join(" ");
          }
          const combined = [baseDraftRef.current, finalizedRef.current, payload.is_final ? "" : chunk]
            .filter(Boolean)
            .join(" ");
          latestTranscriptRef.current = combined;
          setLiveTranscript(combined);
          setDraft(combined);
        } else if (payload.speech_final) {
          setUserVoiceActive(false);
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      toast.error("Could not connect to voice service.");
      stopMic();
    };
    ws.onclose = () => {
      if (sttSocketRef.current === ws) stopMic();
    };
  }

  function leaveInterviewToDashboard() {
    allowExitRef.current = true;
    setShowLeaveModal(false);
    cleanup();
    navigate("/");
  }

  async function endInterview() {
    if (sending || status==="ending") return;
    if (design && interviewId) {
      setStatus("ending");
      setShowLeaveModal(false);
      stopMic();
      stopSpeech();
      try {
        await api.post(`/api/v1/interviews/${interviewId}/complete`, {drawing});
      } catch(err) {
        setStatus("live");
        toast.error(getApiError(err,"Could not evaluate. Try ending the interview again."));
        return;
      }
      try { localStorage.removeItem(boardKey); } catch { /* Optional draft storage */ }
    }
    allowExitRef.current = true;
    setShowLeaveModal(false);
    setStatus("ending");
    cleanup();
    if (interviewId) {
      try {
        localStorage.removeItem(getDraftStorageKey(interviewId));
      } catch {
        // ignore
      }
      if(!design) api.post(`/api/v1/interviews/${interviewId}/complete`, {}).catch(() => {});
    }
    navigate(`/result/${interviewId}`);
  }

  const meta = category ? CATEGORY_META[category] : null;
  const headerBadgeLabel = meta ? meta.shortTitle : "Interview";
  const headerBadgeClass = meta
    ? meta.badge
    : "text-[#9298A8] bg-[#171A23] border-[#272B38]";
  const initLabel = meta ? meta.title : "your interview";
  const userSpeaking = listening && (userVoiceActive || userLevel > 0.06) && !aiSpeaking;

  const isDsa = category === "DSA" && dsaState !== null;
  const showCodeEditor = isDsa && dsaState.currentStage !== "CLARIFY_AND_APPROACH";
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (status === "live") {
                setShowLeaveModal(true);
              } else {
                allowExitRef.current = true;
                cleanup();
                navigate("/");
              }
            }}
            className="gap-1.5 px-2 text-[#9298A8] hover:text-[#F4F5FA]"
          >
            <ArrowLeft className="size-4" />
            <span className="hidden sm:inline">Back</span>
          </Button>
          <span className={cn("rounded-full border px-2.5 py-0.5 font-mono text-[10px]", headerBadgeClass)}>
            {headerBadgeLabel}
          </span>
          <span className="font-mono text-[11px] text-[#9298A8]">{seniorityTitle}</span>
          <span className="hidden font-mono text-[11px] text-[#9298A8] sm:inline">
            • Q {Math.min(questionIndex, maxQuestions)}/{maxQuestions}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <span className="hidden rounded-full border border-[#272B38] bg-[#171A23] px-2.5 py-0.5 font-mono text-[10px] text-[#43D9E8] sm:inline">
              Deepgram Aura-2 + Nova-3
            </span>
          )}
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

      {design && (
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-2">
          <button className="shrink-0 rounded-lg bg-cyan-300/10 px-3 py-2 text-xs text-cyan-200 lg:hidden" onClick={()=>showBoard(!mobileBoard)}>{mobileBoard?"Transcript":"Whiteboard"}</button>
          <div className="flex gap-2 overflow-x-auto">
          {followUp && <span className="shrink-0 rounded-full bg-cyan-300/10 px-3 py-1 text-xs text-cyan-200">Follow-up</span>}
          {design.stages.map((stage,i)=><span key={stage} aria-current={questionIndex===i+1?"step":undefined} className={cn("shrink-0 rounded-full px-3 py-1 text-xs",questionIndex===i+1?"bg-violet-500/20 text-violet-200":questionIndex>i+1?"text-teal-300":"text-slate-400")}>{i+1}. {stage}</span>)}
          {!design.stages.length&&<span className="text-sm text-cyan-200">Design discussion</span>}
          </div>
        </div>
      )}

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
            <p className="text-sm">Initializing {initLabel}…</p>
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
              design ? "max-w-[1600px] grid-cols-1 grid-rows-1 lg:grid-cols-[minmax(320px,2fr)_minmax(0,3fr)]" : isDsa ? "max-w-7xl grid-cols-1 lg:grid-cols-2" : "max-w-3xl grid-cols-1"
            )}
          >
            {/* Left / Main Transcript Column */}
            <div className={cn("min-h-0 flex-1 flex-col gap-4 overflow-hidden",design&&mobileBoard?"hidden lg:flex":"flex")}>
              <div className="flex shrink-0 items-center justify-center gap-10 sm:gap-20">
                <VoiceOrb
                  level={aiLevel}
                  speaking={aiSpeaking}
                  label="Interviewer"
                  sublabel={
                    sending
                      ? "Thinking…"
                      : subtitleState?.phase === "preparing"
                        ? "Preparing voice…"
                        : aiSpeaking
                          ? "Speaking…"
                          : muted
                            ? "Muted"
                            : headerBadgeLabel
                  }
                  icon={Bot}
                  accent="violet"
                />
                <VoiceOrb
                  level={userLevel}
                  speaking={userSpeaking}
                  label="You"
                  sublabel={
                    listening ? (isAdmin ? "Mic on (Nova-3)" : "Mic on") : "Type or click mic"
                  }
                  icon={User}
                  accent="emerald"
                />
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-[#272B38] bg-[#101218] p-4">
                {messages.map((m) => {
                  const isAi = m.type === "Assistant";
                  const isSubtitled = isAi && subtitleState?.messageId === m.id;
                  const isPreparingVoice = isSubtitled && subtitleState.phase === "preparing";
                  const displayedText = isSubtitled ? subtitleState.visibleText : m.content;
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
                            ? m.isCheckIn
                              ? "rounded-tl-sm border border-[#F5B85C]/30 bg-[#F5B85C]/10 text-[#F4F5FA]"
                              : "rounded-tl-sm border border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
                            : "rounded-tr-sm bg-[#8B7CFF] text-[#08090D]"
                        )}
                      >
                        {isPreparingVoice ? (
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-2 text-[#9298A8]">
                              <Loader2 className="size-3.5 animate-spin text-[#8B7CFF]" />
                              Speaking shortly…
                            </span>
                            <button
                              type="button"
                              onClick={() => stopSpeech()}
                              className="text-[11px] text-[#8B7CFF] underline-offset-2 hover:underline"
                            >
                              Show text
                            </button>
                          </div>
                        ) : (
                          <>
                            {displayedText}
                            {isSubtitled && (
                              <span
                                aria-hidden="true"
                                className="ml-0.5 inline-block h-3.5 w-1 animate-pulse rounded-sm bg-[#8B7CFF] align-middle"
                              />
                            )}
                            {m.isCheckIn && !isSubtitled && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={repeatLastQuestion}
                                  className="inline-flex items-center gap-1 rounded-full border border-[#272B38] bg-[#171A23] px-2.5 py-1 text-[11px] text-[#43D9E8] hover:border-[#43D9E8]/50"
                                >
                                  <RotateCcw className="size-3" />
                                  Repeat Question
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void sendAction("HINT")}
                                  disabled={wrapped || sending || status !== "live"}
                                  className="inline-flex items-center gap-1 rounded-full border border-[#272B38] bg-[#171A23] px-2.5 py-1 text-[11px] text-[#F5B85C] hover:border-[#F5B85C]/50"
                                >
                                  <Lightbulb className="size-3" />
                                  Give me a Hint
                                </button>
                              </div>
                            )}
                          </>
                        )}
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
                      {liveTranscript || "Listening… speak your answer"}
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

            {design && <section className={cn("min-h-0 flex-col gap-2 overflow-y-auto rounded-2xl border border-white/10 bg-[#101218] p-3", mobileBoard?"flex":"hidden lg:flex")}
              onPointerDown={()=>{lastActivityAtRef.current=Date.now()}}>
              <div className="shrink-0">
                <h2 className="font-semibold">{design.problem ? "Design "+design.problem : "Architecture whiteboard"}</h2>
                <p className="line-clamp-2 text-xs text-slate-400" title={design.concepts.join(" · ")}>{design.concepts.join(" · ")}</p>
              </div>
              <Whiteboard drawing={drawing} busy={sending||status!=="live"||wrapped} onChange={next=>{
                lastActivityAtRef.current=Date.now();
                setDrawing(next);
                try { localStorage.setItem(boardKey,JSON.stringify(next)); } catch { /* Send still works. */ }
              }} onShare={()=>void sendAction("ANSWER",draft.trim()||"Please review the design I drew on the whiteboard.")}/>
              <p className="text-xs text-slate-400">Your diagram accompanies each response and the final evaluation.</p>
            </section>}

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
                  {activeDsaQ.contract && <p className="mt-1 font-mono text-xs text-cyan-200">{activeDsaQ.contract}</p>}
                  {testReport && <p role="status" className="mt-1 text-xs text-amber-200">{testReport}</p>}
                </div>

                {showCodeEditor ? (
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
                      onChange={(e) => {
                        setCode(e.target.value);
                        lastActivityAtRef.current = Date.now();
                        setSilenceSeconds(0);
                      }}
                      onKeyDown={handleCodeKeyDown}
                      spellCheck={false}
                      placeholder={`// Write your solution for "${activeDsaQ.title}" here...\n// Use Tab to indent. Click "Submit Code" when ready.`}
                      className="min-h-[180px] flex-1 resize-none bg-[#08090D] p-3.5 font-mono text-xs leading-relaxed text-[#F4F5FA] placeholder:text-[#9298A8]/50 focus:outline-none"
                    />
                    <div className="flex items-center justify-between border-t border-[#272B38] bg-[#101218] px-3 py-2.5">
                      <span className="text-[11px] text-[#9298A8]">
                        {dsaState.currentStage === "CODE"
                          ? "Ready for your code submission!"
                          : "You can review or update your submitted code."}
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
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#272B38] bg-[#0C0E14] px-6 py-10 text-center">
                    <div className="grid size-11 place-items-center rounded-full border border-[#8B7CFF]/30 bg-[#8B7CFF]/10 text-[#8B7CFF]">
                      <MessageSquare className="size-5" />
                    </div>
                    <h3 className="mt-4 text-sm font-semibold text-[#F4F5FA]">
                      Discussion Stage — No Code Yet
                    </h3>
                    <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#9298A8]">
                      Start by asking clarifying questions and explaining your high-level approach.
                      The code editor will unlock automatically in{" "}
                      <span className="font-mono text-[#43D9E8]">Step 2: Code</span>.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t border-[#272B38] bg-[#101218] px-4 py-3.5 sm:px-6">
        {listening && (
          <div className="mx-auto mb-2.5 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[#42C98B]/30 bg-[#42C98B]/10 px-3.5 py-2">
            <div className="flex items-center gap-2 text-xs text-[#F4F5FA]">
              <span className="size-2 animate-pulse rounded-full bg-[#42C98B]" />
              <span>
                Listening — take your time, I won&apos;t cut you off.
                {silenceSeconds >= 5 && (
                  <span className="ml-1.5 font-mono text-[11px] text-[#9298A8]">
                    ({silenceSeconds}s pause)
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={pauseMicKeepDraft}
                className="h-7 gap-1 border-[#272B38] bg-[#171A23] px-2.5 text-[11px] text-[#9298A8] hover:text-[#F4F5FA]"
              >
                <Square className="size-3" />
                Pause
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!draft.trim() && !liveTranscript.trim()}
                onClick={finishSpeakingAndSend}
                className="h-7 gap-1 bg-[#42C98B] px-3 text-[11px] font-medium text-[#08090D] hover:bg-[#52D99B]"
              >
                <Check className="size-3.5" />
                Done Speaking — Send
              </Button>
            </div>
          </div>
        )}
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2">
            <Button
              type="button"
              variant={listening ? "default" : "outline"}
              size="icon"
              onClick={() => void toggleMic()}
              disabled={wrapped || status !== "live" || sending}
              className="shrink-0 rounded-full"
            >
              {listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </Button>
            <Input
              value={draft}
              onChange={(e) => {
                if(!e.target.value.trim()) {
                  speech.current.reset();
                  if(listening) speech.current.start();
                }
                setDraft(e.target.value);
                lastActivityAtRef.current = Date.now();
                setSilenceSeconds(0);
                if (!listening) baseDraftRef.current = e.target.value;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendAction("ANSWER");
                }
              }}
              placeholder={wrapped?"Select End for your feedback":listening ? "Listening… speak your answer or type" : "Type your answer or click mic…"}
              disabled={wrapped || status !== "live" || sending}
              className="flex-1 border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
            />
            <Button
              type="button"
              onClick={() => void sendAction("ANSWER")}
              disabled={wrapped || status !== "live" || sending || !draft.trim()}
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
              disabled={wrapped || status !== "live" || sending}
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
              disabled={wrapped || status !== "live" || sending}
              className="gap-1.5 border-[#272B38] bg-[#171A23] text-[#9298A8]"
            >
              <SkipForward className="size-3.5" />
              Skip
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void endInterview()}
              disabled={status === "ending" || sending}
              className="gap-1.5 rounded-full px-4"
            >
              <PhoneOff className="size-3.5" />
              {status==="ending"?"Evaluating…":"End"}
            </Button>
          </div>
        </div>
      </footer>

      {showLeaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#272B38] bg-[#101218] p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-[#F4F5FA]">Leave active interview?</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#9298A8]">
              Your conversation and any unsaved draft/code are saved automatically. You can resume
              anytime from <span className="text-[#F4F5FA]">Interview History</span>, or end now
              to generate your evaluation.
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowLeaveModal(false)}
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              >
                Stay
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={leaveInterviewToDashboard}
                className="border-[#F5B85C]/40 bg-[#F5B85C]/10 text-[#F5B85C] hover:bg-[#F5B85C]/20"
              >
                Leave &amp; Resume Later
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => void endInterview()}
                disabled={sending || status==="ending"}
                className="gap-1.5"
              >
                <PhoneOff className="size-3.5" />
                End &amp; Evaluate
              </Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
