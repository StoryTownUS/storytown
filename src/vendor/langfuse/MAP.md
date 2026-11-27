# src/vendor/langfuse — Langfuse's open code, copied (run-map-2)

Source: https://github.com/langfuse/langfuse @ 9f1f9a69c57f1c31c6ddf651fead3441d77db20c. MIT for everything outside
`ee/` (full text: `LICENSE`, copied). NOTHING here comes from an `ee/` path. Each file's header = its source path +
commit + "Copyright (c) 2023-2026 ClickHouse, Inc. — MIT"; every change is marked `StoryTown:`.
Used by the owner's Run map (`src/app/observability/RunMapView.tsx`); data in via `src/lib/observability/run-map-graph.ts`.

- `trace-graph-view/` ← `web/src/features/trace-graph-view/` (their README.md copied too):
  `types.ts` (+ StoryTown `level` on nodes, `worstLevel`), `buildStepData.ts` (timing → steps), `buildGraphCanvasData.ts`
  (Grouped view: repeats fold into one box, worst level wins), `buildExpandedGraph.ts` (As it ran: one box per step),
  `graphNodeMatching.ts`, `layout/elkLayout.ts` · `measureNode.ts` · `graphLayoutWorkerClient.ts` (ELK in a worker),
  `components/TraceGraphView.tsx` · `ElkGraphRenderer.tsx` (d3-zoom pan/zoom) · `GraphNode.tsx` · `GraphViewModeSwitch.tsx`.
- `timeline/` ← `web/src/features/traces/fns/timeline/`: `layout.ts` (every bar/label/tick), `timeCompression.ts` (idle
  gaps squeezed), `viewport.ts`, `viewTransform.ts`, `textMeasurer.ts`, `density.ts`, `barContrast.ts`, `focusLens.ts`,
  `searchMatches.ts`, `tooltipPlacement.ts`.
- Their tests: `src/__tests__/langfuse/*.test.ts` (from `*.clienttest.ts`, jsdom header added).

## What changed (StoryTown:)
- Their ui → ours: lucide icons, `@/components/ui/button` + `tabs`, `@/lib/utils` cn. No Sentry: `reportError` =
  console.error. `@langfuse/shared` ObservationType → a local `{ EVENT }` constant.
- GraphNode (run-map-4): an X-Ray Glow Card — X-Ray's module classes (`xray.module.css` node/dot/nodeName/nodeWhat) +
  `st-card-glow`; `--glow` = `glowFor(id, type, level)` from X-Ray's `STATUS_COLORS` (`components/xray/xray-colors.ts`;
  failure = `--st-err`, Start/End gray, You/Reply blue); title + one fact line (`facts` prop ← TraceGraphView
  `nodeFacts` ← RunMapView `boxFacts`); picked = X-Ray's `data-picked` glow. "__start__"/"__end__" read "Start"/"End".
  `layout/measureNode.ts` NODE_HEIGHT 34 → 52 (title + fact line + bar).
- Worker: Langfuse serves elkjs's worker from an API route; here `createElkWorker()` = `new Worker(new URL(
  "../../../../workers/elk-layout.worker.ts", import.meta.url))` (`src/workers/elk-layout.worker.ts` just imports
  `elkjs/lib/elk-worker.min.js`). A worker that won't load → their fallback lays out on the main thread.
- ElkGraphRenderer (run-map-3): `fitTransform` never fits below `READABLE_SCALE` (1 = 12 px labels); too big → the
  readable scale framed on the start box + "Drag or scroll to see more" hint; the toolbar fit = "Fit all".
  A step picked off the map (timeline) scrolls into view at the readable scale.
  run-map-4: wheel ZOOMS again (Langfuse's default; drag pans); hint "Drag to move · wheel zooms · ⤢ fit all" = a slim bar ABOVE the canvas (storyboard-doors-2: top-right it covered boxes);
  every map is `MAP_DIRECTION` (run-map-5: RIGHT, left→right, ONE row — elkLayout `WRAP_RIGHT_CHAINS` = false; their
  `layoutDirection` prop is ignored); edges = X-Ray's `getBezierPath` (@xyflow/react, sides follow MAP_DIRECTION) from ELK's first to last point, classes `rm-edge`/`rm-arrow`; controls bottom-left (`rm-controls`);
  the container `rm-canvas` carries X-Ray's dot grid, moved/scaled with the view in the zoom handler.
- NOT copied: TimelineDense.tsx (2k lines; RunMapView copies its row/bar JSX), PrettyJsonView / CodeJsonViewer
  (need react18-json-view + their media/markdown stack — "Show details" is plain pretty JSON for now).

## Traps
- Never copy from any `ee/` folder (their licence differs). Keep the header; the lock `run-map-view-lock.test.ts` checks.
- Their colour classes (`bg-background`, `stroke-primary`…) make no CSS in this app — style them in observability.css.
- No layout runs until the pane is measured (width 0 → no direction).
- Never turn Langfuse's RIGHT wrapping back on (`WRAP_RIGHT_CHAINS`): MULTI_EDGE folds the chain into rows and Start's wire
  loops back across the map (owner screenshot 2026-11-25). Left→right = one row, drag/zoom reach the rest.
- Never filter the wheel out of d3-zoom: the owner wants wheel = zoom (run-map-4 reversed run-map-3).
- `tsconfig` excludes `src/vendor` as a root: these files are type-checked only through what imports them.
