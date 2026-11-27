'use client';
/* ═══════════════════════════════════════════════════════════════
   Live TAKES for a shot card (Card P, 2026-10-22).

   The shot card shows ONE button in its header — `Take 2 ▾` (the take in use) — and clicking it
   opens the list of every take; picking one switches the shot. The take data lives in the EDITOR,
   not in the segment, so the vendor coupling stays here in the bridge (the canvas card just calls
   this hook, the same way the timeline does). Never import `@ltx-editor/...` from a card.

   Clicking a row calls `actions.setClipTakeIndex(clipId, N)`. That is EXACTLY the reducer the
   timeline's ‹ › arrows drive: `stepClipTake(clipId, 'prev'|'next')` computes the neighbour and
   returns `setClipTakeIndex(state, clipId, nextTakeIndex)`. No copy, no second door.

   The clip's `takeIndex` is the ONE thing that has to move: the timeline draws `takes[takeIndex]`,
   the linked sound follows via `takeIndex` (Card M), and the card's picture is re-read from the
   saved cut (`savedClipMedia`) which keys on `clip.takeIndex ?? asset.activeTakeIndex`.

   Owner's final design (2026-10-22): the button shows on EVERY made shot — a one-take shot reads
   "Take 1" and its list has one row. `null` therefore means only "this shot has no clip / no takes
   at all yet", i.e. draw no button.
   ═══════════════════════════════════════════════════════════════ */

import { useMemo } from 'react';
import { useEditorActions, useEditorStore } from '@ltx-editor/views/editor/editor-store';
import type { EditorState } from '@ltx-editor/views/editor/editor-state';
import { selectClipById, selectLiveAssetForClip } from '@ltx-editor/views/editor/editor-selectors';

export interface ShotTakes {
    /** how many takes the clip's asset has (>= 1 when this is non-null) */
    count: number;
    /** the take the shot is ON now (0-based) */
    active: number;
    /** what made the take in use, in plain words (Card R2) — `undefined` for a take made before
     *  settings were recorded (before 22 Oct). Never invented: whatever the take carries. */
    settings?: Record<string, string>;
    /** switch the shot to take `index` — the timeline arrows' own action */
    setActive: (index: number) => void;
}

/** Read "assetId|count|active|settings" from the editor as ONE primitive, so the subscription is
 *  stable (an object selector would need a custom equality fn to avoid a re-render loop; the
 *  settings JSON is appended last so a take switch or a re-record re-subscribes). Empty string
 *  means "no take button": no clip on the open timeline, or the asset has no takes yet. */
function takeKey(state: EditorState, clipId?: string): string {
    if (!clipId) return '';
    const clip = selectClipById(state, clipId);
    if (!clip) return '';
    const asset = selectLiveAssetForClip(state, clip);
    const takes = asset?.takes ?? [];
    if (!asset || takes.length < 1) return '';
    const active = clip.takeIndex ?? asset.activeTakeIndex ?? 0;
    // Old takes carry no `settings` at all — JSON.stringify drops an undefined value, so `tail`
    // is '' and the key stays exactly as short as it was before this card.
    const tail = JSON.stringify(takes[active]?.settings) ?? '';
    return `${asset.id}|${takes.length}|${active}|${tail}`;
}

/**
 * The shot's takes, live from the editor — or `null` when the shot's clip is not on the open
 * timeline yet / the asset has no takes (nothing to show).
 *
 * `null` is the card's "draw no take button" signal, not an error: a shot that was never made has
 * no takes to switch between.
 */
export function useShotTakes(clipId?: string): ShotTakes | null {
    const key = useEditorStore((state) => takeKey(state, clipId));
    const actions = useEditorActions();

    return useMemo(() => {
        if (!key) return null;
        // Split with a LIMIT so the trailing settings JSON (which contains no '|' — it is JSON, not
        // a joined record) stays in one piece. The JSON is written last, so this is only '' or JSON.
        const [assetId, countStr, activeStr, settingsJson] = key.split('|', 4);
        const count = Number(countStr);
        const active = Number(activeStr);
        if (!assetId || !Number.isFinite(count) || count < 1) return null;
        let settings: Record<string, string> | undefined;
        if (settingsJson) { try { settings = JSON.parse(settingsJson) as Record<string, string>; } catch { settings = undefined; } }
        return {
            count,
            active: Number.isFinite(active) ? active : 0,
            settings,
            setActive: (index: number) => {
                if (!clipId || !Number.isFinite(index)) return;
                if (index < 0 || index >= count) return;
                actions.setClipTakeIndex(clipId, index);
            },
        };
    }, [key, clipId, actions]);
}
