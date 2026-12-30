import { useState, useEffect } from "react";
import { Link } from "react-router";
import { api, CATEGORY_META, type InterviewCategory } from "@/lib/api";

const labels = {
  independent: "Independent",
  hinted: "With hints",
  followUp: "Follow-up",
  retry: "Practice retry",
  skip: "Skipped",
};
type Forecast = {
  opened: number;
  assessed: number;
  improved: number;
  recovered: number;
  examples: number;
  minimum: number;
  active: boolean;
};
type Progress = {
  chance: number | null;
  source?: {
    messageId: string;
    interviewId: string;
    feedback: string | null;
    createdAt: string;
  };
  skill: string;
  concept: string | null;
  mastery: number | null;
  prerequisites: {
    skill: string;
    leadsTo: string;
    mastery: number | null;
    seen: boolean;
    concept: string | null;
  }[];
  category: InterviewCategory;
  difficulty: string;
  total: number;
  independent: number;
  scores: number[];
  recent: {
    question: string;
    interviewId: string;
    messageId: string;
    kind: keyof typeof labels;
    score: number | null;
    feedback?: string;
    createdAt: string;
    hints: number;
  }[];
};

export function SkillProgress() {
  const [forecast, setForecast] = useState<Forecast>();
  const [skills, setSkills] = useState<Progress[]>();
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState(0);
  const [limit, setLimit] = useState(5);
  useEffect(() => {
    const request = new AbortController();
    api
      .get("/api/v1/intelligence/progress", { signal: request.signal })
      .then((r) => {
        setSkills(r.data.skills);
        setForecast(r.data.forecast);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, []);
  const filtered = skills?.filter((s) =>
    (s.skill + " " + CATEGORY_META[s.category].title + " " + s.difficulty)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const needsPractice = (skills ?? [])
    .filter(
      (s) => s.skill !== "General" && s.source && (s.scores.at(-1) ?? 10) < 7,
    )
    .sort((a, b) => a.scores.at(-1)! - b.scores.at(-1)!);
  const focus = needsPractice[choice];
  const evidence = focus?.source;
  const replay = evidence
    ? "/result/" +
      evidence.interviewId +
      "?answer=" +
      encodeURIComponent(evidence.messageId) +
      "#replay"
    : "/reviews";
  const canDrill = focus?.category === "SYSTEM_DESIGN" && focus.concept;
  return (
    <>
      {skills && (
        <section className="grid gap-5 rounded-2xl border border-violet-400/30 bg-gradient-to-br from-[#241d42] to-[#11141e] p-6 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-violet-300">
              Next practice
            </p>
            <h2 className="text-2xl font-semibold">
              {focus
                ? "Practise " + focus.skill
                : skills.length
                  ? "Keep your recall fresh"
                  : "Start with a short interview"}
            </h2>
            {focus && evidence ? (
              <div className="mt-2 space-y-2 text-sm text-slate-300">
                <p>
                  {CATEGORY_META[focus.category].title} ·{" "}
                  {new Date(evidence.createdAt).toLocaleDateString()} · Last
                  independent score {focus.scores.at(-1)}/10
                </p>
                <p className="max-w-2xl break-words">{evidence.feedback}</p>
                <p className="text-xs text-teal-200">
                  Aim for 7/10 on a fresh question without hints.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-300">
                {skills.length
                  ? "Review due cards and check your recall before revealing the answer."
                  : "Pick a topic to establish your first independent score."}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-4 text-sm">
              <Link
                className="rounded-lg bg-violet-300 px-4 py-2 font-semibold text-violet-950"
                onClick={() => {
                  if (canDrill && evidence)
                    void api
                      .post("/api/v1/intelligence/drills", {
                        messageId: evidence.messageId,
                      })
                      .catch(() => {});
                }}
                to={
                  canDrill
                    ? "/setup/SYSTEM_DESIGN?concept=" +
                      encodeURIComponent(canDrill)
                    : focus
                      ? "/setup/" + focus.category
                      : skills.length
                        ? "/reviews"
                        : "/setup/SYSTEM_DESIGN"
                }
              >
                {canDrill
                  ? "Start focused drill"
                  : focus
                    ? "New interview"
                    : skills.length
                      ? "Daily review"
                      : "Choose a topic"}
              </Link>
              {!!focus && (
                <Link className="text-cyan-200" to={replay}>
                  See original answer
                </Link>
              )}
              {needsPractice.length > 1 && (
                <button
                  className="text-slate-300"
                  onClick={() => setChoice((choice + 1) % needsPractice.length)}
                >
                  Try another skill
                </button>
              )}
            </div>
          </div>
          {!!skills.length && (
            <div className="grid grid-cols-2 gap-5 rounded-xl bg-black/20 p-5">
              <div>
                <strong className="block text-2xl">
                  {skills.reduce((n, s) => n + s.independent, 0)}
                </strong>
                <span className="text-xs text-slate-300">
                  Independent scores
                </span>
              </div>
              <div>
                <strong className="block text-2xl">
                  {needsPractice.length}
                </strong>
                <span className="text-xs text-slate-300">Below 7/10</span>
              </div>
            </div>
          )}
        </section>
      )}
      <section className="rounded-2xl border border-violet-400/25 bg-[#12121f] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Skill progress</h2>
          {!!skills?.length && (
            <input
              aria-label="Find a skill"
              placeholder="Find a skill or interview type"
              className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-sm sm:w-64"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(5);
              }}
            />
          )}
        </div>
        <p className="py-2 text-xs text-slate-400">
          Up to five recent independent scores per skill and difficulty, oldest
          first. Open a skill to review hints, follow-ups and retries.
        </p>
        {forecast && !!skills?.length && (
          <div className="mb-3 space-y-1 rounded-lg bg-white/5 p-3 text-xs text-slate-300">
            <p>
              {forecast.active
                ? "Forecasts estimate your chance of scoring 7/10 or higher today on a new question without hints."
                : forecast.examples < forecast.minimum
                  ? `Personal forecast · ${forecast.examples} of ${forecast.minimum} independent retests collected. Answer new questions on the same skills in later interviews.`
                  : "Forecast withheld until your history includes enough varied scores and predictions beat your usual pass rate."}
            </p>
            {!!forecast.opened && (
              <p>
                Focused drills opened · {forecast.opened}.{" "}
                {forecast.assessed
                  ? `On the next fresh question, ${forecast.improved} of ${forecast.assessed} scores improved and ${forecast.recovered} reached 7/10.`
                  : "Waiting for a new independent answer at the same difficulty."}
              </p>
            )}
          </div>
        )}
        {failed ? (
          <p>Couldn’t load progress. Select Refresh to try again.</p>
        ) : !filtered ? (
          <p>Loading attempts…</p>
        ) : !filtered.length ? (
          <p className="text-sm">
            {skills?.length
              ? "No matching skills."
              : "Complete an interview to start tracking skills."}
          </p>
        ) : (
          filtered.slice(0, limit).map((s) => {
            const latest = s.scores.at(-1),
              previous = s.scores.at(-2);
            const delta =
              s.skill !== "General" &&
              latest !== undefined &&
              previous !== undefined
                ? Math.round((latest - previous) * 10) / 10
                : null;
            return (
              <details
                key={[s.category, s.skill, s.difficulty].join("/")}
                className="border-t border-white/10 py-3 text-sm"
              >
                <summary className="cursor-pointer">
                  <span className="font-medium">{s.skill}</span>
                  {s.chance != null && (
                    <span className="ml-3 text-xs text-violet-200">
                      {s.chance}% chance of 7/10+
                    </span>
                  )}
                  {s.mastery !== null && (
                    <span className="ml-3 text-xs text-teal-200">
                      {s.mastery}% estimated mastery
                    </span>
                  )}
                  <span className="ml-2 text-xs text-slate-400">
                    {CATEGORY_META[s.category].shortTitle} ·{" "}
                    {s.difficulty.toLowerCase()}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-2 pl-4">
                    {s.scores.map((score, i) => (
                      <span
                        key={i}
                        className="rounded bg-violet-400/15 px-2 py-1 font-mono text-violet-200"
                      >
                        {score}/10
                      </span>
                    ))}
                    <span
                      className={
                        delta === null || delta === 0
                          ? "text-slate-400"
                          : delta > 0
                            ? "text-teal-300"
                            : "text-amber-300"
                      }
                    >
                      {delta === null
                        ? s.skill === "General"
                          ? "Topic unclear"
                          : s.independent
                            ? "Needs another independent attempt"
                            : "No independent score yet"
                        : (delta > 0 ? "+" : "") + delta + " vs previous"}
                    </span>
                    <span className="ml-auto text-xs text-slate-400">
                      {s.independent} independently scored · {s.total} total
                    </span>
                  </span>
                </summary>
                {s.mastery !== null && (
                  <p className="mt-3 text-xs text-slate-400">
                    Bayesian estimate from {s.independent} independent attempts.
                    A score of 7/10 counts as a success. Model parameters are
                    provisional.
                  </p>
                )}
                {s.prerequisites.length > 0 && (
                  <div className="mt-3 space-y-2 border-l-2 border-violet-400/50 pl-3">
                    <h3 className="text-xs font-semibold text-violet-200">
                      Prerequisite map
                    </h3>
                    {s.prerequisites.map((p) => (
                      <div
                        key={p.skill}
                        className="flex flex-wrap items-center gap-2 text-xs"
                      >
                        <span>
                          {p.skill} → {p.leadsTo}
                        </span>
                        <span className="text-slate-400">
                          {p.mastery !== null
                            ? p.mastery + "% estimated"
                            : p.seen
                              ? "More evidence needed"
                              : "Untested"}
                        </span>
                        {p.concept && s.category === "SYSTEM_DESIGN" && (
                          <Link
                            className="text-cyan-300"
                            to={
                              "/setup/SYSTEM_DESIGN?concept=" +
                              encodeURIComponent(p.concept)
                            }
                          >
                            Practise {p.skill}
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <ol className="mt-3 divide-y divide-white/10 rounded-xl bg-black/20 px-4">
                  {s.recent.map((a, i) => (
                    <li key={i} className="space-y-1 py-3">
                      <div className="text-xs text-violet-200">
                        {new Date(a.createdAt).toLocaleDateString()} ·{" "}
                        {labels[a.kind]}
                        {a.hints
                          ? " (" +
                            a.hints +
                            (a.hints === 1 ? " hint)" : " hints)")
                          : ""}{" "}
                        · {a.score === null ? "Unscored" : a.score + "/10"}
                      </div>
                      <p className="break-words">{a.question}</p>
                      <p className="break-words text-slate-400">{a.feedback}</p>
                      <Link
                        className="text-xs text-cyan-300"
                        to={
                          "/result/" +
                          a.interviewId +
                          "?answer=" +
                          encodeURIComponent(a.messageId) +
                          "#replay"
                        }
                      >
                        Review answer →
                      </Link>
                    </li>
                  ))}
                </ol>
              </details>
            );
          })
        )}
        {filtered && filtered.length > limit && (
          <button
            className="text-sm text-cyan-300"
            onClick={() => setLimit(limit + 5)}
          >
            Show more skills
          </button>
        )}
      </section>
    </>
  );
}
