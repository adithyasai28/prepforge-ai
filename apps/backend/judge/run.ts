import { suites, type TestReport } from "./cases";

let active = 0;
export async function runCases(
  questionId: string,
  code: string,
  language: "JavaScript" | "TypeScript" = "JavaScript",
): Promise<TestReport> {
  if (!Object.hasOwn(suites, questionId) || code.length > 16000)
    throw new Error("Invalid test submission");
  if (active >= 2) throw new Error("Test workers busy");
  const worker = new Worker(new URL("./worker.ts", import.meta.url).href);
  active++;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<TestReport>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Runner timed out")), 2500);
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = () => reject(new Error("Runner unavailable"));
      worker.postMessage({ questionId, code, language });
    });
  } finally {
    clearTimeout(timeout);
    worker.terminate();
    active--;
  }
}
