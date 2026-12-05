/* ═══════════════════════════════════════════════════════════════
   A location's 3D SET — the actions (t_b58d8805, "Build 3D set"). ONE function, TWO doors:
   the Story Bible's "Build 3D set" line under the main picture (LocationSetLine in BibleStudio) and the AD tool
   buildLocationSet3D (ad-coverage-tools) both call buildLocationSet.

     readLocationSet       the set's status + what a build would send ("Sends: Main picture + description"). Changes nothing.
     buildLocationSet      start (or resume) the build: the Main picture (azimuth 0) + setDescriptionOf as the route's
                           textPrompt (t_be48654d; side pictures are never sent). Returns as soon as World Labs has the job and its
                           operationId is SAVED on the location; the rest runs in the background (minutes).
                           Already building → does nothing, returns the status. Ready → refuses unless rebuild.
     resumeLocationSetBuilds  after a reload: picks up every saved build (same operationId → no second charge)
     waitForLocationSet    the background run's promise (tests / the AD can await it)

   COSTLY: a fresh build = one World Labs world (credits). Resume = free. Key = the user's World Labs key
   (getProviderConfig().worldlabsKey) — never process.env. The finished files are downloaded through
   /api/proxy-media and saved with putMediaToBin + MediaKey.bibleWorldPart: the signed CDN addresses are never saved.
   Identity: location id. Pure part: lib/coverage/location-set.ts.
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import { useProjectStore } from '@/stores/project-store';
import type { BibleEntity } from '@/lib/schema';
import {
    setCanResumeFree, setDescriptionOf, setPhotosOf, setStatusWords, type LocationSet3D, type SetPhoto,
} from '@/lib/coverage/location-set';
import { plainPlaceName } from '@/lib/coverage/scene-location';
import { getProviderConfig } from '@/lib/providerStore';
import { measureRoom, type SetRoom } from '@/lib/set3d/measure-room';
import { parseRoomAnswer, type RoomAnswer } from '@/lib/set3d/room-landmarks';
import { bell } from '@/stores/error-log-store';

export const NEED_WORLDLABS_KEY = 'Add your World Labs key in Settings → Keys';

function project() {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    return p;
}

function locationOf(locationId: string): BibleEntity {
    const loc = project().bibleEntities.find((e) => e.id === locationId);
    if (!loc) throw new Error(`There is no location "${locationId}" in the Story Bible.`);
    if (loc.type !== 'location') throw new Error(`"${loc.name}" is not a location.`);
    return loc;
}

function saveSet(locationId: string, set: LocationSet3D, media?: Partial<NonNullable<BibleEntity['media']>>) {
    const loc = locationOf(locationId);
    useProjectStore.getState().updateBibleEntity(locationId, {
        set3d: set,
        ...(media ? { media: { ...(loc.media ?? {}), ...media } } : {}),
    });
    const back = locationOf(locationId).set3d;
    if (back?.status !== set.status || back?.operationId !== set.operationId) {
        throw new Error(`The 3D set status of ${loc.name} did not save.`);
    }
}

/** One location's set, as plain facts. */
export interface LocationSetView {
    locationId: string;
    name: string;
    set?: LocationSet3D;
    /** The one plain line ("Building 3D set…", "3D set ready", "3D set failed: …"). '' = never built. */
    status: string;
    /** What a build would send ("Sends: Main picture + description"). */
    sends: string;
    /** Why a build can't start (no pictures). */
    missing?: string;
    /** This tab is running the background job right now. */
    running: boolean;
}

/** A Story Bible location by its id or its name ("Rosie's Bar", "INT. ROSIE'S BAR - NIGHT"). Throws in plain words.
 *  (Moved here from the retired location-side-actions.ts, t_673ac818 — the AD's set tools use it.) */
export function locationIdOf(arg: unknown): string {
    const want = String(arg ?? '').trim();
    if (!want) throw new Error('Which location? Say its name as it is in the Story Bible.');
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('No project open.');
    const locs = p.bibleEntities.filter((e) => e.type === 'location');
    const byId = locs.find((e) => e.id === want);
    if (byId) return byId.id;
    const exact = locs.filter((e) => e.name.trim().toLowerCase() === want.toLowerCase());
    const hits = exact.length ? exact : locs.filter((e) => plainPlaceName(e.name) === plainPlaceName(want));
    if (hits.length === 1) return hits[0].id;
    if (hits.length > 1) throw new Error(`More than one location is called "${want}": ${hits.map((h) => `${h.name} (${h.id})`).join(', ')}. Say which by its id.`);
    throw new Error(`There is no location "${want}" in the Story Bible.${locs.length ? ` Locations: ${locs.map((l) => l.name).join(', ')}.` : ''}`);
}

