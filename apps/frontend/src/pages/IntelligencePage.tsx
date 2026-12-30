import { SkillProgress } from "@/components/SkillProgress";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Activity,
  ArrowRight,
  Brain,
  Cpu,
  Database,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { api, CATEGORY_META, getApiError, isAdminUser, type InterviewCategory } from "@/lib/api";
import { cn } from "@/lib/utils";

interface SkillProfile {
  id: string;
  competency: string;
  category: InterviewCategory;
  score: number;
  previousScore: number | null;
  attempts: number;
  failedAttempts: number;
  confidence: number;
  weakConcepts: string[] | null;
  lastPracticedAt: string | null;
}

interface Recommendation {
  id: string;
  topic: string;
  competency: string;
  category: InterviewCategory;
  priority: number;
  reason: string;
  suggestedDifficulty: string;
}

interface OverviewData {
  readinessEstimate: number | null;
  readinessDisclaimer: string;
  totalObservations: number;
  profiles: SkillProfile[];
  strengths: SkillProfile[];
  weaknesses: SkillProfile[];
  recommendations: Recommendation[];
  trend: { id: string; category: InterviewCategory; score: number; completedAt: string }[];
  versions: Record<string, string | number>;
  cacheHit?: boolean;
  infra: {
    jobQueue: {
      pendingInHeap: number;
      activeWorkers: number;
      processedCount: number;
      failedCount: number;
      deadLetterCount: number;
      avgExecMs: number;
    };
    caches: Record<
      string,
      { size: number; capacity: number; hits: number; misses: number; hitRate: number; evictions: number }
    >;
  };
}

interface SearchItem {
  id: string;
  competency: string;
  category: string;
  score: number | null;
  finalScore: number;
  question: string;
  missingConcepts: string[];
  signals: {
    semantic: number;
    keyword: number;
    topicMatch: number;
    categoryMatch: number;
    recency: number;
  };
}

