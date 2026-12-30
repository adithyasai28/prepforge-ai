import { useRef, useState, useId, type PointerEvent } from "react";
import {
  Square,
  Circle,
  Undo2,
  Redo2,
  Trash2,
  Maximize2,
  Minimize2,
} from "lucide-react";

type Point = { x: number; y: number };
type Shape = Point & { id: number; kind: "box" | "circle"; label: string };
type Edge = [number, number];
export type Drawing = { nodes: Shape[]; edges: Edge[] };
export type DesignState = {
  problem?: string;
  concepts: string[];
  stages: string[];
  drawing?: Drawing;
};
export const blank: Drawing = { nodes: [], edges: [] };
type Gesture = {
  type: "move" | "link";
  id: number;
  start: Point;
  point: Point;
};
const clamp = (v: number, min: number, max: number) =>
  Math.round(Math.max(min, Math.min(max, v)));
function bound(p: Point) {
  return { x: clamp(p.x, 90, 810), y: clamp(p.y, 64, 496) };
}
function border(n: Shape, p: Point) {
  const dx = p.x - n.x,
    dy = p.y - n.y;
  const fraction =
    n.kind === "box"
      ? Math.max(Math.abs(dx) / 75, Math.abs(dy) / 36)
      : Math.hypot(dx, dy) / 52;
  return { x: n.x + dx / (fraction || 1), y: n.y + dy / (fraction || 1) };
}
function contains(n: Shape, p: Point) {
  return n.kind === "box"
    ? Math.abs(p.x - n.x) <= 80 && Math.abs(p.y - n.y) <= 42
    : Math.hypot(p.x - n.x, p.y - n.y) <= 58;
}
function chunks(n: Shape) {
  const size = n.kind === "circle" ? 11 : 16;
  const text = n.label.trim() || "Untitled";
  return Array.from({ length: Math.ceil(text.length / size) }, (_, i) =>
    text.slice(i * size, (i + 1) * size),
  );
}

