/* ═══════════════════════════════════════════════════════════════
   bible-actions — Write-through adapter for Bible entity mutations.
   
   Translates the legacy CharacterBible/LocationBible shapes
   (used by BibleStudio UI) into project-store operations.
   
   All writes go directly to project-store. No bible-store.
   No sync bridge. No couriers. One direction.
   
   Usage:
     import * as bibleActions from '@/lib/bible-actions';
     bibleActions.addCharacter(char);
     bibleActions.updateCharacter(id, updates);
     bibleActions.removeCharacter(id);
   ═══════════════════════════════════════════════════════════════ */

import { findEntryByName, findBibleCard } from '@/lib/entity-name-key';
import { useProjectStore } from '@/stores/project-store';
import { recordBibleDelete } from '@/lib/undo/bible-undo';
import { offScreenKinds, screenLineCounts, OFF_SCREEN_WORDS } from '@/lib/character-kind';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { syncVoiceMarks } from '@/lib/coverage/model';
import { bell } from '@/stores/error-log-store';
import type { CharacterBible, LocationBible, ObjectBible, LocationAngle } from '@/lib/agents/types';
import type { BibleEntity } from '@/lib/schema';
import { BODY_KINDS, bodyKindOf, clampHeight, personBody, type BodyKindId, type PersonBody, type SavedBody } from '@/lib/set3d/bodies';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { CAST_TIERS, CAST_TIER_WORDS, isBackgroundGroup, castTierOf, speakingNames, type CastTier } from '@/lib/background-cast';
import type { BibleEntityType } from '@/lib/schema';
import { currentProfile } from '@/lib/script-to-card';
import { editProfile } from '@/lib/character-profile';

/** undoable:false = the automatic tidy-up after a script re-read (not the director's own delete) → no Ctrl+Z step.
 *  TRAP: without it, Ctrl+Z after a re-read brings back a card the script no longer has. */
export type RemoveOpts = { undoable?: boolean };

// ─── One entry, two views (One Story Bible, owner 2026-11-10) ───
// The Story Bible is the only Bible. Characters & Places (the Writer's Room tab), the AD and imports read and
// write an entry's words ONLY through entryWords / writeEntry / createEntry, so what the writer types IS the
// field the Story Bible shows and the picture maker sends (look → profile.text; wardrobe; inner life).