export function IntelligencePage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchItem[] | null>(null);
  const [searchMeta, setSearchMeta] = useState<{ cacheHit: boolean; latencyMs: number } | null>(null);

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await api.get("/api/v1/intelligence/overview");
      setData(res.data);
    } catch (err) {
      toast.error(getApiError(err, "Failed to load Candidate Intelligence"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await api.post("/api/v1/intelligence/search", { query: q, topK: 5 });
      setSearchResults(res.data.items || []);
      setSearchMeta({ cacheHit: Boolean(res.data.cacheHit), latencyMs: res.data.latencyMs ?? 0 });
    } catch (err) {
      toast.error(getApiError(err, "Semantic search failed"));
    } finally {
      setSearching(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#43D9E8]">
            {isAdmin ? "Candidate Intelligence Engine · Admin" : "Performance Insights"}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F4F5FA] sm:text-3xl">
            {isAdmin ? "Readiness, Retrieval & Recommendations" : "Progress & Recommendations"}
          </h1>
          <p className="mt-1 text-xs text-[#9298A8]">
            {isAdmin
              ? "Zero-cost local infrastructure: Binary-Heap Job Queue, EventBus, LRU+TTL Cache, Cosine Vector Search & Deterministic Ranker."
              : "Track your readiness, search past interview questions, and focus on what to practice next."}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadOverview()}
          className="gap-1.5 border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
        >
          <RefreshCw className="size-3.5" />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-24 text-[#9298A8]">
          <Loader2 className="size-6 animate-spin text-[#8B7CFF]" />
        </div>
      ) : !data ? null : (
        <div className="space-y-6">
          <SkillProgress />
          <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-5">
            <h2 className="font-semibold">Readiness by interview type</h2>
            <p className="my-2 text-xs text-slate-400">Latest practice scores, oldest first. Select a score to replay the interview.</p>
            {Object.entries(CATEGORY_META).map(([category,meta])=>{
              const cells = data.trend.filter(t=>t.category===category).slice(-10);
              return <div key={category} className="flex items-center gap-2 py-1 text-xs"><span className="w-24 shrink-0">{meta.shortTitle}</span>
                <div className="flex flex-wrap gap-1">{cells.length ? cells.map(t=><button key={t.id} title={new Date(t.completedAt).toLocaleDateString()} onClick={()=>navigate("/result/"+t.id)} className={"rounded px-2 py-2 "+(t.score>=7?"bg-emerald-800":t.score>=5?"bg-amber-900":"bg-rose-900")}>{t.score}</button>) : "No attempts"}</div>
              </div>
            })}
          </section>
          <div className={cn("grid grid-cols-1 gap-4", isAdmin ? "md:grid-cols-3" : "md:grid-cols-2")}>
            <div className="rounded-2xl border border-[#272B38] bg-[#101218] p-5">
              <p className="text-xs text-[#9298A8]">Estimated Readiness</p>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-mono text-3xl font-bold text-[#42C98B]">
                  {data.readinessEstimate !== null ? data.readinessEstimate : "—"}
                </span>
                <span className="text-sm text-[#9298A8]">/ 10</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-[#9298A8]">
                {data.readinessDisclaimer}
              </p>
            </div>

            <div className="rounded-2xl border border-[#272B38] bg-[#101218] p-5">
              <p className="text-xs text-[#9298A8]">Observations Recorded</p>
              <p className="mt-2 font-mono text-3xl font-bold text-[#F4F5FA]">
                {data.totalObservations}
              </p>
              <p className="mt-2 text-[11px] text-[#9298A8]">
                Across {data.profiles.length} competency area(s)
                {isAdmin
                  ? ` • ${data.cacheHit ? "Served from LRU cache" : "Fresh from PostgreSQL"}`
                  : ""}
              </p>
            </div>

            {isAdmin && (
              <div className="rounded-2xl border border-[#272B38] bg-[#101218] p-5">
                <p className="flex items-center gap-1.5 text-xs text-[#9298A8]">
                  <Cpu className="size-3.5 text-[#8B7CFF]" />
                  Embedding & Rubric Versions
                </p>
                <div className="mt-2 space-y-1 font-mono text-[11px] text-[#43D9E8]">
                  <div>embed: {String(data.versions.embeddingModel)}</div>
                  <div>rubric: {String(data.versions.rubricVersion)}</div>
                  <div>prompt: {String(data.versions.promptVersion)}</div>
                </div>
              </div>
            )}
          </div>

          {/* Semantic Evidence Search */}
          <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#F4F5FA]">
                <Search className="size-4 text-[#43D9E8]" />
                {isAdmin
                  ? "Semantic History Search (Local Cosine Vector Store + Hybrid Ranker)"
                  : "Search Past Interview Questions"}
              </h2>
              {isAdmin && searchMeta && (
                <span className="font-mono text-[10px] text-[#9298A8]">
                  {searchMeta.cacheHit ? "CACHE HIT" : "VECTOR SCAN"} • {searchMeta.latencyMs}ms
                </span>
              )}
            </div>
            <form onSubmit={runSearch} className="flex gap-2">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder='Try: "How to reduce database load with caching?"'
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              />
              <Button
                type="submit"
                disabled={searching || !searchQuery.trim()}
                className="gap-1.5 bg-[#8B7CFF] text-[#08090D] hover:bg-[#9D90FF]"
              >
                {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                Search
              </Button>
            </form>

            {searchResults && (
              <div className="mt-4 space-y-2.5">
                {searchResults.length === 0 ? (
                  <p className="text-xs text-[#9298A8]">
                    No matching past questions yet. Complete an interview to start building your history.
                  </p>
                ) : (
                  searchResults.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#272B38] bg-[#171A23] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-medium text-[#43D9E8]">
                          {CATEGORY_META[item.category as InterviewCategory]?.shortTitle || item.competency} • score {item.score ?? "n/a"}/10
                        </span>
                        {isAdmin && (
                          <span className="font-mono text-[10px] text-[#9298A8]">
                            rank={item.finalScore} (sem={item.signals.semantic}, kw={item.signals.keyword})
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs text-[#F4F5FA]">{item.question}</p>
                      {item.missingConcepts.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#F5B85C]">
                          Missing concepts: {item.missingConcepts.join(", ")}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          {/* Skill Profiles & Explainable Recommendations */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#F4F5FA]">
                <TrendingUp className="size-4 text-[#42C98B]" />
                Skill-Level Performance
              </h2>
              {data.profiles.length === 0 ? (
                <p className="text-xs text-[#9298A8]">
                  Complete your first interview to build your evolving competency profile.
                </p>
              ) : (
                <div className="space-y-4">
                  {data.profiles.map((p) => {
                    const meta = CATEGORY_META[p.category] ?? CATEGORY_META.GITHUB;
                    return (
                      <div key={p.id}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="font-medium text-[#F4F5FA]">
                            {meta.title}{" "}
                            <span className="font-mono text-[10px] text-[#9298A8]">
                              ({p.attempts} run{p.attempts === 1 ? "" : "s"}, conf {Math.round(p.confidence * 100)}%)
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-[#43D9E8]">
                            {p.score}/10
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#171A23]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#8B7CFF] to-[#43D9E8]"
                            style={{ width: `${Math.min(100, Math.max(0, p.score * 10))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#F4F5FA]">
                <Brain className="size-4 text-[#F5B85C]" />
                Personalized Practice Recommendations
              </h2>
              {data.recommendations.length === 0 ? (
                <p className="text-xs text-[#9298A8]">
                  Personalized recommendations will appear here after you complete your first interview.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.recommendations.map((rec) => {
                    const meta = CATEGORY_META[rec.category] ?? CATEGORY_META.GITHUB;
                    return (
                      <div
                        key={rec.id}
                        className="rounded-xl border border-[#272B38] bg-[#171A23] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className={cn("inline-block rounded-full border px-2 py-0.5 font-mono text-[10px]", meta.badge)}>
                              {meta.shortTitle}
                            </span>
                            <p className="mt-1.5 text-sm font-medium text-[#F4F5FA]">{rec.topic}</p>
                          </div>
                          <span className="font-mono text-[10px] text-[#F5B85C]">
                            P{Math.round(rec.priority)}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#9298A8]">{rec.reason}</p>
                        <button
                          type="button"
                          onClick={() => navigate(`/setup/${rec.category}`)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#43D9E8] hover:underline"
                        >
                          Practice now <ArrowRight className="size-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Self-Built Infrastructure Telemetry (Admin Only) */}
          {isAdmin && (
            <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#F4F5FA]">
                <Activity className="size-4 text-[#8B7CFF]" />
                Self-Built Backend Infrastructure Telemetry
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <MetricBox
                  icon={Sparkles}
                  label="Job Queue (Binary Heap)"
                  value={`${data.infra.jobQueue.processedCount} done`}
                  sub={`pending ${data.infra.jobQueue.pendingInHeap} • dlq ${data.infra.jobQueue.deadLetterCount}`}
                />
                {Object.entries(data.infra.caches).map(([name, c]) => (
                  <MetricBox
                    key={name}
                    icon={Database}
                    label={`LRU Cache (${name})`}
                    value={`${Math.round(c.hitRate * 100)}% hit`}
                    sub={`${c.size}/${c.capacity} items • ${c.evictions} evict`}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  );
}

function MetricBox({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Activity;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-xl border border-[#272B38] bg-[#171A23] p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] text-[#9298A8]">
        <Icon className="size-3.5 text-[#8B7CFF]" />
        {label}
      </p>
      <p className="mt-1.5 font-mono text-lg font-semibold text-[#F4F5FA]">{value}</p>
      <p className="mt-0.5 font-mono text-[10px] text-[#9298A8]">{sub}</p>
    </div>
  );
}
