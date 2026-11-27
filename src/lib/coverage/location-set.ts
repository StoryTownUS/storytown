/* ═══════════════════════════════════════════════════════════════
   A location's 3D SET (t_b58d8805, "Build 3D set") — the pure part.

   World Labs Marble turns location pictures into one 3D set. Since t_be48654d (owner 2026-10-31) a build
   sends ONLY the location's Main picture (azimuth 0) + room words built from the Bible card: the 4 side
   pictures made a square box with extra spaces; the Main picture alone kept the room's real shape.

     setPhotosOf      the one picture a build sends (the Main picture) + the words shown before it fires
                      ("Sends: Main picture + description")
     setDescriptionOf the room words sent with it (only what the Bible says + a fixed tail, ≤ 600 chars)
     setStatusWords   the one plain line for the location (building / ready / failed)
     LocationSet3D    what is saved on BibleEntity.set3d
     SET_AZIMUTH / SET_SEND_ORDER / SET_MAX_PHOTOS  the old side-picture send rules — no longer used by a build

   PURE: no React, no store, no network, no randomness. Same input = same answer.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity } from '@/lib/schema';
import type { LocationSide } from './location-sides';
import { isSavedPictureKey } from './scene-location';
import { sceneSettingOf } from './compass';
import { setLibraryRoom } from './room-apply';
import type { LibraryRoom } from './room-library';
import type { SetRoom } from '@/lib/set3d/measure-room';

/** Compass direction → World Labs azimuth (degrees). */
export const SET_AZIMUTH: Readonly<Record<LocationSide, number>> = { north: 0, east: 90, south: 180, west: 270 };

/** Send order: the front and its reverse first (they matter most for the set), then the other two. */
export const SET_SEND_ORDER: readonly LocationSide[] = ['north', 'south', 'east', 'west'];

/** World Labs takes at most 4 pictures. */
export const SET_MAX_PHOTOS = 4;

/** One picture the set is built from. `side: 'main'` = the location's main picture (no sides). */
export interface SetPhoto {
    side: LocationSide | 'main';
    /** The saved picture (MediaKey). A main picture held only as a web address has none. */
    pictureKey?: string;
    /** Only for a main picture with no saved key: its web / data address. Never a blob:. */
    url?: string;
    azimuth: number;
}

export type LocationSetStatus = 'building' | 'ready' | 'failed';

/** Saved on BibleEntity.set3d. Every field a later step (clean plates) needs to load the set in metres. */
export interface LocationSet3D {
    status: LocationSetStatus;
    /** World Labs' job number — saved the moment it exists; a reload resumes THIS job (no second charge). */
    operationId?: string;
    /** The finished world (permanent on World Labs; re-reading it is free). */
    worldId?: string;
    /** https://marble.worldlabs.ai/world/<id> — "Open in Marble". */
    worldUrl?: string;
    /** Splat units → metres. */
    metricScaleFactor?: number;
    /** Lift that puts the floor at y = 0. */
    groundPlaneOffset?: number;
    /** What it was built from. 'main' = the Main picture alone (t_be48654d, every build since). Older builds
     *  saved the list of pictures (side, MediaKey, azimuth) — still loads. */
    builtFrom: 'main' | { side: LocationSide | 'main'; pictureKey?: string; azimuth: number }[];
    /** builtFrom 'main': the Main picture's MediaKey at build time (absent when it was a web address). */
    mainPictureKey?: string;
    /** The room words sent with the picture (setDescriptionOf). */
    description?: string;
    model?: string;
    startedAt: number;
    builtAt?: number;
    /** Plain words when status = failed. */
    error?: string;
    /** t_49edd6c1: the room MEASURED from the collider when the set became ready (metres) = the location's floor plan. */
    room?: SetRoom;
    /** t_49edd6c1: why the room could not be measured (plain words; the set itself is still ready). */
    roomError?: string;
}

/** t_49edd6c1: a location's measured set room as a Ready room source, or null (no ready set / not measured).
 *  Setting: Interior/Exterior when the location's name says INT./EXT., else Interior (a measured room has a ceiling). */
export function locationSetRoom(loc: Pick<BibleEntity, 'id' | 'name'> & { set3d?: LocationSet3D }): LibraryRoom | null {
    const r = loc.set3d?.status === 'ready' ? loc.set3d.room : undefined;
    if (!r || !(r.w > 0 && r.d > 0)) return null;
    const setting = INT_EXT_LEAD.test(String(loc.name ?? '')) ? sceneSettingOf(loc.name) : 'interior';
    return setLibraryRoom({ locationId: loc.id, w: r.w, d: r.d, setting, read: r.read });
}

export interface SetPhotoPick {
    photos: SetPhoto[];
    /** "Sends: Main picture + description" / "" (nothing to send). */
    words: string;
    /** Why nothing can be sent (no sides, no main picture). */
    missing?: string;
}

/** What the line says a build sends (t_be48654d). */
export const SET_SENDS_WORDS = 'Sends: Main picture + description';

