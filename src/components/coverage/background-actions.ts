/* ═══════════════════════════════════════════════════════════════
   Coverage C10: THE actions for background performers (two doors, one function).

   The Story Bible's Background section, the floor plan panel AND the AD tools
   (lib/assistant-director/ad-coverage-tools.ts) call these SAME functions.

     readBackgroundCast   (read) every group: headcount, look, seats, who is featured
     createGroup          a new background group in the Story Bible
     addSeatsToGroup      rows × seats of one section ("Violins", 2 rows, 8 seats) — stable ids
     featureSeat          promote one seat to a featured principal (the seat stays in the group)
     unfeature            demote back: unlink only, the character keeps all its data
     placeGroupArea       the group's shaded area on one scene's floor plan (default = far half)
     addGroupWalkPath     a walk-through: start → end, + the script line where they cross
     removeGroupWalkPath  take a walk-through off
   C12 (casting step — a group is a folder of people, broken apart ON DEMAND, one section at a time):
     breakApartSection    person cards for the seats of ONE section ("Violins, row 1")
     setSeatLook          edit one person card's look
     featureFromCard      Feature from a person card (= promoteFromGroup, carries look + picture)
     makeSeatPicture      one card's portrait via the EXISTING Bible picture route (costly; saved via putMediaToBin)

   Every action reads the saved state back and throws a plain-words Error when it did not
   stick (loud errors). Ids, never positions. Pure math: lib/background-cast.ts, lib/coverage/background.ts.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import {
    backgroundGroups, featuredMemberOf, groupSections, makeSeats, seatCardLook, sectionOfSeat,
    type BackgroundSeat, type GroupSection, type SeatCard,
} from '@/lib/background-cast';
import { defaultGroupArea, defaultWalkPath, hasRoom, type GroupArea, type Point, type WalkPath } from '@/lib/coverage';
import type { BibleEntity } from '@/lib/schema';
import { blockScene } from './coverage-actions';
import { coverageStep } from '@/lib/undo/coverage-undo';

/** C14: each floor-plan change below = ONE Ctrl+Z step (coverage-undo). */
function undoable<A extends unknown[], R>(label: string, fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => coverageStep(label, () => fn(...args));
}

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

function entity(id: string): BibleEntity | undefined {
    return project().bibleEntities.find((e) => e.id === id);
}

/** One group as plain facts (for the Bible section, the floor plan and the AD). */
export interface GroupSummary {
    id: string;
    name: string;
    headcount: number;
    look: string;
    seats: { id: string; label: string; featured?: { id: string; name: string; prop?: string }; card?: SeatCard }[];
    featuredCount: number;
    /** C12: the group as a folder — sections ("Violins, row 1") and how many person cards each has. */
    sections: GroupSection[];
}

export function summarizeGroup(entities: readonly BibleEntity[], g: BibleEntity): GroupSummary {
    const seats: GroupSummary['seats'] = (g.seats ?? []).map((s) => {
        const f = featuredMemberOf(entities, g.id, s.id);
        const card = s.card ? { card: { ...s.card } } : {};
        return f ? { id: s.id, label: s.label, featured: { id: f.id, name: f.name, ...(f.prop ? { prop: f.prop } : {}) }, ...card } : { id: s.id, label: s.label, ...card };
    });
    return {
        id: g.id, name: g.name, headcount: g.headcount ?? seats.length, look: g.look ?? '',
        seats, featuredCount: seats.filter((s) => s.featured).length, sections: groupSections(g),
    };
}

/** Every background group in the Story Bible. Changes nothing. */
export function readBackgroundCast(): GroupSummary[] {
    const es = project().bibleEntities;
    return backgroundGroups(es).map((g) => summarizeGroup(es, g));
}

function groupSummary(groupId: string): GroupSummary {
    const es = project().bibleEntities;
    const g = backgroundGroups(es).find((x) => x.id === groupId);
    if (!g) throw new Error(`There is no background group "${groupId}" in the Story Bible.`);
    return summarizeGroup(es, g);
}

