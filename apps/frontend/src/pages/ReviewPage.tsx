import { useState, useEffect } from "react";
import { Link } from "react-router";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/contexts/AuthContext";
import { api, CATEGORY_META } from "@/lib/api";
import {
  dayNumber,
  dueCards,
  review,
  skills,
  starters,
  type Card,
  type Schedule,
} from "@/lib/reviews";

export function ReviewPage() {
  const { user } = useAuth();
  const key = "prepforge:reviews:v1:" + user!.id;
  const [schedule, setSchedule] = useState<Schedule>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  });
  async function sync(entries: Schedule) {
    const rows = Object.entries(entries).map(([cardId, dates]) => ({
      cardId,
      ...dates,
    }));
    try {
      for (let i = 0; i < rows.length; i += 150)
        await api.put("/api/v1/intelligence/reviews", rows.slice(i, i + 150));
    } catch {
      setError("Review sync failed. Reopen Daily review to retry.");
    }
  }
  const [cards, setCards] = useState<Card[]>([]);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [shown, reveal] = useState(false);
  const [draft, write] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api
      .get("/api/v1/intelligence/reviews")
      .then((r) => {
        setCards(r.data.cards);
        const merged: Schedule = { ...r.data.schedule };
        const pending: Schedule = {};
        for (const [id, entry] of Object.entries(schedule)) {
          if (!merged[id] || entry.last > merged[id]!.last)
            pending[id] = merged[id] = entry;
        }
        setSchedule(merged);
        void sync(pending);
      })
      .catch(() =>
        setError("Interview cards unavailable. Showing starter practice."),
      )
      .finally(() => setLoading(false));
  }, []);
  const today = dayNumber();
  const starter = starters[today % starters.length]!;
  const deck = [
    ...cards,
    ...starters.filter((c) => c.id === starter.id || schedule[c.id]),
  ];
  const due = dueCards(deck, schedule, today);
  const current = due.find((c) => !filter || skills(c).includes(filter));
  const reviewed = deck.filter((c) => schedule[c.id]?.last === today).length;
  const pool = cards.length ? cards : starters;
  const topics = [...new Set(pool.flatMap(skills))];
  const groups = [...new Set(pool.map((c) => c.category))];
  const height = Math.max(groups.length, topics.length) * 42 + 22;
  const y = (i: number, count: number) => (height * (i + 0.5)) / count;
  function switchTopic(topic: string) {
    setFilter(topic);
    reveal(false);
    write("");
  }
  function rate(rating: "Again" | "Hard" | "Good" | "Easy") {
    if (!current) return;
    const next = review(schedule, current.id, today, rating);
    setSchedule(next);
    void sync({ [current.id]: next[current.id]! });
    switchTopic(filter);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      setError("Unable to save the review schedule in this browser.");
    }
  }
  const button =
    "rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-violet-500/20";
  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-widest text-cyan-300">
              Daily review
            </p>
            <h1 className="mt-2 text-3xl font-semibold">
              Recall before you reveal
            </h1>
          </div>
          <p className="text-sm text-slate-300">
            {reviewed} reviewed today · {due.length} due
          </p>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="space-y-4 rounded-2xl border border-violet-400/30 bg-[#141427] p-5">
            {filter && (
              <button className={button} onClick={() => switchTopic("")}>
                {filter} ×
              </button>
            )}
            {loading ? (
              "Loading…"
            ) : current ? (
              <>
                <p className="text-xs uppercase tracking-widest text-violet-300">
                  {CATEGORY_META[current.category].shortTitle} ·{" "}
                  {current.interviewId
                    ? "From your interview"
                    : "Daily challenge"}
                </p>
                <h2 className="whitespace-pre-wrap break-words text-lg">
                  {current.question}
                </h2>
                <textarea
                  className="w-full rounded-lg bg-black/25 p-3"
                  rows={4}
                  value={draft}
                  onChange={(e) => write(e.target.value)}
                  placeholder="Write your answer or practise aloud. Drafts are temporary."
                />
                {!shown ? (
                  <button
                    className="rounded-xl bg-violet-600 px-4 py-3"
                    onClick={() => reveal(true)}
                  >
                    Reveal and compare
                  </button>
                ) : (
                  <>
                    <h3 className="font-semibold text-teal-300">
                      {current.interviewId
                        ? "Your previous answer"
                        : "Suggested approach"}
                    </h3>
                    <p className="whitespace-pre-wrap break-words text-sm">
                      {current.answer}
                    </p>
                    {current.interviewId && (
                      <>
                        <p>
                          {current.improvements?.[0] || current.strengths?.[0]}
                        </p>
                        <Link
                          className="block text-sm text-cyan-300"
                          to={"/result/" + current.interviewId}
                        >
                          Replay interview →
                        </Link>
                      </>
                    )}
                    <p className="text-sm">How easily did you recall it?</p>
                    <div className="flex flex-wrap gap-2">
                      {(["Again", "Hard", "Good", "Easy"] as const).map((r) => (
                        <button
                          className={button}
                          key={r}
                          onClick={() => rate(r)}
                        >
                          {r} ·{" "}
                          {
                            review(schedule, current.id, today, r)[current.id]!
                              .interval
                          }
                          d
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <p role="status">
                Nothing due {filter ? "for this topic" : "today"}. Come back
                tomorrow or{" "}
                <Link className="text-cyan-300" to="/plan">
                  start a role plan
                </Link>
                .
              </p>
            )}
            <p className="text-xs text-slate-400">
              FSRS adjusts your next review using past recall. Review dates sync to your account. Self-ratings only affect
              scheduling.
            </p>
          </section>
          <section className="rounded-2xl border border-white/10 bg-[#101218] p-5">
            <h2 className="font-semibold">Skill graph</h2>
            <p className="my-2 text-xs text-slate-400">
              {cards.length
                ? "Connections use keywords in your latest 120 questions. Scores average graded answers."
                : "Preview with starter questions. Complete an interview for personalized connections."}{" "}
              Select a topic to filter due reviews.
            </p>
            <div className="overflow-auto">
              <svg
                viewBox={"0 0 430 " + height}
                className="w-full min-w-[350px]"
              >
                {groups.map((g, i) => (
                  <g key={g}>
                    <text
                      x="0"
                      y={y(i, groups.length) + 4}
                      fill="#ccd4f0"
                      fontSize="12"
                    >
                      {CATEGORY_META[g].shortTitle}
                    </text>
                    {topics.map((t, j) =>
                      pool.some(
                        (c) => c.category === g && skills(c).includes(t),
                      ) ? (
                        <path
                          key={t}
                          d={`M112 ${y(i, groups.length)} C175 ${y(i, groups.length)},170 ${y(j, topics.length)},225 ${y(j, topics.length)}`}
                          fill="none"
                          stroke={filter === t ? "#43d9e8" : "#544c88"}
                          strokeWidth="2"
                        />
                      ) : null,
                    )}
                  </g>
                ))}
                {topics.map((t, i) => {
                  const scored = pool.filter(
                    (c) => skills(c).includes(t) && c.score != null,
                  );
                  const score = scored.length
                    ? scored.reduce((a, c) => a + c.score!, 0) / scored.length
                    : null;
                  return (
                    <g
                      key={t}
                      role="button"
                      tabIndex={0}
                      aria-label={t}
                      className="cursor-pointer"
                      onClick={() => switchTopic(t === filter ? "" : t)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") switchTopic(t);
                      }}
                      transform={
                        "translate(225 " + (y(i, topics.length) - 16) + ")"
                      }
                    >
                      <rect
                        width="202"
                        height="32"
                        rx="8"
                        stroke={filter === t ? "#43d9e8" : "none"}
                        fill={
                          score === null
                            ? "#29293e"
                            : score >= 7
                              ? "#134f47"
                              : score >= 5
                                ? "#684616"
                                : "#722d43"
                        }
                      />
                      <text x="10" y="20" fill="white" fontSize="13">
                        {t}
                      </text>
                      <text
                        x="190"
                        y="20"
                        textAnchor="end"
                        fill="white"
                        fontSize="12"
                      >
                        {score?.toFixed(1) ?? "—"}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
