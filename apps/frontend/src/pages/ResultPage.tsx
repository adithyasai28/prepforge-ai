import { Whiteboard, type Drawing } from "@/components/Whiteboard";
import { AnswerCoaching, Delivery, type Coaching } from "@/components/AnswerCoaching";
import { Replay } from "@/components/Replay";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Bot, Loader2, RotateCcw, Sparkles, User } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { api, CATEGORY_META, isAdminUser, type InterviewCategory } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Dimension {
  key: string;
  label: string;
  weight: number;
  score: number;
  comment: string;
}

interface EvaluationData {
  unscored?: boolean;
  overallScore?: number;
  feedback?: string;
  dimensions?: Dimension[];
  answerScores?: { turn: number; score: number; comment: string }[];
  strengths?: string[];
  weaknesses?: string[];
  missingConcepts?: string[];
  suggestedImprovements?: string[];
  topicsToRevise?: string[];
  recommendedDifficulty?: string;
  modelName?: string;
}

interface ResultPayload {
  drawing?: Drawing;
  id: string;
  category: InterviewCategory;
  difficulty: string;
  status: string;
  score: number;
  overallScore: number;
  feedback: string | null;
  evaluation: EvaluationData | null;
  modelName: string | null;
  transcript: (Coaching & { id: string; type: "Assistant" | "User"; content: string })[];
}

