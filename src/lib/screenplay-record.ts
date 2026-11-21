/* ═══════════════════════════════════════════════════════════════
   Story Town — The Screenplay Record (v1.8)
   docs/design/screenplay-one-source.md

   THE SCREENPLAY IS ONE THING: every line with its id, type and words,
   saved in the project (concept.screenplayDoc). Nothing reshapes it.

   - `screenplayPrintout(lines)` — plain text for AI tools / export. It is a
     PRINTOUT, written next to the record in the same step, and it is NEVER
     read back into lines.
   - `formatOutsideText(text)` — the ONLY sanctioned use of the guesser
     (parseScreenplayTextToLines): text that is ENTERING the project from
     outside (file import, a fresh AI draft). Once. After that, the record
     is authoritative.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { BreakdownMark } from '@/lib/script-breakdown';
import { parseScreenplayTextToLines } from '@/lib/screenplay-model';

export const SCREENPLAY_RECORD_VERSION = 1;

export type ScreenplayRecordSource =
    /** Typed by the writer in the editor */
    | 'editor'
    /** A file the writer imported (PDF / Fountain / FDX / text) */
    | 'import'
    /** A fresh AI draft entering the project */
    | 'generated'
    /** Adopted from the browser's formatted copy (pre-v1.8 projects) */
    | 'migrated-browser'
    /** Pre-v1.8 project with no formatted copy anywhere: formatted once from plain text */
    | 'rebuilt-from-text';

export interface ScreenplayCut {
    id: string;
    label: string;
    lines: ScreenplayLine[];
}

export interface ScreenplayRecord {
    version: number;
    lines: ScreenplayLine[];
    /** Strictly increasing per write — an older stamp can never overwrite a newer one. */
    updatedAt: number;
    source: ScreenplayRecordSource;
    /** True when the formatting was produced by the guesser and the writer hasn't checked it yet. */
    needsReview?: boolean;
    /** Condensed versions ("60s Cut"…) — tabs in the editor. */
    cuts?: ScreenplayCut[];
    /** Names the writer marked as characters ("Make character") — e.g. someone who never speaks. */
    characterMarks?: string[];
    /** v1.10 breakdown: what the production needs, attached to exact words (never edits the text). */
    breakdownMarks?: BreakdownMark[];
    /** v1.10 story day per scene-heading line id ("Day 1", "Day -15", "Flashback 1987"). */
    storyDays?: Record<string, string>;
}

/**
 * READERS: the screenplay's typed lines for a concept, straight from the record.
 * Returns null only when the concept has no record (pre-v1.8 / freeform A/V JSON) —
 * callers may then fall back to their old text path.
 */
export function screenplayLinesOf(
    concept: { screenplayDoc?: ScreenplayRecord; visualScriptDoc?: ScreenplayRecord } | null | undefined,
    mode: 'narrative' | 'freeform' = 'narrative',
): ScreenplayLine[] | null {
    const rec = mode === 'freeform' ? concept?.visualScriptDoc : concept?.screenplayDoc;
    return rec && Array.isArray(rec.lines) ? rec.lines : null;
}

/**
 * Plain-text printout of the screenplay, spaced the way a screenplay is written:
 * a blank line between blocks; dialogue and parentheticals sit directly under
 * their character. (The old printout glued every line together with no blank
 * lines — so nothing reading it, human, AI or parser, could tell where a
 * speech ended and the action began.)
 */
export function screenplayPrintout(lines: ScreenplayLine[]): string {
    const out: string[] = [];
    let prev: ScreenplayLine['type'] | null = null;
    for (const l of lines) {
        const underSpeaker = (l.type === 'dialogue' || l.type === 'parenthetical')
            && (prev === 'character' || prev === 'dialogue' || prev === 'parenthetical');
        if (out.length > 0 && !underSpeaker) out.push('');
        out.push(l.text);
        prev = l.type;
    }
    return out.join('\n');
}

/** Fresh copy of lines — the record never shares objects with a caller. */
export function cloneLines(lines: ScreenplayLine[]): ScreenplayLine[] {
    return lines.map((l) => ({ id: l.id, type: l.type, text: l.text }));
}

/** Exact equality: same ids, types and words, in the same order. */
export function sameLines(a: ScreenplayLine[], b: ScreenplayLine[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i].id !== b[i].id || a[i].type !== b[i].type || a[i].text !== b[i].text) return false;
    }
    return true;
}

/** Same WORDS (ignores formatting, blank lines and outer whitespace). Used only to
 *  decide whether a browser copy and the project's text are the same screenplay. */
export function sameWords(lines: ScreenplayLine[], text: string): boolean {
    const norm = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean).join('\n');
    return norm(screenplayPrintout(lines)) === norm(text);
}

export function hasContent(lines: ScreenplayLine[] | undefined | null): boolean {
    return !!lines && lines.some((l) => l.text.trim().length > 0);
}

