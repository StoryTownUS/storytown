/* ═══════════════════════════════════════════════════════════════
   bible-versions — BIBLE CARD VERSIONS (owner 2026-11-26): "What used this coat?"
   ───────────────────────────────────────────────────────────────
   ONE module owns a Story Bible card's picture versions and what used them:
     versionsOf / currentVersionOf   read (an old entry is read as versions, never rewritten on open)
     addVersion                      a NEWLY MADE picture = the next number + the card picture (bible-media persistBibleImage)
     setActiveVersion                "go back": any version becomes the card picture again (the strip's click AND the AD door)
     madeWithVersions                what a make records on its take, at MAKE time (a later switch never rewrites it)
     usedIn / usedInLine             which shots used which version (labels by id: "1A", never a position)
   The active version is simply the one media.imageRef points at — every old reader of imageRef keeps working.
   Text edits never make a version (Q2 = B). Looks (CharacterLook) have no versions yet — main picture only.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, ShotRow, Scene } from '@/lib/schema';
import { storyboardCodeOf } from '@/lib/assistant-director/ad-plain-names';

export interface PictureVersion { v: number; mediaKey: string; madeAt: number; tool?: string }
/** What a made take records about one Bible picture. slot 'main' = the card's main picture (looks: not yet). */
export interface EntityVersionRef { entityId: string; slot: 'main'; version: number; mediaKey?: string }

type Ent = Pick<BibleEntity, 'name' | 'media' | 'updatedAt'>;

export function versionsOf(e: Ent): PictureVersion[] {
    const saved = e.media?.pictureVersions;
    if (saved?.length) return saved;
    // An old entry: its older takes (bible-media's history) then the current picture — read only, never written back here.
    const keys = [...new Set([...(e.media?.imageVersions ?? []), ...(e.media?.imageRef ? [e.media.imageRef] : [])])];
    const meta = e.media?.imageVersionMeta ?? [];
    return keys.map((k, i) => ({ v: i + 1, mediaKey: k, madeAt: meta.find((m) => m.ref === k)?.generatedAt ?? e.updatedAt ?? 0 }));
}

export function currentVersionOf(e: Ent): PictureVersion | null {
    const ref = e.media?.imageRef;
    return ref ? versionsOf(e).find((x) => x.mediaKey === ref) ?? null : null;
}

/** The media patch for a card picture switch: imageRef = the key; imageVersions keeps bible-media's rule (every take
 *  but the current one); the versions list is written in full so its numbers never move again. */
function pointAt(e: Ent, list: PictureVersion[], key: string) {
    const old = e.media?.imageRef;
    const imageVersions = (e.media?.imageVersions ?? []).filter((k) => k !== key);
    if (old && old !== key && !imageVersions.includes(old)) imageVersions.push(old);
    return { pictureVersions: list, imageRef: key, imageVersions };
}

/** A newly MADE picture (MediaKey from putMediaToBin) → the next version, and it becomes the card picture. */
export function addVersion(e: Ent, mediaKey: string, madeAt: number, tool?: string) {
    const list = versionsOf(e);
    if (list.some((x) => x.mediaKey === mediaKey)) return pointAt(e, list, mediaKey);
    return pointAt(e, [...list, { v: (list.at(-1)?.v ?? 0) + 1, mediaKey, madeAt, ...(tool ? { tool } : {}) }], mediaKey);
}

/** "Go back": version `v` becomes the card picture. Nothing is deleted. */
export function setActiveVersion(e: Ent, v: number): ReturnType<typeof pointAt> | { error: string } {
    const list = versionsOf(e);
    const hit = list.find((x) => x.v === v);
    if (!hit) return { error: list.length ? `${e.name} has no version ${v} (it has ${list.map((x) => `v${x.v}`).join(', ')}).` : `${e.name} has no picture yet.` };
    return pointAt(e, list, hit.mediaKey);
}

/** The record a make writes on its take: every Bible entry on the shot that has a picture, at its version NOW. */
export function madeWithVersions(
    entities: readonly BibleEntity[],
    on: { characterIds?: readonly string[]; locationId?: string; propIds?: readonly string[] },
): EntityVersionRef[] {
    const ids = [...new Set([...(on.characterIds ?? []), ...(on.locationId ? [on.locationId] : []), ...(on.propIds ?? [])])];
    return ids.flatMap((id) => {
        const e = entities.find((x) => x.id === id);
        const cur = e ? currentVersionOf(e) : null;
        return cur ? [{ entityId: id, slot: 'main' as const, version: cur.v, mediaKey: cur.mediaKey }] : [];
    });
}

type P = { scenes: readonly Scene[]; shotRows: readonly ShotRow[]; bibleEntities: readonly BibleEntity[] };
export interface ShotRef { id: string; label: string }
export interface UsedIn { total: number; onCurrent: ShotRef[]; onOlder: Array<ShotRef & { version: number }>; notRecorded: ShotRef[] }

/** The current picture take's record (undefined = made before versions were recorded). */
const takeRecord = (s: ShotRow) => s.media?.imageVersionMeta?.find((m) => m.ref === s.media?.imageRef)?.entityVersions;
/** That record's line for this entry (null = not in it). */
const recordOf = (s: ShotRow, entityId: string) => takeRecord(s)?.find((x) => x.entityId === entityId && x.slot === 'main') ?? null;

