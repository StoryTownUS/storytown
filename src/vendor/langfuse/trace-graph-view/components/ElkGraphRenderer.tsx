/* Copied from Langfuse — https://github.com/langfuse/langfuse/blob/9f1f9a69c57f1c31c6ddf651fead3441d77db20c/web/src/features/trace-graph-view/components/ElkGraphRenderer.tsx
   Copyright (c) 2023-2026 ClickHouse, Inc. — MIT (outside ee/; full text: src/vendor/langfuse/LICENSE).
   Copied verbatim; every change (imports, data input, our look) is marked "StoryTown:". */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { select, type Selection } from "d3-selection";
import {
  zoom as createZoom,
  zoomIdentity,
  zoomTransform,
  type D3ZoomEvent,
  type ZoomBehavior,
} from "d3-zoom";
// StoryTown: our icons (lucide), our Button, our cn; no Sentry — report = loud console.error.
import { ZoomIn, ZoomOut, Maximize } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
const reportError = (error: unknown, ctx: { area: string; expected?: boolean }) =>
  console.error(`[${ctx.area}]${ctx.expected ? " (expected)" : ""}`, error);
import { type GraphCanvasData, type GraphNodeData } from "../types";
import {
  type GraphLayout,
  type GraphLayoutDirection,
  isElkCallStackOverflow,
} from "../layout/elkLayout";
import { requestGraphLayout } from "../layout/graphLayoutWorkerClient";
import { GraphNode, SEARCH_DIM_OPACITY, type NodeFacts } from "./GraphNode";
// StoryTown (run-map-4): X-Ray's soft curved edges = the same getBezierPath X-Ray's FlowEdge calls (React Flow, MIT,
// https://github.com/xyflow/xyflow — already installed for X-Ray).
import { getBezierPath, Position } from "@xyflow/react";

type ElkGraphRendererProps = {
  graph: GraphCanvasData;
  selectedNodeName?: string | null;
  onCanvasNodeNameChange?: (nodeName: string | null) => void;
  nodeToObservationsMap?: Record<string, string[]>;
  currentObservationIndices?: Record<string, number>;
  /**
   * Node names that answer the active search, or `null`/absent when there is no
   * query. A search fades everything that missed — with a query live, "not in
   * this set" is a statement and has to look like one, including the empty
   * set, which dims the whole graph.
   *
   * Nodes and edges keep their hit targets while dimmed.
   */
  matchedNodeNames?: ReadonlySet<string> | null;
  /** Layer direction: DOWN (default) or RIGHT (long expanded chains). */
  layoutDirection?: GraphLayoutDirection;
  /**
   * Recovery action for the "too large to lay out" notice: switch to the
   * budget-exempt expanded view, which can render the same trace. Omitted when
   * no view switch is available (or the view is already expanded).
   */
  onShowExpanded?: (() => void) | null;
  /** StoryTown (run-map-4): per OBSERVATION id, the box's short title + its one quiet fact line. */
  nodeFacts?: Record<string, NodeFacts>;
};

type Transform = { x: number; y: number; k: number };

const FIT_PADDING = 24;
const SCALE_MIN = 0.05;
const SCALE_MAX = 2;
const MAX_FIT_SCALE = 1.2;
const ZOOM_STEP = 1.4;
// Below this scale labels are unreadable noise — show only node shape + icon.
const LABEL_HIDE_SCALE = 0.5;
const CLICK_MOVE_THRESHOLD = 4; // px; beyond this a pointerup is a drag, not a click
const SLOW_LAYOUT_HINT_MS = 4_000;

// StoryTown (run-map-3, owner GO 2026-11-25): the fit never shrinks the map below a READABLE scale.
// Box labels are text-xs = 12 px at scale 1, so scale 1 = labels ≥ 12 px on screen.
export const READABLE_SCALE = 1;
/** StoryTown (run-map-5, owner 2026-11-25: "instead of building top to bottom build it left to right"): the map
 *  ALWAYS lays out left→right, every turn, both views. ONE row — Langfuse's MULTI_EDGE wrapping is off for us
 *  (layout/elkLayout.ts WRAP_RIGHT_CHAINS): it folded the chain into rows that jumped back left and looped Start's
 *  wire across the map (run-map-4). A long turn opens on Start at READABLE_SCALE; drag / wheel / fit all reach the rest. */
export const MAP_DIRECTION: GraphLayoutDirection = "RIGHT";

