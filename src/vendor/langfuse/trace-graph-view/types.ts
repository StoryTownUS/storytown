/* Copied from Langfuse — https://github.com/langfuse/langfuse/blob/9f1f9a69c57f1c31c6ddf651fead3441d77db20c/web/src/features/trace-graph-view/types.ts
   Copyright (c) 2023-2026 ClickHouse, Inc. — MIT (outside ee/; full text: src/vendor/langfuse/LICENSE).
   Copied verbatim; every change (imports, data input, our look) is marked "StoryTown:". */
import { z } from "zod";

/** StoryTown: the worst level wins when several steps share one box (grouped view). */
const LEVEL_RANK: Record<string, number> = { ERROR: 2, WARNING: 1 };
export const worstLevel = (levels: (string | undefined)[]): string =>
  levels.reduce<string>((w, l) => ((LEVEL_RANK[l ?? ""] ?? 0) > (LEVEL_RANK[w] ?? 0) ? (l as string) : w), "DEFAULT");

export type GraphNodeData = {
  id: string;
  label: string;
  type: string;
  /** StoryTown: the step's level (DEFAULT / WARNING / ERROR) — the box's border colour. */
  level?: string;
};

/**
 * How the graph is built from the trace's observations:
 * - "aggregated": repeated step names collapse into one node (loops render as
 *   cycles) — the original view, good for overall shape.
 * - "expanded": one node per observation — the run "as it ran". Edges come
 *   from the instrumented hierarchy (parent → first child) plus
 *   happened-before ordering between siblings (fork/join from actual
 *   timing), so loops unroll into an acyclic DAG.
 */
export const GRAPH_VIEW_MODES = ["aggregated", "expanded"] as const;
export type GraphViewMode = (typeof GRAPH_VIEW_MODES)[number];

export type GraphCanvasData = {
  nodes: GraphNodeData[];
  edges: { from: string; to: string }[];
};

export const LANGGRAPH_START_NODE_NAME = "__start__";
export const LANGGRAPH_END_NODE_NAME = "__end__";
export const LANGFUSE_START_NODE_NAME = "__start__";
export const LANGFUSE_END_NODE_NAME = "__end__";

export const AgentGraphDataSchema = z.object({
  id: z.string(),
  trace_id: z.string().optional(),
  parent_observation_id: z.string().nullish(),
  type: z.string(),
  name: z.string(),
  start_time: z.string(),
  end_time: z.string().nullish(),
  node: z.string().nullish(),
  step: z.coerce.number().nullish(),
});

export type AgentGraphDataResponse = {
  id: string;
  node: string | null; // langgraph_node
  step: number | null;
  parentObservationId: string | null;
  name: string; // span name
  startTime: string;
  endTime?: string;
  observationType: string;
  /** StoryTown: Langfuse's observation level (DEFAULT / WARNING / ERROR). */
  level?: string;
};