/** Which shots' CURRENT pictures used this entry — on its current version, an older one, or made before versions were recorded. */
export function usedIn(p: P, entityId: string): UsedIn {
    const e = p.bibleEntities.find((x) => x.id === entityId);
    const out: UsedIn = { total: 0, onCurrent: [], onOlder: [], notRecorded: [] };
    if (!e) return out;
    const cur = currentVersionOf(e), list = versionsOf(e);
    // A recorded take that does NOT name this entry was made without its picture (it had none then) — not "used".
    const shots = p.shotRows.filter((s) => s.media?.imageRef && (recordOf(s, entityId)
        || (!takeRecord(s) && (s.characterIds?.includes(entityId) || s.locationId === entityId || s.propIds?.includes(entityId)))));
    const labelled = shots.map((s) => ({ s, ref: { id: s.id, label: storyboardCodeOf(s.id, p) ?? 'a shot' } })).sort((a, b) => a.ref.label.localeCompare(b.ref.label, undefined, { numeric: true }));
    for (const { s, ref } of labelled) {
        const r = recordOf(s, entityId);
        if (!r) out.notRecorded.push(ref);
        else if (cur && (r.mediaKey ? r.mediaKey === cur.mediaKey : r.version === cur.v)) out.onCurrent.push(ref);
        else out.onOlder.push({ ...ref, version: (r.mediaKey && list.find((x) => x.mediaKey === r.mediaKey)?.v) || r.version });
    }
    out.total = labelled.length;
    return out;
}

/** The card's one quiet line. */
export function usedInLine(u: UsedIn): string {
    if (!u.total) return 'Not used in any shot yet';
    const n = (k: number) => `${k} shot${k === 1 ? '' : 's'}`;
    const parts = [u.onCurrent.length ? `${u.onCurrent.length} on this version` : '', u.onOlder.length ? `${u.onOlder.length} on an older one (${u.onOlder.map((x) => x.label).join(', ')})` : ''].filter(Boolean);
    return `Used in ${n(u.total)}${parts.length ? ` — ${parts.join(', ')}` : ''}${u.notRecorded.length ? ` · ${u.notRecorded.length} made before versions were recorded` : ''}`;
}

/** A Storyboard card's quiet note: "made with an older Leo picture" (null = nothing to say). */
export function olderPictureNote(p: P, shotId: string): string | null {
    const s = p.shotRows.find((x) => x.id === shotId);
    const recs = s?.media?.imageVersionMeta?.find((m) => m.ref === s.media?.imageRef)?.entityVersions ?? [];
    const names = recs.flatMap((r) => {
        const e = p.bibleEntities.find((x) => x.id === r.entityId);
        const cur = e ? currentVersionOf(e) : null;
        return e && cur && (r.mediaKey ? r.mediaKey !== cur.mediaKey : r.version !== cur.v) ? [e.name] : [];
    });
    return names.length ? `made with an older ${names.join(' and ')} picture` : null;
}

/** The SAME usedIn() result in words, for the AD (bibleStatus entry=<name>). Shot names = board codes, never ids. */
export function versionsReport(p: P, entityId: string): string {
    const e = p.bibleEntities.find((x) => x.id === entityId);
    if (!e) return '';
    const list = versionsOf(e), cur = currentVersionOf(e);
    if (!list.length) return 'Picture versions: none yet (no picture).';
    const u = usedIn(p, entityId);
    const names = (xs: ShotRef[]) => (xs.length ? ` (${xs.map((x) => x.label).join(', ')})` : '');
    // True sentence first (coat-versions-2): a shot made before versions were recorded has an UNKNOWN version — never "v1", never "older".
    const counted = [u.onCurrent.length ? `${u.onCurrent.length} on this version${names(u.onCurrent)}` : '',
        u.onOlder.length ? `${u.onOlder.length} on an older one (${u.onOlder.map((x) => `${x.label} on v${x.version}`).join(', ')})` : '',
        u.notRecorded.length ? `${u.notRecorded.length} made before versions were recorded${names(u.notRecorded)} — which picture they used is not known` : ''].filter(Boolean);
    const parts = [
        `Picture versions: ${list.map((x) => `v${x.v}${x.tool ? ` ${x.tool}` : ''}`).join(', ')} — the card shows ${cur ? `v${cur.v}` : 'none of them'}.`,
        !u.total ? 'Not used in any shot yet.' : `Used in ${u.total} shot${u.total === 1 ? '' : 's'}: ${counted.join(', ')}.`,
    ];
    if (u.onOlder.length) parts.push('You may offer to remake the older shots (each remake is its normal make, with its pay card) — never remake one unasked.');
    else if (u.total) parts.push('No shot is known to use an older picture.');
    if (u.notRecorded.length) parts.push('For the shots made before versions were recorded, never say they use v1 or an older picture. Asked to remake "the older ones", first say which picture they used is not known; offer to remake them only as the director\'s explicit choice.');
    return parts.join(' ');
}
