/* ═══════════════════════════════════════════════════════════════
   bin-undo — ONE Ctrl+Z takes back a Bin item rename made BY HAND (context menu "Rename",
   double-click the card name) — owner law: "Ctrl+Z always needs to work".
   A rename that runs INSIDE an open AD step records NOTHING here: ad-step-undo already keeps the
   whole AD move (binAssets is project data), and recording both = two Ctrl+Z's for one rename.
   Restore is TARGETED by asset id: only that item's label goes back. If the label was changed again
   since (by anyone), the undo is REFUSED loudly — never silently wipe a newer edit.
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';
import { markUndoable, unmarkUndoable, newestAmong, isTypingTarget, reportUndo, ALL_UNDO_SYSTEMS } from './undo-order';
import { isADStepOpen } from './ad-step-undo';

interface BinRenameStep { projectId: string; assetId: string; before: string | undefined; after: string }
const MAX = 30;
const steps: BinRenameStep[] = [];

/** Call AFTER a rename was written. No-op inside an AD step (ad-step-undo owns that one). */
export function recordBinRename(assetId: string, before: string | undefined, after: string): void {
    if (isADStepOpen()) return;
    const p = useProjectStore.getState().project;
    if (!p) return;
    steps.push({ projectId: p.id, assetId, before, after });
    if (steps.length > MAX) steps.shift();
    markUndoable('bin');
}

export type BinUndoResult = { ok: boolean; message: string };

/** Put the newest hand rename back (same asset id, old label). */
export function undoLastBinRename(): BinUndoResult {
    const s = steps.pop();
    if (!s) return { ok: false, message: 'Nothing in the Bin to undo.' };
    unmarkUndoable('bin');
    const st = useProjectStore.getState();
    const p = st.project;
    if (!p || p.id !== s.projectId) return { ok: false, message: `Can't undo the rename to "${s.after}" — a different project is open.` };
    const asset = p.binAssets?.find((a) => a.id === s.assetId);
    if (!asset) return { ok: false, message: `Can't undo the rename to "${s.after}" — that item is no longer in the Bin.` };
    if ((asset.label ?? '') !== s.after) {
        return { ok: false, message: `Didn't undo the rename to "${s.after}" — the item was renamed again since (now "${asset.label ?? ''}").` };
    }
    st.updateBinAsset(s.assetId, { label: s.before });
    const back = useProjectStore.getState().project?.binAssets?.find((a) => a.id === s.assetId)?.label;
    if (back !== s.before) return { ok: false, message: `Tried to undo the rename to "${s.after}" but the name did not change back.` };
    return { ok: true, message: `Renamed "${s.after}" back to "${s.before ?? '(no name)'}".` };
}

export function hasBinStep(): boolean { return steps.length > 0; }

/** The Bin's Ctrl+Z door: capture phase, takes the key only when a Bin rename is the newest step in the app. */
export function handleBinUndoKey(e: KeyboardEvent, notify: (r: BinUndoResult) => void): boolean {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return false;
    if (isTypingTarget(e.target)) return false;
    if (newestAmong(ALL_UNDO_SYSTEMS) !== 'bin' || !hasBinStep()) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    const r = undoLastBinRename();
    reportUndo({ system: 'bin', kind: 'undo', ok: r.ok, message: r.message });
    notify(r);
    return true;
}

export function __resetBinUndo(): void { steps.length = 0; }
