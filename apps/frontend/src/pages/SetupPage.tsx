import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeft, ArrowRight, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  api,
  CATEGORY_META,
  deriveSeniorityFromExperience,
  getApiError,
  isAdminUser,
  type InterviewCategory,
} from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

const DSA_TOPICS = [
  "Arrays", "Strings", "Linked Lists", "Stacks", "Hash Maps", "Trees",
  "Heaps", "Graphs", "Two Pointers", "Sliding Window", "Dynamic Programming",
  "Binary Search", "Tries",
];

const CS_SUBJECTS = ["OOP", "Operating Systems", "DBMS", "Computer Networks"];
const SYSTEM_DESIGN_TOPICS = [
  "URL Shortener / Pastebin",
  "Rate Limiter",
  "Chat / Messaging System",
  "News Feed / Timeline",
  "Notification System",
  "File Storage / CDN",
  "Search Autocomplete",
  "E-commerce / Payments",
  "Distributed Job Scheduler",
  "Metrics & Logging Pipeline",
];
const LANGUAGES = ["Agnostic", "JavaScript", "TypeScript", "Python", "Java", "C++"] as const;

export function SetupPage() {
  const params = useParams();
  const navigate = useNavigate();
  const category = (params.category?.toUpperCase() || "GITHUB") as InterviewCategory;
  const meta = CATEGORY_META[category] ?? CATEGORY_META.GITHUB;

  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const seniority = deriveSeniorityFromExperience(user?.experienceYears ?? 0);

  const [maxQuestions, setMaxQuestions] = useState("5");
  const [github, setGithub] = useState("");
  const [selectedTopics, setSelectedTopics] = useState<string[]>(["Arrays", "Graphs"]);
  const [dsaTopics, setDsaTopics] = useState<{ topic: string; count: number }[]>(
    DSA_TOPICS.map((topic) => ({ topic, count: 0 }))
  );
  const [selectedDesignTopics, setSelectedDesignTopics] = useState<string[]>(["Rate Limiter", "Chat / Messaging System"]);
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(["OOP", "Operating Systems", "DBMS"]);
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>("Agnostic");
  const [focus, setFocus] = useState("Conflict resolution, ownership, leadership");
  const [resumes, setResumes] = useState<{ id: string; fileName: string }[]>([]);
  const [resumeId, setResumeId] = useState<string>("");
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (category === "RESUME") {
      api
        .get("/api/v1/resumes")
        .then((res) => {
          const list = res.data.resumes || [];
          setResumes(list);
          if (list[0]) setResumeId(list[0].id);
        })
        .catch(() => {});
    }
    if (category === "DSA") {
      let cancelled = false;
      api
        .get("/api/v1/interviews/dsa-topics", { params: { language } })
        .then((res) => {
          const list = res.data.topics || [];
          if (cancelled) return;
          setDsaTopics(list);
          setSelectedTopics(prev => prev.filter(t => list.some((row: { topic: string }) => row.topic === t)));
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }
  }, [category, language]);

  function toggleItem(list: string[], setList: (next: string[]) => void, item: string) {
    setList(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  }

  async function onStart() {
    setStarting(true);
    try {
      const payload: Record<string, unknown> = {
        category,
        config: {
          maxQuestions: Number(maxQuestions) || 5,
        },
      };

      if (category === "GITHUB") {
        if (!github.trim()) {
          toast.error("Please enter a GitHub profile URL or username");
          setStarting(false);
          return;
        }
        (payload.config as any).github = github.trim();
      } else if (category === "DSA") {
        (payload.config as any).topics = selectedTopics;
        (payload.config as any).language = language;
      } else if (category === "SYSTEM_DESIGN") {
        (payload.config as any).topics = selectedDesignTopics;
      } else if (category === "CS_FUNDAMENTALS") {
        (payload.config as any).subjects = selectedSubjects;
      } else if (category === "RESUME") {
        if (!resumeId) {
          toast.error("Please upload and select a PDF resume first");
          setStarting(false);
          return;
        }
        payload.resumeId = resumeId;
      } else if (category === "HR") {
        (payload.config as any).focus = focus;
      }

      const res = await api.post("/api/v1/interviews", payload);
      navigate(`/interview/${res.data.id}`, { state: { category } });
    } catch (err) {
      toast.error(getApiError(err, "Failed to create interview session"));
      setStarting(false);
    }
  }

  return (
    <AppShell>
      <button
        type="button"
        onClick={() => navigate("/")}
        className="mb-6 inline-flex items-center gap-1.5 text-xs text-[#9298A8] hover:text-[#F4F5FA]"
      >
        <ArrowLeft className="size-3.5" />
        Back to dashboard
      </button>

      <div className="max-w-2xl rounded-2xl border border-[#272B38] bg-[#101218] p-6 sm:p-8">
        {isAdmin && (
          <span className={cn("inline-block rounded-full border px-2.5 py-0.5 font-mono text-[10px]", meta.badge)}>
            {meta.modelLabel}
          </span>
        )}
        <h1 className={cn("text-2xl font-semibold text-[#F4F5FA]", isAdmin && "mt-3")}>{meta.title}</h1>
        <p className="mt-1 text-sm text-[#9298A8]">{meta.tagline}</p>

        <div className="mt-7 space-y-6">
          {/* Auto-calibrated Seniority Band from Profile Experience */}
          <div className="rounded-xl border border-[#8B7CFF]/30 bg-[#8B7CFF]/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#8B7CFF]">
                  Auto-calibrated from your experience ({user?.experienceYears ?? 0} yrs)
                </p>
                <p className="mt-1 text-base font-semibold text-[#F4F5FA]">
                  {seniority.title}{" "}
                  <span className="font-mono text-xs font-normal text-[#9298A8]">
                    ({seniority.rangeLabel})
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/profile")}
                className="text-xs font-medium text-[#43D9E8] hover:underline"
              >
                Update experience
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#9298A8]">{seniority.guidance}</p>
          </div>

          {/* Category-specific config */}
          {category === "GITHUB" && (
            <div className="space-y-1.5">
              <Label htmlFor="github" className="text-xs text-[#9298A8]">
                GitHub profile URL or username
              </Label>
              <Input
                id="github"
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                placeholder="https://github.com/your-username"
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              />
            </div>
          )}

          {category === "DSA" && (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Label className="block text-xs text-[#9298A8]">
                    Select topics from DB ({dsaTopics.length} active topics)
                  </Label>
                  <span className="font-mono text-[10px] text-[#43D9E8]">
                    2 questions • different topics when 2+ chosen
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {dsaTopics.map(({ topic, count }) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => toggleItem(selectedTopics, setSelectedTopics, topic)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs transition-colors",
                        selectedTopics.includes(topic)
                          ? "border-[#8B7CFF] bg-[#8B7CFF]/15 text-[#F4F5FA]"
                          : "border-[#272B38] bg-[#171A23] text-[#9298A8]"
                      )}
                    >
                      {topic}
                      {count > 0 && (
                        <span className="ml-1 font-mono text-[10px] opacity-70">({count})</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label className="mb-2 block text-xs text-[#9298A8]">Preferred language</Label>
                <div className="mb-2 text-xs text-cyan-200">
                  {language === "JavaScript" || language === "TypeScript"
                    ? "Local tests enabled. Each problem counts equally toward code correctness (30%). Unsubmitted solutions earn zero for that problem."
                    : "Choose JavaScript or TypeScript for local automated tests. Other languages receive AI review."}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {LANGUAGES.map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLanguage(l)}
                      className={cn(
                        "rounded-lg border px-2 py-2 font-mono text-xs",
                        language === l
                          ? "border-[#43D9E8] bg-[#43D9E8]/15 text-[#F4F5FA]"
                          : "border-[#272B38] bg-[#171A23] text-[#9298A8]"
                      )}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {category === "SYSTEM_DESIGN" && (
            <div>
              <Label className="mb-2 block text-xs text-[#9298A8]">System design focus areas</Label>
              <div className="flex flex-wrap gap-2">
                {SYSTEM_DESIGN_TOPICS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleItem(selectedDesignTopics, setSelectedDesignTopics, t)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs transition-colors",
                      selectedDesignTopics.includes(t)
                        ? "border-[#38BDF8] bg-[#38BDF8]/15 text-[#F4F5FA]"
                        : "border-[#272B38] bg-[#171A23] text-[#9298A8]"
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {category === "CS_FUNDAMENTALS" && (
            <div>
              <Label className="mb-2 block text-xs text-[#9298A8]">Subjects</Label>
              <div className="grid grid-cols-2 gap-2">
                {CS_SUBJECTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleItem(selectedSubjects, setSelectedSubjects, s)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs font-medium",
                      selectedSubjects.includes(s)
                        ? "border-[#42C98B] bg-[#42C98B]/15 text-[#F4F5FA]"
                        : "border-[#272B38] bg-[#171A23] text-[#9298A8]"
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {category === "RESUME" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-[#9298A8]">Select uploaded PDF resume</Label>
                <button
                  type="button"
                  onClick={() => navigate("/resumes")}
                  className="inline-flex items-center gap-1 text-xs text-[#43D9E8] hover:underline"
                >
                  <Upload className="size-3" />
                  Manage resumes
                </button>
              </div>
              {resumes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#272B38] bg-[#171A23] p-4 text-center text-xs text-[#9298A8]">
                  No resumes uploaded yet.{" "}
                  <button
                    type="button"
                    onClick={() => navigate("/resumes")}
                    className="text-[#43D9E8] underline"
                  >
                    Upload a PDF resume
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {resumes.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setResumeId(r.id)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg border px-4 py-2.5 text-left text-sm",
                        resumeId === r.id
                          ? "border-[#F5B85C] bg-[#F5B85C]/10 text-[#F4F5FA]"
                          : "border-[#272B38] bg-[#171A23] text-[#9298A8]"
                      )}
                    >
                      <span>{r.fileName}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {category === "HR" && (
            <div className="space-y-1.5">
              <Label htmlFor="focus" className="text-xs text-[#9298A8]">
                Focus areas (STAR framework)
              </Label>
              <Input
                id="focus"
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                className="border-[#272B38] bg-[#171A23] text-[#F4F5FA]"
              />
            </div>
          )}

          {category !== "DSA" && (
            <div className="space-y-1.5">
              <Label htmlFor="maxQ" className="text-xs text-[#9298A8]">
                Target questions (2–12)
              </Label>
              <Input
                id="maxQ"
                type="number"
                min={2}
                max={12}
                value={maxQuestions}
                onChange={(e) => setMaxQuestions(e.target.value)}
                className="w-28 border-[#272B38] bg-[#171A23] font-mono text-[#F4F5FA]"
              />
            </div>
          )}

          <Button
            onClick={() => void onStart()}
            disabled={starting}
            className="w-full gap-2 bg-[#8B7CFF] font-medium text-[#08090D] hover:bg-[#9D90FF]"
          >
            {starting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            Start {meta.shortTitle} Interview
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
