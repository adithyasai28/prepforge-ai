export type Speech = {
  words: number;
  durationMs: number;
  pauses: number;
  longestMs: number;
  provisional: boolean;
};
type Word = { start: number; end: number };
type Segment = { final: Word[]; interim: Word[] };

export function combine(samples: Speech[]): Speech | undefined {
  if (!samples.length) return;
  return samples.reduce((a, b) => ({
    words: a.words + b.words,
    durationMs: a.durationMs + b.durationMs,
    pauses: a.pauses + b.pauses,
    longestMs: Math.max(a.longestMs, b.longestMs),
    provisional: a.provisional || b.provisional,
  }));
}

// Speech recognizers revise the same interim phrase until it becomes final.
// Keep only timings in memory, and never join gaps across microphone restarts.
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
      chunk.push({ start, end });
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
      let pauses = 0,
        longestMs = 0;
      for (let i = 1; i < words.length; i++) {
        const gap = words[i]!.start - words[i - 1]!.end;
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
      });
    }
    return combine(samples);
  }
}
