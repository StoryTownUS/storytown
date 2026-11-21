/* BIBLE ON THE CANVAS (Job 1, owner 2026-11-09: "the Bible cards must exist in Muybridge as tools, and populate the Bible").
   ONE record, two views: a Bible card on the canvas holds ONLY { kind, entityId } and shows the live Story Bible entry
   by id — never a copied name / picture / look. Created on the canvas → it IS a Bible entry (bible-actions add*, the
   SAME builder + save as the Bible page's own add buttons). Removing the card never touches the entry.
   Doors (one action each): Bible shelf drag + AD putBibleOnCanvas → putBibleEntryOnCanvas;
   canvas right-click New character/location/prop (after the name) + AD newBibleOnCanvas → newBibleEntry. */

import { findEntryByName } from '@/lib/entity-name-key';
import * as bibleActions from '@/lib/bible-actions';
import { newCharacterBible, newLocationBible, newPropBible } from '@/lib/bible-new-entry';
import { ensureStoryConcept } from '@/lib/ensure-story-concept';
import { useProjectStore } from '@/stores/project-store';
import type { BibleEntity } from '@/lib/schema';
import { referencePictureOf } from '@/lib/bible-mentions';
import { getCanvasCardDoors, type CanvasCardSpot, type CanvasCardDoorResult } from './ltx/muybridge-handle';

export const BIBLE_NODE_TYPE = 'bibleNode';
/** The shelf's drag payload: JSON { kind, entityId }. */
export const BIBLE_DRAG_MIME = 'application/x-bible-entry';
export type BibleCardKind = 'character' | 'location' | 'object';
export const BIBLE_KINDS: readonly BibleCardKind[] = ['character', 'location', 'object'];
export const BIBLE_KIND_WORD: Record<BibleCardKind, string> = { character: 'character', location: 'location', object: 'prop' };
/** Everything a Bible card saves. entityId null = a new card still asking for its name (nothing made yet). */
export interface BibleCardData { kind: BibleCardKind; entityId: string | null }

const CLOSED = 'The Muybridge canvas isn\'t open — open it first, then put the Bible entry on it.';

export function isBibleKind(k: unknown): k is BibleCardKind {
    return typeof k === 'string' && (BIBLE_KINDS as readonly string[]).includes(k);
}

/** The live entry, by id (undefined = not in the Story Bible). */
export function bibleEntry(entityId: string | null | undefined): BibleEntity | undefined {
    if (!entityId) return undefined;
    return useProjectStore.getState().project?.bibleEntities?.find((e) => e.id === entityId);
}

/** The card's plain line for an entry that is gone. */
export function removedWords(kind: BibleCardKind): string {
    return `This ${BIBLE_KIND_WORD[kind]} was removed from the Story Bible.`;
}

/** Make a REAL Story Bible entry — the Bible page's own builder + bible-actions add*. Empty name → a plain refusal,
 *  nothing made. Read back by id before it returns. */
export function newBibleEntry(kind: BibleCardKind, name: string): BibleEntity {
    if (!isBibleKind(kind)) throw new Error('Pick a character, a location or a prop.');
    const clean = String(name ?? '').trim();
    if (!clean) throw new Error(`Give the ${BIBLE_KIND_WORD[kind]} a name first — nothing was made.`);
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('Open a project first — the Story Bible lives in a project.');
    if (findEntryByName(p.bibleEntities ?? [], kind, clean)) {
        throw new Error(`There is already a ${BIBLE_KIND_WORD[kind]} called "${clean}" in the Story Bible — drag it from the Story Bible shelf instead.`);
    }
    // The Bible page opens on the project's story; a canvas-first project may have none yet (same as addBibleCards).
    ensureStoryConcept();
    let id: string;
    if (kind === 'character') { const c = newCharacterBible(clean); id = c.id; bibleActions.addCharacter(c); }
    else if (kind === 'location') { const l = newLocationBible('exterior', clean); id = l.id; bibleActions.addLocation(l); }
    else { const o = newPropBible(clean); id = o.id; bibleActions.addObject(o); }
    const back = bibleEntry(id);
    if (!back || back.name !== clean) throw new Error(`"${clean}" did not save to the Story Bible.`);
    return back;
}

/** Put a Bible card on the open canvas (the shelf drag's door). */
export function putBibleEntryOnCanvas(entityId: string, at: CanvasCardSpot = {}): CanvasCardDoorResult {
    const e = bibleEntry(entityId);
    if (!e) return { ok: false, error: 'That entry is not in the Story Bible.' };
    if (!isBibleKind(e.type)) return { ok: false, error: `"${e.name}" isn't a character, location or prop.` };
    const doors = getCanvasCardDoors();
    if (!doors) return { ok: false, error: CLOSED };
    return doors.putBibleEntry(e.type, e.id, { ...at, free: true });
}

/** The pictures to send as references into New picture: the entry's saved picture (a MediaKey) — never a blob: URL. */
export function bibleReferenceOf(entityId: string): { mediaKey: string; label: string } {
    const e = bibleEntry(entityId);
    if (!e) throw new Error('That entry is no longer in the Story Bible.');
    const pic = referencePictureOf(e);   // THE rule (lib/bible-mentions) — no copy here
    if ('none' in pic) throw new Error(`${e.name} has no saved picture yet — make or pick one first.`);
    return { mediaKey: pic.mediaKey, label: e.name };
}
