import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/contexts/AuthContext";
import {
  api,
  getApiError,
  CATEGORY_META,
  type InterviewCategory,
} from "@/lib/api";

interface Plan {
  matched: string[];
  missing: string[];
  style: string;
  company: string;
  compared: boolean;
  sessions: {
    category: InterviewCategory;
    objective: string;
    config: Record<string, unknown>;
  }[];
  done: number[];
}
export function PlanPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const key = "prepforge:plan:" + user!.id;
  const [plan, setPlan] = useState<Plan | undefined>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return undefined;
    }
  });
  const [company, setCompany] = useState("General");
  const [description, setDescription] = useState("");
  const [resumeId, setResume] = useState("");
  const [resumes, setResumes] = useState<{ id: string; fileName: string }[]>(
    [],
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .get("/api/v1/resumes")
      .then((r) => setResumes(r.data.resumes))
      .catch(() => setError("Unable to load résumés."));
  }, []);
  function save(value: Plan) {
    setPlan(value);
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      setError(
        "Browser storage unavailable. This plan will last until you leave.",
      );
    }
  }
  async function generate() {
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/api/v1/intelligence/plan", {
        description,
        company,
        resumeId: resumeId || undefined,
      });
      save({ ...data, done: [], company, compared: !!resumeId });
    } catch (e) {
      setError(getApiError(e));
    } finally {
      setBusy(false);
    }
  }
  async function start({ category, config }: Plan["sessions"][number]) {
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/api/v1/interviews", { category, config });
      navigate("/interview/" + r.data.id, { state: { category } });
    } catch (e) {
      setError(getApiError(e));
    } finally {
      setBusy(false);
    }
  }
  const field = "rounded-xl border border-white/10 bg-[#101218] p-3 text-sm";
  const total = plan ? plan.matched.length + plan.missing.length : 0;
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <p className="text-xs uppercase tracking-widest text-cyan-300">
            Role planner
          </p>
          <h1 className="mt-2 text-3xl font-bold">
            30 days of focused practice
          </h1>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <textarea
            aria-label="Job description"
            className={field}
            maxLength={15000}
            placeholder="Paste the job description here…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="grid gap-3">
            <select
              className={field}
              aria-label="Résumé"
              value={resumeId}
              onChange={(e) => setResume(e.target.value)}
            >
              <option value="">No résumé comparison</option>
              {resumes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fileName}
                </option>
              ))}
            </select>
            <select
              className={field}
              aria-label="Practice style"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            >
              {["General", "Amazon", "Google", "Microsoft", "Meta"].map((c) => (
                <option key={c} value={c}>
                  {c} practice style
                </option>
              ))}
            </select>
            <button
              className="rounded-xl bg-violet-600 py-3 font-semibold disabled:opacity-50"
              disabled={busy || description.trim().length < 20}
              onClick={generate}
            >
              {plan ? "Replace plan and reset progress" : "Build my plan"}
            </button>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          Company themes are illustrative. The plan uses keyword matching and
          saves progress in this browser.
        </p>
        {error && <p role="alert">{error}</p>}
        {plan && (
          <>
            <section className="space-y-2 rounded-xl border border-violet-400/25 bg-violet-400/5 p-5">
              <h2 className="text-lg font-semibold">
                {plan.company} · {plan.done.length} / 30 days complete
              </h2>
              <p>{plan.style}</p>
              {!total ? (
                <p>
                  No supported skills detected. Showing a general engineering
                  plan.
                </p>
              ) : (
                <>
                  {plan.compared && (
                    <p className="text-teal-300">
                      {Math.round((100 * plan.matched.length) / total)}% of
                      detected keywords on résumé ·{" "}
                      {plan.matched.join(", ") || "None"}
                    </p>
                  )}
                  <p>
                    {plan.compared ? "Missing from résumé" : "Practice topics"}{" "}
                    · {plan.missing.join(", ") || "None"}
                  </p>
                </>
              )}
              <progress
                aria-label="Days complete"
                className="w-full accent-violet-400"
                value={plan.done.length}
                max={30}
              />
            </section>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {plan.sessions.map((s, i) => (
                <article
                  key={i}
                  className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#101218] p-4"
                >
                  <label className="text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={plan.done.includes(i)}
                      onChange={(e) =>
                        save({
                          ...plan,
                          done: e.target.checked
                            ? [...plan.done, i]
                            : plan.done.filter((d) => d !== i),
                        })
                      }
                    />{" "}
                    Day {i + 1} · {CATEGORY_META[s.category].shortTitle}
                  </label>
                  <p className="flex-1">{s.objective}</p>
                  <button
                    disabled={busy}
                    className="text-left text-sm text-cyan-300"
                    onClick={() => start(s)}
                  >
                    Start interview →
                  </button>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