/** The set's status + what a build would send. Changes nothing. */
export function readLocationSet(locationId: string): LocationSetView {
    const loc = locationOf(locationId);
    const pick = setPhotosOf(loc);
    return {
        locationId: loc.id, name: loc.name, set: loc.set3d, status: setStatusWords(loc.set3d),
        sends: pick.words, ...(pick.missing ? { missing: pick.missing } : {}), running: RUNS.has(loc.id),
    };
}

/* ── the background runs, by location id (one per location per tab) ── */
const RUNS = new Map<string, Promise<LocationSetView>>();

/** The background run of a location's build (undefined = none in this tab). */
export function waitForLocationSet(locationId: string): Promise<LocationSetView> | undefined {
    return RUNS.get(locationId);
}

function worldlabsKey(): string {
    // BYOK: the user's key bag only.
    const k = getProviderConfig().worldlabsKey;
    if (!k || !k.trim()) throw new Error(NEED_WORLDLABS_KEY);
    return k.trim();
}

async function blobToDataUrl(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`;
}

async function photoDataUrl(loc: BibleEntity, p: SetPhoto): Promise<string> {
    // a build only ever sends the Main picture (t_be48654d); an older saved photo list still names its picture plainly
    const what = p.side === 'main' ? 'Main picture' : 'saved picture';
    if (p.pictureKey) {
        const { getMedia } = await import('@/lib/media-store');
        const blob = await getMedia(p.pictureKey);
        if (!blob) throw new Error(`The ${what} of ${loc.name} is missing from this computer — make or upload it again.`);
        return blobToDataUrl(blob);
    }
    if (p.url?.startsWith('data:')) return p.url;
    const res = await fetch(p.url!);
    if (!res.ok) throw new Error(`Could not read the ${what} of ${loc.name} (HTTP ${res.status}).`);
    return blobToDataUrl(await res.blob());
}

interface RouteReply {
    status: number;
    json: {
        operationId?: string; worldId?: string; worldUrl?: string; worldStatus?: 'ready' | 'pending' | 'failed';
        spzUrls?: { '500k'?: string; '100k'?: string; full_res?: string }; colliderUrl?: string; panoUrl?: string;
        metricScaleFactor?: number; groundPlaneOffset?: number; model?: string; creditsUsed?: number; error?: string;
    };
}

async function callRoute(body: Record<string, unknown>): Promise<RouteReply> {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const res = await fetch('/api/worldlabs-generate', {
        method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(body),
    });
    let json: RouteReply['json'];
    try { json = await res.json(); } catch { json = { error: `World Labs answered with no readable reply (HTTP ${res.status}).` }; }
    return { status: res.status, json };
}

/** How many route calls (each polls ~2 minutes server-side) before we stop and say "check again". */
const MAX_WAITS = 8;

/**
 * Start (or resume) the 3D set of a location. Returns once the job's operationId is SAVED on the location;
 * the build finishes in the background (see waitForLocationSet). Pressing again while it builds does nothing
 * but return the status. A ready set is rebuilt only with `rebuild: true` (it costs credits — the button asks first).
 */
export async function buildLocationSet(args: { locationId: string; rebuild?: boolean }): Promise<LocationSetView> {
    const loc = locationOf(args.locationId);
    const id = loc.id;
    if (RUNS.has(id)) return readLocationSet(id);                         // already building here: status only
    const key = worldlabsKey();                                          // loud before anything else
    const prev = loc.set3d;
    if (prev?.status === 'ready' && !args.rebuild) {
        throw new Error(`${loc.name} already has a 3D set. Say "rebuild" to make a new one (it costs World Labs credits).`);
    }
    if (!args.rebuild && setCanResumeFree(prev)) {                       // same job → free
        startRun(id, key, prev!);
        return readLocationSet(id);
    }
    const pick = setPhotosOf(loc);                                       // the Main picture only (never imageUrl's blob:)
    if (!pick.photos.length) throw new Error(pick.missing!);
    const main = pick.photos[0];
    const description = setDescriptionOf(loc);
    const images = [{ azimuth: main.azimuth, dataUrl: await photoDataUrl(loc, main) }];
    const set: LocationSet3D = {
        status: 'building', startedAt: Date.now(), builtFrom: 'main',
        ...(main.pictureKey ? { mainPictureKey: main.pictureKey } : {}), description,
    };
    const r = await callRoute({ locationId: id, images, textPrompt: description, worldlabsKey: key, submitOnly: true });
    if (!r.json.operationId) {
        const why = r.json.error || `World Labs did not take the job (HTTP ${r.status}).`;
        failSet(id, { ...set, status: 'failed', error: why });
        throw new Error(`3D set for ${loc.name} failed: ${why}`);
    }
    saveSet(id, { ...set, operationId: r.json.operationId });            // saved BEFORE any waiting
    startRun(id, key, locationOf(id).set3d!);
    return readLocationSet(id);
}

/* ── t_49edd6c1: the room MEASURED from the set's collider = the location's floor plan ── */

const MEASURING = new Map<string, Promise<SetRoom>>();

/** Measure a ready set's room from its collider (in the Bin: media.colliderRef) and save it on set3d.room.
 *  Called when a set becomes ready; also by Coverage for a set made before this existed. A failure is saved on
 *  set3d.roomError, rung on the bell, and thrown (loud — never a silent default size). One run per location. */
export function measureLocationSetRoom(locationId: string): Promise<SetRoom> {
    const running = MEASURING.get(locationId);
    if (running) return running;
    const run = (async () => {
        const loc = locationOf(locationId);
        const set = loc.set3d;
        try {
            if (set?.status !== 'ready') throw new Error('the 3D set is not ready yet.');
            const key = loc.media?.colliderRef;
            if (!key) throw new Error('the set has no collision mesh saved — press Rebuild (it costs credits) or set the size by hand.');
            const { getMedia } = await import('@/lib/media-store');
            const blob = await getMedia(key);
            if (!blob) throw new Error('its collision mesh is missing from this computer — set the size by hand.');
            const m = measureRoom(await blob.arrayBuffer(), set);
            const room: SetRoom = { w: m.w, d: m.d, h: m.h, camX: m.camX, camY: m.camY };
            saveSet(locationId, { ...(locationOf(locationId).set3d ?? set), room, roomError: undefined });
            const back = locationOf(locationId).set3d?.room;
            if (!back || back.w !== room.w || back.d !== room.d) throw new Error('the measured room did not save on the location.');
            return room;
        } catch (err) {
            const why = err instanceof Error ? err.message : String(err);
            const now = locationOf(locationId).set3d;
            if (now) {
                const { room: _old, ...rest } = now;
                void _old;
                saveSet(locationId, { ...rest, roomError: why });
            }
            bell(`${loc.name}: the floor plan could not be measured from the 3D set — ${why}`, 'error', undefined, '3D set');
            throw new Error(`The floor plan of ${loc.name} could not be measured from its 3D set: ${why}`);
        }
    })().finally(() => { MEASURING.delete(locationId); });
    MEASURING.set(locationId, run);
    return run;
}

/* ── t_6e5c9cf8 "Read the room": the set's panorama + height map → the room reader (one AI call, the user's keys) ── */

const READING = new Map<string, Promise<{ answer: RoomAnswer; room: SetRoom }>>();

/** Ask the room reader what is in a ready, measured set: draws the two pictures (the panorama from the Bin's
 *  media.panoramaRef, the height map from media.colliderRef), sends them with the measured room, returns the
 *  checked answer + the room it was read FOR. Saves nothing (readRoomFromSet writes the plans). Loud, plain words.
 *  One run per location at a time. */
export function askRoomReader(locationId: string): Promise<{ answer: RoomAnswer; room: SetRoom }> {
    const running = READING.get(locationId);
    if (running) return running;
    const run = (async () => {
        const loc = locationOf(locationId);
        const set = loc.set3d;
        if (set?.status !== 'ready') throw new Error(`The 3D set of ${loc.name} is not ready yet.`);
        const room = set.room;
        if (!room) throw new Error(`The floor plan of ${loc.name} has not been measured from its 3D set yet.`);
        const { getMedia } = await import('@/lib/media-store');
        if (!loc.media?.panoramaRef) throw new Error(`The 3D set of ${loc.name} has no 360° panorama saved — press Rebuild (it costs credits).`);
        if (!loc.media?.colliderRef) throw new Error(`The 3D set of ${loc.name} has no collision mesh saved — press Rebuild (it costs credits).`);
        const [pano, collider] = await Promise.all([getMedia(loc.media.panoramaRef), getMedia(loc.media.colliderRef)]);
        if (!pano) throw new Error(`The 360° panorama of ${loc.name} is missing from this computer.`);
        if (!collider) throw new Error(`The collision mesh of ${loc.name} is missing from this computer.`);
        const { heightMapPicture, panoramaPicture } = await import('@/lib/set3d/room-pictures');
        const heightMap = heightMapPicture(await collider.arrayBuffer(), set, room);
        const panorama = await panoramaPicture(pano);
        // Bridge-decoupled: shared key bag (falKey/ollamaBaseUrl included) — never
        // hand-roll a per-route key list (owner rule, t_54e861a2).
        const { getLLMKeyBag } = await import('@/lib/llm/llm-keys-client');
        const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
        const res = await fetch('/api/read-set-room', {
            method: 'POST', headers: await getAuthHeaders(),
            body: JSON.stringify({
                panorama, heightMap, room: { w: room.w, d: room.d, camX: room.camX, camY: room.camY },
                llmKeys: getLLMKeyBag(),
            }),
        });
        const j = await res.json().catch(() => ({})) as { answer?: unknown; error?: string };
        // ai-switch-offer: Auto-only (the server switches itself) — nothing left → the pop-up says add credits / a key.
        if (!res.ok) throw new Error(`The room of ${loc.name} could not be read: ${offerFromBody(j, `The room of ${loc.name} could not be read`) || j.error || `the server answered ${res.status}`}`);
        saySwitched(j);
        const answer = parseRoomAnswer(j.answer);
        const said = (j.answer as { skipped?: unknown })?.skipped;
        if (Array.isArray(said)) answer.skipped = [...said.map(String), ...answer.skipped];
        return { answer, room };
    })().finally(() => { READING.delete(locationId); });
    READING.set(locationId, run);
    return run;
}

/** Save what the room reader found on the set: the new size / camera spot (re-origined) + the pieces, doors and
 *  windows. Reads it back (loud). Called inside readRoomFromSet's ONE undo step. */
export function saveSetRoomRead(locationId: string, room: SetRoom): void {
    const loc = locationOf(locationId);
    if (!loc.set3d) throw new Error(`${loc.name} has no 3D set.`);
    saveSet(locationId, { ...loc.set3d, room, roomError: undefined });
    const back = locationOf(locationId).set3d?.room;
    if (!back || back.camX !== room.camX || back.camY !== room.camY || (back.read?.pieces.length ?? -1) !== (room.read?.pieces.length ?? -1)) {
        throw new Error(`What was read in the room of ${loc.name} did not save on the location.`);
    }
}

/** After a reload: resume every saved, unfinished build (same operationId / worldId → no second charge). */
export function resumeLocationSetBuilds(): string[] {
    const p = useProjectStore.getState().project;
    if (!p) return [];
    const ids: string[] = [];
    for (const e of p.bibleEntities) {
        if (e.type !== 'location' || e.set3d?.status !== 'building' || RUNS.has(e.id) || !setCanResumeFree(e.set3d)) continue;
        const k = (() => { try { return worldlabsKey(); } catch { return null; } })();
        if (!k) { failSet(e.id, { ...e.set3d, status: 'failed', error: `${NEED_WORLDLABS_KEY} — then press Build 3D set to finish (free).` }); continue; }
        startRun(e.id, k, e.set3d);
        ids.push(e.id);
    }
    return ids;
}

function failSet(id: string, set: LocationSet3D) {
    try { saveSet(id, set); } finally {
        bell(`${locationOf(id).name}: ${setStatusWords(set)}`, 'error', undefined, '3D set');
    }
}

/** World Labs said the job itself failed (resuming it would fail again). */
class JobDead extends Error {}

function startRun(id: string, key: string, set: LocationSet3D) {
    const run = finishBuild(id, key, set).catch((err: unknown) => {
        const why = err instanceof Error ? err.message : String(err);
        const now = locationOf(id).set3d ?? set;
        // World Labs ended the job itself → forget its number so the next press is a fresh build.
        failSet(id, { ...now, status: 'failed', error: why, ...(err instanceof JobDead ? { operationId: undefined } : {}) });
        return readLocationSet(id);
    }).finally(() => { RUNS.delete(id); });
    RUNS.set(id, run);
    if (locationOf(id).set3d?.status !== 'building') saveSet(id, { ...set, status: 'building', error: undefined });
}

async function finishBuild(id: string, key: string, set: LocationSet3D): Promise<LocationSetView> {
    // 1. Wait for World Labs (the route polls ~2 min per call). worldId saved → re-read the world for free.
    let reply: RouteReply | null = null;
    for (let i = 0; i < MAX_WAITS; i++) {
        const cur = locationOf(id).set3d ?? set;
        reply = await callRoute({ locationId: id, worldlabsKey: key, ...(cur.worldId ? { worldId: cur.worldId } : { operationId: cur.operationId }) });
        if (reply.json.worldStatus === 'ready' && reply.json.worldId) break;
        if (reply.status === 202 || reply.json.worldStatus === 'pending') { reply = null; continue; }
        if (reply.json.worldStatus === 'failed') throw new JobDead(reply.json.error || 'World Labs could not build this set.');
        throw new Error(reply.json.error || `World Labs answered HTTP ${reply.status}.`);
    }
    if (!reply) throw new Error('World Labs is still building after 15 minutes. Press Build 3D set to check again (free — same build).');
    const w = reply.json;
    const now = locationOf(id).set3d ?? set;
    saveSet(id, { ...now, worldId: w.worldId });                         // the world exists: free to re-read from here

    // 2. Our own copies in the Bin (never the signed addresses).
    const p = project();
    const loc = locationOf(id);
    const take = String(Date.now());
    const { MediaKey } = await import('@/lib/schema');
    const { putMediaToBin } = await import('@/lib/bin-media');
    const { set3dLabel, SET_PART_WORDS } = await import('@/lib/bin-set3d');
    const parts: { part: 'splat-500k' | 'pano' | 'collider'; url?: string; label: string }[] = [
        { part: 'splat-500k', url: w.spzUrls?.['500k'], label: `3D set ${SET_PART_WORDS['splat-500k']}` },
        { part: 'pano', url: w.panoUrl, label: `3D set ${SET_PART_WORDS.pano}` },
        { part: 'collider', url: w.colliderUrl, label: `3D set ${SET_PART_WORDS.collider}` },
    ];
    const keys: Partial<Record<'splat-500k' | 'pano' | 'collider', string>> = {};
    for (const x of parts) {
        if (!x.url) throw new Error(`World Labs sent no file for the ${x.label} of ${loc.name}.`);
        const res = await fetch(`/api/proxy-media?url=${encodeURIComponent(x.url)}`);
        if (!res.ok) throw new Error(`Could not download the ${x.label} of ${loc.name} (HTTP ${res.status}). Press Build 3D set to try again (free).`);
        const blob = await res.blob();
        if (!blob.size) throw new Error(`The ${x.label} of ${loc.name} came back empty.`);
        const mediaKey = MediaKey.bibleWorldPart(p.id, id, x.part, take);
        await putMediaToBin(blob, { mediaKey, type: 'set3d', label: set3dLabel(loc.name, x.part),  // bin-3d-sets: its own Bin kind, ONE card per set
            entityId: id, tags: [plainPlaceName(loc.name), '3d-set', x.part] });
        keys[x.part] = mediaKey;
    }

    // 3. The facts on the location.
    const ready: LocationSet3D = {
        ...(locationOf(id).set3d ?? set), status: 'ready', worldId: w.worldId, error: undefined,
        ...(w.worldUrl ? { worldUrl: w.worldUrl } : {}),
        ...(w.metricScaleFactor !== undefined ? { metricScaleFactor: w.metricScaleFactor } : {}),
        ...(w.groundPlaneOffset !== undefined ? { groundPlaneOffset: w.groundPlaneOffset } : {}),
        ...(w.model ? { model: w.model } : {}), builtAt: Date.now(),
    };
    saveSet(id, ready, { worldRef: keys['splat-500k'], panoramaRef: keys.pano, colliderRef: keys.collider });
    const back = locationOf(id).media;
    if (back?.worldRef !== keys['splat-500k'] || back?.colliderRef !== keys.collider) throw new Error(`The 3D set of ${loc.name} was saved to the Bin but did not land on the location.`);

    // 3b. t_49edd6c1: measure the room from the collider = the location's floor plan. A failure is saved on
    //     set3d.roomError and rung loudly; the set itself stays ready (its pictures still work).
    try { await measureLocationSetRoom(id); } catch { /* measureLocationSetRoom already saved roomError + rang the bell */ }

    // 4. Cost → Settings→Usage only (credits used); a resumed job reports what World Labs says, if anything.
    try {
        const { recordUsageEvent, currentProjectIdForUsage } = await import('@/lib/usageStore');
        const { WORLDLABS_USD_PER_WORLD } = await import('@/lib/studio-bridge/manifests/world-labs');
        recordUsageEvent({
            channel: 'image', task: '3d-set', provider: 'worldlabs', model: w.model, latencyMs: Date.now() - set.startedAt,
            estimatedCost: WORLDLABS_USD_PER_WORLD, success: true, projectId: currentProjectIdForUsage(),
            ...(w.creditsUsed !== undefined ? { credits: w.creditsUsed } : {}),
        });
    } catch (err) {
        console.warn('[3D set] usage not recorded:', err);   // the set itself is saved; the bell says so
        bell(`${loc.name}: 3D set saved, but its cost was not added to Usage.`, 'warning');
    }
    bell(`${loc.name}: 3D set ready.`, 'success', undefined, '3D set');
    return readLocationSet(id);
}