const WEB_OR_DATA = /^(https?:|data:)/i;

/** The picture a build sends: ALWAYS the location's Main picture, alone, at azimuth 0 (t_be48654d, owner
 *  2026-10-31: side pictures made World Labs build a square box with extra rooms; the Main picture alone
 *  kept the real shape). `media.sideRefs` are ignored. The saved MediaKey first; else an http/data address
 *  (imageRef or the old imageUrl). A blob: address is never read (it dies with the tab). */
export function setPhotosOf(loc: Pick<BibleEntity, 'name' | 'media' | 'imageUrl'>): SetPhotoPick {
    const key = loc.media?.imageRef;
    if (key && isSavedPictureKey(key)) return { photos: [{ side: 'main', pictureKey: key, azimuth: 0 }], words: SET_SENDS_WORDS };
    const url = (key && WEB_OR_DATA.test(key) ? key : undefined) ?? (loc.imageUrl && WEB_OR_DATA.test(loc.imageUrl) ? loc.imageUrl : undefined);
    if (url) return { photos: [{ side: 'main', url, azimuth: 0 }], words: SET_SENDS_WORDS };
    return { photos: [], words: '', missing: `${loc.name} has no Main picture yet — pick or make one first, then build the 3D set.` };
}

/** The fixed last sentence of every set description. */
export const SET_DESCRIPTION_TAIL = 'One continuous space; nothing beyond what the picture shows.';
/** The longest description we send (the route allows 2,000; short words keep the picture the boss). */
export const SET_DESCRIPTION_MAX = 600;

const INT_EXT_LEAD = /^\s*(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.?|EXT\.?)\s+/i;

/** One clean sentence: spaces squeezed, a full stop added if it has no end mark. '' stays ''. */
function sentence(text: string | undefined): string {
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return /[.!?…]$/.test(t) ? t : `${t}.`;
}

/** The room words sent WITH the Main picture (t_be48654d). Built ONLY from what the Bible location says:
 *  Interior/Exterior (only when the name says INT./EXT. — never guessed), its name (without INT./EXT. and the
 *  time of day), its description, its look words (architectural style, atmosphere), then the fixed tail.
 *  No sizes, rooms or objects are added. Max SET_DESCRIPTION_MAX characters: the middle is cut at a word with
 *  "…", the tail always stays. PURE. */
export function setDescriptionOf(loc: Pick<BibleEntity, 'name'> & Partial<Pick<BibleEntity, 'description' | 'architecturalStyle' | 'atmosphere'>>): string {
    const raw = String(loc.name ?? '').trim();
    const lead = INT_EXT_LEAD.exec(raw)?.[1];
    const setting = !lead ? '' : sceneSettingOf(raw) === 'exterior' ? 'Exterior' : 'Interior';
    const name = raw.replace(INT_EXT_LEAD, '').replace(/\s+[-–—]\s+[^-–—]*$/, '').replace(/[.\s]+$/, '').trim();
    const head = name ? sentence(setting ? `${setting}: ${name}` : name) : setting ? `${setting}.` : '';
    const parts: string[] = [];
    for (const p of [loc.description, loc.architecturalStyle, loc.atmosphere].map(sentence)) {
        if (p && !parts.some((q) => q.toLowerCase() === p.toLowerCase())) parts.push(p);
    }
    let body = [head, ...parts].filter(Boolean).join(' ');
    const room = SET_DESCRIPTION_MAX - SET_DESCRIPTION_TAIL.length - 1;          // 1 = the space before the tail
    if (body.length > room) {
        const cut = body.slice(0, room - 1);                                     // 1 = the "…"
        const atWord = cut.lastIndexOf(' ');
        body = `${(atWord > 0 ? cut.slice(0, atWord) : cut).replace(/[\s,;:.]+$/, '')}…`;
    }
    return body ? `${body} ${SET_DESCRIPTION_TAIL}` : SET_DESCRIPTION_TAIL;
}

/** The one plain status line for a location's set ('' = never built). */
export function setStatusWords(set: LocationSet3D | undefined): string {
    if (!set) return '';
    if (set.status === 'building') return 'Building 3D set… (about 6 minutes — you can keep working)';
    if (set.status === 'ready') {
        // t_49edd6c1: the measured room (= the location's floor plan) or, loudly, why it could not be measured
        if (set.roomError) return `3D set ready — floor plan not measured: ${set.roomError}`;
        if (set.room) return `3D set ready · floor plan ${Math.round(set.room.w * 10) / 10} × ${Math.round(set.room.d * 10) / 10} m`;
        return '3D set ready';
    }
    return `3D set failed: ${set.error || 'no reason given'}`;
}

/** A failed build that can be picked up again for free (World Labs already has the job or the world). */
export function setCanResumeFree(set: LocationSet3D | undefined): boolean {
    return !!set && set.status !== 'ready' && !!(set.worldId || set.operationId);
}
