/* Copied from Langfuse — https://github.com/langfuse/langfuse/blob/9f1f9a69c57f1c31c6ddf651fead3441d77db20c/web/src/features/trace-graph-view/components/GraphNode.tsx
   Copyright (c) 2023-2026 ClickHouse, Inc. — MIT (outside ee/; full text: src/vendor/langfuse/LICENSE).
   Copied verbatim; every change (imports, data input, our look) is marked "StoryTown:". */
import React from "react";

// StoryTown (run-map-4): every box is an X-Ray Glow Card — X-Ray's own module classes (node / dot / name / what),
// the global st-card-glow, and X-Ray's STATUS_COLORS (shared file, never copied). The glow says the LEVEL.
import { cn } from "@/lib/utils";
import xr from "@/components/xray/xray.module.css";
import { STATUS_COLORS } from "@/components/xray/xray-colors";
import { truncateLabel } from "../layout/measureNode";
import {
  LANGFUSE_START_NODE_NAME,
  LANGFUSE_END_NODE_NAME,
  LANGGRAPH_START_NODE_NAME,
  LANGGRAPH_END_NODE_NAME,
} from "../types";

/** StoryTown: observation type → the plain word a screen reader hears. */
const TYPE_WORD: Record<string, string> = {
  AGENT: "Message", GENERATION: "Brain", TOOL: "Tool", RETRIEVER: "Lookup", SPAN: "Pages", CHAIN: "Wait", GUARDRAIL: "Check",
};
/** StoryTown (run-map-4): the glow = X-Ray's colours — ok green, sent back yellow, failed the app's danger red
 *  (--st-err); neutral steps: Start/End gray, You/Reply blue. */
export function glowFor(id: string, type: string, level?: string): string {
  if (level === "ERROR") return "var(--st-err)";
  if (level === "WARNING") return STATUS_COLORS.yellow.color;
  if (isStartNode(id) || isEndNode(id)) return STATUS_COLORS.gray.color;
  if (type === "AGENT") return STATUS_COLORS.blue.color;
  return STATUS_COLORS.green.color;
}
/** StoryTown (run-map-4): a box's short title + one quiet fact line (time · cost, a result, the rule, the pages). */
export type NodeFacts = { title?: string; fact?: string | null };

/**
 * How far a search miss drops — the same value the timeline dims its rows by,
 * so the two views answer one query with one visual language.
 */
export const SEARCH_DIM_OPACITY = "opacity-30";

const isStartNode = (id: string) =>
  id === LANGFUSE_START_NODE_NAME || id === LANGGRAPH_START_NODE_NAME;
const isEndNode = (id: string) =>
  id === LANGFUSE_END_NODE_NAME || id === LANGGRAPH_END_NODE_NAME;

export type GraphNodeProps = {
  id: string;
  label: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Suffix appended after the label, e.g. " (2/3)" for observation cycling. */
  counter?: string;
  selected?: boolean;
  /**
   * None of this node's observations answer the active search. It fades rather
   * than disappearing: the shape of the run is the reason to look at a graph,
   * and a hit means little without the nodes it sits between. Still clickable
   * and still keyboard-focusable — searching does not make the graph read-only.
   */
  dimmed?: boolean;
  /** StoryTown: DEFAULT / WARNING / ERROR — the border colour. */
  level?: string;
  /** Hide the text label (when zoomed out) — keeps the box, shows only the icon. */
  compact?: boolean;
  onSelect?: (id: string) => void;
  onHover?: (id: string | null) => void;
  /** StoryTown */
  facts?: NodeFacts;
};

function GraphNodeComponent({
  id,
  label,
  type,
  x,
  y,
  width,
  height,
  counter,
  selected,
  dimmed,
  level,
  compact,
  onSelect,
  onHover,
  facts,
}: GraphNodeProps) {
  // StoryTown: the synthetic anchors read "Start" / "End", never "__start__".
  if (isStartNode(id)) label = "Start";
  else if (isEndNode(id)) label = "End";
  const word = TYPE_WORD[type];
  const title = facts?.title ?? label;
  const display = truncateLabel(title);
  // StoryTown: position inline (X-Ray's .node is position: relative); --glow = the status colour.
  const style = { position: "absolute", left: x, top: y, width, height, "--glow": glowFor(id, type, level) } as React.CSSProperties;

  // Real-HTML accessibility (the win over the old canvas renderer): selectable
  // nodes are keyboard-focusable buttons announced with their type + label.
  const handlers = onSelect
    ? {
        role: "button" as const,
        tabIndex: 0,
        "aria-label": `${word ?? "Step"}: ${label}${counter ?? ""}`,
        "aria-pressed": !!selected,
        onClick: (event: React.MouseEvent) => {
          event.stopPropagation(); // don't trigger the canvas background deselect
          onSelect(id);
        },
        onKeyDown: (event: React.KeyboardEvent) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            onSelect(id);
          }
        },
        onMouseEnter: onHover ? () => onHover(id) : undefined,
        onMouseLeave: onHover ? () => onHover(null) : undefined,
      }
    : {
        onMouseEnter: onHover ? () => onHover(id) : undefined,
        onMouseLeave: onHover ? () => onHover(null) : undefined,
      };

  // Tooltip only when the label is hidden (compact) — otherwise the label
  // span's own title covers truncation (both estimator and CSS ellipsis).
  const containerTitle = compact ? label : undefined;

  // StoryTown (run-map-4): one X-Ray Glow Card for every box (Start/End too — no grey pills): dot + bold title,
  // one quiet fact line, a thin bar at the bottom in the status colour; picked = X-Ray's data-picked glow.
  return (
    <div
      style={style}
      title={containerTitle}
      className={cn(xr.node, "st-card-glow rm-node select-none", compact && "rm-node--compact")}
      data-level={level ?? "DEFAULT"}
      data-picked={selected ? "true" : "false"}
      data-dim={dimmed ? "true" : "false"}
      {...handlers}
    >
      <div className={xr.nodeTop}>
        <i className={xr.dot} />
        {!compact && (
          <div className={cn(xr.nodeName, "rm-node-name min-w-0 truncate")} title={label}>
            {display}
            {counter && <span className="rm-node-count">{counter}</span>}
          </div>
        )}
      </div>
      {!compact && facts?.fact && <div className={cn(xr.nodeWhat, "rm-node-fact")} title={facts.fact}>{facts.fact}</div>}
      <i className="rm-node-bar" aria-hidden="true" />
    </div>
  );
}

export const GraphNode = React.memo(GraphNodeComponent);
