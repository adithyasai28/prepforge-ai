import { z } from "zod";
import catalog from "./hld.json";
import type { InterviewConfig, TurnAction } from "./types";

export { catalog };
export const concepts = new Set(
  catalog.sections.flatMap((s) => [
    s.title,
    ...s.topics,
    ...(s.groups ?? []).flatMap((g) => [g.title, ...g.topics]),
  ]),
);

export const focusSchema = z
  .object({
    problem: z
      .string()
      .refine((p) => catalog.problems.includes(p))
      .optional(),
    concepts: z.array(z.string().refine((t) => concepts.has(t))).max(5),
  })
  .refine(
    (f) =>
      (f.problem || f.concepts.length) &&
      new Set(f.concepts).size === f.concepts.length,
  );

export const drawingSchema = z
  .object({
    nodes: z
      .array(
        z.object({
          id: z.number().int().positive(),
          kind: z.enum(["box", "circle"]),
          label: z.string().max(48),
          x: z.number().min(0).max(900),
          y: z.number().min(0).max(560),
        }),
      )
      .max(36),
    edges: z.array(z.tuple([z.number().int(), z.number().int()])).max(72),
  })
  .refine(({ nodes, edges }) => {
    const ids = new Set(nodes.map((n) => n.id));
    return (
      ids.size === nodes.length &&
      new Set(edges.map((e) => e.join(":"))).size === edges.length &&
      edges.every(([a, b]) => a !== b && ids.has(a) && ids.has(b))
    );
  });
export type Drawing = z.infer<typeof drawingSchema>;
export type Focus = z.infer<typeof focusSchema>;

const architecture = [
  [
    "Scope",
    "Present this exact design challenge. Ask about core requirements and constraints before suggesting a solution.",
  ],
  ["Estimate", "Ask for a rough capacity estimate with explicit assumptions."],
  [
    "Architecture",
    "Invite the candidate to draw components and arrows on the whiteboard and explain a key request path.",
  ],
  [
    "Deep dive",
    "Probe a specific data flow, API, storage or scaling choice in the candidate's diagram.",
  ],
  [
    "Resilience",
    "Introduce a plausible failure or traffic spike in their design and ask about one trade-off.",
  ],
] as const;
const theory = [
  ["Explain", "Ask for an intuitive explanation in the candidate's own words."],
  ["Apply", "Ask how the concept works in a concrete system."],
  ["Walk through", "Ask for a worked example. A drawing is optional."],
  ["Compare", "Ask about an alternative and a trade-off."],
  ["Stress test", "Ask about an edge case or limitation."],
] as const;
function stages(config: InterviewConfig) {
  return config.hld && !config.hld.problem ? theory : architecture;
}
export function designState(config: InterviewConfig) {
  return {
    problem: config.hld?.problem,
    concepts: config.hld?.concepts ?? config.topics ?? [],
    stages: config.hld ? stages(config).map((s) => s[0]) : [],
    drawing: config.drawing,
  };
}
export function designEvidence(config: InterviewConfig) {
  const { problem, concepts, drawing } = designState(config);
  return JSON.stringify({
    problem,
    concepts,
    components: drawing?.nodes.map((n) => [n.id, n.kind, n.label]),
    directedEdges: drawing?.edges,
  });
}
export function stageInstruction(
  config: InterviewConfig,
  index: number,
  action: TurnAction,
) {
  if (!config.hld) return "";
  const i = action === "HINT" ? Math.max(0, index - 1) : index;
  const stage = stages(config)[i];
  if (!stage) return "Wrap up now. Do not ask a further question.";
  const topics = config.hld.concepts;
  const focus = topics.length
    ? " Emphasize " + topics[i % topics.length] + "."
    : "";
  return (
    "Stay on this single challenge throughout. " +
    (action === "HINT" ? "Hint only for " + stage[0] + "." : stage[1]) +
    focus
  );
}
