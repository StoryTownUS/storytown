/**
 * TARGET CHECK (owner's honesty list #9), in CODE: before a tool runs — and before any ask card
 * is shown — every storyboard shot / Bible card it names must exist in the OPEN project. A wrong
 * or stale id stops here with a 'wrong-target' failure (the AD then re-reads and, if unsure, asks),
 * instead of the tool acting on the wrong thing or the director approving a delete of nothing.
 * Per tool and per param on purpose: a `shotId` on a TIMELINE tool is a segment id, not a
 * storyboard row — so names alone are not trusted. Ambiguity ("which shot did he mean?") is still
 * the AD's to ask; this check makes sure the thing it settled on is real.
 */
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';

type Kind = 'storyboard-shot' | 'bible-card' | 'bin-item';
export const TARGET_PARAMS: Readonly<Record<string, Readonly<Record<string, Kind>>>> = {
    updateShotAction: { shotId: 'storyboard-shot' },
    deleteStoryboardShot: { shotId: 'storyboard-shot' },
    makeShotPicture: { shotId: 'storyboard-shot' },
    editShotPictureArea: { shotId: 'storyboard-shot' },
    composeShotPicture: { shotId: 'storyboard-shot' },
    setShotIngredient: { shotId: 'storyboard-shot' },
    setSegmentPicture: { shotId: 'storyboard-shot' },
    makeSegment: { pictureShotId: 'storyboard-shot' },
    addShot: { pictureShotId: 'storyboard-shot' },
    makeBiblePicture: { cardId: 'bible-card' },
    deleteBibleCard: { cardId: 'bible-card' },
    showBinItem: { id: 'bin-item' },
    renameBinItem: { id: 'bin-item' },
    deleteBinItem: { id: 'bin-item' },
    showTakesDrawer: { id: 'bin-item' },
};

const NAME: Record<Kind, string> = { 'storyboard-shot': 'storyboard shot', 'bible-card': 'Bible card', 'bin-item': 'Bin item' };
const HOW: Record<Kind, string> = { 'storyboard-shot': 'readProject (its storyboard shots)', 'bible-card': 'readProject (Bible entries)', 'bin-item': 'listBin (the [id …] on each row)' };

/** AD-FIX L1 (KC7-4, Klotho check 7): "make shot 1C's storyboard picture" sent with the Muybridge TIMELINE shot's id →
 *  the Storyboard shot that timeline shot is LINKED to (its shotRowId — the G2/K1 link). Only picture tools that make
 *  ON a storyboard shot; a delete never follows a link. Returns new args (or the same object when nothing to swap). */
const FOLLOWS_LINK: ReadonlySet<string> = new Set(['makeShotPicture']);
export function linkTimelineShot(toolKey: string, args: Record<string, unknown>): Record<string, unknown> {
    const id = typeof args.shotId === 'string' ? args.shotId.trim() : '';
    const rows = useProjectStore.getState().project?.shotRows ?? [];
    if (!FOLLOWS_LINK.has(toolKey) || !id || rows.some((r) => r.id === id)) return args;
    const row = useSegments.getState().segments.find((x) => x.id === id)?.shotRowId;
    return row && rows.some((r) => r.id === row) ? { ...args, shotId: row } : args;
}

/** null = every named target exists; otherwise the loud reason. */
export function checkTargets(toolKey: string, args: Record<string, unknown>): string | null {
    const spec = TARGET_PARAMS[toolKey];
    if (!spec) return null;
    const project = useProjectStore.getState().project;
    for (const [param, kind] of Object.entries(spec)) {
        const v = args[param];
        if (v == null || v === '') continue; // optional and absent — the param check owns "required"
        if (!project) return `No project is open, so there is no ${NAME[kind]} "${String(v)}".`;
        const id = String(v).trim();
        const found = kind === 'storyboard-shot'
            ? project.shotRows.some((r) => r.id === id)
            : kind === 'bible-card'
                ? project.bibleEntities.some((e) => e.id === id)
                : (project.binAssets ?? []).some((a) => a.id === id);
        if (!found) return `There is no ${NAME[kind]} with id "${id}" in this project right now (it may have been deleted or undone). Re-read with ${HOW[kind]} to find the right one.`;
    }
    return null;
}
