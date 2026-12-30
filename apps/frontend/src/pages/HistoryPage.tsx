import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/contexts/AuthContext";
import { api, CATEGORY_META, isAdminUser, type InterviewCategory } from "@/lib/api";
import { cn } from "@/lib/utils";

interface HistoryItem {
  id: string;
  category: InterviewCategory;
  difficulty: string;
  status: string;
  score: number;
  overallScore: number | null;
  unscored?: boolean;
  modelName: string | null;
  createdAt: string;
  _count: { conversations: number };
}

export function HistoryPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const navigate = useNavigate();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [filter, setFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get("/api/v1/interviews", {
        params: filter === "ALL" ? {} : { category: filter },
      })
      .then((res) => setItems(res.data.interviews || []))
      .finally(() => setLoading(false));
  }, [filter]);

  return (
    <AppShell>
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold text-[#F4F5FA]">Interview History</h1>
          <p className="mt-1 text-sm text-[#9298A8]">
            Review past evaluations or resume interrupted interviews.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {["ALL", "GITHUB", "DSA", "CS_FUNDAMENTALS", "SYSTEM_DESIGN", "RESUME", "HR"].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium",
                filter === cat
                  ? "border-[#8B7CFF] bg-[#8B7CFF]/15 text-[#F4F5FA]"
                  : "border-[#272B38] bg-[#101218] text-[#9298A8]"
              )}
            >
              {cat === "ALL" ? "All" : CATEGORY_META[cat as InterviewCategory].shortTitle}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20 text-[#9298A8]">
          <Loader2 className="size-6 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[#272B38] bg-[#101218] py-16 text-center text-sm text-[#9298A8]">
          No interviews found yet. Start one from the dashboard.
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const meta = CATEGORY_META[item.category];
            const isDone = item.status === "Done";
            const goToResult = isDone || item.status === "Evaluating";
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  navigate(goToResult ? `/result/${item.id}` : `/interview/${item.id}`, {
                    state: { category: item.category },
                  })
                }
                className="flex w-full items-center justify-between gap-4 rounded-xl border border-[#272B38] bg-[#101218] px-5 py-4 text-left transition-colors hover:bg-[#171A23]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("rounded-full border px-2 py-0.5 font-mono text-[10px]", meta.badge)}>
                      {meta.shortTitle}
                    </span>
                    <span className="font-mono text-[11px] text-[#9298A8]">{item.difficulty}</span>
                    <span className="text-[11px] text-[#9298A8]">
                      • {new Date(item.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#9298A8]">
                    {item._count.conversations} messages
                    {isAdmin && item.modelName ? ` • ${item.modelName}` : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  {isDone ? (
                    <span className="font-mono text-sm font-semibold text-[#42C98B]">
                      {item.unscored ? "Unscored" : (item.overallScore ?? item.score) + "/10"}
                    </span>
                  ) : (
                    <span className="rounded-full border border-[#F5B85C]/30 bg-[#F5B85C]/10 px-2.5 py-0.5 text-[11px] text-[#F5B85C]">
                      {item.status === "InProgress" ? "Resume" : item.status}
                    </span>
                  )}
                  <ArrowRight className="size-4 text-[#9298A8]" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
