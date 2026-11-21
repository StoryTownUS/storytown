/* ═══════════════════════════════════════════════════════════════
   One Story Bible — the once-per-project move of old words (owner plan 2026-11-10, step 3).
   ───────────────────────────────────────────────────────────────
   Before: the Writer's Room tab saved its "Physical" box into a character's `description`
   and "Psychological" into `psychologicalProfile`. Now Characters & Places shows the entry's
   own fields: look = profile.text, inner life = psychologicalProfile (unchanged, nothing to move).
   • A character whose look paragraph (profile.text) is already set but does NOT hold the old
     Physical words gets them added at the end — and the paragraph counts as the director's own
     from then on, so a script re-read asks ("Script now says…") instead of dropping them.
     (No profile.text yet → the Story Bible already builds the paragraph from those words.)
   • A character featured from a group whose description is still the group's stand-in text
     ("Counter, row 1, seat 3, Diner Regulars. Truckers…") gets a clean description (H-RUN-66);
     their seat and group link are untouched.
   Nothing is deleted: every word that was visible before is still in the entry. Runs once
   (`_oneBibleAt`). Pure: returns a new project, never touches a store.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Project } from '@/lib/schema';

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "Counter, row 1, seat 3, Diner Regulars." (+ the group's look) — the old featured-seat stand-in. */
export function isGroupStandIn(e: BibleEntity, all: readonly BibleEntity[]): boolean {
    if (!e.groupLink) return false;
    const g = all.find((x) => x.id === e.groupLink!.groupId);
    const seat = g?.seats?.find((s) => s.id === e.groupLink!.seatId);
    if (!g || !seat) return false;
    const d = squash(String(e.description ?? ''));
    const head = `${seat.label}, ${g.name}.`;
    if (!d.startsWith(head)) return false;
    const rest = squash(d.slice(head.length));
    return !rest || rest === squash(g.look ?? '') || rest === squash(seat.card?.look ?? '');
}

export function migrateOneBible(project: Project, now = Date.now()): Project {
    if (project._oneBibleAt) return project;
    const all = project.bibleEntities ?? [];
    const bibleEntities = all.map((e) => {
        if (e.type !== 'character') return e;
        let next = e;
        if (isGroupStandIn(e, all)) {
            next = { ...next, description: '' };
            // the stand-in also came in as the "look" when the seat had a card look; keep a real card look
            if (next.profile?.text && squash(next.profile.text) === squash(String(e.description ?? ''))) next = { ...next, profile: { ...next.profile, text: '' } };
        }
        const physical = squash(String(next.description ?? ''));
        const text = next.profile?.text;
        if (physical && text !== undefined && !squash(text).toLowerCase().includes(physical.toLowerCase())) {
            const joined = text.trim() ? `${text.trim()} ${physical}` : physical;
            next = { ...next, profile: { ...next.profile, text: joined, source: 'user' } };
        }
        return next;
    });
    return { ...project, bibleEntities, _oneBibleAt: now };
}