/** An entry's words as both views show them. */
export interface EntryWords {
    /** Character: the "who they are" paragraph (profile.text — every picture prompt starts from it).
     *  Place / prop: its description (the Story Bible's Key Features / Description). */
    look?: string;
    /** Character only: what they wear (the wardrobe the picture maker sends). */
    wardrobe?: string;
    /** Character only: motivation, fears, contradictions (psychologicalProfile). */
    innerLife?: string;
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** What an entry says right now — the SAME read for the Story Bible and Characters & Places. */
export function entryWords(e: BibleEntity): Required<EntryWords> {
    if (e.type === 'character') {
        return { look: currentProfile(e).text ?? '', wardrobe: e.wardrobe ?? '', innerLife: e.psychologicalProfile ?? '' };
    }
    return { look: typeof e.description === 'string' ? e.description : '', wardrobe: '', innerLife: '' };
}

/** leo-script-read (owner 2026-11-23: an EMPTY "Leo" card drew a grown man): a character with NO age and NO look →
 *  the plain warning, else null. Never blocks — the Bible's Generate, the canvas card and the AD's makeBiblePicture all
 *  say this one sentence (Bell + the AD's ask card / result) and then go on. */
export function noLookYet(e: BibleEntity): string | null {
    if (e.type !== 'character' || e.age?.trim() || entryWords(e).look.trim()) return null;
    return `${e.name} has no age or look yet — read the script, or write it on the card.`;
}

/**
 * Write an entry's words — THE door (Characters & Places boxes, the AD's Bible tools, the look book).
 * 'replace' sets each given field; 'append' adds the new words after what is there (never twice).
 * A character's look is the director's own paragraph from then on (a script re-read asks, never overwrites).
 * Reads the entry back and throws in plain words if a field did not land.
 */
export function writeEntry(id: string, words: EntryWords, mode: 'replace' | 'append' = 'replace'): BibleEntity {
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities?.find((x) => x.id === id);
    if (!e) throw new Error('That entry is not in the Story Bible.');
    const cur = entryWords(e);
    const want: EntryWords = {};
    for (const k of ['look', 'wardrobe', 'innerLife'] as const) {
        const v = words[k];
        if (v === undefined) continue;
        const t = v.trim();
        if (mode === 'append') {
            if (!t || squash(cur[k]).toLowerCase().includes(squash(t).toLowerCase())) continue;
            want[k] = cur[k].trim() ? `${cur[k].trim()}\n\n${t}` : t;
        } else want[k] = t;
    }
    if (e.type !== 'character' && (want.wardrobe || want.innerLife)) {
        throw new Error(`"${e.name}" is a ${e.type === 'object' ? 'prop' : 'place'} — only a character has wardrobe or inner life.`);
    }
    const payload: Partial<BibleEntity> = {};
    if (e.type === 'character') {
        if (want.look !== undefined) payload.profile = editProfile(currentProfile(e), want.look);
        if (want.wardrobe !== undefined) payload.wardrobe = want.wardrobe;
        if (want.innerLife !== undefined) payload.psychologicalProfile = want.innerLife;
    } else if (want.look !== undefined) payload.description = want.look;
    if (Object.keys(payload).length) st.updateBibleEntity(id, payload);
    const back = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === id);
    if (!back) throw new Error(`"${e.name}" is no longer in the Story Bible.`);
    const now = entryWords(back);
    const lost = (Object.keys(want) as (keyof EntryWords)[]).filter((k) => squash(now[k]) !== squash(want[k] ?? ''));
    if (lost.length) throw new Error(`"${e.name}": the ${lost.join(' and ')} did not save in the Story Bible.`);
    return back;
}

/**
 * H-RUN-108: an entry read back in FULL, as the Story Bible holds it right now — every write tool's read-back and
 * the AD's readBibleEntry say THIS text, so the AD never guesses ("I can't read the card's text back", "the old look
 * may still sit in front"). Words are given whole (never cut), in quotes, with an empty field said as empty.
 */
export function readBibleEntry(idOrName: string): string {
    const all = useProjectStore.getState().project?.bibleEntities ?? [];
    const found = findBibleCard(all, idOrName);   // G1: the ONE card finder (id, any spelling, "the conductor")
    if ('refusal' in found) throw new Error(found.refusal);
    const e = found.entry;
    const kind = e.type === 'object' ? 'prop' : e.type === 'location' ? 'place' : e.type;
    const w = entryWords(e);
    const q = (v: string) => (v.trim() ? `"${v.trim()}"` : '(empty)');
    const parts = e.type === 'character'
        ? [`look ${q(w.look)}`, `wardrobe ${q(w.wardrobe)}`, `inner life ${q(w.innerLife)}`]
        : [`description ${q(w.look)}`];
    if (e.type === 'character' && !isBackgroundGroup(e)) {
        // KR-6 (Klotho 2026-11-17): the SAME tier the Story Bible page shows (BibleStudio: castTierOf + script + screen
        // lines); an off-screen person has no tier there, so none here.
        const scenes = useProjectStore.getState().project?.scenes;
        const off = offScreenKinds([e], scenes).get(e.id);
        parts.push(off ? `no tier (${OFF_SCREEN_WORDS[off]})`
            : `tier ${CAST_TIER_WORDS[castTierOf(e, speakingNames(useScreenplayStore.getState().document?.lines ?? []), screenLineCounts(scenes).present)]}${e.castTier ? '' : ' (from the script)'}`);
    }
    if (e.age) parts.push(`age ${e.age}`);
    if (e.gender) parts.push(`gender ${e.gender}`);
    const home = e.homeLocationId ? all.find((x) => x.id === e.homeLocationId)?.name : undefined;
    if (home) parts.push(`lives in ${home}`);
    // AD-FIX L1 (KC7-7): the card's Voice row, so "does he have a voice?" is answered from a read.
    if (e.type === 'character' && !isBackgroundGroup(e)) parts.push(e.voice?.id ? `voice ${e.voice.id}` : 'no voice yet');
    parts.push(e.media?.imageRef || e.imageUrl ? 'has a picture' : 'no picture yet');
    return `${e.name} (${kind}) now reads: ${parts.join('; ')}`;
}