/** A new background group ("Concert audience", 200, "Ages 20-70, evening dress, 1990s"). */
export function createGroup(args: { name: string; headcount: number; look?: string }): GroupSummary {
    const id = useProjectStore.getState().createBackgroundGroup({ name: args.name, headcount: Number(args.headcount), look: args.look ?? '' });
    const g = groupSummary(id);
    if (g.name !== String(args.name).trim()) throw new Error(`The group "${args.name}" did not save.`);
    return g;
}

/** Add `rows` × `perRow` seats of one section (rows numbered from `firstRow`, default 1). */
export function addSeatsToGroup(args: { groupId: string; section: string; rows: number; perRow: number; firstRow?: number }): {
    group: GroupSummary; added: string[];
} {
    const before = new Set(groupSummary(args.groupId).seats.map((s) => s.id));
    const seats: BackgroundSeat[] = makeSeats({ section: args.section, rows: Number(args.rows), perRow: Number(args.perRow), firstRow: args.firstRow });
    useProjectStore.getState().addBackgroundSeats(args.groupId, seats);
    const group = groupSummary(args.groupId);
    const have = new Set(group.seats.map((s) => s.id));
    const missing = seats.filter((s) => !have.has(s.id));
    if (missing.length) throw new Error(`${missing.length} seat(s) did not save (${missing[0].label}).`);
    return { group, added: seats.filter((s) => !before.has(s.id)).map((s) => s.id) };
}

/** Feature one seat: a principal Bible card linked to the seat (+ prop words, e.g. "violin"). */
export function featureSeat(args: { groupId: string; seatId: string; name: string; prop?: string }): BibleEntity {
    const id = useProjectStore.getState().promoteFromGroup({ groupId: args.groupId, seatId: args.seatId, name: args.name, ...(args.prop ? { prop: args.prop } : {}) });
    const c = entity(id);
    const seat = groupSummary(args.groupId).seats.find((s) => s.id === args.seatId);
    if (!c || c.groupLink?.seatId !== args.seatId || seat?.featured?.id !== id) throw new Error(`${args.name} was not featured — nothing saved.`);
    return c;
}

/** Back to the group: the seat is plain again; the character keeps its card (look, prop, picture). */
export function unfeature(characterId: string): BibleEntity {
    const was = entity(characterId);
    if (!was) throw new Error(`"${characterId}" is not in the Story Bible.`);
    const link = was.groupLink;
    useProjectStore.getState().demoteToGroup(characterId);
    const c = entity(characterId);
    if (!c || c.groupLink) throw new Error(`${was.name} is still featured — the change did not save.`);
    if (link && groupSummary(link.groupId).seats.find((s) => s.id === link.seatId)?.featured) {
        throw new Error(`The seat of ${was.name} is still marked featured.`);
    }
    return c;
}

/* ─── C12: the casting step (break apart ONE section on demand → person cards) ─── */

function seatOf(groupId: string, seatId: string) {
    const s = groupSummary(groupId).seats.find((x) => x.id === seatId);
    if (!s) throw new Error(`${groupSummary(groupId).name} has no seat "${seatId}".`);
    return s;
}

/** Break apart ONE section ("violins-r1"): its seats get person cards; every other seat is untouched. */
export function breakApartSection(args: { groupId: string; sectionId: string }): { section: GroupSection; made: string[] } {
    const before = groupSummary(args.groupId);
    const had = new Set(before.seats.filter((s) => s.card).map((s) => s.id));
    useProjectStore.getState().breakApartGroupSection(args.groupId, args.sectionId);
    const after = groupSummary(args.groupId);
    const section = after.sections.find((s) => s.id === args.sectionId);
    if (!section || section.cards !== section.seatIds.length) throw new Error(`${after.name}: ${args.sectionId} was not broken apart — nothing saved.`);
    return { section, made: section.seatIds.filter((id) => !had.has(id)) };
}

