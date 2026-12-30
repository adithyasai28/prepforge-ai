import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/contexts/AuthContext";
import { api, getApiError } from "@/lib/api";
import {
  starter,
  capacity,
  limits,
  label,
  type Board,
  type Kind,
} from "@/lib/topology";

export function DesignPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const key = "prepforge:board:" + user!.id;
  const [board, setBoard] = useState<Board>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? starter;
    } catch {
      return starter;
    }
  });
  const [selected, select] = useState<number>();
  const [connecting, connect] = useState(false);
  const [failed, fail] = useState<number>();
  const [load, setLoad] = useState(600);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(board));
    } catch {
      setError("Browser storage unavailable.");
    }
  }, [board, key]);
  const { nodes, links } = board;
  const node = (id?: number) => nodes.find((n) => n.id === id);
  const outage = node(failed);
  const current = capacity(board, failed);
  const normal = capacity(board);
  const critical = nodes
    .filter((n) => n.kind !== "Client" && normal > 0 && !capacity(board, n.id))
    .map(label);
  const linkNames = links.map(
    ([a, b]) => label(node(a)!) + " → " + label(node(b)!),
  );
  const btn =
    "rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs hover:bg-violet-500/25 disabled:opacity-40";
  function add(kind: Kind) {
    const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
    const i = nodes.length;
    setBoard({
      ...board,
      nodes: [
        ...nodes,
        { id, kind, x: 75 + (i % 5) * 140, y: 52 + Math.floor(i / 5) * 100 },
      ],
    });
    select(id);
    connect(false);
  }
  function pick(id: number) {
    if (connecting && selected !== undefined && selected !== id) {
      const matches = ([a, b]: [number, number]) => a === selected && b === id;
      setBoard({
        ...board,
        links: links.some(matches)
          ? links.filter((e) => !matches(e))
          : [...links, [selected, id]],
      });
    }
    select(id);
    connect(false);
  }
  async function interview() {
    setBusy(true);
    setError("");
    const topic =
      "Review my architecture. Components with assumed requests per second: " +
      nodes.map((n) => label(n) + "=" + limits[n.kind]).join(", ") +
      ". Directed paths: " +
      linkNames.join(", ") +
      ". Demand " +
      load +
      " req/s. Outage: " +
      (outage ? label(outage) : "none") +
      ". Estimated remaining database throughput " +
      current +
      " req/s. Ask me to diagnose the biggest risk and propose a redesign.";
    try {
      const { data } = await api.post("/api/v1/interviews", {
        category: "SYSTEM_DESIGN",
        config: { topics: [topic], drawing: {
          nodes:nodes.map(n=>({id:n.id, kind:n.kind==="Client"?"circle":"box", label:label(n), x:Math.round(n.x*1.25), y:Math.round(n.y*1.35)})),
          edges:links
        } },
      });
      navigate("/interview/" + data.id, {
        state: { category: "SYSTEM_DESIGN" },
      });
    } catch (e) {
      setError(getApiError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <p className="text-xs uppercase tracking-widest text-cyan-300">
            System design
          </p>
          <h1 className="mt-2 text-3xl font-semibold">Failure lab</h1>
          <button className="mt-3 text-sm text-cyan-300" onClick={()=>navigate("/setup/SYSTEM_DESIGN")}>Browse system design interviews →</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(limits) as Kind[]).map((k) => (
            <button
              key={k}
              className={btn}
              disabled={nodes.length >= 20}
              onClick={() => add(k)}
            >
              + {k}
            </button>
          ))}
        </div>
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#101218]">
          <div className="flex flex-wrap items-center gap-2 border-b border-white/10 p-3">
            <button
              className={btn}
              disabled={!selected}
              onClick={() => connect(!connecting)}
            >
              {connecting ? "Cancel" : "Toggle link"}
            </button>
            <button
              className={btn}
              disabled={!selected}
              onClick={() => {
                setBoard({
                  nodes: nodes.filter((n) => n.id !== selected),
                  links: links.filter((e) => !e.includes(selected!)),
                });
                if (failed === selected) fail(undefined);
                select(undefined);
                connect(false);
              }}
            >
              Delete node
            </button>
            <button
              className={btn}
              onClick={() => {
                if (confirm("Replace this diagram with the starter design?")) {
                  setBoard(starter);
                  select(undefined);
                  fail(undefined);
                  connect(false);
                  setLoad(600);
                }
              }}
            >
              Reset
            </button>
            <span className="text-xs text-slate-300">
              {connecting
                ? "Select a target to add or remove the arrow."
                : "Drag to move. Select a source, then Toggle link."}
            </span>
          </div>
          <div className="overflow-auto">
            <div
              className="relative mx-auto h-[410px] w-[720px]"
              style={{
                backgroundImage:
                  "radial-gradient(#32374c 1px, transparent 1px)",
                backgroundSize: "20px 20px",
              }}
            >
              <svg
                width="720"
                height="410"
                className="absolute inset-0"
                aria-label="Request paths"
              >
                <defs>
                  <marker
                    id="arrow"
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0 0 L6 3 L0 6Z" fill="#87a5c3" />
                  </marker>
                </defs>
                {links.map(([a, b]) => {
                  const A = node(a)!,
                    B = node(b)!;
                  const dx = B.x - A.x,
                    dy = B.y - A.y;
                  const t = Math.min(
                    0.9,
                    1 / Math.max(Math.abs(dx) / 63, Math.abs(dy) / 31),
                  );
                  return (
                    <line
                      key={a + "-" + b}
                      x1={A.x}
                      y1={A.y}
                      x2={B.x - dx * t}
                      y2={B.y - dy * t}
                      markerEnd="url(#arrow)"
                      stroke={
                        a === failed || b === failed ? "#ef6876" : "#87a5c3"
                      }
                      strokeWidth={2}
                    />
                  );
                })}
              </svg>
              {nodes.map((n) => (
                <button
                  key={n.id}
                  style={{ left: n.x - 60, top: n.y - 28 }}
                  className={
                    "absolute h-14 w-[120px] touch-none rounded-xl border text-sm " +
                    (failed === n.id
                      ? "border-rose-400 bg-rose-950"
                      : selected === n.id
                        ? "border-cyan-300 bg-indigo-950"
                        : "border-violet-400/50 bg-[#22253a]")
                  }
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = {
                      x: e.clientX,
                      y: e.clientY,
                      left: n.x,
                      top: n.y,
                    };
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onPointerCancel={() => (drag.current = null)}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d || connecting || !e.buttons) return;
                    const x = Math.min(
                        658,
                        Math.max(62, d.left + e.clientX - d.x),
                      ),
                      y = Math.min(380, Math.max(30, d.top + e.clientY - d.y));
                    setBoard((prev) => ({
                      ...prev,
                      nodes: prev.nodes.map((v) =>
                        v.id === n.id ? { ...v, x, y } : v,
                      ),
                    }));
                  }}
                  onClick={() => pick(n.id)}
                >
                  {label(n)}
                  <span className="block font-mono text-xs text-slate-300">
                    {n.id === failed ? "OFFLINE" : limits[n.kind] + " req/s"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
        <div className="grid gap-4 rounded-2xl bg-white/5 p-5 sm:grid-cols-2">
          <label>
            Demand · {load} req/s
            <input
              type="range"
              min={100}
              max={5000}
              step={100}
              className="mt-2 block w-full"
              value={load}
              onChange={(e) => setLoad(+e.target.value)}
            />
          </label>
          <select
            aria-label="Simulate outage"
            className="rounded-lg bg-slate-900 p-2"
            value={failed ?? ""}
            onChange={(e) => fail(+e.target.value || undefined)}
          >
            <option value="">All systems online</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                Take {label(n)} offline
              </option>
            ))}
          </select>
          <div aria-live="polite">
            <p className="text-xl text-cyan-300">
              {Math.min(load, current)} / {load} req/s served
            </p>
            <p>
              Capacity {normal} → {current} · Unserved{" "}
              {Math.max(0, load - current)}/s
            </p>
          </div>
          <div>
            <p>Single points of failure</p>
            <p className="text-amber-300">
              {normal
                ? critical.join(", ") || "None detected"
                : "Connect a client to a database"}
            </p>
          </div>
          <p className="text-xs text-slate-400">
            Illustrative maximum flow from clients to databases. Each request
            follows one path. Latency, retries and cache hits are excluded.
          </p>
          <button
            disabled={busy || !normal}
            className="rounded-lg bg-violet-600 p-3 disabled:opacity-40"
            onClick={interview}
          >
            Interview me on this design →
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </AppShell>
  );
}
