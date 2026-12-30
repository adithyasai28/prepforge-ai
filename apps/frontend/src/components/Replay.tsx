import { AnswerCoaching, type Coaching } from "./AnswerCoaching";
import { Whiteboard, type Drawing } from "./Whiteboard";
import { useEffect, useState } from "react";
import { api, getApiError } from "@/lib/api";

type Grade = { turn: number; score: number; comment: string };
type Message = Coaching & {
  id: string;
  type: string;
  content: string;
  action?: string;
  drawing?: Drawing;
  retries?: SavedRetry[];
};
type SavedRetry = {
  score: number;
  feedback: string;
  retryText: string;
  createdAt: string;
};
type Feedback = {
  score: number;
  feedback: string;
  example: string;
  createdAt: string;
};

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
    const q = transcript
      .slice(0, turn)
      .findLast(
        (t, i) =>
          t.type === "Assistant" &&
          t.action !== "HINT" &&
          transcript[i - 1]?.action !== "HINT",
      );
    return m.type === "User" &&
      q?.type === "Assistant" &&
      m.action !== "HINT" &&
      m.review?.verdict !== "clarification"
      ? [{ q, m, grade: grades.find((g) => g.turn === turn) }]
      : [];
  });
  const [weak, setWeak] = useState(false);
  const target = new URLSearchParams(window.location.search).get("answer");
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      rounds.findIndex((r) => r.m.id === target),
    ),
  );
  const [saved, setSaved] = useState<Record<string, SavedRetry[]>>({});
  useEffect(() => {
    if (target) document.getElementById("replay")?.scrollIntoView();
  }, [target]);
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
        <Retry
          key={round.m.id}
          id={id}
          {...round}
          retries={saved[round.m.id] ?? round.m.retries ?? []}
          onSave={(retry) =>
            setSaved((prev) => ({
              ...prev,
              [round.m.id]: [
                retry,
                ...(prev[round.m.id] ?? round.m.retries ?? []),
              ].slice(0, 5),
            }))
          }
        />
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
  retries,
  onSave,
}: {
  retries: SavedRetry[];
  onSave: (item: SavedRetry) => void;
  id: string;
  m: Message;
  q: Message;
  grade?: Grade;
}) {
  const [submissionId, newSubmission] = useState(() => crypto.randomUUID());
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
        { messageId: m.id, answer, submissionId },
      );
      setFeedback(result.data);
      onSave({ ...result.data, retryText: answer.trim() });
      newSubmission(crypto.randomUUID());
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
      {!!retries.length && (
        <details>
          <summary className="cursor-pointer text-cyan-200">
            Recent practice retries ({retries.length})
          </summary>
          {retries.map((r, i) => (
            <div className="my-2 rounded-lg bg-black/20 p-3" key={i}>
              <strong>
                {new Date(r.createdAt).toLocaleString()} · {r.score}/10
              </strong>
              <p className="my-1 whitespace-pre-wrap break-words">
                {r.retryText}
              </p>
              <p className="text-slate-300">{r.feedback}</p>
            </div>
          ))}
        </details>
      )}
      <textarea
        className="w-full rounded-lg bg-black/30 p-3"
        rows={4}
        maxLength={8000}
        placeholder="Try a stronger answer…"
        value={answer}
        disabled={busy}
        onChange={(e) => {
          newSubmission(crypto.randomUUID());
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