/** Edit one person card's look (plain words). Read back. */
export function setSeatLook(args: { groupId: string; seatId: string; look: string }): GroupSummary['seats'][number] {
    useProjectStore.getState().setBackgroundSeatLook(args.groupId, args.seatId, args.look);
    const s = seatOf(args.groupId, args.seatId);
    if (s.card?.look !== args.look.trim()) throw new Error(`The look of ${s.label} did not save.`);
    return s;
}

/** Feature from a person card = promoteFromGroup (the card's look + picture go into the new principal). */
export function featureFromCard(args: { groupId: string; seatId: string; name: string; prop?: string }): BibleEntity {
    const s = seatOf(args.groupId, args.seatId);
    if (!s.card) {
        const g = groupSummary(args.groupId);
        throw new Error(`${s.label} has no person card yet — Break apart ${sectionOfSeat(s).label} of ${g.name} first.`);
    }
    const c = featureSeat(args);
    if (s.card.pictureKey && c.media?.imageRef !== s.card.pictureKey) throw new Error(`${args.name} is featured but the card picture did not carry over.`);
    return c;
}

/**
 * One person card's portrait — the EXISTING Story Bible picture route (/api/bible-auto-roll on the
 * user's own Google or fal key, the same provider pick as the Bible's Generate button), saved for good
 * with putMediaToBin under MediaKey.bibleSeatImage. COSTLY: one picture per call, never a whole group.
 */
export async function makeSeatPicture(args: { groupId: string; seatId: string; note?: string; engine?: string }): Promise<GroupSummary['seats'][number]> {
    const p = project();
    const g = groupSummary(args.groupId);
    const s = seatOf(args.groupId, args.seatId);
    if (!s.card) throw new Error(`${s.label} has no person card yet — Break apart ${sectionOfSeat(s).label} of ${g.name} first.`);
    const { bibleImageProvider } = await import('@/lib/bible-picture');
    const prov = bibleImageProvider(args.engine); // MONEY-GRID: a named engine runs exactly, or refuses loudly
    if (!prov) throw new Error('Bible pictures need a Google or fal key — add one in Settings → API keys.');
    const look = s.card.look?.trim() || seatCardLook(g, s);
    const cardId = `${g.id}:${s.id}`;
    const { bibleEntitiesToProductionBibles } = await import('@/lib/project-bible-adapter');
    const asCard = { id: cardId, type: 'character', name: s.label, description: look, physicalDescription: look, shotIds: [], source: 'user' } as unknown as BibleEntity;
    const { getProviderConfig, getUserApiKey } = await import('@/lib/providerStore');
    const { DEFAULT_VISUAL_STYLE } = await import('@/lib/imageTypes');
    const body = {
        characters: bibleEntitiesToProductionBibles([asCard]).characters, locations: [], objects: [],
        worldContext: p.name, visualStyle: p.visualStyle ?? DEFAULT_VISUAL_STYLE,
        providerId: prov.providerId, modelId: prov.modelId,
        providerKeys: getProviderConfig(), userApiKey: getUserApiKey(prov.providerId),
        userNote: [`This is one background extra in ${g.name} (${s.label}): ${look}. Draw exactly that one person.`, args.note?.trim()].filter(Boolean).join(' '),
    };
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const res = await fetch('/api/bible-auto-roll', { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(body) });
    if (!res.ok) {
        const err = await res.json().catch(() => ({} as Record<string, string>));
        throw new Error(`The picture for ${s.label} didn't come back: ${err.error || err.message || `HTTP ${res.status}`}`);
    }
    const data = await res.json() as { characters?: { id: string; imageUrl: string | null; error?: string }[] };
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch (e) { console.warn('[casting] usage not recorded', e); }
    const hit = (data.characters ?? []).find((c) => c.id === cardId);
    if (!hit?.imageUrl) throw new Error(`The picture for ${s.label} didn't come back${hit?.error ? `: ${hit.error}` : '.'}`);
    const imgRes = await fetch(hit.imageUrl);
    if (!imgRes.ok) throw new Error(`Made the picture for ${s.label} but couldn't download it (HTTP ${imgRes.status}).`);
    const blob = await imgRes.blob();
    const { MediaKey } = await import('@/lib/schema');
    const mediaKey = MediaKey.bibleSeatImage(p.id, g.id, s.id);
    const { putMediaToBin } = await import('@/lib/bin-media');
    await putMediaToBin(blob, { mediaKey, type: 'bible', label: `${g.name} — ${s.label}`, entityId: g.id, tags: [g.name.trim().toLowerCase(), 'extra'] });
    useProjectStore.getState().setBackgroundSeatPicture(g.id, s.id, mediaKey);
    const after = seatOf(g.id, s.id);
    if (after.card?.pictureKey !== mediaKey) throw new Error(`The picture for ${s.label} was made but did not save to the card.`);
    return after;
}