/** An entry's plain facts (age, gender; a prop's home place) — the Story Bible's door for them. */
export function setEntryFacts(id: string, facts: Partial<Pick<BibleEntity, 'age' | 'gender' | 'homeLocationId'>>): void {
    const st = useProjectStore.getState();
    if (!st.project?.bibleEntities?.some((x) => x.id === id)) throw new Error('That entry is not in the Story Bible.');
    if (Object.keys(facts).length) st.updateBibleEntity(id, facts);
}

/** Make a new Story Bible entry (with its words) — THE create door for the AD, the look book and imports. */
export function createEntry(type: BibleEntityType, name: string, words: EntryWords = {}, extra: Partial<BibleEntity> = {}): BibleEntity {
    const n = name.trim();
    if (!n) throw new Error('Give the entry a name.');
    // ONE ENTRY PER NAME: the same name in another spelling IS the entry already there — its new words JOIN it.
    const twin = findEntryByName(useProjectStore.getState().project?.bibleEntities ?? [], type, n);
    const e = twin ?? useProjectStore.getState().addBibleEntity(type, n, extra.description ?? '', { source: 'user', ...extra });
    return Object.values(words).some((v) => v?.trim()) ? writeEntry(e.id, words, twin ? 'append' : 'replace') : e;
}

// ─── Characters ───

export function addCharacter(char: CharacterBible): void {
    const pStore = useProjectStore.getState();
    const existing = pStore.project?.bibleEntities.find(e => e.id === char.id);
    if (existing) return; // already exists
    pStore.addBibleEntity('character', char.name, char.personality || '', {
        id: char.id,
        imageUrl: char.imageUrl,
        shotIds: char.shotIds || [],
        age: char.appearance?.age,
        gender: char.appearance?.gender,
        physicalDescription: [char.appearance?.hair, char.appearance?.distinguishing].filter(Boolean).join('; '),
        wardrobe: char.appearance?.clothing,
        psychologicalProfile: char.psychologicalProfile,
    });
}

/** Set who a person is in the film: principal · supporting · background (owner 2026-10-30). ONE door: the card's
 *  right-click menu AND the AD's setCastTier both call this. Reads it back; throws in plain words on a miss. */
export function setCastTier(charId: string, tier: CastTier): BibleEntity {
    if (!CAST_TIERS.includes(tier)) throw new Error(`Pick Principal, Supporting or Background.`);
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities?.find((x) => x.id === charId);
    if (!e || e.type !== 'character') throw new Error('That person is not in the Story Bible.');
    if (isBackgroundGroup(e)) throw new Error(`"${e.name}" is a crowd (a background group) — a crowd has no tier; feature one person from it instead.`);
    st.updateBibleEntity(charId, { castTier: tier });
    const back = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === charId);
    if (back?.castTier !== tier) throw new Error(`"${e.name}" did not save as ${CAST_TIER_WORDS[tier]}.`);
    return back;
}

/** previs-1b-bodies (owner 2026-11-29): a person's body in the 3D room. `{ kind?, heightM? }` = set by hand (byHand
 *  true; a new kind without a height takes that kind's default); `null` = "Match the description" (back to the live
 *  rule, lib/set3d/bodies bodyFromBible). ONE door: the Body row (Story Bible card + the 3D room's person card) AND
 *  the AD's setPersonBody. ONE Ctrl+Z step (coverage-undo watches every person's `body`). Reads it back. */