/** StoryTown: Langfuse's fit (whole graph, centred, ≤ MAX_FIT_SCALE) — unless that would go below READABLE_SCALE:
 *  then the readable scale framed on the START box (the first in reading order: left for RIGHT, top for DOWN),
 *  `overflow` = the rest is off-pane (drag / scroll to it). `all` = the toolbar's "Fit all": the whole graph
 *  whatever the scale. */
export function fitTransform(
  layout: Pick<GraphLayout, "width" | "height" | "nodes">,
  size: { width: number; height: number },
  direction: GraphLayoutDirection,
  all = false,
): (Transform & { overflow: boolean }) | null {
  if (layout.width === 0 || layout.height === 0 || size.width === 0)
    return null;
  // Clamp within d3-zoom's scaleExtent — below SCALE_MIN, applyTransform
  // would write a scale d3 then snaps back on the first gesture (a jump).
  const kAll = Math.max(
    SCALE_MIN,
    Math.min(
      (size.width - FIT_PADDING * 2) / layout.width,
      (size.height - FIT_PADDING * 2) / layout.height,
      MAX_FIT_SCALE,
    ),
  );
  const overflow = kAll < READABLE_SCALE;
  const framed = overflow && !all;
  const k = framed ? READABLE_SCALE : kAll;
  const start = layout.nodes.reduce(
    (a, n) => ((direction === "DOWN" ? n.y < a.y : n.x < a.x) ? n : a),
    layout.nodes[0],
  );
  // Per axis: fits → centred (Langfuse's rule); too long → the start box in view, never past the graph's edge.
  const axis = (pane: number, len: number, at: number) =>
    !framed || !start || len * k <= pane - FIT_PADDING * 2
      ? (pane - len * k) / 2
      : Math.min(FIT_PADDING, Math.max(pane - len * k - FIT_PADDING, pane / 2 - at * k));
  return {
    k,
    x: axis(size.width, layout.width, start ? start.x + start.width / 2 : 0),
    y: axis(size.height, layout.height, start ? start.y + start.height / 2 : 0),
    overflow,
  };
}

// StoryTown (run-map-4): X-Ray's curved edge (its FlowEdge: getBezierPath, curvature 0.35) from ELK's first to last
// point, instead of Langfuse's orthogonal polyline. Edges sit under the cards, so a long one passing behind a card hides.
function toPath(points: { x: number; y: number }[]): string {
  const a = points[0];
  const b = points[points.length - 1];
  const [path] = getBezierPath({
    // StoryTown (run-map-5): the wire leaves a box's side in the map's direction.
    sourceX: a.x, sourceY: a.y, sourcePosition: MAP_DIRECTION === "RIGHT" ? Position.Right : Position.Bottom,
    targetX: b.x, targetY: b.y, targetPosition: MAP_DIRECTION === "RIGHT" ? Position.Left : Position.Top, curvature: 0.35,
  });
  return path;
}

function toCss({ x, y, k }: Transform): string {
  return `translate(${x}px, ${y}px) scale(${k})`;
}

/** Edge strokes scale with the world's CSS transform (the SVG is inside the
 * transformed div, so vector-effect can't help) — compensate so they keep a
 * constant on-screen width when zoomed OUT and never vanish. */
function strokeCompensation(k: number): number {
  return Math.max(1, 1 / k);
}

/**
 * Custom read-only graph renderer: ELK lays out the DAG, we draw HTML nodes over
 * an SVG edge layer inside a single transformed "world" container. d3-zoom owns
 * the pan/zoom transform (one source of truth → no view-state drift), and gives
 * us drag-pan, wheel + pinch zoom, and programmatic fit/focus for free.
 *
 * Per-frame gestures stay out of React: the zoom handler writes the world
 * transform (and the edge stroke compensation CSS var) straight to the DOM.
 * React state holds only the discrete derivations — `compact` (labels hidden
 * below a zoom threshold) and `fitted` (first framing applied).
 */
