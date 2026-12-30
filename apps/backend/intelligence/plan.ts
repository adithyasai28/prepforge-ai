import { parseResumeEvidence } from "../resumes/parser";

export const styles = {
  General: "Balance implementation, tradeoffs and clear examples",
  Amazon: "Probe customer impact, ownership and measurable results",
  Google: "Probe ambiguity, alternatives and complexity",
  Microsoft: "Probe collaboration, accessibility and customer empathy",
  Meta: "Probe product impact, iteration and scale",
};

export function plan(
  description: string,
  evidence: string[],
  company: keyof typeof styles,
) {
  const keywords = parseResumeEvidence(description).skills;
  const missing = keywords.filter((k) => !evidence.includes(k));
  const matched = keywords.filter((k) => evidence.includes(k));
  const focus = [...missing, ...matched];
  if (!focus.length)
    focus.push("APIs", "databases", "networks", "caching", "concurrency");
  const sessions = Array.from({ length: 30 }, (_, index) => {
    const week = Math.floor(index / 7);
    const skill = focus[(index + week) % focus.length]!;
    const category =
      index % 7 === 6 ? "HR" : index % 2 ? "SYSTEM_DESIGN" : "CS_FUNDAMENTALS";
    const objective =
      category === "HR"
        ? "Tell a STAR story involving " + skill
        : category === "SYSTEM_DESIGN"
          ? [
              "Design an API using ",
              "Scale a service using ",
              "Recover from a failure involving ",
              "Review cost and reliability for ",
              "Defend a production design using ",
            ][week] + skill
          : [
              "Explain the basics of ",
              "Compare alternatives to ",
              "Debug a bottleneck involving ",
              "Explain edge cases for ",
              "Review tradeoffs for ",
            ][week] + skill;
    const focusArea = objective + ". " + styles[company];
    return {
      category,
      objective,
      config: {
        maxQuestions: 4,
        ...(category === "HR"
          ? { focus: focusArea }
          : category === "SYSTEM_DESIGN"
            ? { topics: [focusArea] }
            : { subjects: [focusArea] }),
      },
    };
  });
  return { missing, matched, sessions, style: styles[company] };
}
