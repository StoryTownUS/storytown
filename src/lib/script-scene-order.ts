/* ═══════════════════════════════════════════════════════════════
   Script Scene Order — single source of truth for "what order are
   the scenes in, and what number is each one" across the Shot List
   and the Storyboard (VisualPromptBuilder).

   Walks the SCRIPT's scene headings in order (segmentIntoScenes on
   the screenplay record's lines) and matches each heading to the
   first UNUSED project Scene with the same heading (trim + uppercase).
   Matched scenes are numbered 1..n in script order. Any project Scene
   never matched (leftover from an older draft, heading no longer in
   the script) is returned separately as an orphan, in project order.

   This is intentionally pure — no store reads, no React — so both
   ShotListPanel.tsx and VisualPromptBuilder.tsx can call it and never
   disagree about scene numbers/order again.
   ═══════════════════════════════════════════════════════════════ */

import type { Scene } from './schema';
import { foldNameChars } from './entity-name-key';
import type { ScreenplayLine } from './screenplay-model';

export interface ScriptSceneOrderResult {
    /** Project scenes matched to a script heading, in script order, numbered 1..n. */
    ordered: Array<{ scene: Scene; number: number }>;
    /** Project scenes with no matching heading in the current script (project order, unnumbered). */
    orphans: Scene[];
}

/** THE heading match key (STEP 1b): trim, uppercase, one space, every dash the same ("–", "—" → "-"), every
 *  apostrophe/quote the same (’ → ' — the ONE NAME RULE's `foldNameChars`, owner 2026-11-16).
 *  The Shot List, the Storyboard, Coverage and the shot pipeline all match headings with this — a re-read script
 *  with a different dash or spacing is the SAME scene, never a new copy that strands its shots. */
export function headingKey(heading: string): string {
    return foldNameChars(heading ?? '').toUpperCase().replace(/\s*-\s*/g, ' - ');
}

function normalizeHeading(heading: string): string {
    return headingKey(heading);
}

/**
 * Walk the script's scene headings (in script order) and match each one to the
 * first unused project scene with the same heading. Project scenes that never
 * match any script heading are "orphans" — leftovers from an earlier draft.
 */
export function scriptSceneOrder(
    scenes: Scene[],
    lines: ScreenplayLine[],
): ScriptSceneOrderResult {
    // EVERY heading the writer typed is a scene — including ones without INT./EXT.
    // ("WITHIN THE BILLBOARD PORTAL", "MONTAGE - …"). segmentIntoScenes() folds those into the
    // next INT./EXT. scene (made for shot derivation), which silently dropped them from both
    // the shot list and the storyboard (Axon v1.17).
    const scriptScenes = lines.filter((l) => l.type === 'scene-heading' && (l.text ?? '').trim()).map((l) => ({ heading: l.text }));
    const usedSceneIds = new Set<string>();
    const ordered: Array<{ scene: Scene; number: number }> = [];

    for (const scriptScene of scriptScenes) {
        const targetHeading = normalizeHeading(scriptScene.heading);
        const match = scenes.find(
            (s) => !s.loose && !usedSceneIds.has(s.id) && normalizeHeading(s.heading) === targetHeading,
        );
        if (match) {
            usedSceneIds.add(match.id);
            ordered.push({ scene: match, number: ordered.length + 1 });
        }
    }

    // Storyboard-only scenes (a quick piece the AD laid out with no screenplay) never had a
    // script heading — they're real scenes, not leftovers. They follow the script's scenes.
    for (const s of scenes) {
        if (s.storyboardOnly && !s.loose && !usedSceneIds.has(s.id)) {
            usedSceneIds.add(s.id);
            ordered.push({ scene: s, number: ordered.length + 1 });
        }
    }

    // Job 3: a LOOSE scene (Muybridge canvas, not in the script) is hidden — neither numbered nor an orphan.
    const orphans = scenes.filter((s) => !usedSceneIds.has(s.id) && !s.loose);

    return { ordered, orphans };
}
