import fs from "fs";
import path from "path";
import type { Difficulty } from "./types";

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
      guidance: "Focus on core fundamentals, clean reasoning, textbook data structures, project walkthroughs, and foundational concepts. Do not expect production-scale architecture.",
    };
  }
  if (yrs <= 3) {
    return {
      title: "SDE 1",
      tier: "BEGINNER",
      rangeLabel: "1–3 yrs",
      guidance: "Focus on solid coding execution, clean APIs, standard algorithmic patterns, debugging, basic caching/indexing, and ownership of well-scoped features.",
    };
  }
  if (yrs <= 5) {
    return {
      title: "SDE 2",
      tier: "INTERMEDIATE",
      rangeLabel: "4–5 yrs",
      guidance: "Expect autonomous feature ownership, optimization tradeoffs, multi-component HLD (caching, queues, load balancers, replication), query tuning, and structured conflict/tradeoff examples.",
    };
  }
  if (yrs <= 8) {
    return {
      title: "SDE 3 / Senior Software Engineer",
      tier: "ADVANCED",
      rangeLabel: "5–8 yrs",
      guidance: "Probe end-to-end distributed architecture, failure modes, consistency, sharding, backpressure, observability, complex optimization, and cross-team technical influence.",
    };
  }
  if (yrs <= 12) {
    return {
      title: "Manager",
      tier: "ADVANCED",
      rangeLabel: "9–12 yrs",
      guidance: "Probe engineering leadership, team scaling, delivery under ambiguity, architecture reviews, capacity/cost tradeoffs, hiring/mentoring, stakeholder alignment, and incident governance.",
    };
  }
  if (yrs <= 15) {
    return {
      title: "Senior Manager",
      tier: "ADVANCED",
      rangeLabel: "12–15 yrs",
      guidance: "Probe multi-team org strategy, multi-year architecture vision, SLO/reliability culture, build-vs-buy, executive communication, budget prioritization, and managing managers.",
    };
  }
  return {
    title: "Principal Software Engineer",
    tier: "ADVANCED",
    rangeLabel: "15+ yrs",
    guidance: "Ultimate technical authority bar: global multi-region active-active systems, tail-latency engineering, storage/consensus internals, zero-downtime migrations, blast-radius isolation, and org-wide technical standards.",
  };
}

let cachedSkillDoc: { content: string; loadedAt: number } | null = null;
const SKILL_CACHE_TTL_MS = 10_000;

/**
 * Loads the authoritative root SKILL.md policy (re-read periodically so edits apply without restart).
 */
export function loadSkillPolicy(): string {
  const now = Date.now();
  if (cachedSkillDoc && now - cachedSkillDoc.loadedAt < SKILL_CACHE_TTL_MS) {
    return cachedSkillDoc.content;
  }

  const candidates = [
    path.resolve(process.cwd(), "SKILL.md"),
    path.resolve(process.cwd(), "..", "..", "SKILL.md"),
    path.resolve(import.meta.dir, "..", "..", "..", "..", "SKILL.md"),
  ];

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, "utf-8").trim();
        cachedSkillDoc = { content, loadedAt: now };
        return content;
      }
    } catch {
      // try next path
    }
  }

  return "Calibrate interview difficulty strictly to the candidate's seniority band derived from years of experience.";
}