export function setPersonBody(charId: string, want: { kind?: BodyKindId; heightM?: number } | null): PersonBody {
    const e = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === charId);
    if (!e || e.type !== 'character') throw new Error('That person is not in the Story Bible.');
    if (isBackgroundGroup(e)) throw new Error(`"${e.name}" is a crowd (a background group) — give one person from it a body instead.`);
    if (want?.kind !== undefined && !bodyKindOf(want.kind)) throw new Error(`Pick one of: ${BODY_KINDS.map((k) => k.name).join(', ')}.`);
    if (want?.heightM !== undefined && !(want.heightM > 0)) throw new Error('Give the height in metres, like 1.20.');
    const now = personBody(e);
    const kind = want?.kind ?? now.kind;
    const body: SavedBody | undefined = want ? {
        kind, byHand: true,
        heightM: clampHeight(kind, want.heightM ?? (want.kind && want.kind !== now.kind ? bodyKindOf(kind)!.heightM : now.heightM)),
    } : undefined;
    coverageStep(want ? 'Change a character\'s body' : 'Match the body to the description', () => {
        useProjectStore.getState().updateBibleEntity(charId, { body });
    });
    const back = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === charId);
    if (JSON.stringify(back?.body) !== JSON.stringify(body)) throw new Error(`"${e.name}"'s body did not save.`);
    return personBody(back);
}

/** KLOTHO-A: the card's hand switch — true = On screen (a body even if the script has them only as a voice),
 *  false = Voice only, undefined = the script decides again. Read back; the floor-plan marks follow (parkVoiceOnlyMarks). */
export function setOnScreen(charId: string, onScreen: boolean | undefined): BibleEntity {
    const st = useProjectStore.getState();
    const e = st.project?.bibleEntities?.find((x) => x.id === charId);
    if (!e || e.type !== 'character') throw new Error('That person is not in the Story Bible.');
    if (isBackgroundGroup(e)) throw new Error(`"${e.name}" is a crowd (a background group) — a crowd is always on screen.`);
    st.updateBibleEntity(charId, { onScreen });
    const back = useProjectStore.getState().project?.bibleEntities?.find((x) => x.id === charId);
    if (!back || back.onScreen !== onScreen) throw new Error(`"${e.name}" did not save as ${onScreen === false ? 'Voice only' : 'On screen'}.`);
    // KR3-10: the director's own "Voice only" lifts an earlier Undo of the on-load parking for this person.
    if (onScreen === false && st.project?.id) forgetParkUndo(st.project.id, charId);
    parkVoiceOnlyMarks();
    return back;
}

/**
 * KLOTHO-A: every floor-plan mark of a VOICE-ONLY person (character-kind voiceOnlyIds) goes off the plan — kept in the
 * scene's `voiceMarks`, never deleted — said ONCE in the Bell with an Undo (= that person "On screen" again, the mark
 * comes back). A kept mark whose person is a body again comes back by itself. Runs on PROJECT LOAD (project-store,
 * KLOTHO-A2 — so no old narrator mark feeds Storyboard staging words), on Coverage open and after the card switch.
 * Returns the names taken off.
 */