/* ─── Floor plan (per scene) ─── */

/** The scene's coverage WITH a floor plan. C11: no plan yet → make the default one first (the same
 *  blockScene the Floor plan panel runs on open), so the AD never has to build it by hand. */
function coverageOf(sceneId: string) {
    const s = project().scenes.find((x) => x.id === sceneId);
    if (!s) throw new Error(`That scene is not in this project (${sceneId}).`);
    let cov = project().coverage?.[sceneId];
    if (!cov || !hasRoom(cov.floorPlan)) cov = blockScene(sceneId);
    if (!hasRoom(cov.floorPlan)) throw new Error(`"${s.heading || 'This scene'}" has no floor plan yet.`);
    return cov;
}

/** The group's shaded area on this scene's plan. No points = the default (the far half of the room). */
export const placeGroupArea = undoable('Place a background group', function placeGroupArea(sceneId: string, groupId: string, points?: readonly Point[]): GroupArea {
    groupSummary(groupId);
    const cov = coverageOf(sceneId);
    const want = points && points.length ? points : defaultGroupArea(cov.floorPlan);
    useProjectStore.getState().setCoverageGroupArea(sceneId, groupId, [...want]);
    const after = project().coverage?.[sceneId]?.groupAreas?.[groupId];
    if (!after || after.points.length !== want.length) throw new Error('The shaded area did not save.');
    return after;
});

/** Take the group's area off this scene's plan. */
export const clearGroupArea = undoable("Clear a background group's area", function clearGroupArea(sceneId: string, groupId: string): void {
    coverageOf(sceneId);
    useProjectStore.getState().clearCoverageGroupArea(sceneId, groupId);
    if (project().coverage?.[sceneId]?.groupAreas?.[groupId]) throw new Error('The shaded area is still there.');
});

/** A walk-through for a group: start → end (missing = across the near third of the room),
 *  + the script line (id) during which they cross. */
export const addGroupWalkPath = undoable('Add a walk path', function addGroupWalkPath(sceneId: string, args: { groupId: string; start?: Point; end?: Point; lineId?: string }): WalkPath {
    groupSummary(args.groupId);
    const cov = coverageOf(sceneId);
    const d = defaultWalkPath(cov.floorPlan);
    const id = `path-${crypto.randomUUID()}`;
    useProjectStore.getState().addCoverageWalkPath(sceneId, {
        id, groupId: args.groupId, start: args.start ?? d.start, end: args.end ?? d.end, ...(args.lineId ? { lineId: args.lineId } : {}),
    });
    const after = project().coverage?.[sceneId]?.paths?.find((p) => p.id === id);
    if (!after) throw new Error('The walk path did not save.');
    return after;
});

export const removeGroupWalkPath = undoable('Remove a walk path', function removeGroupWalkPath(sceneId: string, pathId: string): void {
    coverageOf(sceneId);
    useProjectStore.getState().removeCoverageWalkPath(sceneId, pathId);
    if (project().coverage?.[sceneId]?.paths?.some((p) => p.id === pathId)) throw new Error('The walk path is still there.');
});
