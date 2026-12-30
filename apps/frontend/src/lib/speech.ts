export type Speech = {
  words: number;
  durationMs: number;
  pauses: number;
  longestMs: number;
  provisional: boolean;
  delivery?: { fillers: number; repeats: number; longestRun: number };
};
type Word = { start: number; end: number; token: string };
type Segment = { final: Word[]; interim: Word[] };

export function combine(samples: Speech[]): Speech | undefined {
  if (!samples.length) return;
  return samples.reduce((a, b) => ({
    words: a.words + b.words,
    durationMs: a.durationMs + b.durationMs,
    pauses: a.pauses + b.pauses,
    longestMs: Math.max(a.longestMs, b.longestMs),
    provisional: a.provisional || b.provisional,
    ...(a.delivery &&
      b.delivery && {
        delivery: {
          fillers: a.delivery.fillers + b.delivery.fillers,
          repeats: a.delivery.repeats + b.delivery.repeats,
          longestRun: Math.max(a.delivery.longestRun, b.delivery.longestRun),
        },
      }),
  }));
}

// Speech recognizers revise the same interim phrase until it becomes final.
// Tokens stay in memory only until submission. Each mic restart begins a new segment.
export class SpeechTracker {
  private segments: Segment[] = [];
  start() {
    this.segments.push({ final: [], interim: [] });
  }
  reset() {
    this.segments = [];
  }
  add(words: unknown, final: boolean) {
    const segment = this.segments.at(-1);
    if (!segment || !Array.isArray(words)) return;
    const chunk: Word[] = [];
    let previous = segment.final.at(-1)?.end ?? 0;
    for (const word of words) {
      if (!Number.isFinite(word?.start) || !Number.isFinite(word?.end))
        continue;
      const start = Math.round(word.start * 1000),
        end = Math.round(word.end * 1000);
      if (start < 0 || end <= start || end <= previous) continue;
      const token =
        typeof word.word === "string" ? word.word.trim().toLowerCase() : "";
      chunk.push({ start, end, token });
      previous = end;
    }
    segment.interim = final ? [] : chunk;
    if (final) segment.final.push(...chunk);
  }
  summary() {
    const samples: Speech[] = [];
    for (const segment of this.segments) {
      const words = [...segment.final, ...segment.interim];
      if (words.length < 2) continue;
      const durationMs = words.at(-1)!.end - words[0]!.start;
      const filler = /^(?:um+|uh+|erm+|er+)$/;
      const fillers = words.filter((w) => filler.test(w.token)).length;
      let repeats = 0,
        run = 1,
        longestRun = 1;
      let pauses = 0,
        longestMs = 0;
      for (let i = 1; i < words.length; i++) {
        const gap = words[i]!.start - words[i - 1]!.end;
        const token = words[i]!.token;
        if (gap < 750 && token === words[i - 1]!.token && !filler.test(token))
          repeats++;
        run = gap >= 750 ? 1 : run + 1;
        longestRun = Math.max(run, longestRun);
        if (gap >= 1500) {
          pauses++;
          longestMs = Math.max(longestMs, gap);
        }
      }
      samples.push({
        words: words.length,
        durationMs,
        pauses,
        longestMs,
        provisional: !!segment.interim.length,
        ...(words.every((w) => w.token) && {
          delivery: { fillers, repeats, longestRun },
        }),
      });
    }
    return combine(samples);
  }
}
