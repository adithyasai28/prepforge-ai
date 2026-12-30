import { expect, test } from "bun:test";
import { SpeechTracker } from "./speech";

test("word gaps use final chunks and the latest interim only", () => {
  const t = new SpeechTracker();
  t.start();
  t.add(
    [
      { start: 4, end: 4.5 },
      { start: 8, end: 9 },
    ],
    false,
  );
  t.add([{ start: 4, end: 4.5 }], true);
  t.add(
    [
      { start: 4, end: 4.5 },
      { start: 6, end: 6.4 },
    ],
    false,
  );
  expect(t.summary()).toEqual({
    words: 2,
    durationMs: 2400,
    pauses: 1,
    longestMs: 1500,
    provisional: true,
  });
  t.add([{ start: 5, end: 6.4 }], true);
  t.add([{ start: 8, end: 9 }], true);
  expect(t.summary()).toEqual({
    words: 3,
    durationMs: 5000,
    pauses: 1,
    longestMs: 1600,
    provisional: false,
  });
});
test("no invented gaps across microphone restarts, silence or missing timestamps", () => {
  const t = new SpeechTracker();
  t.start();
  t.add([{}, null, { start: 0, end: 0 }, { start: 1, end: 2 }], true);
  expect(t.summary()).toBeUndefined();
  t.add([{ start: 2, end: 3 }], true);
  t.start();
  t.add(
    [
      { start: 12, end: 13 },
      { start: 14, end: 15 },
    ],
    true,
  );
  expect(t.summary()).toEqual({
    words: 4,
    durationMs: 5000,
    pauses: 0,
    longestMs: 0,
    provisional: false,
  });
  t.reset();
  expect(t.summary()).toBeUndefined();
});

test("filler and repetition counts use spoken tokens only and discard superseded interim words", () => {
  const t = new SpeechTracker();
  t.start();
  t.add(
    [
      { word: "um", start: 0, end: 0.1 },
      { word: "um", start: 0.1, end: 0.2 },
    ],
    false,
  );
  t.add(
    [
      { word: "uh", start: 0, end: 0.1 },
      { word: "we", start: 0.1, end: 0.3 },
    ],
    true,
  );
  t.add(
    [
      { word: "We", start: 0.4, end: 0.6 },
      { word: "cache", start: 1.6, end: 2 },
    ],
    true,
  );
  expect(t.summary()?.delivery).toEqual({
    fillers: 1,
    repeats: 1,
    longestRun: 3,
  });
  expect(JSON.stringify(t.summary())).not.toContain("cache");
});
