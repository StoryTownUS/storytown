/* ═══════════════════════════════════════════════════════════════
   Shot ↔ Script link store (v1.9)

   One shared answer to "which script words is each shot?", computed from
   the screenplay record + the shot list, read by BOTH views:
     · the script editor (hover a shot → light up its words),
     · the shot list (select words → light up their shots).
   Plus what is hovered / selected right now.

   Recomputed whenever the screenplay lines or the shots change. Shots whose
   words can't be found are reported in the bell ONCE (never silently
   pointed at the scene heading).
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import {
    linkShotList,
    type ResolvedSpan,
    type SelectionRange,
} from '@/lib/shot-script-link';

interface ShotLinkState {
    /** shotId → its words in the script now (null = out of step). */
    spans: Map<string, ResolvedSpan[] | null>;
    unlinked: Set<string>;
    /** When `unlinked` was last worked out (0 = never this session) — bell-recheck only trusts a count newer than its line. */
    linkedAt: number;
    /** Shot under the mouse in the shot list (after the 0.4s settle). */
    hoveredShotId: string | null;
    /** Words selected in the script editor. */
    selection: SelectionRange | null;

    recompute: (
        scenes: { id: string; heading: string }[],
        shots: { id: string; sceneId: string; order: number; action: string; scriptSpans?: import('@/lib/shot-script-link').ScriptSpan[] }[],
        lines: ScreenplayLine[],
    ) => void;
    setHovered: (id: string | null) => void;
    setSelection: (sel: SelectionRange | null) => void;
}

let _lastKey = '';
const _reported = new Set<string>();
let _reportTimer: ReturnType<typeof setTimeout> | null = null;
let _lastArgs: { scenes: { id: string; heading: string }[]; shots: { id: string; sceneId: string; order: number; action: string }[]; lines: ScreenplayLine[] } | null = null;

export const useShotLinkStore = create<ShotLinkState>((set) => ({
    spans: new Map(),
    unlinked: new Set(),
    linkedAt: 0,
    hoveredShotId: null,
    selection: null,

    recompute: (scenes, shots, lines) => {
        const key = JSON.stringify([
            lines.map((l) => [l.id, l.type, l.text]),
            shots.map((s) => [s.id, s.sceneId, s.order, s.action, s.scriptSpans ?? null]),
            scenes.map((s) => [s.id, s.heading]),
        ]);
        if (key === _lastKey) return;
        _lastKey = key;
        const { spans, unlinked } = linkShotList(scenes, shots, lines);
        set({ spans, unlinked, linkedAt: Date.now() });

        // Loud, once per shot — but only for REAL shots: ones in a scene that is in the script, after
        // the writer pauses (the shot list re-plans 0.8s after typing; reporting mid-typing was noise).
        // v1.19.6: shots in scenes no longer in the script are not reported here — those scenes are
        // either cleaned up automatically or shown on the storyboard as "Not in the script anymore".
        _lastArgs = { scenes, shots, lines };
        if (_reportTimer) clearTimeout(_reportTimer);
        _reportTimer = setTimeout(() => {
            _reportTimer = null;
            const a = _lastArgs; if (!a) return;
            const { unlinked: now } = useShotLinkStore.getState();
            const headings = a.lines.filter((l) => l.type === 'scene-heading' && (l.text ?? '').trim()).map((l) => l.text.trim().toUpperCase());
            const fresh = [...now].filter((id) => !_reported.has(id)).filter((id) => {
                const sh = a.shots.find((s) => s.id === id);
                const sc = sh && a.scenes.find((x) => x.id === sh.sceneId);
                return !!sc && headings.includes(sc.heading.trim().toUpperCase());
            });
            if (fresh.length === 0) return;
            fresh.forEach((id) => _reported.add(id));
            // name them the way the shot list does: scene number in script order + letter by order
            const label = (id: string) => {
                const sh = a.shots.find((s) => s.id === id)!;
                const sc = a.scenes.find((x) => x.id === sh.sceneId)!;
                const n = headings.indexOf(sc.heading.trim().toUpperCase()) + 1;
                const rank = a.shots.filter((s) => s.sceneId === sh.sceneId).sort((x, y) => x.order - y.order).findIndex((s) => s.id === id);
                return `${n}${String.fromCharCode(65 + Math.max(0, rank))}`;
            };
            const names = fresh.map(label).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
            void import('@/stores/error-log-store').then(({ useErrorLogStore }) => {
                useErrorLogStore.getState().log(
                    `Shot${names.length === 1 ? '' : 's'} ${names.join(', ')} can't find ${names.length === 1 ? 'its' : 'their'} words in the script.`,
                    `The sentence${names.length === 1 ? '' : 's'} ${names.length === 1 ? 'it was' : 'they were'} made from changed in the screenplay. The shots are kept as they are. To line them up again, use "Re-sync from screenplay" on the scene in the shot list.`,
                    'Shot list',
                );
            });
        }, 2500);
    },

    setHovered: (id) => set({ hoveredShotId: id }),
    setSelection: (sel) => set({ selection: sel }),
}));
