/* ═══════════════════════════════════════════════════════════════
   Assistant Director — write the shot description (owner law 2026-10-30)
   ───────────────────────────────────────────────────────────────
   The LAST step before a Storyboard picture: crop background → write the shot
   description → make the picture. Same action as the card's button
   (lib/shot-description/write.ts). Reads its own result back from the shot.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { storyboardCodeOf } from './ad-plain-names';

const clip = (t: string, n = 160) => (t.length > n ? `${t.slice(0, n)}…` : t);

/**
 * AD-FIX H3 (KR-10, Klotho rerun 4): the AD changing a shot's words / paragraph is a change to EXISTING work → the
 * question (old vs new) under Manual AND Smart (the executor's `destroys` door; Off runs as today). null = nothing
 * there yet to replace (filling an empty one) or the same words.
 */
export function shotWordsQuestion(shotId: string, what: 'words' | 'paragraph', before: string, after: string | null): string | null {
    const b = before.trim();
    if (after !== null && after.trim() === b) return null;
    const p = useProjectStore.getState().project;
    const code = storyboardCodeOf(shotId, p);
    const shot = code ? `shot ${code}` : 'this shot';
    const was = b ? `Now: “${clip(b)}”` : 'Now: nothing written yet.';
    const next = after === null ? 'New: the Prompt Composer writes a fresh one from the shot\'s facts.' : `New: “${clip(after.trim())}”`;
    return `Change ${shot}'s ${what === 'words' ? 'action words' : 'Prompt Composer paragraph'}? ${was} ${next}`;
}

export const writeShotDescription: ADTool = {
    key: 'writeShotDescription',
    area: 'storyboard',
    label: 'Prompt Composer',
    description:
        "The Prompt Composer (what the director calls this step — \"run the Prompt Composer on 1C\" means this tool). The LAST step before a storyboard shot's picture (after makeShotBackgroundCrop, before makeShotPicture — the picture " +
        "refuses without it). Takes the shot's facts — the blocking (who is where, which way they face), the lens, and what the " +
        "SCREENPLAY says each person is doing — and writes them as one natural paragraph, the way a director describes the frame, " +
        "so people are caught mid-action instead of standing on marks. The app checks in code that every fact survived; if one is " +
        "lost twice it stops and says which. Show the director the paragraph it returns before making the picture. " +
        "Rewrite it whenever the blocking or the shot changed (makeShotPicture will say it's out of date).",
    classification: 'reversible',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (from readProject shotIds).' },
        { id: 'text', type: 'string', required: false, description: "Only when the director dictates their own wording: save THEIR words instead of writing new ones (still checked)." },
    ],
    // KR-10: the AD's OWN paragraph always asks (old vs new); a Composer re-write asks when it replaces one.
    destroys: (args) => {
        const id = String(args.shotId ?? '').trim();
        const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === id);
        if (!row) return null; // run() refuses a missing shot loudly
        const own = typeof args.text === 'string' && args.text.trim() ? args.text.trim() : null;
        const before = row.shotDescription?.text ?? '';
        if (own === null && !before.trim()) return null;
        return shotWordsQuestion(id, 'paragraph', before, own);
    },
    run: async (args): Promise<ADToolResult> => {
        const id = String(args.shotId ?? '');
        const w = await import('@/lib/shot-description/write');
        const own = typeof args.text === 'string' && args.text.trim() ? args.text.trim() : '';
        const r = own ? await w.editShotDescription(id, own) : await w.writeShotDescription(id);
        if (!r.ok) return { ok: false, message: r.message, data: { shotId: id, missing: r.missing ?? [], draft: r.text ?? '' } };
        // read back: the saved paragraph IS the one we checked
        const saved = useProjectStore.getState().project?.shotRows.find((s) => s.id === id)?.shotDescription?.text;
        if (saved !== r.text) return { ok: false, message: "The shot description didn't save on the shot — nothing will use it. Try again." };
        return {
            ok: true,
            message: `${r.message} Show the director this paragraph before the picture:\n"${r.text}"`,
            data: { shotId: id, shotDescription: r.text, missing: r.missing ?? [] },
        };
    },
};
