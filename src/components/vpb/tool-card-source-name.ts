import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';

/* TOOLS-B3 — the plain name a tool card's INPUTS row shows for whatever is wired into it
   (owner's mockup: "Shot 4 · Take 2", "Rosie's diner", "Alpha Gen v1"). Pure read of the graph
   + stores; display only — the run path still resolves real media keys by node id. */

type GraphNode = { id: string; type?: string; data?: unknown };

function str(v: unknown): string | undefined {
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

export function toolSourceName(sourceId: string, nodes: ReadonlyArray<GraphNode>): string {
    const n = nodes.find(x => x.id === sourceId);
    if (!n) return 'missing card';
    const d = (n.data ?? {}) as Record<string, unknown>;

    if (n.type === 'segmentNode') {
        // Shot number = its place in time on its own timeline (the order the shot card counts in).
        const segmentId = sourceId.replace(/^segment-/, '');
        const segs = useSegments.getState().segments;
        const seg = segs.find(s => s.id === segmentId);
        if (!seg) return 'Shot';
        const sameLine = segs.filter(s => s.timelineId === seg.timelineId).sort((a, b) => a.start - b.start);
        return `Shot ${sameLine.findIndex(s => s.id === seg.id) + 1}`;
    }
    if (n.type === 'cardNode') {
        const rowId = str(d.shotRowId);
        const rows = useProjectStore.getState().project?.shotRows ?? [];
        const i = rowId ? rows.findIndex(r => r.id === rowId) : -1;
        return i >= 0 ? `Shot ${i + 1}` : 'Storyboard card';
    }
    if (n.type === 'matteNode') {
        const versions = Array.isArray(d.versions) ? d.versions.length : 0;
        return versions > 0 ? `Alpha Gen v${versions}` : 'Alpha Gen';
    }
    if (n.type === 'mergeNode') return 'Merge';
    return str(d.label) ?? str(d.name) ?? str(d.title) ?? str(d.fileName) ?? 'Card';
}
