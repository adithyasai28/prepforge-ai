import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  ArrowRight,
  Brain,
  Code2,
  Cpu,
  FileText,
  Github,
  Loader2,
  MessageSquareHeart,
  Network,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, CATEGORY_META, isAdminUser, type InterviewCategory } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

interface DashboardCard {
  category: InterviewCategory;
  name: string;
  description: string;
  allowedTopics: string[];
  completedCount: number;
  inProgressCount: number;
  avgScore: number | null;
}

interface DashboardData {
  cards: DashboardCard[];
  resumeCount: number;
  totalCompleted: number;
  weakTopics: { topic: string; count: number }[];
  models: {
    openrouter: boolean;
    gemini: boolean;
    deepgram: boolean;
    qwenMlx: { available: boolean; provider?: string; model?: string; adapterLoaded?: boolean };
  };
}

const ICONS: Record<InterviewCategory, typeof Github> = {
  GITHUB: Github,
  DSA: Code2,
  CS_FUNDAMENTALS: Cpu,
  SYSTEM_DESIGN: Network,
  RESUME: FileText,
  HR: MessageSquareHeart,
};

export function DashboardPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get("/api/v1/dashboard")
      .then((res) => setData(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[#8B7CFF]">
            {isAdmin ? "Multi-Agent Orchestrator · Admin" : "Interview Studio"}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#F4F5FA] sm:text-3xl">
            Welcome back, {user?.username}
          </h1>
          <p className="mt-1 text-sm text-[#9298A8]">
            Choose an interview track to start a voice or text practice session.
          </p>
        </div>

        {/* Model Status Pills (Admin Only) */}
        {isAdmin && data && (
          <div className="flex flex-wrap gap-2">
            <StatusPill label="Deepgram Voice" active={data.models.deepgram} />
            <StatusPill label="OpenRouter + Gemini" active={data.models.openrouter && data.models.gemini} />
            <StatusPill
              label={
                data.models.qwenMlx.available
                  ? data.models.qwenMlx.provider === "mlx"
                    ? "Qwen MLX Online"
                    : "Qwen API Online"
                  : "Qwen Offline"
              }
              active={data.models.qwenMlx.available}
            />
          </div>
        )}
      </div>

      {/* Quick Stats */}
      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#272B38] bg-[#101218] p-4">
          <p className="text-xs text-[#9298A8]">Completed Interviews</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5FA]">
            {data?.totalCompleted ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#272B38] bg-[#101218] p-4">
          <p className="text-xs text-[#9298A8]">Uploaded Resumes</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5FA]">
            {data?.resumeCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#272B38] bg-[#101218] p-4">
          <p className="text-xs text-[#9298A8]">Experience Level</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F4F5FA]">
            {user?.experienceYears ?? 0} yrs
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24 text-[#9298A8]">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : (
        <>
          {/* 5 Specialist Interview Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(data?.cards ?? []).map((card) => {
              const meta = CATEGORY_META[card.category];
              const Icon = ICONS[card.category];
              return (
                <button
                  key={card.category}
                  type="button"
                  onClick={() => navigate(`/setup/${card.category}`)}
                  className={cn(
                    "group flex flex-col rounded-2xl border bg-gradient-to-br p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#1D2230]",
                    meta.accent
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid size-10 place-items-center rounded-xl border border-[#272B38] bg-[#101218] text-[#F4F5FA]">
                      <Icon className="size-5" />
                    </div>
                    {isAdmin && (
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium",
                          meta.badge
                        )}
                      >
                        {meta.modelLabel}
                      </span>
                    )}
                  </div>

                  <h2 className="mt-4 text-base font-semibold text-[#F4F5FA]">{meta.title}</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#9298A8]">{meta.tagline}</p>

                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {card.allowedTopics.slice(0, 4).map((topic) => (
                      <span
                        key={topic}
                        className="rounded-md border border-[#272B38] bg-[#101218]/70 px-2 py-0.5 text-[10px] text-[#9298A8]"
                      >
                        {topic.length > 22 ? `${topic.slice(0, 22)}…` : topic}
                      </span>
                    ))}
                  </div>

                  <div className="mt-auto flex items-center justify-between border-t border-[#272B38]/60 pt-4 text-xs">
                    <div className="flex items-center gap-3 text-[#9298A8]">
                      <span>{card.completedCount} done</span>
                      {card.avgScore !== null && (
                        <span className="flex items-center gap-1 font-mono text-[#42C98B]">
                          <TrendingUp className="size-3" />
                          {card.avgScore}/10
                        </span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 font-medium text-[#F4F5FA] transition-transform group-hover:translate-x-0.5">
                      Start <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Weak Topics Panel */}
          {data && data.weakTopics.length > 0 && (
            <section className="mt-8 rounded-2xl border border-[#272B38] bg-[#101218] p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-medium text-[#F4F5FA]">
                <Brain className="size-4 text-[#F5B85C]" />
                Topics to Revise (From Your Past Interviews)
              </div>
              <div className="flex flex-wrap gap-2">
                {data.weakTopics.map((w) => (
                  <span
                    key={w.topic}
                    className="rounded-full border border-[#F5B85C]/30 bg-[#F5B85C]/10 px-3 py-1 text-xs text-[#F5B85C]"
                  >
                    {w.topic} ({w.count})
                  </span>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </AppShell>
  );
}

function StatusPill({ label, active }: { label: string; active: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px]",
        active
          ? "border-[#42C98B]/30 bg-[#42C98B]/10 text-[#42C98B]"
          : "border-[#F5B85C]/30 bg-[#F5B85C]/10 text-[#F5B85C]"
      )}
    >
      <span
        className={cn("size-1.5 rounded-full", active ? "bg-[#42C98B]" : "bg-[#F5B85C]")}
      />
      {label}
    </span>
  );
}
