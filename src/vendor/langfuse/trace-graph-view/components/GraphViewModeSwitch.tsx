/* Copied from Langfuse — https://github.com/langfuse/langfuse/blob/9f1f9a69c57f1c31c6ddf651fead3441d77db20c/web/src/features/trace-graph-view/components/GraphViewModeSwitch.tsx
   Copyright (c) 2023-2026 ClickHouse, Inc. — MIT (outside ee/; full text: src/vendor/langfuse/LICENSE).
   Copied verbatim; every change (imports, data input, our look) is marked "StoryTown:". */
import React from "react";
// StoryTown: our icons (lucide) and our Tabs (src/components/ui/tabs).
import { Combine, Route, type LucideIcon as IconComponent } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type GraphViewMode } from "../types";

/**
 * Segmented mode switch overlaid on the graph canvas.
 */
const MODES: {
  mode: GraphViewMode;
  icon: IconComponent;
  label: string;
  title: string;
}[] = [
  {
    mode: "aggregated",
    icon: Combine,
    label: "Grouped",
    title: "Repeated steps grouped into one box — loops show as arrows back",
  },
  {
    mode: "expanded",
    icon: Route,
    label: "As it ran",
    title: "Every step as its own box, in the order it ran",
  },
];

export function GraphViewModeSwitch({
  value,
  onChange,
}: {
  value: GraphViewMode;
  onChange: (mode: GraphViewMode) => void;
}) {
  return (
    <div className="bg-background/80 rounded-md backdrop-blur">
      <Tabs
        value={value}
        onValueChange={(mode) => onChange(mode as GraphViewMode)}
      >
        <TabsList aria-label="Map mode" className="h-auto p-0.5">
          {MODES.map(({ mode, icon: Icon, label, title }) => (
            <TabsTrigger key={mode} value={mode} title={title} className="gap-1 px-2 py-0.5 text-xs">
              <Icon aria-hidden="true" size={14} />
              {/* Icons only on narrow canvases so the switch never collides
                  with the zoom stack. */}
              <span className="@max-[340px]/graphcanvas:sr-only">{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}
