export const limits = {
  Client: 100000,
  Gateway: 2000,
  API: 500,
  Cache: 5000,
  Queue: 1200,
  Worker: 300,
  Database: 800,
};
export type Kind = keyof typeof limits;
export type Component = { id: number; kind: Kind; x: number; y: number };
export type Board = { nodes: Component[]; links: [number, number][] };
export const starter: Board = {
  nodes: [
    { id: 1, kind: "Client", x: 70, y: 190 },
    { id: 2, kind: "Gateway", x: 235, y: 190 },
    { id: 3, kind: "API", x: 430, y: 100 },
    { id: 4, kind: "API", x: 430, y: 280 },
    { id: 5, kind: "Database", x: 635, y: 190 },
  ],
  links: [
    [1, 2],
    [2, 3],
    [2, 4],
    [3, 5],
    [4, 5],
  ],
};
export const label = (n: Component) => n.kind + " " + n.id;

// Edmonds–Karp. Split each component into input and output to enforce its shared capacity.
export function capacity({ nodes, links }: Board, failed?: number) {
  const graph = new Map<string, Map<string, number>>();
  function add(a: string, b: string, amount: number) {
    if (!graph.has(a)) graph.set(a, new Map());
    graph.get(a)!.set(b, amount);
  }
  for (const n of nodes) {
    if (n.id === failed) continue;
    add("i" + n.id, "o" + n.id, limits[n.kind]);
    if (n.kind === "Client") add("start", "i" + n.id, 100000);
    if (n.kind === "Database") add("o" + n.id, "end", 100000);
  }
  for (const [a, b] of links) add("o" + a, "i" + b, 100000);
  let total = 0;
  while (true) {
    const parent = new Map([["start", ""]]);
    const queue = ["start"];
    for (const v of queue) {
      for (const [w, c] of graph.get(v) ?? []) {
        if (c > 0 && !parent.has(w)) {
          parent.set(w, v);
          queue.push(w);
        }
      }
    }
    if (!parent.has("end")) return total;
    let flow = Infinity;
    for (let v = "end"; v !== "start"; v = parent.get(v)!)
      flow = Math.min(flow, graph.get(parent.get(v)!)!.get(v)!);
    for (let v = "end"; v !== "start"; v = parent.get(v)!) {
      const u = parent.get(v)!;
      add(u, v, graph.get(u)!.get(v)! - flow);
      add(v, u, (graph.get(v)?.get(u) ?? 0) + flow);
    }
    total += flow;
  }
}
