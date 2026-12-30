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
type Progress = {
  skill: string;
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
  const [skills, setSkills] = useState<Progress[]>();
  const [query, setQuery] = useState("");
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(5);
  useEffect(() => {
    const request = new AbortController();
    api
      .get("/api/v1/intelligence/progress", { signal: request.signal })
      .then((r) => setSkills(r.data.skills))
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
  return (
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
  );
}
