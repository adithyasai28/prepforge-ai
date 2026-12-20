import { BACKEND_URL, WS_BACKEND_URL } from "@/lib/config";
import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
    Bot,
    Loader2,
    Mic,
    MicOff,
    PhoneOff,
    Send,
    User,
    Volume2,
    VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { VoiceOrb } from "./VoiceOrb";
import { cn } from "@/lib/utils";

type Status = "connecting" | "live" | "ending" | "error";

interface TranscriptMessage {
    id: string;
    type: "Assistant" | "User";
    content: string;
}

/** Attaches an analyser to a stream and returns a getter for its current 0..1 volume level. */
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
        const rms = Math.sqrt(sum / data.length);
        return Math.min(1, rms * 3.2);
    };
}

function getSupportedRecorderMimeType(): string | undefined {
    if (typeof MediaRecorder === "undefined") return undefined;
    const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
    ];
    return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function Interview() {
    const { interviewId } = useParams();
    const navigate = useNavigate();

    const [status, setStatus] = useState<Status>("connecting");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [messages, setMessages] = useState<TranscriptMessage[]>([]);
    const [draft, setDraft] = useState("");
    const [liveTranscript, setLiveTranscript] = useState("");
    const [sending, setSending] = useState(false);
    const [aiSpeaking, setAiSpeaking] = useState(false);
    const [muted, setMuted] = useState(false);
    const [listening, setListening] = useState(false);
    const [userVoiceActive, setUserVoiceActive] = useState(false);
    const [aiLevel, setAiLevel] = useState(0);
    const [userLevel, setUserLevel] = useState(0);

    // Refs for cleanup and preventing duplicate session starts under StrictMode.
    const startedRef = useRef<string | null>(null);
    const mutedRef = useRef(muted);
    const aiSpeakingRef = useRef(aiSpeaking);
    const listeningRef = useRef(listening);
    const userVoiceActiveRef = useRef(userVoiceActive);

    // Deepgram TTS refs
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const audioUrlRef = useRef<string | null>(null);
    const ttsAbortRef = useRef<AbortController | null>(null);

    // Deepgram STT refs
    const sttSocketRef = useRef<WebSocket | null>(null);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const userStreamRef = useRef<MediaStream | null>(null);
    const audioCtxRef = useRef<AudioContext | null>(null);
    const userMeterRef = useRef<(() => number) | null>(null);
    const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const finalizedTranscriptRef = useRef("");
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
        if (ttsAbortRef.current) {
            ttsAbortRef.current.abort();
            ttsAbortRef.current = null;
        }
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.onplay = null;
            audioRef.current.onended = null;
            audioRef.current.onerror = null;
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

    const speakFallback = useCallback((text: string) => {
        if (mutedRef.current) return;
        if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "en-US";
        utterance.rate = 1;
        utterance.onstart = () => setAiSpeaking(true);
        utterance.onend = () => {
            setAiSpeaking(false);
            setAiLevel(0);
        };
        utterance.onerror = () => {
            setAiSpeaking(false);
            setAiLevel(0);
        };
        window.speechSynthesis.speak(utterance);
    }, []);

    const speakText = useCallback(
        async (text: string) => {
            stopSpeech();
            if (mutedRef.current || !text.trim()) return;

            const controller = new AbortController();
            ttsAbortRef.current = controller;

            try {
                const response = await fetch(`${BACKEND_URL}/api/v1/voice/tts`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ text }),
                    signal: controller.signal,
                });

                if (!response.ok) {
                    throw new Error(`TTS HTTP ${response.status}`);
                }

                const blob = await response.blob();
                if (controller.signal.aborted || mutedRef.current) return;

                const url = URL.createObjectURL(blob);
                audioUrlRef.current = url;

                const audio = new Audio(url);
                audioRef.current = audio;

                audio.onplay = () => setAiSpeaking(true);
                audio.onended = () => {
                    if (audioUrlRef.current === url) {
                        URL.revokeObjectURL(url);
                        audioUrlRef.current = null;
                    }
                    audioRef.current = null;
                    setAiSpeaking(false);
                    setAiLevel(0);
                };
                audio.onerror = () => {
                    if (audioUrlRef.current === url) {
                        URL.revokeObjectURL(url);
                        audioUrlRef.current = null;
                    }
                    audioRef.current = null;
                    setAiSpeaking(false);
                    setAiLevel(0);
                };

                await audio.play();
            } catch (err) {
                if (controller.signal.aborted) return;
                console.warn("Deepgram TTS unavailable, falling back to browser voice:", err);
                speakFallback(text);
            } finally {
                if (ttsAbortRef.current === controller) {
                    ttsAbortRef.current = null;
                }
            }
        },
        [speakFallback, stopSpeech],
    );

    const stopMic = useCallback(() => {
        clearSilenceTimer();

        const recorder = recorderRef.current;
        recorderRef.current = null;
        if (recorder && recorder.state !== "inactive") {
            try {
                recorder.stop();
            } catch {
                // ignore
            }
        }

        const socket = sttSocketRef.current;
        sttSocketRef.current = null;
        if (socket) {
            socket.onmessage = null;
            socket.onerror = null;
            socket.onclose = null;
            if (socket.readyState === WebSocket.OPEN) {
                try {
                    socket.send(JSON.stringify({ type: "CloseStream" }));
                } catch {
                    // ignore
                }
            }
            if (
                socket.readyState === WebSocket.OPEN ||
                socket.readyState === WebSocket.CONNECTING
            ) {
                socket.close(1000);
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

    // Single animation loop drives both orb volume meters.
    useEffect(() => {
        const tick = (time: number) => {
            if (aiSpeakingRef.current) {
                const wave =
                    0.28 +
                    Math.abs(Math.sin(time * 0.008)) * 0.35 +
                    Math.abs(Math.sin(time * 0.019)) * 0.18;
                setAiLevel(Math.min(1, wave));
            } else {
                setAiLevel(0);
            }

            if (userMeterRef.current) {
                setUserLevel(userMeterRef.current());
            } else if (userVoiceActiveRef.current) {
                const wave =
                    0.28 +
                    Math.abs(Math.sin(time * 0.009)) * 0.36 +
                    Math.abs(Math.sin(time * 0.021)) * 0.18;
                setUserLevel(Math.min(1, wave));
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

    // Auto-scroll transcript as new messages arrive.
    useEffect(() => {
        transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, liveTranscript, sending]);

    // Start the OpenRouter interview session and fetch the opening question.
    const startSession = useCallback(async () => {
        if (!interviewId) return;

        setStatus("connecting");
        setErrorMessage(null);
        try {
            const response = await axios.post(`${BACKEND_URL}/api/v1/session/${interviewId}`, {});
            const reply: string = response.data.reply;
            const messageId: string = response.data.messageId ?? crypto.randomUUID();

            setMessages([{ id: messageId, type: "Assistant", content: reply }]);
            setStatus("live");
            void speakText(reply);
        } catch (err) {
            const message = axios.isAxiosError(err)
                ? err.response?.data?.error || err.response?.data?.message || err.message
                : "Could not start the interview session.";
            setErrorMessage(message);
            setStatus("error");
            toast(message);
        }
    }, [interviewId, speakText]);

    useEffect(() => {
        if (!interviewId || startedRef.current === interviewId) return;
        startedRef.current = interviewId;
        void startSession();
    }, [interviewId, startSession]);

    const sendMessage = useCallback(
        async (overrideText?: string) => {
            const text = (overrideText ?? draft).trim();
            if (!text || sending || status !== "live" || !interviewId) return;

            clearSilenceTimer();
            if (listeningRef.current) stopMic();
            stopSpeech();

            const tempId = `user-${Date.now()}`;
            setMessages((prev) => [...prev, { id: tempId, type: "User", content: text }]);
            setDraft("");
            setLiveTranscript("");
            finalizedTranscriptRef.current = "";
            latestTranscriptRef.current = "";
            baseDraftRef.current = "";
            setSending(true);

            try {
                const response = await axios.post(
                    `${BACKEND_URL}/api/v1/session/${interviewId}/message`,
                    { message: text },
                );
                const reply: string = response.data.reply;
                const messageId: string = response.data.messageId ?? crypto.randomUUID();
                setMessages((prev) => [
                    ...prev,
                    { id: messageId, type: "Assistant", content: reply },
                ]);
                void speakText(reply);
            } catch (err) {
                setMessages((prev) => prev.filter((m) => m.id !== tempId));
                setDraft(text);
                const message = axios.isAxiosError(err)
                    ? err.response?.data?.error || err.response?.data?.message || err.message
                    : "Failed to send your answer. Please try again.";
                toast(message);
            } finally {
                setSending(false);
            }
        },
        [clearSilenceTimer, draft, interviewId, sending, speakText, status, stopMic, stopSpeech],
    );

    async function toggleMic() {
        if (listening) {
            const captured = latestTranscriptRef.current.trim();
            stopMic();
            if (captured) {
                void sendMessage(captured);
            }
            return;
        }

        // Stop AI playback so the mic doesn't transcribe the interviewer's voice.
        stopSpeech();
        clearSilenceTimer();

        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
        } catch {
            toast("Microphone permission denied. Allow mic access or type your answer.");
            return;
        }

        userStreamRef.current = stream;
        try {
            const audioCtx = new AudioContext();
            audioCtxRef.current = audioCtx;
            userMeterRef.current = createLevelMeter(audioCtx, stream);
        } catch {
            userMeterRef.current = null;
        }

        baseDraftRef.current = draft.trim();
        finalizedTranscriptRef.current = "";
        latestTranscriptRef.current = baseDraftRef.current;
        setLiveTranscript(baseDraftRef.current);

        const socket = new WebSocket(`${WS_BACKEND_URL}/api/v1/voice/stt`);
        sttSocketRef.current = socket;
        setListening(true);

        const mimeType = getSupportedRecorderMimeType();
        const mediaRecorder = mimeType
            ? new MediaRecorder(stream, { mimeType })
            : new MediaRecorder(stream);
        recorderRef.current = mediaRecorder;

        mediaRecorder.addEventListener("dataavailable", (event) => {
            if (event.data.size > 0 && socket.readyState === WebSocket.OPEN) {
                socket.send(event.data);
            }
        });

        socket.onopen = () => {
            if (recorderRef.current === mediaRecorder && mediaRecorder.state === "inactive") {
                mediaRecorder.start(250);
            }
        };

        socket.onmessage = (event) => {
            try {
                const payload = JSON.parse(event.data);
                if (payload.type === "error") {
                    toast(payload.error || "Deepgram STT error.");
                    stopMic();
                    return;
                }

                if (payload.type === "UtteranceEnd") {
                    const toSend = latestTranscriptRef.current.trim();
                    if (toSend) {
                        stopMic();
                        void sendMessage(toSend);
                    }
                    return;
                }

                const alt = payload.channel?.alternatives?.[0];
                const chunk: string = (alt?.transcript || "").trim();

                if (chunk) {
                    setUserVoiceActive(true);
                    if (payload.is_final) {
                        finalizedTranscriptRef.current = [
                            finalizedTranscriptRef.current,
                            chunk,
                        ]
                            .filter(Boolean)
                            .join(" ");
                    }

                    const combined = [
                        baseDraftRef.current,
                        finalizedTranscriptRef.current,
                        payload.is_final ? "" : chunk,
                    ]
                        .filter(Boolean)
                        .join(" ");

                    latestTranscriptRef.current = combined;
                    setLiveTranscript(combined);
                    setDraft(combined);

                    clearSilenceTimer();
                    silenceTimerRef.current = setTimeout(() => {
                        const toSend = latestTranscriptRef.current.trim();
                        stopMic();
                        if (toSend) {
                            void sendMessage(toSend);
                        }
                    }, 1800);
                } else if (payload.speech_final) {
                    setUserVoiceActive(false);
                }
            } catch {
                // Ignore malformed keepalive frames.
            }
        };

        socket.onerror = () => {
            toast("Could not connect to Deepgram speech recognition.");
            stopMic();
        };

        socket.onclose = () => {
            if (sttSocketRef.current === socket) {
                stopMic();
            }
        };
    }

    function toggleMute() {
        setMuted((prev) => {
            const next = !prev;
            if (next) stopSpeech();
            return next;
        });
    }

    function endInterview() {
        setStatus("ending");
        cleanup();
        navigate(`/result/${interviewId}`);
    }

    const userSpeaking = listening && (userVoiceActive || userLevel > 0.06) && !aiSpeaking;

    return (
        <main className="flex h-screen w-screen flex-col overflow-hidden">
            {/* Header */}
            <header className="flex items-center justify-between border-b border-border/50 px-6 py-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="relative flex size-2.5">
                        <span
                            className={
                                status === "live"
                                    ? "absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"
                                    : "hidden"
                            }
                        />
                        <span
                            className={
                                "relative inline-flex size-2.5 rounded-full " +
                                (status === "live"
                                    ? "bg-emerald-400"
                                    : status === "error"
                                      ? "bg-destructive"
                                      : "bg-amber-400")
                            }
                        />
                    </span>
                    {status === "connecting"
                        ? "Connecting…"
                        : status === "ending"
                          ? "Wrapping up…"
                          : status === "error"
                            ? "Connection issue"
                            : "Interview live"}
                </div>

                <div className="flex items-center gap-3">
                    <span className="hidden rounded-full border border-border/60 px-2.5 py-0.5 text-[11px] text-muted-foreground sm:inline">
                        Deepgram Aura-2 + Nova-3
                    </span>
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={toggleMute}
                        aria-label={muted ? "Unmute interviewer voice" : "Mute interviewer voice"}
                        title={muted ? "Unmute interviewer voice" : "Mute interviewer voice"}
                    >
                        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
                    </Button>
                    <span className="text-sm text-muted-foreground">AI Interview</span>
                </div>
            </header>

            {/* Stage */}
            <div className="flex min-h-0 flex-1 flex-col items-center overflow-hidden px-6 py-6">
                {status === "connecting" ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
                        <Loader2 className="size-7 animate-spin" />
                        <p className="text-sm">Preparing your interview questions…</p>
                    </div>
                ) : status === "error" ? (
                    <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
                        <p className="max-w-md text-sm text-muted-foreground">
                            {errorMessage || "Unable to connect to the interview backend."}
                        </p>
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => navigate("/")}>
                                Go back
                            </Button>
                            <Button onClick={() => void startSession()}>Retry</Button>
                        </div>
                    </div>
                ) : (
                    <div className="flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-6">
                        {/* Voice orbs */}
                        <div className="flex shrink-0 items-center justify-center gap-10 pt-2 sm:gap-24">
                            <VoiceOrb
                                level={aiLevel}
                                speaking={aiSpeaking}
                                label="Interviewer"
                                sublabel={sending ? "Thinking…" : muted ? "Muted" : "Listening"}
                                icon={Bot}
                                accent="violet"
                            />
                            <VoiceOrb
                                level={userLevel}
                                speaking={userSpeaking}
                                label="You"
                                sublabel={listening ? "Mic on (Deepgram)" : "Type or click mic"}
                                icon={User}
                                accent="emerald"
                            />
                        </div>

                        {/* Live transcript */}
                        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto rounded-xl border border-border/60 bg-card/40 p-4 backdrop-blur">
                            {messages.map((m) => {
                                const isAi = m.type === "Assistant";
                                return (
                                    <div
                                        key={m.id}
                                        className={cn(
                                            "flex gap-3",
                                            isAi ? "justify-start" : "flex-row-reverse",
                                        )}
                                    >
                                        <div
                                            className={cn(
                                                "grid size-7 shrink-0 place-items-center rounded-full text-white",
                                                isAi
                                                    ? "bg-gradient-to-br from-violet-400 to-indigo-600"
                                                    : "bg-gradient-to-br from-emerald-300 to-teal-600",
                                            )}
                                        >
                                            {isAi ? (
                                                <Bot className="size-3.5" />
                                            ) : (
                                                <User className="size-3.5" />
                                            )}
                                        </div>
                                        <div
                                            className={cn(
                                                "max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                                                isAi
                                                    ? "rounded-tl-sm bg-card text-foreground"
                                                    : "rounded-tr-sm bg-primary text-primary-foreground",
                                            )}
                                        >
                                            {m.content}
                                        </div>
                                    </div>
                                );
                            })}

                            {listening && (
                                <div className="flex flex-row-reverse gap-3">
                                    <div className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-300 to-teal-600 text-white">
                                        <Mic className="size-3.5 animate-pulse" />
                                    </div>
                                    <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tr-sm border border-emerald-400/40 bg-primary/80 px-4 py-2.5 text-sm italic leading-relaxed text-primary-foreground">
                                        {liveTranscript || "Listening… speak your answer"}
                                    </div>
                                </div>
                            )}

                            {sending && (
                                <div className="flex items-center gap-3">
                                    <div className="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet-400 to-indigo-600 text-white">
                                        <Bot className="size-3.5" />
                                    </div>
                                    <div className="flex items-center gap-2 rounded-2xl rounded-tl-sm bg-card px-4 py-2.5 text-sm text-muted-foreground">
                                        <Loader2 className="size-3.5 animate-spin" />
                                        Thinking…
                                    </div>
                                </div>
                            )}

                            <div ref={transcriptEndRef} />
                        </div>
                    </div>
                )}
            </div>

            {/* Controls */}
            <footer className="shrink-0 border-t border-border/50 px-6 py-4">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex flex-1 items-center gap-2">
                        <Button
                            type="button"
                            variant={listening ? "default" : "outline"}
                            size="icon"
                            onClick={() => void toggleMic()}
                            disabled={status !== "live" || sending}
                            title={listening ? "Stop and send answer" : "Speak your answer"}
                            aria-label={listening ? "Stop and send answer" : "Speak your answer"}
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
                                    void sendMessage();
                                }
                            }}
                            placeholder={
                                listening
                                    ? "Listening via Deepgram… speak your answer"
                                    : "Type your answer or use the mic…"
                            }
                            disabled={status !== "live" || sending}
                            className="flex-1"
                        />
                        <Button
                            type="button"
                            onClick={() => void sendMessage()}
                            disabled={status !== "live" || sending || !draft.trim()}
                            className="shrink-0 gap-1.5"
                        >
                            {sending ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <Send className="size-4" />
                            )}
                            Send
                        </Button>
                    </div>

                    <Button
                        variant="destructive"
                        onClick={endInterview}
                        disabled={status === "ending"}
                        className="shrink-0 gap-2 rounded-full px-5"
                    >
                        {status === "ending" ? (
                            <Loader2 className="size-4 animate-spin" />
                        ) : (
                            <PhoneOff className="size-4" />
                        )}
                        End interview
                    </Button>
                </div>
            </footer>
        </main>
    );
}
