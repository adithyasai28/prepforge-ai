import { AnswerCoaching, type Coaching } from "./AnswerCoaching";
import { Whiteboard, type Drawing } from "./Whiteboard";
import { useState } from "react";
import { api, getApiError } from "@/lib/api";

type Grade = { turn: number; score: number; comment: string };
type Message = Coaching & {
  id: string;
  type: string;
  content: string;
  action?: string;
  drawing?: Drawing;
};
type Feedback = { score: number; feedback: string; example: string };

export function Replay({
  id,
  transcript,
  grades,
}: {
  id: string;
  transcript: Message[];
  grades: Grade[];
}) {
  const rounds = transcript.flatMap((m, turn) => {
    const q = transcript.slice(0,turn).findLast(t => t.type === "Assistant" && t.action !== "HINT");
    return m.type === "User" && q?.type === "Assistant" && m.action !== "HINT" && m.review?.verdict !== "clarification"
      ? [{ q, m, grade: grades.find((g) => g.turn === turn) }]
      : [];
  });
  const [weak, setWeak] = useState(false);
  const [index, setIndex] = useState(0);
  const filtered = weak
    ? rounds.filter((r) => r.m.action === "SKIP" || (r.grade?.score ?? 10) < 6)
    : rounds;
  const round = filtered[index];
  if (!rounds.length) return null;
  return (
    <section
      id="replay"
      className="space-y-4 rounded-2xl border border-violet-400/30 bg-[#131323] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Interview replay</h2>
        <label className="text-sm">
          <input
            type="checkbox"
            checked={weak}
            onChange={(e) => {
              setWeak(e.target.checked);
              setIndex(0);
            }}
          />{" "}
          Below 6 or skipped
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {filtered.map((r, i) => (
          <button
            key={r.m.id}
            aria-pressed={index === i}
            onClick={() => setIndex(i)}
            className="rounded-lg bg-white/5 px-3 py-2 text-xs aria-pressed:bg-violet-600"
          >
            Q{i + 1} · {r.grade?.score ?? "—"}
          </button>
        ))}
      </div>
      {round ? (
        <Retry key={round.m.id} id={id} {...round} />
      ) : (
        <p>No matching questions.</p>
      )}
    </section>
  );
}

function Retry({
  id,
  m,
  q,
  grade,
}: {
  id: string;
  m: Message;
  q: Message;
  grade?: Grade;
}) {
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    setFeedback(undefined);
    try {
      const result = await api.post<Feedback>(
        "/api/v1/interviews/" + id + "/practice",
        { messageId: m.id, answer },
      );
      setFeedback(result.data);
    } catch (e) {
      setError(getApiError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <p className="whitespace-pre-wrap">{q.content}</p>
      <AnswerCoaching {...m} />
      <details>
        <summary className="cursor-pointer text-violet-300">
          Original answer {grade && "· " + grade.score + "/10"}
        </summary>
        <p className="my-2 whitespace-pre-wrap break-words">{m.content}</p>
        {grade?.comment}
        {!!m.drawing?.nodes.length && <Whiteboard drawing={m.drawing} />}
      </details>
      <textarea
        className="w-full rounded-lg bg-black/30 p-3"
        rows={4}
        maxLength={8000}
        placeholder="Try a stronger answer…"
        value={answer}
        disabled={busy}
        onChange={(e) => {
          setAnswer(e.target.value);
          setFeedback(undefined);
        }}
      />
      <button
        disabled={busy || !answer.trim()}
        onClick={submit}
        className="rounded-lg bg-violet-600 px-4 py-2 disabled:opacity-50"
      >
        {busy ? "Reviewing…" : "Review retry"}
      </button>
      <p className="text-xs text-slate-400">
        Practice feedback only. Your interview score stays unchanged.
      </p>
      {error && <p role="alert">{error}</p>}
      {feedback && (
        <div className="space-y-2 rounded-lg bg-black/25 p-4" role="status">
          <strong className="text-teal-300">
            {grade && grade.score + " → "}
            {feedback.score}/10
          </strong>
          <p>{feedback.feedback}</p>
          <h3 className="font-bold">Example response</h3>
          <p>{feedback.example}</p>
        </div>
      )}
    </div>
  );
}
