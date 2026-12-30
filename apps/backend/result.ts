import { z } from "zod";
import { GoogleGenAI } from "@google/genai";
import { answerInstructions, answerScore, gradingTranscript, readAnswerScores } from "./agents/answerScores";
import { computeWeightedScore } from "./agents/base";
import type { AgentContext, EvaluationDimension, TurnMessage } from "./agents/types";

const dimension = z.object({ score: z.number().min(0).max(10), comment: z.string().trim().min(1) });

function schemaFor(rubric: readonly EvaluationDimension[]) {
  return z.object({
    dimensionScores: z.object(Object.fromEntries(rubric.map(d => [d.key, dimension]))),
    feedback: z.string(), answerScores: z.array(answerScore),
    strengths: z.array(z.string()), weaknesses: z.array(z.string()),
    missingConcepts: z.array(z.string()), suggestedImprovements: z.array(z.string()),
    topicsToRevise: z.array(z.string()),
  });
}

export function parseGithubResult(raw: unknown, rubric: readonly EvaluationDimension[], history: TurnMessage[]) {
  const { dimensionScores, answerScores, ...feedback } = schemaFor(rubric).parse(raw);
  return { ...feedback, ...computeWeightedScore(rubric, dimensionScores),
    answerScores: readAnswerScores(answerScores, history) };
}

export async function calculateResult(ctx: AgentContext, history: TurnMessage[], rubric: readonly EvaluationDimension[]) {
  if (!process.env.GEMINI_API_KEY) throw new Error("Missing Gemini API key");
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const response = await ai.models.generateContent({
    model: "gemini-3.5-flash",
    contents: gradingTranscript(history),
    config: {
      systemInstruction: `Evaluate this GitHub interview at ${ctx.seniorityTitle} level. ${ctx.seniorityGuidance}
Score each dimension independently from 0 to 10 with transcript evidence. Explain missing evidence.
Rubric: ${JSON.stringify(rubric)}
${answerInstructions}`,
      responseMimeType: "application/json",
      responseJsonSchema: z.toJSONSchema(schemaFor(rubric)),
    },
  });
  return parseGithubResult(JSON.parse(response.text ?? ""), rubric, history);
}