export function Whiteboard({
  drawing,
  onChange,
  onShare,
  busy = false,
}: {
  drawing: Drawing;
  onChange?: (d: Drawing) => void;
  onShare?: () => void;
  busy?: boolean;
}) {
  const editable = !!onChange;
  const uid = useId().replace(/[^a-z0-9]/gi, "");
  const svg = useRef<SVGSVGElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [full, setFull] = useState(false);
  const [selected, select] = useState<number>();
  const [edge, pickEdge] = useState<number>();
  const [gesture, setGesture] = useState<Gesture>();
  const editing = useRef(false);
  const [past, setPast] = useState<Drawing[]>([]);
  const [future, setFuture] = useState<Drawing[]>([]);
  const { nodes, edges } = drawing;
  const active = nodes.find((n) => n.id === selected);
  function commit(d: Drawing) {
    setPast((old) => [...old.slice(-39), drawing]);
    setFuture([]);
    onChange?.(d);
  }
  function reset() {
    select(undefined);
    pickEdge(undefined);
    setGesture(undefined);
  }
  function undo(redo = false) {
    const list = redo ? future : past;
    if (!list.length) return;
    reset();
    if (redo) {
      setFuture(list.slice(0, -1));
      setPast([...past, drawing]);
    } else {
      setPast(list.slice(0, -1));
      setFuture([...future, drawing]);
    }
    onChange?.(list[list.length - 1]!);
  }
  function point(e: Point) {
    return new DOMPoint(e.x, e.y).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    );
  }
  function focusLabel() {
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }
  function add(kind: Shape["kind"], p?: Point) {
    if (nodes.length >= 36) return;
    const id = Math.max(0, ...nodes.map((n) => n.id)) + 1;
    const slots = Array.from({ length: 20 }, (_, i) => ({
      x: 100 + (i % 5) * 175,
      y: 80 + Math.floor(i / 5) * 132,
    }));
    const position = p ??
      slots.find((s) => nodes.every((n) => !contains(n, s))) ?? {
        x: 450,
        y: 280,
      };
    commit({
      ...drawing,
      nodes: [...nodes, { id, kind, label: "", ...bound(position) }],
    });
    pickEdge(undefined);
    select(id);
    focusLabel();
  }
  function remove() {
    if (active)
      commit({
        nodes: nodes.filter((n) => n.id !== active.id),
        edges: edges.filter((e) => !e.includes(active.id)),
      });
    else if (edge !== undefined)
      commit({ ...drawing, edges: edges.filter((_, i) => i !== edge) });
    reset();
  }
  function begin(e: PointerEvent, n: Shape, type: Gesture["type"]) {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    svg.current!.focus();
    svg.current!.setPointerCapture(e.pointerId);
    const p = point({ x: e.clientX, y: e.clientY });
    select(n.id);
    pickEdge(undefined);
    setGesture({ type, id: n.id, start: p, point: p });
  }
  function moved(p: Point) {
    if (!gesture || gesture.type !== "move") return nodes;
    return nodes.map((n) =>
      n.id === gesture.id
        ? {
            ...n,
            ...bound({
              x: n.x + p.x - gesture.start.x,
              y: n.y + p.y - gesture.start.y,
            }),
          }
        : n,
    );
  }
  const shown = gesture ? moved(gesture.point) : nodes;
  const targetAt = (p: Point) =>
    [...nodes].reverse().find((n) => n.id !== gesture?.id && contains(n, p));
  function release(e: PointerEvent) {
    if (!gesture) return;
    const p = point({ x: e.clientX, y: e.clientY });
    if (gesture.type === "move") {
      if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) > 2)
        commit({ ...drawing, nodes: moved(p) });
    } else {
      const target = targetAt(p);
      if (
        target &&
        edges.length < 72 &&
        !edges.some(([a, b]) => a === gesture.id && b === target.id)
      )
        commit({ ...drawing, edges: [...edges, [gesture.id, target.id]] });
    }
    setGesture(undefined);
  }
  const tool =
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#1b2030] p-2 text-xs hover:bg-[#303654] disabled:opacity-35";
  return (
    <div
      className={
        full
          ? "fixed inset-0 z-50 flex flex-col gap-3 bg-[#0b0e17] p-3"
          : "flex min-h-0 flex-1 flex-col gap-2"
      }
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          reset();
          setFull(false);
        }
        if (!editable || e.target instanceof HTMLInputElement) return;
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          remove();
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          undo(e.shiftKey);
        }
      }}
    >
      {editable && (
        <div className="flex flex-wrap items-center gap-1">
          {(["box", "circle"] as const).map((kind) => (
            <button
              key={kind}
              draggable
              disabled={nodes.length >= 36}
              onDragStart={(e) =>
                e.dataTransfer.setData("application/x-shape", kind)
              }
              onClick={() => add(kind)}
              className={tool}
            >
              {kind === "box" ? <Square size={15} /> : <Circle size={15} />}
              {kind === "box" ? "Box" : "Circle"}
            </button>
          ))}
          <button
            className={tool}
            aria-label="Undo"
            title="Undo"
            disabled={!past.length}
            onClick={() => undo()}
          >
            <Undo2 size={15} />
          </button>
          <button
            className={tool}
            aria-label="Redo"
            title="Redo"
            disabled={!future.length}
            onClick={() => undo(true)}
          >
            <Redo2 size={15} />
          </button>
          <button
            className={tool}
            aria-label="Delete selection"
            title="Delete selection"
            disabled={!active && edge === undefined}
            onClick={remove}
          >
            <Trash2 size={15} />
          </button>
          <button
            className={tool + " ml-auto"}
            aria-label={full ? "Exit full screen" : "Expand board"}
            title={full ? "Exit full screen" : "Expand board"}
            onClick={() => setFull(!full)}
          >
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      )}
      <div
        className={
          "relative overflow-auto rounded-xl border border-white/10 bg-[#0b0f1b] " +
          (editable ? "min-h-[155px] flex-1" : "aspect-[900/560]")
        }
      >
        <svg
          ref={svg}
          tabIndex={editable ? 0 : undefined}
          aria-label="Architecture whiteboard"
          viewBox="0 0 900 560"
          className={
            "h-full w-full outline-none " +
            (editable ? "min-h-[290px] min-w-[460px] select-none" : "")
          }
          onDragOver={(e) => {
            if (editable) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!editable) return;
            e.preventDefault();
            const k = e.dataTransfer.getData("application/x-shape");
            if (k === "box" || k === "circle")
              add(k, point({ x: e.clientX, y: e.clientY }));
          }}
          onPointerDown={reset}
          onPointerMove={(e) => {
            if (gesture)
              setGesture({
                ...gesture,
                point: point({ x: e.clientX, y: e.clientY }),
              });
          }}
          onPointerCancel={() => setGesture(undefined)}
          onPointerUp={release}
        >
          <defs>
            <pattern
              id={uid + "dots"}
              width="23"
              height="23"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="2" cy="2" r="1.3" fill="#303b51" />
            </pattern>
            <marker
              id={uid + "arrow"}
              markerWidth="8"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
            >
              <path d="M0 0 L8 4 L0 8Z" fill="#65e4f2" />
            </marker>
          </defs>
          <rect width="900" height="560" fill={"url(#" + uid + "dots)"} />
          {!shown.length && (
            <g fill="#94a3b8" textAnchor="middle" fontSize="21">
              <text x="450" y="263">
                Add a box or circle, then name it.
              </text>
              <text x="450" y="300">
                Drag a blue dot to another shape to connect.
              </text>
            </g>
          )}
          {edges.map(([a, b], i) => {
            const source = shown.find((n) => n.id === a),
              dest = shown.find((n) => n.id === b);
            if (!source || !dest) return null;
            const reciprocal = edges.some(([s, t]) => s === b && t === a);
            const angle = Math.atan2(dest.y - source.y, dest.x - source.x);
            const mid = {
              x:
                (source.x + dest.x) / 2 -
                (reciprocal ? 52 : 0) * Math.sin(angle),
              y:
                (source.y + dest.y) / 2 +
                (reciprocal ? 52 : 0) * Math.cos(angle),
            };
            const from = border(source, mid),
              to = border(dest, mid);
            const path = `M${from.x} ${from.y} Q${mid.x} ${mid.y} ${to.x} ${to.y}`;
            return (
              <g
                key={a + "-" + b}
                aria-label={(source.label || a) + " to " + (dest.label || b)}
              >
                <path
                  d={path}
                  stroke={edge === i ? "#fbbf24" : "#65e4f2"}
                  strokeWidth={edge === i ? 4 : 2.5}
                  markerEnd={"url(#" + uid + "arrow)"}
                  fill="none"
                />
                <path
                  d={path}
                  stroke="transparent"
                  strokeWidth={20}
                  fill="none"
                  className="cursor-pointer"
                  onPointerDown={(e) => {
                    if (editable) {
                      e.stopPropagation();
                      select(undefined);
                      pickEdge(i);
                      svg.current?.focus();
                    }
                  }}
                />
              </g>
            );
          })}
          {gesture?.type === "link" && active && (
            <line
              x1={active.x}
              y1={active.y}
              x2={gesture.point.x}
              y2={gesture.point.y}
              stroke="#65e4f2"
              strokeDasharray="7 4"
              strokeWidth="3"
              markerEnd={"url(#" + uid + "arrow)"}
            />
          )}
          {shown.map((n) => {
            const circle = n.kind === "circle";
            const selectedNode = n.id === selected;
            const highlight =
              gesture?.type === "link" && targetAt(gesture.point)?.id === n.id;
            const lines = chunks(n);
            return (
              <g
                key={n.id}
                transform={`translate(${n.x} ${n.y})`}
                aria-label={"Shape " + n.id + " " + n.label}
                className={editable ? "touch-none cursor-grab" : ""}
                onPointerDown={(e) => begin(e, n, "move")}
                onDoubleClick={() => focusLabel()}
              >
                <g
                  fill={highlight ? "#175668" : circle ? "#143041" : "#242346"}
                  stroke={
                    highlight || selectedNode
                      ? "#f8fafc"
                      : circle
                        ? "#53d6e4"
                        : "#a395ff"
                  }
                  strokeWidth={selectedNode ? 3 : 2}
                >
                  {circle ? (
                    <circle r="52" />
                  ) : (
                    <rect x="-75" y="-36" width="150" height="72" rx="10" />
                  )}
                </g>
                <text
                  textAnchor="middle"
                  fill="#f5f6ff"
                  fontSize={lines.length > 3 ? 12 : 16}
                  fontWeight={500}
                  pointerEvents="none"
                >
                  {lines.map((line, i) => (
                    <tspan
                      key={i}
                      x={0}
                      y={5 + (i - (lines.length - 1) / 2) * 17}
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
                {editable && (
                  <g
                    aria-label={"Connect from " + (n.label || n.id)}
                    className="cursor-crosshair"
                    onPointerDown={(e) => begin(e, n, "link")}
                  >
                    <circle cx={circle ? 52 : 75} r={21} fill="transparent" />
                    <circle
                      cx={circle ? 52 : 75}
                      r={10}
                      fill="#67e8f9"
                      stroke="#0b0f1b"
                      strokeWidth={3}
                    />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {editable && (
        <div className="flex items-center gap-2">
          {active ? (
            <input
              ref={input}
              aria-label="Shape label"
              placeholder="Name this shape…"
              maxLength={48}
              value={active.label}
              className="min-w-0 flex-1 rounded-lg border border-violet-400/40 bg-[#0b0f1b] px-3 py-2 text-sm"
              onFocus={() => {
                editing.current = false;
              }}
              onChange={(e) => {
                if (!editing.current) {
                  setPast((old) => [...old.slice(-39), drawing]);
                  setFuture([]);
                  editing.current = true;
                }
                onChange?.({
                  ...drawing,
                  nodes: nodes.map((n) =>
                    n.id === selected ? { ...n, label: e.target.value } : n,
                  ),
                });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  select(undefined);
                  svg.current?.focus();
                }
              }}
            />
          ) : (
            <p className="flex-1 text-xs text-slate-400">
              Drag a blue dot onto another shape. Select a shape to rename it.
            </p>
          )}
          <button
            className="rounded-lg bg-cyan-300 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"
            disabled={busy || !nodes.length}
            onClick={() => {
              setFull(false);
              onShare?.();
            }}
          >
            Submit design
          </button>
        </div>
      )}
    </div>
  );
}