export function ResultPage() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const { interviewId } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<ResultPayload | null>(null);

  useEffect(() => {
    if (!interviewId) return;
    let active = true;

    const load = async () => {
      try {
        const res = await api.get(`/api/v1/interviews/${interviewId}/result`);
        if (active) setResult(res.data);
        return res.data.status;
      } catch {
        return null;
      }
    };

    void load();
    const timer = setInterval(async () => {
      const s = await load();
      if (s === "Done") clearInterval(timer);
    }, 3000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [interviewId]);

  const ready = result?.status === "Done";
  const meta = result ? CATEGORY_META[result.category] : CATEGORY_META.GITHUB;
  const evalData = result?.evaluation;

  return (
    <AppShell>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <span className={cn("inline-block rounded-full border px-2.5 py-0.5 font-mono text-[10px]", meta.badge)}>
            {meta.title}
          </span>
          <h1 className="mt-2 text-2xl font-semibold text-[#F4F5FA]">Interview Results</h1>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => navigate(`/setup/${result?.category || "GITHUB"}`)}
            className="gap-1.5 border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
          >
            <RotateCcw className="size-3.5" />
            Retry
          </Button>
          <Button
            onClick={() => navigate("/")}
            className="bg-[#8B7CFF] text-[#08090D] hover:bg-[#9D90FF]"
          >
            Dashboard
          </Button>
        </div>
      </div>

      {!ready ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#272B38] bg-[#101218] py-24 text-center">
          <Loader2 className="size-7 animate-spin text-[#8B7CFF]" />
          <p className="text-sm font-medium text-[#F4F5FA]">Evaluating your interview…</p>
          <p className="text-xs text-[#9298A8]">
            Scoring against the domain-specific rubric.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Score Card */}
          <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
            <div className="flex items-start justify-between gap-6">
              <div>
                <p className="flex items-center gap-2 text-xs font-medium text-[#8B7CFF]">
                  <Sparkles className="size-4" />
                  Overall Evaluation
                </p>
                {isAdmin && result.modelName && (
                  <p className="mt-1 font-mono text-[11px] text-[#9298A8]">
                    Model: {result.modelName}
                  </p>
                )}
              </div>
              <div className="text-right">
                <span className="font-mono text-4xl font-bold text-[#42C98B]">
                  {evalData?.unscored ? "Unscored" : result.overallScore ?? result.score}
                </span>
                {!evalData?.unscored && <span className="ml-1 text-sm text-[#9298A8]">/ 10</span>}
              </div>
            </div>
            <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-[#F4F5FA]/90">
              {result.feedback}
            </p>
          </section>

          {!!result.drawing?.nodes.length&&<section className="rounded-2xl border border-white/10 bg-[#101218] p-4">
            <h2 className="mb-3 font-semibold">Your final design</h2>
            <Whiteboard drawing={result.drawing}/>
          </section>}
          {/* Rubric Breakdown */}
          {evalData?.dimensions && evalData.dimensions.length > 0 && (
            <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
              <h2 className="mb-4 text-sm font-semibold text-[#F4F5FA]">
                Weighted Rubric Breakdown
              </h2>
              <div className="space-y-4">
                {evalData.dimensions.map((d) => (
                  <div key={d.key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium text-[#F4F5FA]">
                        {d.label}{" "}
                        <span className="font-mono text-[#9298A8]">({d.weight}%)</span>
                      </span>
                      <span className="font-mono font-semibold text-[#43D9E8]">{d.score}/10</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#171A23]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8B7CFF] to-[#43D9E8]"
                        style={{ width: `${Math.min(100, Math.max(0, d.score * 10))}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[#9298A8]">{d.comment}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Strengths / Weaknesses / Study Topics */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {evalData?.strengths && evalData.strengths.length > 0 && (
              <ListCard title="Strengths" items={evalData.strengths} color="text-[#42C98B]" />
            )}
            {evalData?.weaknesses && evalData.weaknesses.length > 0 && (
              <ListCard title="Areas to Improve" items={evalData.weaknesses} color="text-[#FF647C]" />
            )}
            {evalData?.topicsToRevise && evalData.topicsToRevise.length > 0 && (
              <ListCard title="Topics to Revise" items={evalData.topicsToRevise} color="text-[#F5B85C]" />
            )}
            {evalData?.suggestedImprovements && evalData.suggestedImprovements.length > 0 && (
              <ListCard
                title="Suggested Next Steps"
                items={evalData.suggestedImprovements}
                color="text-[#43D9E8]"
              />
            )}
          </div>

          <Delivery transcript={result.transcript}/>
          <Replay key={result.id} id={result.id} grades={evalData?.answerScores ?? []} transcript={result.transcript}/>
          <section className="rounded-2xl border border-[#272B38] bg-[#101218] p-6">
            <h2 className="mb-4 text-sm font-semibold text-[#F4F5FA]">Full Transcript</h2>
            <div className="space-y-3">
              {result.transcript.map((m, turn) => {
                const grade = evalData?.answerScores?.find(g => g.turn === turn);
                const isAi = m.type === "Assistant";
                return (
                  <div
                    key={m.id}
                    className={cn("flex gap-3", isAi ? "justify-start" : "flex-row-reverse")}
                  >
                    <div
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full text-white",
                        isAi ? "bg-[#8B7CFF]" : "bg-[#42C98B]"
                      )}
                    >
                      {isAi ? <Bot className="size-3.5" /> : <User className="size-3.5" />}
                    </div>
                    <div
                      className={cn(
                        "max-w-[82%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm",
                        isAi
                          ? "rounded-tl-sm border border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
                          : "rounded-tr-sm bg-[#8B7CFF] text-[#08090D]"
                      )}
                    >
                      {m.content}
                      {grade && <span className="mt-2 block border-t border-white/10 pt-2 text-xs text-[#12122A]">Answer score {grade.score}/10 · {grade.comment}</span>}
                      <AnswerCoaching {...m} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

function ListCard({ title, items, color }: { title: string; items: string[]; color: string }) {
  return (
    <div className="rounded-2xl border border-[#272B38] bg-[#101218] p-5">
      <h3 className={cn("mb-2.5 text-xs font-semibold uppercase tracking-wider", color)}>
        {title}
      </h3>
      <ul className="space-y-1.5 text-xs leading-relaxed text-[#F4F5FA]/90">
        {items.map((item) => (
          <li key={item}>• {item}</li>
        ))}
      </ul>
    </div>
  );
}