export function makeRecord(
    lines: ScreenplayLine[],
    source: ScreenplayRecordSource,
    prev?: ScreenplayRecord | null,
    needsReview?: boolean,
): ScreenplayRecord {
    const now = Date.now();
    return {
        version: SCREENPLAY_RECORD_VERSION,
        lines: cloneLines(lines),
        updatedAt: prev ? Math.max(now, prev.updatedAt + 1) : now,
        source,
        ...(needsReview ? { needsReview: true } : {}),
        // The writer's own marks ride along with every save — never silently dropped.
        // (A mark whose words were edited away is shown as out of step, not deleted.)
        ...(prev?.characterMarks?.length ? { characterMarks: [...prev.characterMarks] } : {}),
        ...(prev?.breakdownMarks?.length ? { breakdownMarks: prev.breakdownMarks.map((m) => ({ ...m, spans: m.spans.map((s) => ({ ...s })) })) } : {}),
        ...(prev?.storyDays && Object.keys(prev.storyDays).length ? { storyDays: { ...prev.storyDays } } : {}),
    };
}

/**
 * Format text that is ENTERING the project from outside (import, fresh AI draft).
 * This is the only place the guesser may run on a project's screenplay.
 */
export function formatOutsideText(text: string): ScreenplayLine[] {
    return parseScreenplayTextToLines(text);
}

/* ─── The gate: every concept write passes through here (project-store.updateConcept) ─── */

export interface GuardResult {
    /** The updates that are safe to apply (screenplay fields fixed up / removed). */
    updates: Record<string, unknown>;
    /** Plain-English reason when a screenplay change was STOPPED. Must go to toast + bell. */
    blocked: string | null;
}

/**
 * Protects the screenplay record from being reshaped by anything other than the
 * record path. Rules:
 *  - `screenplayDoc` writes: accepted only if NEWER than the stored record. An older
 *    record with different lines is stopped (loud). Same lines → harmless no-op.
 *  - raw `screenplay` text writes when a record exists: the text is only a printout.
 *    Identical to the printout → harmless no-op. Different → stopped (loud).
 *  - raw `screenplay` text when NO record exists yet: this is new outside text (a fresh
 *    AI draft / import) entering the project → formatted ONCE into a record.
 *  - whenever a record is written, the printout is written with it, in the same step.
 */
export function guardScreenplayUpdate(
    existing: { screenplay?: string; screenplayDoc?: ScreenplayRecord } | undefined,
    updates: Record<string, unknown>,
): GuardResult {
    const hasDoc = Object.prototype.hasOwnProperty.call(updates, 'screenplayDoc');
    const hasText = Object.prototype.hasOwnProperty.call(updates, 'screenplay');
    if (!hasDoc && !hasText) return { updates, blocked: null };

    const out: Record<string, unknown> = { ...updates };
    const current = existing?.screenplayDoc;
    let blocked: string | null = null;

    if (hasDoc) {
        const incoming = updates.screenplayDoc as ScreenplayRecord | undefined;
        delete out.screenplayDoc;
        delete out.screenplay; // the printout always comes from the record, never alongside it
        if (!incoming || !Array.isArray(incoming.lines)) {
            if (current && hasContent(current.lines)) {
                blocked = 'Something tried to erase the screenplay. It was stopped — nothing changed.';
            }
        } else if (!current || incoming.updatedAt > current.updatedAt) {
            // A genuinely newer record (built from the current one) — accept, with its printout.
            out.screenplayDoc = { ...incoming, lines: cloneLines(incoming.lines) };
            out.screenplay = screenplayPrintout(incoming.lines);
        } else if (hasText && typeof updates.screenplay === 'string'
            && sameLines(incoming.lines, current.lines)
            && updates.screenplay !== screenplayPrintout(current.lines)) {
            // Current record carried along, but the TEXT was edited: someone tried to change
            // the screenplay through plain text. That would lose formatting → stop it.
            blocked = 'Something tried to rewrite the screenplay from plain text, which would change its formatting. It was stopped — nothing changed.';
        }
        // Otherwise: the same record, or an OLDER copy carried along inside a whole-concept
        // update (e.g. `{ ...concept, shots: [] }`). Nothing was attempted on the screenplay,
        // so there is nothing to apply and nothing to report — the current record stands.
        return { updates: out, blocked };
    }

    // Raw text only
    const text = updates.screenplay;
    delete out.screenplay;
    if (current && hasContent(current.lines)) {
        if (typeof text === 'string' && text === screenplayPrintout(current.lines)) {
            return { updates: out, blocked: null }; // same printout — nothing to do
        }
        blocked = 'Something tried to rewrite the screenplay from plain text, which would change its formatting. It was stopped — nothing changed.';
        return { updates: out, blocked };
    }
    if (typeof text !== 'string') return { updates: out, blocked };
    const prevText = existing?.screenplay ?? '';
    if (text === prevText) return { updates: out, blocked }; // carried along unchanged — nothing to do
    if (!prevText.trim() && text.trim()) {
        // The story had NO screenplay: this is brand-new outside text (a fresh AI draft)
        // entering the project → format it ONCE into the record.
        const lines = formatOutsideText(text);
        out.screenplayDoc = makeRecord(lines, 'generated', current ?? null);
        out.screenplay = screenplayPrintout(lines);
        return { updates: out, blocked };
    }
    // Pre-v1.8 story (text only, no record yet). We do NOT guess a record here — the
    // writer's formatted copy may still be in the browser; the editor's migration
    // decides with the writer. Keep the legacy text behaviour until then.
    out.screenplay = text;
    return { updates: out, blocked };
}
