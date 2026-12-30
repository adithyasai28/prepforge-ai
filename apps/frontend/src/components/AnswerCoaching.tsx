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
  const latestByStage = new Map<number, NonNullable<Coaching["review"]>>();
  for (const { review } of transcript) {
    if (
      review &&
      review.verdict !== "clarification" &&
      review.verdict !== "unverified"
    )
      latestByStage.set(review.stage, review);
  }
  const open = [...latestByStage.values()].find(
    (r) => r.verdict !== "explained" && r.missing.length,
  );
  if (!speech && !open) return null;
  const delivery = speech?.delivery;
  return (
    <section className="rounded-2xl border border-white/10 bg-[#101218] p-5">
      <h2 className="font-semibold">
        {speech ? "Speaking flow" : "Answer structure"}
      </h2>
      {speech && (
        <>
          <p className="my-2 text-sm text-teal-200">{timing(speech)}</p>
          {delivery && (
            <div className="mb-3 space-y-2">
              <div className="grid gap-2 text-sm sm:grid-cols-3">
                {[
                  ["Recognized fillers", delivery.fillers],
                  ["Immediate repeats", delivery.repeats],
                  ["Longest run", delivery.longestRun + " words"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-white/5 p-3">
                    <strong className="block text-lg">{value}</strong>
                    {label}
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-400">
                Fillers include “um” and “uh”. Repeats count adjacent identical
                words. A gap of 0.75 seconds starts a new run.
              </p>
              {delivery.longestRun >= 45 ? (
                <p>
                  Try pausing after your decision, then explain one consequence.
                </p>
              ) : delivery.fillers + delivery.repeats >= 3 ? (
                <p>
                  Try a short planning pause before your next sentence. Start
                  with the decision and give one reason.
                </p>
              ) : null}
            </div>
          )}
          <p className="text-xs leading-relaxed text-slate-400">
            Estimated from {timed.length} voice{" "}
            {timed.length === 1 ? "answer" : "answers"} (
            {Math.round(speech.durationMs / 1000)}s). Pauses are gaps of 1.5
            seconds or more between words with the mic on. Rates appear after 15
            seconds.{" "}
            {speech.provisional ? "Includes interim transcription. " : ""}Timing
            has no effect on your score.
          </p>
        </>
      )}
      {open && (
        <div className="mt-4 rounded-xl border border-violet-300/20 p-4 text-sm">
          <h3 className="font-medium text-violet-200">
            Rehearse question {open.stage}
          </h3>
          <p className="mt-1">{open.flow}</p>
          <p className="mt-2">
            State your decision, trace one example and finish with the
            trade-off. Include {open.missing.join(" · ")}.
          </p>
        </div>
      )}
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
          {timing(speech)}{" "}
          {speech.delivery &&
            " · " +
              speech.delivery.fillers +
              " fillers · " +
              speech.delivery.repeats +
              " repeats"}{" "}
          {speech.provisional ? "(interim)" : ""}
        </p>
      )}
    </div>
  );
}
