type Observation = {
  key: string;
  interviewId: string;
  createdAt: Date;
  drillOpenedAt: Date | null;
  prompt: string;
  score: number;
};
type Example = { x: number[]; y: number };
type History = {
  last: number;
  sum: number;
  count: number;
  time: number;
  prompts: Set<string>;
  sessions: Set<string>;
};

function features(h: History, time: number) {
  return [
    1,
    (h.last - 5) / 5,
    (h.sum / h.count - 5) / 5,
    Math.min(1, h.count / 10),
    Math.log1p(Math.max(0, time - h.time) / 86400000) / 6,
  ];
}

function predict(weights: number[], x: number[]) {
  const z = x.reduce((sum, value, i) => sum + value * weights[i]!, 0);
  return 1 / (1 + Math.exp(-z));
}

// Full-batch logistic regression with L2 regularization except on the intercept.
function fit(data: Example[]) {
  let w = [0, 0, 0, 0, 0];
  for (let step = 0; step < 100; step++) {
    const gradient = w.map(() => 0);
    for (const { x, y } of data) {
      const error = predict(w, x) - y;
      for (let i = 0; i < w.length; i++)
        gradient[i] = gradient[i]! + error * x[i]!;
    }
    w = w.map(
      (value, i) =>
        value - 0.5 * (gradient[i]! / data.length + (i ? 0.02 * value : 0)),
    );
  }
  return w;
}

// Input is one account's independent answers in chronological order.
export function forecast(rows: Observation[], now = Date.now()) {
  const history = new Map<string, History>();
  const examples: Example[] = [];
  const opens = rows
    .filter((r) => r.drillOpenedAt)
    .sort((a, b) => +a.drillOpenedAt! - +b.drillOpenedAt!);
  const pending = new Map<string, Observation>();
  let cursor = 0,
    assessed = 0,
    recovered = 0,
    improved = 0;
  for (const row of rows) {
    const { key, prompt, score, interviewId, createdAt } = row;
    while (cursor < opens.length && opens[cursor]!.drillOpenedAt! < createdAt) {
      const open = opens[cursor++]!;
      pending.set(open.key, open);
    }
    const h: History = history.get(key) ?? {
      last: 0,
      sum: 0,
      count: 0,
      time: 0,
      prompts: new Set<string>(),
      sessions: new Set<string>(),
    };
    const repeated = h.prompts.has(prompt);
    h.prompts.add(prompt);
    if (!prompt || repeated || h.sessions.has(interviewId)) continue;
    const open = pending.get(key);
    if (open && open.interviewId !== interviewId) {
      assessed++;
      improved += Number(score > open.score);
      recovered += Number(score >= 7);
      pending.delete(key);
    }
    if (h.count)
      examples.push({ x: features(h, +createdAt), y: Number(score >= 7) });
    h.last = score;
    h.time = +createdAt;
    h.sum += score;
    h.count++;
    h.sessions.add(interviewId);
    history.set(key, h);
  }
  const probabilities = new Map<string, number>();
  const report = {
    opened: opens.length,
    assessed,
    improved,
    recovered,
    examples: examples.length,
    minimum: 25,
    active: false,
    brier: null as number | null,
    baseline: null as number | null,
  };
  const result = { report, probabilities };
  if (examples.length < report.minimum) return result;
  const sample = examples.slice(-1000);
  const split = Math.floor(sample.length * 0.8);
  const train = sample.slice(0, split),
    test = sample.slice(split);
  const positives = train.reduce((n, e) => n + e.y, 0);
  if (Math.min(positives, train.length - positives) < 5) return result;
  const model = fit(train);
  const loss = (score: (x: number[]) => number) =>
    test.reduce((sum, e) => sum + (score(e.x) - e.y) ** 2, 0) / test.length;
  report.brier = loss((x) => predict(model, x));
  report.baseline = loss(() => positives / train.length);
  if (report.brier >= report.baseline) return result;
  report.active = true;
  const weights = fit(sample);
  for (const [key, h] of history)
    if (h.count >= 2)
      probabilities.set(
        key,
        Math.round(100 * predict(weights, features(h, now))),
      );
  return result;
}