export function parkVoiceOnlyMarks(opts: { onLoad?: boolean } = {}): string[] {
    const st = useProjectStore.getState();
    const p = st.project;
    if (!p?.coverage) return [];
    const kinds = offScreenKinds(p.bibleEntities, p.scenes);
    // KR3-10 (Klotho rerun 3, 2026-11-17): opening a project never re-parks a person whose parking the director undid.
    if (opts.onLoad) for (const id of parkUndone(p.id)) kinds.delete(id);
    const r = syncVoiceMarks(p.coverage, new Set(kinds.keys()));
    if (r.coverage === p.coverage) return [];
    st.restoreProjectFields({ coverage: r.coverage });
    const after = useProjectStore.getState().project?.coverage ?? {};
    const still = r.parked.filter((a) => Object.values(after).some((c) => c.actorPositions?.[a.id]));
    if (still.length) throw new Error(`${still[0].name} is still on the floor plan — the change did not save.`);
    const ids = [...new Set(r.parked.map((a) => a.id))];
    const names = [...new Set(r.parked.map((a) => a.name || 'someone'))];
    if (!names.length) return [];
    const what = ids.every((id) => kinds.get(id) === 'voice') ? 'a voice only' : 'off screen';
    const msg = `${names.join(', ')} ${names.length > 1 ? 'were' : 'was'} on the floor plan — ${what}, now off the plan.`;
    bell(msg, 'warning', 'Nothing was deleted: the mark is kept. Undo = switch them to "On screen".', 'Coverage');
    void import('@/hooks/use-app-toast').then(({ toast }) => toast(msg, {
        duration: 30_000,
        action: { label: 'Undo', onClick: () => { try { rememberParkUndo(p.id, ids); for (const id of ids) setOnScreen(id, true); } catch (err) { bell('Undo did not work', 'error', err instanceof Error ? err.message : String(err), 'Coverage'); } } },
    }));
    return names;
}

/* KR3-10: the director's Undo of a parking, remembered per project + person (localStorage), so a project open never
   parks that person again. Lifted only by the director's own "Voice only" (setOnScreen false). */
const PARK_UNDO_KEY = 'storytown-park-undone';
function readParkUndo(): Record<string, string[]> {
    try { return JSON.parse(globalThis.localStorage?.getItem(PARK_UNDO_KEY) ?? '{}') ?? {}; }
    catch (e) { console.warn('[bible-actions] the parking Undo memory could not be read', e); return {}; }
}
function writeParkUndo(all: Record<string, string[]>): void {
    try { globalThis.localStorage?.setItem(PARK_UNDO_KEY, JSON.stringify(all)); }
    catch (e) { bell('The Undo could not be remembered — opening this project may take the mark off the plan again.', 'warning', String(e), 'Coverage'); }
}
export function parkUndone(projectId: string): string[] { return readParkUndo()[projectId] ?? []; }
export function rememberParkUndo(projectId: string, ids: readonly string[]): void {
    const all = readParkUndo();
    all[projectId] = [...new Set([...(all[projectId] ?? []), ...ids])];
    writeParkUndo(all);
}
function forgetParkUndo(projectId: string, id: string): void {
    const all = readParkUndo();
    if (!all[projectId]?.includes(id)) return;
    all[projectId] = all[projectId].filter((x) => x !== id);
    writeParkUndo(all);
}

export function updateCharacter(charId: string, updates: Partial<CharacterBible>): void {
    const pStore = useProjectStore.getState();
    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.personality !== undefined) payload.description = updates.personality;
    if (updates.imageUrl !== undefined) payload.imageUrl = updates.imageUrl;
    if (updates.psychologicalProfile !== undefined) payload.psychologicalProfile = updates.psychologicalProfile;
    if (updates.appearance) {
        if (updates.appearance.gender !== undefined) payload.gender = updates.appearance.gender;
        if (updates.appearance.age !== undefined) payload.age = updates.appearance.age;
        if (updates.appearance.clothing !== undefined) payload.wardrobe = updates.appearance.clothing;
        // Written whenever hair / distinguishing is SENT — both empty = the look was cleared (it used to keep the old text).
        if (updates.appearance.hair !== undefined || updates.appearance.distinguishing !== undefined) {
            payload.physicalDescription = [updates.appearance.hair, updates.appearance.distinguishing].filter(Boolean).join('; ');
        }
    }
    if (updates.shotIds !== undefined) payload.shotIds = updates.shotIds;
    if (Object.keys(payload).length > 0) pStore.updateBibleEntity(charId, payload);

    // DecisionEvent emission
    try {
        const { useDecisionStore } = require('@/stores/decision-store');
        const projectId = pStore.project?.id;
        if (projectId) {
            useDecisionStore.getState().emitEvent({
                eventType: 'character_edit' as const,
                projectId,
                userResponseType: 'modify' as const,
                context: { characterId: charId, phase: 'design' as const, pageContext: 'bible' },
                intent: { source: 'manual' as const, text: updates.name || charId },
            });
        }
    } catch { /* non-critical */ }
}

