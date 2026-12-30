import { combine, type Speech } from "@/lib/speech";

export type Coaching = {
  speech?: Speech;
  review?: {
    stage: number;
    verdict:
      | "off_topic"
      | "unsupported"
      | "explained"
      | "partial"
      | "clarification"
      | "unverified";
    flow: string;
    missing: string[];
  };
};
const labels = {
  off_topic: "Off topic",
  unsupported: "Needs reasoning",
  partial: "Partially answered",
  explained: "Explained",
  clarification: "Clarification · unscored",
  unverified: "Couldn’t verify · unscored",
};
function timing(s: Speech) {
  const rate = 60000 / s.durationMs;
  return [
    s.pauses + " pause" + (s.pauses === 1 ? "" : "s"),
    ...(s.longestMs
      ? ["Longest " + (s.longestMs / 1000).toFixed(1) + "s"]
      : []),
    ...(s.durationMs >= 15000
      ? [
          (s.pauses * rate).toFixed(1) + " pauses/min",
          Math.round(s.words * rate) + " words/min",
        ]
      : []),
  ].join(" · ");
}
export function Delivery({ transcript }: { transcript: Coaching[] }) {
  const timed = transcript.flatMap((m) => (m.speech ? [m.speech] : []));
  const speech = combine(timed);
  if (!speech) return null;
  return (
    <section className="rounded-2xl border border-white/10 bg-[#101218] p-5">
      <h2 className="font-semibold">Speaking flow</h2>
      <p className="my-2 text-sm text-teal-200">{timing(speech)}</p>
      <p className="text-xs leading-relaxed text-slate-400">
        Estimated from {timed.length} voice{" "}
        {timed.length === 1 ? "answer" : "answers"} (
        {Math.round(speech.durationMs / 1000)}s). Pauses are gaps of 1.5 seconds
        or more between words with the mic on. Rates appear after 15 seconds.{" "}
        {speech.provisional ? "Includes interim transcription. " : ""}Timing has
        no effect on your score.
      </p>
    </section>
  );
}

export function AnswerCoaching({ review, speech }: Coaching) {
  if (!review && !speech) return null;
  return (
    <div className="mt-2 space-y-1 border-t border-black/15 pt-2 text-xs leading-relaxed">
      {review && (
        <>
          <strong>{labels[review.verdict]}</strong>
          {review.flow && (
            <p>
              <strong>Flow</strong> · {review.flow}
            </p>
          )}
          {!!review.missing.length && (
            <p>
              <strong>Missing here</strong> · {review.missing.join(" · ")}
            </p>
          )}
        </>
      )}
      {speech && (
        <p>
          {timing(speech)} {speech.provisional ? "(interim)" : ""}
        </p>
      )}
    </div>
  );
}
