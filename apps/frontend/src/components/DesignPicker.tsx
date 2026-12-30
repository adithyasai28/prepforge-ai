import { useEffect, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { api } from "@/lib/api";

export type Focus = { problem?: string; concepts: string[] };
type Section = { title: string; topics: string[]; groups?: Section[] };
type Catalog = { sections: Section[]; problems: string[] };

function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function DesignPicker({
  value,
  change,
}: {
  value: Focus;
  change: (v: Focus) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [query, search] = useState("");
  const [tab, setTab] = useState<"Problems" | "Concepts">("Problems");
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    api
      .get<Catalog>("/api/v1/interviews/hld")
      .then(({ data }) => {
        if (live) setCatalog(data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  if (failed)
    return (
      <button className="text-amber-200" onClick={() => retry(attempt + 1)}>
        Couldn’t load topics. Try again
      </button>
    );
  if (!catalog) return <p>Loading topics…</p>;
  const matches = (t: string) => normalize(t).includes(normalize(query));
  const problems = catalog.problems.filter(matches);
  const sections = catalog.sections
    .map((s) => ({
      ...s,
      topics: [
        s.title,
        ...s.topics,
        ...(s.groups ?? []).flatMap((g) => [g.title, ...g.topics]),
      ].filter(
        (t) =>
          matches(s.title) ||
          matches(t) ||
          s.groups?.some((g) => matches(g.title) && g.topics.includes(t)),
      ),
    }))
    .filter((s) => s.topics.length);
  function toggle(t: string, problem: boolean) {
    if (problem)
      change({ ...value, problem: value.problem === t ? undefined : t });
    else
      change({
        ...value,
        concepts: value.concepts.includes(t)
          ? value.concepts.filter((c) => c !== t)
          : [...value.concepts, t],
      });
  }
  function option(t: string, problem = false) {
    const selected = problem ? value.problem === t : value.concepts.includes(t);
    return (
      <button
        type="button"
        key={t}
        aria-pressed={selected}
        disabled={!selected && !problem && value.concepts.length >= 5}
        className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[.025] px-3 py-2.5 text-left text-sm hover:bg-white/10 aria-pressed:border-cyan-300/50 aria-pressed:bg-cyan-300/10 aria-pressed:text-cyan-200 disabled:opacity-40"
        onClick={() => toggle(t, problem)}
      >
        {t}
        {selected && <Check size={15} className="shrink-0" />}
      </button>
    );
  }
  const searching = query.trim().length > 0;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-medium">What would you like to practise?</h2>
        <p className="mt-1 text-sm text-slate-400">
          Choose one design problem, up to five concepts, or both.
        </p>
      </div>
      <label className="flex items-center gap-2 rounded-xl border border-white/15 bg-[#090b12] px-3 focus-within:border-violet-400">
        <Search className="text-slate-400" size={18} />
        <input
          aria-label="Search problems and concepts"
          className="w-full bg-transparent py-3 text-sm outline-none"
          type="search"
          placeholder="Search Twitter, caching, CAP theorem…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {[...(value.problem ? [value.problem] : []), ...value.concepts].map(
          (t, i) => (
            <button
              key={t + i}
              type="button"
              aria-label={"Remove " + t}
              className="flex items-center gap-1 rounded-full bg-violet-400/15 px-3 py-1.5 text-xs text-violet-200"
              onClick={() => toggle(t, !!value.problem && i === 0)}
            >
              {t}
              <X size={13} />
            </button>
          ),
        )}
      </div>
      {!searching && (
        <div className="flex gap-1 rounded-xl bg-black/30 p-1">
          {(["Problems", "Concepts"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="flex-1 rounded-lg px-3 py-2 text-sm text-slate-400 aria-pressed:bg-[#242737] aria-pressed:text-white"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t} ·{" "}
              {t === "Problems" ? problems.length : sections.length + " areas"}
            </button>
          ))}
        </div>
      )}
      <div key={query + tab} className="max-h-72 space-y-3 overflow-auto pr-1">
        {(searching || tab === "Problems") && problems.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {problems.map((t) => option(t, true))}
          </div>
        )}
        {(searching || tab === "Concepts") &&
          sections.map((s) => (
            <details
              open={searching}
              key={s.title}
              className="group rounded-lg bg-white/[.035] p-3"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm">
                {s.title}
                <ChevronDown
                  className="shrink-0 group-open:rotate-180"
                  size={16}
                />
              </summary>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {s.topics.map((t) => option(t))}
              </div>
            </details>
          ))}
        {!sections.length && !problems.length && (
          <p className="text-sm text-slate-400">
            No matches. Try a shorter term or acronym.
          </p>
        )}
      </div>
      <p className="text-xs text-slate-400">
        {value.problem
          ? "Five stages from scoping to failure recovery. Draw and discuss your architecture."
          : value.concepts.length
            ? "Five concept questions with an optional whiteboard."
            : "Select a problem or concept to start."}
      </p>
    </section>
  );
}