export function removeCharacter(charId: string, opts?: RemoveOpts): void {
    if (opts?.undoable !== false) recordBibleDelete(charId); // one Ctrl+Z brings it back (no-op inside an AD step)
    useProjectStore.getState().deleteBibleEntity(charId);
}

// ─── Locations ───

export function addLocation(loc: LocationBible): void {
    const pStore = useProjectStore.getState();
    const existing = pStore.project?.bibleEntities.find(e => e.id === loc.id);
    if (existing) return;
    pStore.addBibleEntity('location', loc.name, loc.environment || '', {
        id: loc.id,
        imageUrl: loc.imageUrl,
        shotIds: loc.shotIds || [],
        atmosphere: loc.weather ? `${loc.timeOfDay}, ${loc.weather}` : loc.timeOfDay,
        zones: (loc.angles || []).map(a => ({
            id: a.id,
            label: a.label,
            description: a.cameraPosition || '',
            imageUrl: a.imageUrl,
            isCanonical: a.canonicalView,
        })),
    });
}

export function updateLocation(locId: string, updates: Partial<LocationBible>): void {
    const pStore = useProjectStore.getState();
    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.imageUrl !== undefined) payload.imageUrl = updates.imageUrl;
    if (updates.timeOfDay !== undefined || updates.weather !== undefined) {
        // Need current entity to merge
        const entity = pStore.project?.bibleEntities.find(e => e.id === locId);
        const atmos = entity?.atmosphere || '';
        const curParts = atmos.split(', ');
        const tod = updates.timeOfDay ?? curParts[0] ?? '';
        const w = updates.weather ?? curParts[1];
        payload.atmosphere = w ? `${tod}, ${w}` : tod;
    }
    if (updates.keyFeatures !== undefined) payload.description = updates.keyFeatures.join(', ');
    if (updates.extras !== undefined) payload.extras = updates.extras; // '' = cleared (saved)
    if (updates.shotIds !== undefined) payload.shotIds = updates.shotIds;
    // Reference Photos (max 5) live on the entity's media (before t_a47c5f86 they were dropped here → never saved).
    if (updates.referenceImageUrls !== undefined) {
        const entity = pStore.project?.bibleEntities.find(e => e.id === locId);
        payload.media = { ...(entity?.media ?? {}), locationRefs: updates.referenceImageUrls.slice(0, 5) };
    }
    if (updates.angles !== undefined) {
        payload.zones = updates.angles.map(a => ({
            id: a.id, label: a.label, description: a.cameraPosition || '',
            imageUrl: a.imageUrl, isCanonical: a.canonicalView,
        }));
    }
    if (Object.keys(payload).length > 0) pStore.updateBibleEntity(locId, payload);

    // DecisionEvent emission
    try {
        const { useDecisionStore } = require('@/stores/decision-store');
        const projectId = pStore.project?.id;
        if (projectId) {
            useDecisionStore.getState().emitEvent({
                eventType: 'location_edit' as const,
                projectId,
                userResponseType: 'modify' as const,
                context: { locationId: locId, phase: 'design' as const, pageContext: 'bible' },
                intent: { source: 'manual' as const, text: updates.name || locId },
            });
        }
    } catch { /* non-critical */ }
}

export function removeLocation(locId: string, opts?: RemoveOpts): void {
    if (opts?.undoable !== false) recordBibleDelete(locId); // one Ctrl+Z brings it back (no-op inside an AD step)
    useProjectStore.getState().deleteBibleEntity(locId);
}

