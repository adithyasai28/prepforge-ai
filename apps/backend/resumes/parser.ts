import { PDFParse } from "pdf-parse";

export interface ParsedResume {
  skills: string[];
  languages: string[];
  frameworks: string[];
  experience: string[];
  projects: string[];
  education: string[];
  certifications: string[];
  achievements: string[];
  weakStatements: string[];
  summary: string;
}

const KNOWN_LANGUAGES = [
  "TypeScript", "JavaScript", "Python", "Java", "C++", "C#", "Go", "Rust",
  "SQL", "Kotlin", "Swift", "Ruby", "PHP", "C",
];

const KNOWN_FRAMEWORKS = [
  "React", "Next.js", "Node.js", "Express", "FastAPI", "Django", "Flask",
  "Spring Boot", "Angular", "Vue", "Tailwind", "Prisma", "PostgreSQL",
  "MongoDB", "Redis", "Docker", "Kubernetes", "AWS", "GCP", "Azure",
  "GraphQL", "PyTorch", "TensorFlow", "Bun", "Git",
];

const VAGUE_PATTERNS = [
  /\b(improved|enhanced|optimized|boosted|increased|reduced|helped|worked on|responsible for)\b[^.\n]{0,80}/gi,
];

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return (result.text || "").trim();
  } finally {
    await parser.destroy().catch(() => {});
  }
}

export function parseResumeEvidence(rawText: string): ParsedResume {
  const normalized = rawText.replace(/\r/g, "");
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const lower = normalized.toLowerCase();
  const findKeywords = (list: string[]) =>
    list.filter((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9+#])${escaped.toLowerCase()}([^a-z0-9+#]|$)`).test(lower);
    });

  const languages = findKeywords(KNOWN_LANGUAGES);
  const frameworks = findKeywords(KNOWN_FRAMEWORKS);
  const skills = Array.from(new Set([...languages, ...frameworks]));

  // Bucket lines into resume sections heuristically (evidence-only, never inventing content)
  const sections = {
    experience: [] as string[],
    projects: [] as string[],
    education: [] as string[],
    certifications: [] as string[],
    achievements: [] as string[],
  };

  let current: keyof typeof sections | null = null;
  for (const line of lines) {
    const l = line.toLowerCase();
    if (/^(work\s+)?experience|employment|internships?/.test(l) && line.length < 40) {
      current = "experience";
      continue;
    }
    if (/^projects?/.test(l) && line.length < 40) {
      current = "projects";
      continue;
    }
    if (/^education|academic/.test(l) && line.length < 40) {
      current = "education";
      continue;
    }
    if (/^certifications?|licenses?/.test(l) && line.length < 40) {
      current = "certifications";
      continue;
    }
    if (/^achievements?|awards?|honors?/.test(l) && line.length < 40) {
      current = "achievements";
      continue;
    }
    if (current && sections[current].length < 18) {
      sections[current].push(line.slice(0, 220));
    }
  }

  // Flag vague statements lacking numeric metrics for deeper interviewer probing
  const weakSet = new Set<string>();
  for (const pat of VAGUE_PATTERNS) {
    const matches = normalized.match(pat) || [];
    for (const m of matches) {
      const cleaned = m.trim().replace(/\s+/g, " ");
      if (!/\d+%|\d+x|\d+\s*(ms|s|sec|users|requests|req|mb|gb)/i.test(cleaned) && cleaned.length > 20) {
        weakSet.add(cleaned.slice(0, 160));
      }
      if (weakSet.size >= 6) break;
    }
  }

  return {
    skills,
    languages,
    frameworks,
    experience: sections.experience,
    projects: sections.projects,
    education: sections.education,
    certifications: sections.certifications,
    achievements: sections.achievements,
    weakStatements: Array.from(weakSet),
    summary: lines.slice(0, 5).join(" • ").slice(0, 400),
  };
}