export const ElkGraphRenderer: React.FC<ElkGraphRendererProps> = ({
  graph,
  selectedNodeName = null,
  onCanvasNodeNameChange,
  nodeToObservationsMap = {},
  currentObservationIndices = {},
  matchedNodeNames = null,
  onShowExpanded = null,
  nodeFacts = {}, // StoryTown
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const transformRef = useRef<Transform>({ x: 0, y: 0, k: 1 });
  const zoomRef = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null);
  const selectionRef = useRef<Selection<
    HTMLDivElement,
    unknown,
    null,
    undefined
  > | null>(null);
  // THE deterministic viewport model: the rendered transform is always
  //   overrideRef.current ?? fit(layout, size)
  // The user's last explicit viewport (drag/wheel/pinch/toolbar zoom) is the
  // ONLY real state; everything else derives. No override → the fit re-applies
  // on every layout/size change (peek panels settling, divider drags, window
  // resizes can never leave a stale frame). Selection does NOT move the
  // viewport — it's a ring/glow, and under fit the node is always visible.
  // Fit button and a graph change clear the override.
  const overrideRef = useRef<Transform | null>(null);
  // StoryTown: the last node picked ON the canvas — that selection is already in view, don't move.
  const canvasPickRef = useRef<string | null>(null);
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);

  const [layout, setLayout] = useState<GraphLayout | null>(null);
  const [layoutError, setLayoutError] = useState(false);
  const [layoutAttempt, setLayoutAttempt] = useState(0);
  // A layout past this point is a big graph (most finish in well under a second):
  // say so, and say the rest of the view is still usable — the whole point of
  // laying out off the main thread.
  const [slowLayout, setSlowLayout] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  // Discrete zoom derivation: labels hide below LABEL_HIDE_SCALE.
  const [compact, setCompact] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [allShown, setAllShown] = useState(false); // StoryTown: "Fit all" pressed → no "drag to see more" hint
  // Keep the world hidden until the first fit is applied, so we never flash one
  // frame of the unfitted (scale-1, top-left) graph after layout resolves.
  const [fitted, setFitted] = useState(false);

  const nodeMeta = useMemo(() => {
    const map = new Map<string, GraphNodeData>();
    graph.nodes.forEach((node) => map.set(node.id, node));
    return map;
  }, [graph.nodes]);

  // Highlighted node: hover takes precedence over the sticky selection.
  const focusNode = hoveredId ?? selectedNodeName;

  // StoryTown: always MAP_DIRECTION (Langfuse's layoutDirection prop is ignored); no layout until the pane is measured.
  const direction = size.width > 0 ? MAP_DIRECTION : null;

  // Observation-cycling counter per node, e.g. " (2/3)".
  const counters = useMemo(() => {
    const map = new Map<string, string>();
    for (const [node, observations] of Object.entries(nodeToObservationsMap)) {
      if (observations.length > 1) {
        const index = currentObservationIndices[node] ?? 0;
        map.set(
          node,
          ` (${observations.length - index}/${observations.length})`,
        );
      }
    }
    return map;
  }, [nodeToObservationsMap, currentObservationIndices]);

  // Lay the graph out in the layout worker whenever the graph changes (or a retry
  // is asked). The two guards do different jobs: `abort` stops the worker's
  // now-pointless run, `cancelled` keeps a late result from landing on a newer
  // graph.
  useEffect(() => {
    if (!direction) return; // StoryTown: wait for the pane's width
    let cancelled = false;
    const controller = new AbortController();
    setLayout(null);
    setLayoutError(false);
    setFitted(false);
    setSlowLayout(false);
    const slowTimer = setTimeout(
      () => setSlowLayout(true),
      SLOW_LAYOUT_HINT_MS,
    );
    // A new graph gets a fresh fit; stale hover highlighting drops too.
    overrideRef.current = null;
    setHoveredId(null);
    setAllShown(false); // StoryTown
    requestGraphLayout(
      graph,
      nodeToObservationsMap,
      direction, // StoryTown: was layoutDirection
      controller.signal,
    )
      .then((result) => {
        clearTimeout(slowTimer); // a landed layout is not a slow one
        if (!cancelled) setLayout(result);
      })
      .catch((error) => {
        clearTimeout(slowTimer);
        if (cancelled) return; // superseded — the rejection IS the cancellation
        // Stack overflow is converted to `tooLarge` inside runGraphLayout.
        // If a wrapper still rejects with that signature, treat it as the
        // same expected "cannot lay out" state — do not page Sentry.
        if (isElkCallStackOverflow(error)) {
          reportError(error, {
            area: "trace-graph-layout",
            expected: true,
          });
          setLayoutError(true);
          return;
        }
        // No warnMessage: the console line must carry ELK's own reason.
        reportError(error, { area: "trace-graph-layout" });
        setLayoutError(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
      controller.abort();
    };
  }, [graph, nodeToObservationsMap, direction, layoutAttempt]);

  // Track container size.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Wire up d3-zoom once (drag-pan + wheel/pinch zoom). Per-frame transform
  // updates are written imperatively to the world div — pan/zoom frames commit
  // ZERO React renders (compact/fitted bail on unchanged values).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const selection = select(el);
    const zoomBehavior = createZoom<HTMLDivElement, unknown>()
      .scaleExtent([SCALE_MIN, SCALE_MAX])
      // StoryTown (run-map-4, owner: "zoom is better with the wheel"): back to Langfuse's default — wheel zooms, drag pans.
      .on("zoom", (event: D3ZoomEvent<HTMLDivElement, unknown>) => {
        const { x, y, k } = event.transform;
        // sourceEvent is set only for real gestures (drag/wheel/pinch) — they
        // become the override; programmatic fits keep deriving.
        if (event.sourceEvent) overrideRef.current = { x, y, k };
        transformRef.current = { x, y, k };
        // StoryTown (run-map-4): X-Ray's dot grid (gap 22) moves and scales with the map, like React Flow's Background.
        el.style.backgroundPosition = `${x}px ${y}px`;
        el.style.backgroundSize = `${22 * k}px ${22 * k}px`;
        const world = worldRef.current;
        if (world) {
          world.style.transform = toCss(transformRef.current);
          world.style.setProperty(
            "--graph-stroke-comp",
            String(strokeCompensation(k)),
          );
        }
        setCompact(k < LABEL_HIDE_SCALE);
        // First transform (auto-fit or focus) means the graph is framed — reveal it.
        setFitted(true);
      });
    selection.call(zoomBehavior);
    selection.on("dblclick.zoom", null); // don't zoom on double-click
    zoomRef.current = zoomBehavior;
    selectionRef.current = selection;
    return () => {
      selection.on(".zoom", null);
      zoomRef.current = null;
      selectionRef.current = null;
    };
  }, []);

  // Bound panning to a generous frame around the laid-out graph so a drag can
  // never strand the user on a blank canvas (d3-zoom's default translate
  // extent is infinite).
  useEffect(() => {
    const zoomBehavior = zoomRef.current;
    if (!zoomBehavior || !layout) return;
    zoomBehavior.translateExtent([
      [-layout.width, -layout.height],
      [layout.width * 2, layout.height * 2],
    ]);
  }, [layout]);

  // Drive all transform changes through d3-zoom so its internal state stays in
  // sync with what's displayed (otherwise the next gesture jumps).
  const applyTransform = useCallback((next: Transform) => {
    const selection = selectionRef.current;
    const zoomBehavior = zoomRef.current;
    if (!selection || !zoomBehavior) return;
    zoomBehavior.transform(
      selection,
      zoomIdentity.translate(next.x, next.y).scale(next.k),
    );
  }, []);

  // StoryTown: the fit math moved to fitTransform (module level, tested) — same rule + the readable floor.
  const computeFit = useCallback(
    (all = false): (Transform & { overflow: boolean }) | null =>
      layout && direction ? fitTransform(layout, size, direction, all) : null,
    [layout, size, direction],
  );
  const overflow = computeFit()?.overflow ?? false;

  // THE framing effect — the whole model. The viewport derives from data:
  // no override → fit(layout, size), re-applied on every layout/size change
  // (deterministic; a peek panel settling late or a divider drag can never
  // strand a stale frame). With an override (user gesture) the view is the
  // user's — untouched until Fit or a graph change clears it.
  useEffect(() => {
    if (overrideRef.current) return;
    const fit = computeFit();
    if (fit) applyTransform(fit);
  }, [computeFit, applyTransform]);

  // StoryTown (run-map-3): a step picked OUTSIDE the map (timeline / list) scrolls into view at the readable
  // scale. Langfuse never moves the viewport on selection — under their fit every node was visible; under the
  // readable floor it may be off-pane. Becomes the override (like a gesture) so a resize doesn't undo it.
  useEffect(() => {
    const fromCanvas = canvasPickRef.current === selectedNodeName;
    canvasPickRef.current = null;
    if (fromCanvas || !selectedNodeName || !layout) return;
    const n = layout.nodes.find((node) => node.id === selectedNodeName);
    if (!n || size.width === 0) return;
    const t = transformRef.current;
    const inView =
      t.k >= READABLE_SCALE &&
      t.x + n.x * t.k >= 0 &&
      t.y + n.y * t.k >= 0 &&
      t.x + (n.x + n.width) * t.k <= size.width &&
      t.y + (n.y + n.height) * t.k <= size.height;
    if (inView) return;
    const k = Math.max(t.k, READABLE_SCALE);
    const next = {
      k,
      x: size.width / 2 - (n.x + n.width / 2) * k,
      y: size.height / 2 - (n.y + n.height / 2) * k,
    };
    overrideRef.current = next;
    applyTransform(next);
  }, [selectedNodeName, layout]); // eslint-disable-line react-hooks/exhaustive-deps -- StoryTown: not on resize

  const handleSelect = useCallback(
    (id: string) => {
      canvasPickRef.current = id; // StoryTown
      onCanvasNodeNameChange?.(id);
    },
    [onCanvasNodeNameChange],
  );

  const handleBackgroundClick = (event: React.MouseEvent) => {
    // Ignore the click that ends a drag-pan.
    const down = pointerDownPos.current;
    if (
      down &&
      Math.hypot(event.clientX - down.x, event.clientY - down.y) >
        CLICK_MOVE_THRESHOLD
    ) {
      return;
    }
    onCanvasNodeNameChange?.(null);
  };

  const zoomBy = (factor: number) => {
    const selection = selectionRef.current;
    const zoomBehavior = zoomRef.current;
    if (!selection || !zoomBehavior) return;
    zoomBehavior.scaleBy(selection, factor);
    // Toolbar zoom is a user decision — it becomes the override (scaleBy goes
    // through d3 without a sourceEvent, so record it explicitly).
    if (containerRef.current) {
      const { x, y, k } = zoomTransform(containerRef.current);
      overrideRef.current = { x, y, k };
    }
  };

  // StoryTown: the toolbar fit = "Fit all" (the whole graph, even below the readable scale). When the graph fits
  // readably that IS the default fit (override cleared, as Langfuse); otherwise it is the owner's own view.
  const handleFit = () => {
    const fit = computeFit(true);
    overrideRef.current = fit?.overflow ? fit : null;
    setAllShown(true);
    if (fit) applyTransform(fit);
  };

  if (!graph.nodes.length) {
    return (
      <div className="text-muted-foreground flex h-full items-center justify-center text-sm">
        No graph data available
      </div>
    );
  }

  // StoryTown (storyboard-doors-2): the hint is a slim bar ABOVE the canvas, outside the pan/zoom area — it can never
  // cover a box (top-right it covered the left→right map's boxes). Only the canvas below it pans and zooms.
  return (
    <div className="flex h-full w-full flex-col">
      {overflow && fitted && !allShown && (
        // StoryTown (storyboard-cleanup): the bar is as tall as the "Grouped / As it ran" switch row (top-left, overlaid)
        // and the words sit on its RIGHT, so the switch never hides them.
        <div className="rm-map-hint flex h-10 flex-none items-center justify-end px-3 text-xs" data-testid="rm-map-hint">
          Drag to move · wheel zooms · ⤢ fit all
        </div>
      )}
    <div
      ref={containerRef}
      role="group"
      aria-label="Run map"
      // `touch-none`: d3-zoom owns pan and pinch here. Without it WebKit zooms
      // the page instead, since `preventDefault` cannot cancel its pinch.
      // StoryTown: rm-canvas = X-Ray's dark stage + dot grid (observability.css), not bg-background/50.
      className="rm-canvas relative min-h-0 w-full flex-1 cursor-grab touch-none overflow-hidden active:cursor-grabbing"
      onPointerDown={(e) =>
        (pointerDownPos.current = { x: e.clientX, y: e.clientY })
      }
      onClick={handleBackgroundClick}
    >
      {!layout && !layoutError && (
        <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center text-sm">
          <span>Laying out graph…</span>
          {slowLayout && (
            <span>
              This is a large graph — the tree and timeline stay usable while it
              finishes.
            </span>
          )}
        </div>
      )}
      {layoutError && (
        <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center text-sm">
          <span>
            Could not lay out the map. The timeline below still shows every
            step.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation(); // don't treat the retry as a canvas deselect
              setLayoutAttempt((n) => n + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {layout?.tooLarge && (
        // No layout: over the count ceiling, or the worker ran past its deadline
        // and was killed. No retry — it would end the same way. Point the user at
        // the tree/timeline instead.
        <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center text-sm">
          <span>
            This graph is too large to lay out
            {layout.nodeCount != null && layout.edgeCount != null
              ? ` (${layout.nodeCount.toLocaleString()} nodes, ${layout.edgeCount.toLocaleString()} connections)`
              : ""}
            .
          </span>
          <span>
            Try the{" "}
            {/* The expanded graph is an alternative only from another view. */}
            {onShowExpanded && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation(); // don't treat as a canvas deselect
                    onShowExpanded();
                  }}
                  className="text-primary underline underline-offset-2 hover:opacity-80"
                >
                  expanded graph
                </button>
                ,{" "}
              </>
            )}
            tree or timeline view to explore this trace.
          </span>
        </div>
      )}

      {layout && !layout.tooLarge && (
        <div
          ref={worldRef}
          className="absolute top-0 left-0 origin-top-left"
          style={{
            width: layout.width,
            height: layout.height,
            // Seed from the last known transform so a layout-change remount
            // paints in place instead of at identity; the zoom handler owns
            // every subsequent update imperatively.
            transform: toCss(transformRef.current),
            ["--graph-stroke-comp" as string]: String(
              strokeCompensation(transformRef.current.k),
            ),
            opacity: fitted ? 1 : 0,
          }}
        >
          <svg
            width={layout.width}
            height={layout.height}
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
          >
            <defs>
              <marker
                id="graph-arrow"
                markerUnits="userSpaceOnUse"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path
                  d="M0,0 L8,4 L0,8 Z"
                  className="rm-arrow"
                />
              </marker>
              <marker
                id="graph-arrow-active"
                markerUnits="userSpaceOnUse"
                markerWidth="8"
                markerHeight="8"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0,0 L8,4 L0,8 Z" className="rm-arrow rm-arrow--on" />
              </marker>
            </defs>
            {layout.edges.map((edge) => {
              const active =
                focusNode != null &&
                (edge.source === focusNode || edge.target === focusNode);
              // An edge belongs to the matches when either end does — a hit's
              // connections are part of reading where it sits. An edge between
              // two misses is background and fades with them, which is what
              // keeps the matching path readable through a dense graph.
              const dimmed =
                matchedNodeNames != null &&
                !matchedNodeNames.has(edge.source) &&
                !matchedNodeNames.has(edge.target);
              return (
                <path
                  key={edge.id}
                  d={toPath(edge.points)}
                  // StoryTown: X-Ray's muted edge, brighter on hover/selected (observability.css .rm-edge).
                  className={cn(
                    "rm-edge fill-none",
                    active && "rm-edge--on",
                    dimmed && SEARCH_DIM_OPACITY,
                  )}
                  // Strokes scale with the world transform (vector-effect can't
                  // reach across the HTML ancestor) — the CSS var, written by
                  // the zoom handler, keeps them visible when zoomed out.
                  style={{
                    strokeWidth: `calc(${active ? 2 : 1.5}px * var(--graph-stroke-comp, 1))`,
                  }}
                  markerEnd={
                    active ? "url(#graph-arrow-active)" : "url(#graph-arrow)"
                  }
                />
              );
            })}
          </svg>
          {layout.nodes.map((node) => {
            const meta = nodeMeta.get(node.id);
            if (!meta) return null;
            // StoryTown: the facts of the observation this box shows now (the cycling index, like the counter).
            const obsIds = nodeToObservationsMap[node.id];
            const facts = obsIds
              ? nodeFacts[obsIds[currentObservationIndices[node.id] ?? 0]]
              : undefined;
            return (
              <GraphNode
                key={node.id}
                id={node.id}
                label={meta.label}
                type={meta.type}
                level={meta.level}
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                counter={counters.get(node.id)}
                facts={facts}
                selected={node.id === selectedNodeName}
                dimmed={
                  matchedNodeNames != null && !matchedNodeNames.has(node.id)
                }
                compact={compact}
                onSelect={onCanvasNodeNameChange ? handleSelect : undefined}
                onHover={setHoveredId}
              />
            );
          })}
        </div>
      )}

      {/* StoryTown (run-map-4): bottom-left like X-Ray's <Controls>, in its look (one bordered stack, .rm-controls). */}
      <div
        className="rm-controls absolute bottom-3 left-3 z-10 flex flex-col"
        onClick={(e) => e.stopPropagation()} // controls shouldn't deselect
      >
        <button type="button" onClick={() => zoomBy(ZOOM_STEP)} title="Zoom in" aria-label="Zoom in">
          <ZoomIn size={14} />
        </button>
        <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} title="Zoom out" aria-label="Zoom out">
          <ZoomOut size={14} />
        </button>
        <button type="button" onClick={handleFit} title="Fit all" aria-label="Fit all">
          <Maximize size={14} />
        </button>
      </div>
    </div>
    </div>
  );
};
