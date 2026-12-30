import axios from "axios";
import { BACKEND_URL } from "./config";

export const api = axios.create({
  baseURL: BACKEND_URL,
  withCredentials: true,
});

export type InterviewCategory =
  | "GITHUB"
  | "DSA"
  | "CS_FUNDAMENTALS"
  | "SYSTEM_DESIGN"
  | "RESUME"
  | "HR";

export type Difficulty = "BEGINNER" | "INTERMEDIATE" | "ADVANCED";

export interface SeniorityBand {
  title: string;
  tier: Difficulty;
  rangeLabel: string;
  guidance: string;
}

export function deriveSeniorityFromExperience(experienceYears: number): SeniorityBand {
  const yrs = Number.isFinite(experienceYears) ? Math.max(0, experienceYears) : 0;

  if (yrs <= 1) {
    return {
      title: "Fresher",
      tier: "BEGINNER",
      rangeLabel: "0–1 yrs",
      guidance: "Core fundamentals, textbook data structures, project walkthroughs, and foundational concepts.",
    };
  }
  if (yrs <= 3) {
    return {
      title: "SDE 1",
      tier: "BEGINNER",
      rangeLabel: "1–3 yrs",
      guidance: "Solid coding execution, clean APIs, standard patterns, debugging, and basic caching/indexing.",
    };
  }
  if (yrs <= 5) {
    return {
      title: "SDE 2",
      tier: "INTERMEDIATE",
      rangeLabel: "4–5 yrs",
      guidance: "Autonomous ownership, optimization tradeoffs, multi-component HLD, and query tuning.",
    };
  }
  if (yrs <= 8) {
    return {
      title: "SDE 3 / Senior Software Engineer",
      tier: "ADVANCED",
      rangeLabel: "5–8 yrs",
      guidance: "Distributed architecture, failure modes, consistency, sharding, observability, and technical influence.",
    };
  }
  if (yrs <= 12) {
    return {
      title: "Manager",
      tier: "ADVANCED",
      rangeLabel: "9–12 yrs",
      guidance: "Engineering leadership, team scaling, delivery under ambiguity, architecture reviews, and stakeholder alignment.",
    };
  }
  if (yrs <= 15) {
    return {
      title: "Senior Manager",
      tier: "ADVANCED",
      rangeLabel: "12–15 yrs",
      guidance: "Multi-team org strategy, multi-year architecture vision, SLO culture, and executive prioritization.",
    };
  }
  return {
    title: "Principal Software Engineer",
    tier: "ADVANCED",
    rangeLabel: "15+ yrs",
    guidance: "Global multi-region systems, tail-latency engineering, consensus internals, and org-wide technical authority.",
  };
}

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  experienceYears: number;
  createdAt: string;
  updatedAt: string;
}

export const ADMIN_EMAIL = "adithyasairam19@gmail.com";

export function isAdminUser(user?: { email?: string | null } | null): boolean {
  return (user?.email || "").trim().toLowerCase() === ADMIN_EMAIL;
}

export const CATEGORY_META: Record<
  InterviewCategory,
  {
    title: string;
    shortTitle: string;
    tagline: string;
    accent: string;
    badge: string;
    modelLabel: string;
  }
> = {
  GITHUB: {
    title: "GitHub Project Interview",
    shortTitle: "GitHub",
    tagline: "Deep-dive into your real repositories, stack tradeoffs, and architecture.",
    accent: "from-[#43D9E8]/20 to-[#8B7CFF]/10 border-[#43D9E8]/30",
    badge: "text-[#43D9E8] bg-[#43D9E8]/10 border-[#43D9E8]/25",
    modelLabel: "OpenRouter + Gemini",
  },
  DSA: {
    title: "DSA Interview",
    shortTitle: "DSA",
    tagline: "Coding, algorithms, complexity analysis, edge cases, and optimization.",
    accent: "from-[#8B7CFF]/20 to-[#8B7CFF]/5 border-[#8B7CFF]/30",
    badge: "text-[#8B7CFF] bg-[#8B7CFF]/10 border-[#8B7CFF]/25",
    modelLabel: "Qwen 2.5 (API)",
  },
  CS_FUNDAMENTALS: {
    title: "CS Fundamentals",
    shortTitle: "CS Core",
    tagline: "Progressive conceptual rounds across OOP, OS, DBMS, and Networks.",
    accent: "from-[#42C98B]/20 to-[#42C98B]/5 border-[#42C98B]/30",
    badge: "text-[#42C98B] bg-[#42C98B]/10 border-[#42C98B]/25",
    modelLabel: "Qwen 2.5 (API)",
  },
  SYSTEM_DESIGN: {
    title: "HLD System Design",
    shortTitle: "System Design",
    tagline: "Scalable distributed architecture, caching, sharding, queues, and tradeoffs.",
    accent: "from-[#38BDF8]/20 to-[#8B7CFF]/10 border-[#38BDF8]/30",
    badge: "text-[#38BDF8] bg-[#38BDF8]/10 border-[#38BDF8]/25",
    modelLabel: "Qwen 2.5 (API)",
  },
  RESUME: {
    title: "Resume-Based Interview",
    shortTitle: "Resume",
    tagline: "Evidence-grounded questions from your PDF resume and vague-claim probes.",
    accent: "from-[#F5B85C]/20 to-[#F5B85C]/5 border-[#F5B85C]/30",
    badge: "text-[#F5B85C] bg-[#F5B85C]/10 border-[#F5B85C]/25",
    modelLabel: "Qwen 2.5 (API)",
  },
  HR: {
    title: "HR & Behavioural",
    shortTitle: "HR & STAR",
    tagline: "Leadership, conflict resolution, ownership, and STAR-structured coaching.",
    accent: "from-[#FF647C]/20 to-[#FF647C]/5 border-[#FF647C]/30",
    badge: "text-[#FF647C] bg-[#FF647C]/10 border-[#FF647C]/25",
    modelLabel: "Qwen 2.5 (API)",
  },
};

export function getApiError(err: unknown, fallback = "Something went wrong"): string {
  if (axios.isAxiosError(err)) {
    return (
      err.response?.data?.error ||
      err.response?.data?.message ||
      err.message ||
      fallback
    );
  }
  return err instanceof Error ? err.message : fallback;
}
