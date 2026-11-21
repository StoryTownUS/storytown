/* ═══════════════════════════════════════════════════════════════
   ensureStoryConcept — the ONE place that makes sure a project has a
   story ("concept") to hang its work on.
   ───────────────────────────────────────────────────────────────
   The Story Bible, the screenplay record and other pages open on the
   project's selected concept. A project made another way — e.g. the AD's
   quick piece (idea → Bible → storyboard, no screenplay) — has Bible
   cards and shots but no concept, so the Bible page said "Create your
   story first" while the characters were really there (bug, 2026-10-15).

   Rules (unchanged from the screenplay store's old private copy):
   • a selected concept → use it
   • exactly one concept → select it
   • several and none selected → do NOT guess; return null (caller says so)
   • none → create a blank one titled after the project and select it
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { GeneratedConcept } from '@/lib/types';

function selected(): GeneratedConcept | null {
    const p = useProjectStore.getState().project;
    if (!p?.concepts?.length || p.selectedConceptId == null) return null;
    return p.concepts.find((c) => c.id === p.selectedConceptId) ?? null;
}

export function ensureStoryConcept(): GeneratedConcept | null {
    const ps = useProjectStore.getState();
    if (!ps.project) return null;
    const existing = selected();
    if (existing) return existing;
    const count = ps.project.concepts?.length ?? 0;
    if (count === 1) {
        ps.setSelectedConceptId(ps.project.concepts[0].id);
        return selected();
    }
    if (count > 1) return null;
    const id = Date.now();
    ps.addConcept({
        id,
        title: ps.project.name || 'Untitled',
        structureUsed: '',
        script: '',
        shots: [],
        captions: '',
        cta: '',
        disclaimer: '',
        scenes: [],
    } as GeneratedConcept);
    ps.setSelectedConceptId(id);
    return selected();
}

/** Drop the blank "Untitled Scene" Bible card a new project starts with, once real
 *  cards exist — but only if nothing points at it (identity by id). */
export function dropBlankBibleCard(isStoryCard: (e: import('@/lib/schema').BibleEntity) => boolean): void {
    const ps = useProjectStore.getState();
    const p = ps.project;
    if (!p) return;
    const ents = p.bibleEntities ?? [];
    if (!ents.some(isStoryCard)) return;
    const used = new Set<string>();
    for (const r of p.shotRows ?? []) {
        const row = r as unknown as { characterIds?: string[]; objectIds?: string[]; locationId?: string };
        for (const id of [...(row.characterIds ?? []), ...(row.objectIds ?? []), row.locationId]) if (id) used.add(id);
    }
    for (const e of ents) if (e.type !== 'lora' && !isStoryCard(e) && /^untitled( scene)?$/i.test(e.name.trim()) && !used.has(e.id)) ps.deleteBibleEntity(e.id);
}

/** True when the project holds real work (Bible cards or storyboard shots) but no story to open it on. */
export function hasWorkWithoutStory(): boolean {
    const p = useProjectStore.getState().project;
    if (!p || (p.concepts?.length ?? 0) > 0) return false;
    return (p.bibleEntities ?? []).some((e) => e.type !== 'lora') || (p.shotRows?.length ?? 0) > 0;
}

/** One Story Bible (step 5): the Story Bible page ALWAYS opens — a script-first project with no story concept gets
 *  a stand-in named after the project (only its title + scenes are read). Nothing is saved: viewing never adds a concept. */
export function storyBibleConcept(active: GeneratedConcept | null | undefined, projectName: string | undefined): GeneratedConcept {
    return active ?? ({ id: 0, title: projectName?.trim() || 'Untitled', structureUsed: '', script: '', shots: [], captions: '', cta: '', disclaimer: '', scenes: [] } as unknown as GeneratedConcept);
}
