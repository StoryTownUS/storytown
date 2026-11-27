/* ═══════════════════════════════════════════════════════════════
   Coverage C10: background performers in the Story Bible (plan §20 + owner notes 2026-10-27).

   A background GROUP is a Bible character with castKind 'background-group': a name
   ("Orchestra"), a headcount, a look (plain words: ages, wardrobe, era), the usual Bible
   picture (media.imageRef, a MediaKey) and SEATS with stable ids ("violins-r2-s3").

   Promote = one seat becomes a featured principal (own Bible card, own look + prop, own
   floor-plan dot) WITHOUT leaving the group: the seat stays, marked featured, and every
   neighbour stays identical. Demote = unlink only; the character keeps all its data.

   C12 (casting step): a group is a FOLDER of people. A section ("Violins, row 1") breaks
   apart ON DEMAND into person cards on its seats ({ look, pictureKey }): each extra gets a
   fixed face. Never all seats at once (pictures cost money). Feature from a card carries its
   look + picture into the new principal. The group's own picture stays the background layer.

   PURE: no React, no store, no clock, no random ids — the caller passes `now` and ids.
   Every op returns a NEW entity list and throws a plain-words Error on a bad id.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';

export type CastKind = 'principal' | 'background-group';

/** One seat / position in a group. `featuredId` = the principal featured from it (Bible id). */
export interface BackgroundSeat {
    id: string;
    label: string;
    featuredId?: string;
    /** C12: the person card made by "Break apart" (missing = still just a seat in the crowd). */
    card?: SeatCard;
}

/** C12: one extra's own card. `pictureKey` = a saved media key (putMediaToBin), never a blob:/data: URL. */
export interface SeatCard {
    look?: string;
    pictureKey?: string;
}

export interface GroupLink {
    groupId: string;
    seatId: string;
}

/** Missing castKind = principal, except the old deep-extraction crowd flag (isGroup). */
/* ─── Cast tiers (owner 2026-10-30): principal · supporting · background ───
   A tier is for ONE person with a face. A crowd is a different kind of extra: a background GROUP above. */
export type CastTier = 'principal' | 'supporting' | 'background';
export const CAST_TIERS: readonly CastTier[] = ['principal', 'supporting', 'background'];
/** The words the app shows (the film-crew words). */
export const CAST_TIER_WORDS: Readonly<Record<CastTier, string>> = { principal: 'Principal', supporting: 'Supporting', background: 'Background' };

/** Upper-case cue names of everyone who SPEAKS in these screenplay lines ("SAL (O.S.)" → "SAL"). */
export function speakingNames(lines: readonly { type: string; text?: string | null }[]): Set<string> {
    const out = new Set<string>();
    lines.forEach((l, i) => {
        if (l.type !== 'character') return;
        const next = lines[i + 1];
        if (next && (next.type === 'dialogue' || next.type === 'parenthetical')) out.add(cueOf(l.text ?? ''));
    });
    return out;
}
const cueOf = (t: string) => t.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/** A person's tier: the director's pick when set; else the script's guess — speaks → principal, silent →
 *  background. No speaking parts in the script at all (no script yet) → principal (nothing to judge by). */
export function castTierOf(
    e: Pick<BibleEntity, 'castTier' | 'name'> & { id?: string },
    spoken: ReadonlySet<string>,
    /** KLOTHO-A: on-screen ('present') tech-line counts (`screenLineCounts(project.scenes).present`). When the film has
     *  them, a silent person on screen in at least half as many lines as the busiest is a principal too (the conductor
     *  who never speaks is not hidden as Background). Voice-only people have no tier — callers list them as Voices. */
    onScreenLines?: ReadonlyMap<string, number>,
): CastTier {
    if (e.castTier) return e.castTier;
    if (onScreenLines?.size && e.id) {
        const n = onScreenLines.get(e.id) ?? 0, top = Math.max(...onScreenLines.values());
        if (n > 0 && n * 2 >= top) return 'principal';
    }
    if (spoken.size === 0) return 'principal';
    return spoken.has(cueOf(e.name ?? '')) ? 'principal' : 'background';
}

export function castKindOf(e: Pick<BibleEntity, 'castKind' | 'isGroup'>): CastKind {
    return e.castKind ?? (e.isGroup ? 'background-group' : 'principal');
}

export function isBackgroundGroup(e: Pick<BibleEntity, 'castKind' | 'isGroup'>): boolean {
    return castKindOf(e) === 'background-group';
}