// ─── Objects ───

export function addObject(obj: ObjectBible): void {
    const pStore = useProjectStore.getState();
    const existing = pStore.project?.bibleEntities.find(e => e.id === obj.id);
    if (existing) return;
    pStore.addBibleEntity('object', obj.name, obj.description, {
        id: obj.id,
        imageUrl: obj.imageUrl,
        shotIds: obj.shotIds || [],
    });
}

export function updateObject(objId: string, updates: Partial<ObjectBible>): void {
    const pStore = useProjectStore.getState();
    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.imageUrl !== undefined) payload.imageUrl = updates.imageUrl;
    if (updates.shotIds !== undefined) payload.shotIds = updates.shotIds;
    // bible-durable-fix (2026-11-26): these boxes used to be dropped here (the words vanished). '' = cleared (saved).
    if (updates.visualDetails !== undefined) payload.visualDetails = updates.visualDetails;
    if (updates.significance !== undefined) payload.significance = updates.significance;
    if (updates.currentState !== undefined) payload.currentState = updates.currentState;
    // The prop reference photo = a MediaKey on media.referenceRef (putMediaToBin first); undefined = ✕ removed.
    if ('referenceImageUrl' in updates) {
        const ref = updates.referenceImageUrl;
        if (ref && /^(data:|blob:)/.test(ref)) throw new Error('The prop reference photo must be saved to the Bin first (got a temporary picture address).');
        const entity = pStore.project?.bibleEntities.find(e => e.id === objId);
        payload.media = { ...(entity?.media ?? {}), referenceRef: ref || undefined };
    }
    if (Object.keys(payload).length > 0) pStore.updateBibleEntity(objId, payload);
}

export function removeObject(objId: string, opts?: RemoveOpts): void {
    if (opts?.undoable !== false) recordBibleDelete(objId); // one Ctrl+Z brings it back (no-op inside an AD step)
    useProjectStore.getState().deleteBibleEntity(objId);
}

// ─── Zones ───

export function addLocationZone(locId: string, zone: LocationAngle): void {
    useProjectStore.getState().addLocationZone(locId, {
        label: zone.label,
        description: zone.cameraPosition || '',
        imageUrl: zone.imageUrl,
        isCanonical: zone.canonicalView,
    });
}

export function updateLocationZone(locId: string, zoneId: string, updates: Partial<LocationAngle>): void {
    const payload: Record<string, unknown> = {};
    if (updates.label !== undefined) payload.label = updates.label;
    if (updates.cameraPosition !== undefined) payload.description = updates.cameraPosition;
    if (updates.imageUrl !== undefined) payload.imageUrl = updates.imageUrl;
    if (updates.canonicalView !== undefined) payload.isCanonical = updates.canonicalView;
    useProjectStore.getState().updateLocationZone(locId, zoneId, payload);
}

export function removeLocationZone(locId: string, zoneId: string): void {
    useProjectStore.getState().removeLocationZone(locId, zoneId);
}

export function setCanonicalZone(locId: string, zoneId: string): void {
    const pStore = useProjectStore.getState();
    const entity = pStore.project?.bibleEntities.find(e => e.id === locId);
    if (entity?.zones) {
        const updatedZones = entity.zones.map(z => ({ ...z, isCanonical: z.id === zoneId }));
        pStore.updateBibleEntity(locId, { zones: updatedZones });
    }
}

// ─── Reorder ───

export function reorderEntity(type: 'character' | 'location' | 'object', id: string, direction: 'up' | 'down'): void {
    useProjectStore.getState().reorderBibleEntity(type, id, direction);
}

// ─── Bulk import (from screenplay extraction, .storytown file load, etc.) ───

export function bulkImportEntities(
    characters: CharacterBible[],
    locations: LocationBible[],
    objects: ObjectBible[],
): void {
    for (const char of characters) addCharacter(char);
    for (const loc of locations) addLocation(loc);
    for (const obj of objects) addObject(obj);
}
