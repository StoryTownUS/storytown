/* ═══════════════════════════════════════════════════════════════
   isRealProject — does this project have anything in it worth keeping?
   ───────────────────────────────────────────────────────────────
   The ONE definition (free plan limits, 2026-10-15). Used by:
     • project-store: a brand-new project is only SAVED once it is real,
       so opening the app never leaves a blank "Untitled" behind;
     • the project count on the free plan (3 projects) — empty ones never count.

   Real = the director put something in it:
     a screenplay / story text, a Bible card, a scene, a shot,
     a picture or clip in the Bin, a logline.
   A NAME alone is not work: opening a project from the menu first makes a
   blank project carrying that project's name (resetAllProjectScoped), and that
   copy used to be saved — the duplicate "Sunset Lemonade" rows in the list.
   The app's own defaults (sliders, platform…) are not work either.
   ═══════════════════════════════════════════════════════════════ */

import type { Project } from '@/lib/schema';

/** A blank "UNTITLED SCENE" placeholder card/scene the app adds on its own. */
const isPlaceholderTitle = (s: string | undefined | null) => /^untitled( scene)?$/i.test((s ?? '').trim());

function conceptHasWork(c: Record<string, unknown>): boolean {
    const text = (k: string) => typeof c[k] === 'string' && (c[k] as string).trim().length > 0;
    if (text('screenplay') || text('visualScript') || text('script') || text('storySummary') || text('treatment')) return true;
    const doc = (c.screenplayDoc ?? c.visualScriptDoc) as { lines?: Array<{ text?: string }> } | undefined;
    if (doc?.lines?.some((l) => (l.text ?? '').trim().length > 0)) return true;
    return Array.isArray(c.shots) && c.shots.length > 0;
}

export function isRealProject(p: Project | null | undefined): boolean {
    if (!p) return false;
    if ((p.storyVision ?? '').trim() || (p.logline ?? '').trim()) return true;
    if ((p.shotRows?.length ?? 0) > 0) return true;
    if ((p.binAssets?.length ?? 0) > 0 || (p.transitionClips?.length ?? 0) > 0) return true;
    // MUYB-CLOUD: a project worked ONLY in Muybridge (never touched elsewhere) is still real —
    // `markProjectHasWork` (project-store.ts) keeps this in step with the LTX cut's clip count.
    if ((p.muybridge?.clipCount ?? 0) > 0 || (p.muybridge?.shotCount ?? 0) > 0) return true;
    if ((p.bibleEntities ?? []).some((e) => !isPlaceholderTitle(e.name) || !!e.imageUrl || !!e.media?.imageRef)) return true;
    if ((p.scenes ?? []).some((s) => !isPlaceholderTitle(s.heading))) return true;
    if ((p.concepts ?? []).some((c) => conceptHasWork(c as unknown as Record<string, unknown>))) return true;
    return false;
}