/** Every background group (character cards), in id order. */
export function backgroundGroups(entities: readonly BibleEntity[]): BibleEntity[] {
    return entities.filter((e) => e.type === 'character' && isBackgroundGroup(e))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/* ─── Seats ─── */

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** "Violins", 2, 3 → "violins-r2-s3". Same words = same id, always. */
export function seatId(section: string, row: number, seat: number): string {
    const s = slug(section);
    if (!s) throw new Error('A seat needs a section name (e.g. "Violins").');
    return `${s}-r${row}-s${seat}`;
}

/** "Violins", 2, 3 → "Violins, row 2, seat 3". */
export function seatLabel(section: string, row: number, seat: number): string {
    return `${section.trim()}, row ${row}, seat ${seat}`;
}

const wholeAtLeast1 = (n: number) => Number.isInteger(n) && n >= 1;

/** A block of seats: rows × seats per row, rows numbered from `firstRow` (default 1). */
export function makeSeats(args: { section: string; rows: number; perRow: number; firstRow?: number }): BackgroundSeat[] {
    const section = String(args.section ?? '').trim();
    if (!slug(section)) throw new Error('Seats need a section name (e.g. "Violins").');
    const first = args.firstRow ?? 1;
    if (!wholeAtLeast1(args.rows) || !wholeAtLeast1(args.perRow) || !wholeAtLeast1(first)) {
        throw new Error('Rows and seats per row must be whole numbers, 1 or more.');
    }
    if (args.rows * args.perRow > 2000) throw new Error('That is more than 2000 seats — add them a section at a time.');
    const out: BackgroundSeat[] = [];
    for (let r = first; r < first + args.rows; r++) {
        for (let s = 1; s <= args.perRow; s++) out.push({ id: seatId(section, r, s), label: seatLabel(section, r, s) });
    }
    return out;
}

/* ─── Create / edit a group ─── */

export function createBackgroundGroup(args: { id: string; name: string; headcount: number; look: string; now: number }): BibleEntity {
    const name = String(args.name ?? '').trim();
    if (!args.id) throw new Error('A background group needs an id.');
    if (!name) throw new Error('A background group needs a name (e.g. "Concert audience").');
    if (!wholeAtLeast1(args.headcount)) throw new Error('Say how many people are in the group (a whole number, 1 or more).');
    const look = String(args.look ?? '').trim();
    return {
        id: args.id, type: 'character', name, description: look, shotIds: [], source: 'user',
        castKind: 'background-group', headcount: args.headcount, look, seats: [],
        createdAt: args.now, updatedAt: args.now,
    };
}

function findGroup(entities: readonly BibleEntity[], groupId: string): BibleEntity {
    const g = entities.find((e) => e.id === groupId);
    if (!g) throw new Error(`There is no background group "${groupId}" in the Story Bible.`);
    if (!isBackgroundGroup(g)) throw new Error(`${g.name} is not a background group.`);
    return g;
}

/** Add seats to a group. A seat id it already has is KEPT as it is (label, featured mark):
 *  seat ids are stable facts. Headcount grows to fit the seats, never shrinks. */
export function addSeats(entities: readonly BibleEntity[], groupId: string, seats: readonly BackgroundSeat[], now: number): BibleEntity[] {
    const g = findGroup(entities, groupId);
    const have = g.seats ?? [];
    const known = new Set(have.map((s) => s.id));
    const fresh: BackgroundSeat[] = [];
    for (const s of seats) {
        if (!s.id) throw new Error('Every seat needs an id.');
        if (known.has(s.id)) continue;
        known.add(s.id);
        fresh.push({ id: s.id, label: s.label || s.id });
    }
    if (fresh.length === 0) return [...entities];
    const all = [...have, ...fresh];
    return entities.map((e) => (e.id === groupId
        ? { ...e, seats: all, headcount: Math.max(e.headcount ?? 0, all.length), updatedAt: now }
        : e));
}

/** The principal featured from this seat, or null. */
export function featuredMemberOf(entities: readonly BibleEntity[], groupId: string, seat: string): BibleEntity | null {
    const s = (entities.find((e) => e.id === groupId)?.seats ?? []).find((x) => x.id === seat);
    if (!s?.featuredId) return null;
    return entities.find((e) => e.id === s.featuredId) ?? null;
}

/* ─── Promote / demote ─── */

export interface PromoteArgs {
    groupId: string;
    seatId: string;
    /** Name for the new principal (ignored when re-linking an existing character). */
    name: string;
    /** Bible id for the new principal; if a character with this id exists (un-linked), it is re-linked. */
    characterId: string;
    prop?: string;
    now: number;
}

/**
 * Feature one member of a group: a principal Bible character linked { groupId, seatId }.
 * The seat stays in the group, marked featured; every other seat and entity is unchanged.
 */
export function promoteFromGroup(entities: readonly BibleEntity[], a: PromoteArgs): BibleEntity[] {
    const g = findGroup(entities, a.groupId);
    const seat = (g.seats ?? []).find((s) => s.id === a.seatId);
    if (!seat) throw new Error(`${g.name} has no seat "${a.seatId}".`);
    // A featured mark whose character was deleted from the Bible no longer holds the seat.
    if (seat.featuredId && entities.some((e) => e.id === seat.featuredId)) {
        const who = entities.find((e) => e.id === seat.featuredId)!.name;
        throw new Error(`${seat.label} is already featured (${who}).`);
    }
    if (!a.characterId) throw new Error('The featured performer needs an id.');
    const link: GroupLink = { groupId: g.id, seatId: seat.id };
    const prop = a.prop?.trim();
    const existing = entities.find((e) => e.id === a.characterId);

    let person: BibleEntity;
    if (existing) {
        if (existing.type !== 'character' || isBackgroundGroup(existing)) throw new Error(`${existing.name} is not a single character.`);
        if (existing.groupLink) throw new Error(`${existing.name} is already featured from a group — demote them first.`);
        person = { ...existing, groupLink: link, ...(prop ? { prop } : {}), updatedAt: a.now };
    } else {
        const name = String(a.name ?? '').trim();
        if (!name) throw new Error('Give the featured performer a name.');
        // C12: a person card (broken apart) carries its OWN look + picture into the principal.
        // One Story Bible / H-RUN-66: never the group's text or the seat's place ("Counter, row 1, seat 3,
        // Diner Regulars. Truckers…") — the seat + group live in groupLink; the entry starts clean.
        const cardLook = seat.card?.look?.trim();
        const pic = seat.card?.pictureKey;
        person = {
            id: a.characterId, type: 'character', name,
            description: '',
            shotIds: [], source: 'user', castKind: 'principal', groupLink: link,
            ...(cardLook ? { physicalDescription: cardLook } : {}),
            ...(pic ? { media: { imageRef: pic } } : {}),
            ...(prop ? { prop } : {}), createdAt: a.now, updatedAt: a.now,
        };
    }
    const next = entities.map((e) => {
        if (e.id === g.id) {
            return { ...e, seats: (e.seats ?? []).map((s) => (s.id === seat.id ? { ...s, featuredId: person.id } : s)), updatedAt: a.now };
        }
        return e.id === person.id ? person : e;
    });
    return existing ? next : [...next, person];
}

/** Back to the group: the seat loses its featured mark, the character loses ONLY its link. */
export function demoteToGroup(entities: readonly BibleEntity[], characterId: string, now: number): BibleEntity[] {
    const c = entities.find((e) => e.id === characterId);
    if (!c) throw new Error(`"${characterId}" is not in the Story Bible.`);
    if (!c.groupLink) throw new Error(`${c.name} is not featured from a group.`);
    const { groupId, seatId: sid } = c.groupLink;
    return entities.map((e) => {
        if (e.id === characterId) {
            const { groupLink: _gone, ...rest } = e;
            return { ...rest, updatedAt: now };
        }
        if (e.id === groupId && (e.seats ?? []).some((s) => s.id === sid && s.featuredId === characterId)) {
            return {
                ...e,
                seats: (e.seats ?? []).map((s) => {
                    if (s.id !== sid) return s;
                    const { featuredId: _f, ...bare } = s;
                    return bare;
                }),
                updatedAt: now,
            };
        }
        return e;
    });
}

/* ─── C12: the casting step (sections → person cards, on demand) ─── */

export interface GroupSection {
    /** "violins-r1" — the seat ids minus their "-s<n>" end (an odd seat id = its own section). */
    id: string;
    /** "Violins, row 1". */
    label: string;
    seatIds: string[];
    /** How many of its seats already have a person card. */
    cards: number;
}

const SEAT_ID_RE = /^(.+-r\d+)-s\d+$/;
const SEAT_LABEL_RE = /^(.+), seat \d+$/;

/** The section a seat sits in (from its stable id; same seat = same section, always). */
export function sectionOfSeat(seat: Pick<BackgroundSeat, 'id' | 'label'>): { id: string; label: string } {
    const m = seat.id.match(SEAT_ID_RE);
    if (!m) return { id: seat.id, label: seat.label || seat.id };
    return { id: m[1], label: seat.label.match(SEAT_LABEL_RE)?.[1] ?? m[1] };
}

/** The group as a folder: its sections in seat order, each listing its seat ids. */
export function groupSections(g: Pick<BibleEntity, 'seats'>): GroupSection[] {
    const out = new Map<string, GroupSection>();
    for (const s of g.seats ?? []) {
        const sec = sectionOfSeat(s);
        const have = out.get(sec.id) ?? { id: sec.id, label: sec.label, seatIds: [], cards: 0 };
        have.seatIds.push(s.id);
        if (s.card) have.cards++;
        out.set(sec.id, have);
    }
    return [...out.values()];
}

/** The starting look of a broken-apart seat: the seat + the group look ("Violins, row 1, seat 3 of Orchestra. Black dress"). */
export function seatCardLook(g: Pick<BibleEntity, 'name' | 'look'>, seat: Pick<BackgroundSeat, 'label'>): string {
    const look = g.look?.trim();
    return `${seat.label} of ${g.name}.${look ? ` ${look}` : ''}`;
}

function withSeat(entities: readonly BibleEntity[], groupId: string, seatId: string, now: number,
    fn: (s: BackgroundSeat, g: BibleEntity) => BackgroundSeat): BibleEntity[] {
    const g = findGroup(entities, groupId);
    const seat = (g.seats ?? []).find((s) => s.id === seatId);
    if (!seat) throw new Error(`${g.name} has no seat "${seatId}".`);
    const next = fn(seat, g);
    return entities.map((e) => (e.id === g.id
        ? { ...e, seats: (e.seats ?? []).map((s) => (s.id === seatId ? next : s)), updatedAt: now }
        : e));
}

/**
 * Break apart ONE section: every seat in it without a card gets a person card (look from the
 * group look + seat). Seats that already have a card keep it; no other seat changes.
 */
export function breakApartSection(entities: readonly BibleEntity[], groupId: string, sectionId: string, now: number): BibleEntity[] {
    const g = findGroup(entities, groupId);
    const sec = groupSections(g).find((s) => s.id === sectionId);
    if (!sec) throw new Error(`${g.name} has no section "${sectionId}" (sections look like "violins-r1").`);
    if (sec.cards === sec.seatIds.length) return [...entities];
    const ids = new Set(sec.seatIds);
    return entities.map((e) => (e.id === g.id
        ? { ...e, seats: (e.seats ?? []).map((s) => (ids.has(s.id) && !s.card ? { ...s, card: { look: seatCardLook(g, s) } } : s)), updatedAt: now }
        : e));
}

const needCard = (g: BibleEntity, s: BackgroundSeat) =>
    new Error(`${s.label} has no person card yet — Break apart ${sectionOfSeat(s).label} of ${g.name} first.`);

/** Edit one person card's look (plain words). */
export function setSeatLook(entities: readonly BibleEntity[], groupId: string, seatId: string, look: string, now: number): BibleEntity[] {
    const text = String(look ?? '').trim();
    if (!text) throw new Error('Say how this person looks (a few plain words).');
    return withSeat(entities, groupId, seatId, now, (s, g) => {
        if (!s.card) throw needCard(g, s);
        return { ...s, card: { ...s.card, look: text } };
    });
}

/** A saved media key, never a passing browser address. */
export function isDurablePictureKey(key: string): boolean {
    return !!key && !/^(blob:|data:|https?:)/i.test(key);
}

/** Set one person card's picture: a SAVED media key only (putMediaToBin). */
export function setSeatPicture(entities: readonly BibleEntity[], groupId: string, seatId: string, pictureKey: string, now: number): BibleEntity[] {
    const key = String(pictureKey ?? '').trim();
    if (!isDurablePictureKey(key)) throw new Error('That picture is not saved yet (it must be saved to the Bin first, not a passing web or blob address).');
    return withSeat(entities, groupId, seatId, now, (s, g) => {
        if (!s.card) throw needCard(g, s);
        return { ...s, card: { ...s.card, pictureKey: key } };
    });
}
