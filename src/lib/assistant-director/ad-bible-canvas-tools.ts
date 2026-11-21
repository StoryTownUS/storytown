/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the Story Bible on the Muybridge canvas (Job 1, 2026-11-09)
   ONE action, two doors (bible-canvas.ts):
   • putBibleOnCanvas — the Bible shelf's drag / "Put on canvas" → putBibleEntryOnCanvas
   • newBibleOnCanvas — the canvas right-click New character / location / prop → newBibleEntry
                         (the Bible page's own builder + bible-actions add*), then the same put-on-canvas.
   The card holds only the entry's id; it is read back by id before the AD says it is there.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { getCanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import { BIBLE_KIND_WORD, newBibleEntry, putBibleEntryOnCanvas, type BibleCardKind } from '@/components/vpb/bible-canvas';
import { ROOM_LIBRARY } from '@/lib/coverage/room-library';
import { setRoomId } from '@/lib/coverage/room-apply';

const fail = (message: string): ADToolResult => ({ ok: false, message });
const CLOSED = 'The Muybridge canvas isn\'t open, so I can\'t put a card on it. Open the canvas first (openSection muybridge), then ask again.';
const KIND_IN: Record<string, BibleCardKind> = { character: 'character', location: 'location', prop: 'object', object: 'object' };

const SPOT_PARAMS = [
    { id: 'nearCardId', type: 'string', description: 'Put it just right of this canvas card (an id from readCanvas / a tool result).' },
    { id: 'x', type: 'number', description: 'Canvas x (with y). Leave both out to land in the middle of the view.' },
    { id: 'y', type: 'number', description: 'Canvas y (with x).' },
] as const;

function spotFrom(args: Record<string, unknown>): { ok: true; at: { x?: number; y?: number; nearNodeId?: string } } | { ok: false; message: string } {
    const near = String(args.nearCardId ?? '').trim();
    const hasX = args.x != null, hasY = args.y != null;
    if (hasX !== hasY) return { ok: false, message: 'Give both x and y for a spot on the canvas (or neither).' };
    if (hasX && (!Number.isFinite(Number(args.x)) || !Number.isFinite(Number(args.y)))) return { ok: false, message: 'x and y must be numbers.' };
    return { ok: true, at: { ...(near ? { nearNodeId: near } : {}), ...(hasX ? { x: Number(args.x), y: Number(args.y) } : {}) } };
}

/** Put the entry's card on the canvas and read it back by id. */
async function putAndRead(entityId: string, name: string, at: { x?: number; y?: number; nearNodeId?: string }, made: boolean): Promise<ADToolResult> {
    const r = putBibleEntryOnCanvas(entityId, at);
    if (!r.ok) return fail(made ? `${name} is in the Story Bible, but the card couldn't go on the canvas: ${r.error}` : r.error);
    for (let i = 0; i < 10; i++) {
        const n = getCanvasCardDoors()?.read(r.cardId);
        if (n && n.data.entityId === entityId) {
            getCanvasCardDoors()?.reveal?.(r.cardId);   // Job 4: lands in view even when the canvas is still settling
            const lead = made ? `Added ${name} to the Story Bible and put its card on the canvas`
                : r.existing ? `${name}'s Story Bible card was already on the canvas — I showed that one, no second card` : `${name}'s Story Bible card is on the canvas`;
            return { ok: true, message: `${lead} (card ${r.cardId}).`, say: `${lead}.`, data: { cardId: r.cardId, entityId, ...(r.existing ? { existing: true } : {}) } };
        }
        await new Promise((res) => setTimeout(res, 100));
    }
    return fail(`I asked the canvas for ${name}'s card but it is not on the canvas.`);
}

export const putBibleOnCanvas: ADTool = {
    key: 'putBibleOnCanvas',
    area: 'muybridge',
    label: 'Put a Story Bible entry on the canvas',
    description:
        'Put a Story Bible character, location or prop on the Muybridge canvas as a Bible card — the SAME as dragging it ' +
        'from the Bin drawer\'s Story Bible tab. The card shows the live entry (name, picture, look): edits on the card or ' +
        'the Bible page are the same record. Give its name (or id, from bibleStatus). Free, one undo step.',
    classification: 'reversible',
    params: [
        { id: 'name', type: 'string', required: true, description: 'The entry\'s name as in the Story Bible (or its id).' },
        { id: 'kind', type: 'enum', options: ['character', 'location', 'prop'], description: 'Only when two entries share the name.' },
        ...SPOT_PARAMS,
    ],
    run: async (args) => {
        const want = String(args.name ?? '').trim();
        if (!want) return fail('Which entry? Give its name as in the Story Bible.');
        const kind = args.kind ? KIND_IN[String(args.kind)] : undefined;
        if (args.kind && !kind) return fail('kind is character, location or prop.');
        const spot = spotFrom(args);
        if (!spot.ok) return fail(spot.message);
        if (!getCanvasCardDoors()) return fail(CLOSED);
        const all = (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type in BIBLE_KIND_WORD && (!kind || e.type === kind));
        const byId = all.find((e) => e.id === want);
        const hits = byId ? [byId] : all.filter((e) => e.name.trim().toLowerCase() === want.toLowerCase());
        if (hits.length === 0) return fail(`There is no "${want}" in the Story Bible. It has: ${all.map((e) => e.name).join(', ') || 'nothing yet'}.`);
        if (hits.length > 1) return fail(`"${want}" is ${hits.map((e) => `a ${BIBLE_KIND_WORD[e.type as BibleCardKind]}`).join(' and ')} — say which kind.`);
        return putAndRead(hits[0].id, hits[0].name, spot.at, false);
    },
};

export const newBibleOnCanvas: ADTool = {
    key: 'newBibleOnCanvas',
    area: 'muybridge',
    label: 'Make a new Story Bible entry on the canvas',
    description:
        'Make a NEW Story Bible character, location or prop from the Muybridge canvas and put its card there — the SAME as ' +
        'right-click the canvas → New character / New location / New prop and naming it. It is a real Bible entry (shows on ' +
        'the Bible page). Name only — add looks with addBibleCards. An existing name is refused (use putBibleOnCanvas). Free, one undo step.',
    classification: 'reversible',
    params: [
        { id: 'kind', type: 'enum', required: true, options: ['character', 'location', 'prop'], description: 'What to make.' },
        { id: 'name', type: 'string', required: true, description: 'Its name.' },
        ...SPOT_PARAMS,
    ],
    run: async (args) => {
        const kind = KIND_IN[String(args.kind ?? '')];
        if (!kind) return fail('kind is character, location or prop.');
        const spot = spotFrom(args);
        if (!spot.ok) return fail(spot.message);
        if (!getCanvasCardDoors()) return fail(CLOSED);
        let e;
        try { e = newBibleEntry(kind, String(args.name ?? '')); } catch (x) { return fail(x instanceof Error ? x.message : String(x)); }
        return putAndRead(e.id, e.name, spot.at, true);
    },
};

/* Job 2: a location card's "Use a ready room" step — the location's floor plan (its scene, made if it has none) +
   the SAME pickRoom as the Floor plan's Room list. The world step's door is buildLocationSet3D (same buildLocationSet). */
export const pickLocationRoom: ADTool = {
    key: 'pickLocationRoom',
    area: 'muybridge',
    label: "Give a location its room",
    description:
        'Lay a ready room (or the room measured from the location\'s World Labs world) on a Story Bible LOCATION\'s floor plan — the same as ' +
        '"Use a ready room" on the location\'s card on the Muybridge canvas, then picking it in the floor plan\'s Room list. The plan lives on the ' +
        'first scene at that location (the one Coverage shows); a location in no scene yet gets ONE hidden (loose) scene named after it — off the Storyboard until attached (the result says so). ' +
        'Use this for a location with no screenplay scene; for a screenplay scene use pickRoom. If the director placed pieces, lights or doors, this ' +
        'refuses and says what would go: call again with replace=true (the director is asked first). Free, reversible. ' +
        'room="From the world" = the room measured from the location\'s world (buildLocationSet3D first). The rooms: ' + ROOM_LIBRARY.map((r) => r.name).join(', ') + '.',
    classification: 'reversible',
    params: [
        { id: 'location', type: 'string', required: true, description: 'The Story Bible location: its name or id.' },
        { id: 'room', type: 'string', required: true, description: 'The ready room by name ("Diner") or id, or "From the world".' },
        { id: 'replace', type: 'boolean', description: 'true = replace the pieces / lights / doors the director placed (the director is asked first).' },
    ],
    destroys: (args) => (args.replace === true
        ? `Replace the pieces, lights and doors you placed on the floor plan of ${String(args.location ?? '')} with "${String(args.room ?? '')}"? (Ctrl+Z brings them back.)`
        : null),
    run: async (args) => {
        try {
            const [{ locationIdOf }, { pickLocationRoom: pick, madeSceneWords }, { RoomReplaceNeeded }] = await Promise.all([
                import('@/components/coverage/location-set-actions'), import('@/components/vpb/location-steps'), import('@/components/coverage/coverage-actions'),
            ]);
            const locationId = locationIdOf(args.location);
            const want = String(args.room ?? '').trim().toLowerCase().replace(/^the\s+/, '');
            const fromWorld = /^(from\s+(the\s+)?)?(world|3d\s*set)\b/.test(want) || want.startsWith('set:');
            const room = fromWorld ? { id: setRoomId(locationId) }
                : ROOM_LIBRARY.find((r) => r.id === want || r.name.toLowerCase() === want)
                ?? ROOM_LIBRARY.find((r) => want.length >= 3 && r.name.toLowerCase().startsWith(want));
            if (!room) return fail(`There is no ready room "${String(args.room ?? '')}". The rooms are: ${ROOM_LIBRARY.map((r) => r.name).join(', ')}.`);
            try {
                const got = await pick(locationId, room.id, { replace: args.replace === true });
                const name = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === locationId)?.name ?? 'the location';
                return { ok: true, message: `${got.madeScene ? `${madeSceneWords(name)} ` : ''}${got.words}`, data: { locationId, sceneId: got.sceneId, roomId: got.roomId, madeScene: got.madeScene } };
            } catch (e) {
                if (e instanceof RoomReplaceNeeded) return fail(`${e.question} Nothing changed yet. To go ahead, call pickLocationRoom again with replace=true — the director gets a yes/no card first.`);
                throw e;
            }
        } catch (x) { return fail(x instanceof Error ? x.message : String(x)); }
    },
};

/* Job 3: the Coverage & Blocking card (vpb/coverage-card.ts). Every other step on it is an EXISTING coverage tool on its
   loose scene (by the scene id this returns): placeCharacterOnFloorPlan, pickRoom, moveCoverageCamera, aimCoverageCamera,
   setShotCamera, moveCameraDuringShot, moveCharacterDuringShot, readCoverage, describeShotPlacement… */
export const putCoverageCardOnCanvas: ADTool = {
    key: 'putCoverageCardOnCanvas',
    area: 'muybridge',
    label: 'Put a Coverage & Blocking card on the canvas',
    description:
        'Put a Coverage & Blocking card on the Muybridge canvas — the SAME as right-click the canvas → Coverage & Blocking (or a ' +
        'location card\'s "Block this location"). With a location (Story Bible name or id) the card opens on that place\'s blocking ' +
        'scene (the one its floor plan uses; made if none) — a hidden scene, off the Storyboard / shot list until attached. The result ' +
        'gives its scene id: use it as "scene" with placeCharacterOnFloorPlan, pickRoom, moveCoverageCamera, aimCoverageCamera, ' +
        'moveCameraDuringShot, readCoverage; addCoverageCamera adds a camera. Free.',
    classification: 'reversible',
    params: [
        { id: 'location', type: 'string', description: 'The Story Bible location (name or id). Leave out = the card asks the director.' },
        ...SPOT_PARAMS,
    ],
    run: async (args) => {
        const spot = spotFrom(args);
        if (!spot.ok) return fail(spot.message);
        if (!getCanvasCardDoors()) return fail(CLOSED);
        try {
            const [{ locationIdOf }, { putCoverageCardOnCanvas: put }] = await Promise.all([
                import('@/components/coverage/location-set-actions'), import('@/components/vpb/coverage-card'),
            ]);
            const locationId = args.location != null && String(args.location).trim() ? locationIdOf(args.location) : null;
            const r = put(locationId, spot.at);
            if (!r.ok) return fail(r.error);
            for (let i = 0; i < 10; i++) {
                const n = getCanvasCardDoors()?.read(r.cardId);
                if (n && n.data.sceneId === (r.sceneId ?? null)) {
                    getCanvasCardDoors()?.reveal?.(r.cardId);   // Job 4: in view, like the Bible doors (visibleSpot + the settle)
                    const name = locationId ? useProjectStore.getState().project?.bibleEntities.find((e) => e.id === locationId)?.name : null;
                    const lead = r.existing ? `The Coverage & Blocking card for ${name ?? 'that place'} was already on the canvas — I showed that one, no second card`
                        : name ? `The Coverage & Blocking card for ${name} is on the canvas` : 'The Coverage & Blocking card is on the canvas; it asks for the location';
                    return { ok: true, message: `${lead} (card ${r.cardId}${r.sceneId ? `, scene ${r.sceneId}` : ''}).`, say: `${lead}.`, data: { cardId: r.cardId, sceneId: r.sceneId ?? null, locationId, ...(r.existing ? { existing: true } : {}) } };
                }
                await new Promise((res) => setTimeout(res, 100));
            }
            return fail('I asked the canvas for the Coverage & Blocking card but it is not on the canvas.');
        } catch (x) { return fail(x instanceof Error ? x.message : String(x)); }
    },
};

export const addCoverageCamera: ADTool = {
    key: 'addCoverageCamera',
    area: 'muybridge',
    label: 'Add a camera to a Coverage & Blocking card',
    description:
        'Add ONE camera to a Coverage & Blocking card\'s scene — the SAME as the card\'s "Place a camera" / "+ Camera". It makes the ' +
        'camera\'s shot (hidden until attached) and puts the camera in the room aimed at the people. Give the scene id from ' +
        'putCoverageCardOnCanvas. Then setShotCamera (lens, size, angle — shot id from this result), moveCoverageCamera / ' +
        'aimCoverageCamera (line id from this result). Free; one Ctrl+Z takes the camera back out.',
    classification: 'reversible',
    params: [{ id: 'scene', type: 'string', required: true, description: 'The card\'s scene id (from putCoverageCardOnCanvas).' }],
    run: async (args) => {
        try {
            const { addCoverageCamera: add } = await import('@/components/vpb/coverage-card');
            const got = add(String(args.scene ?? '').trim());
            return { ok: true, message: `Added ${got.name} (scene ${got.sceneId}, shot ${got.shotId}, line ${got.lineId}).`, say: `Added ${got.name}.`, data: got };
        } catch (x) { return fail(x instanceof Error ? x.message : String(x)); }
    },
};

/* Job 4: "Attach to scene" — the card's footer / right-click action (coverage-card attachCoverageToScene), same function. */
export const attachCoverageToScene: ADTool = {
    key: 'attachCoverageToScene',
    area: 'muybridge',
    label: 'Attach a Coverage & Blocking card to a scene',
    description:
        'Move a Coverage & Blocking card\'s hidden scene — its blocking (people, cameras, moves) and its camera shots — into a ' +
        'screenplay scene: the SAME as the card\'s "Attach to scene" (footer or right-click). The shots then show on the ' +
        'Storyboard / shot list in that scene and the card follows them. Give the card\'s scene id (from putCoverageCardOnCanvas) ' +
        'and the screenplay scene (its number, heading or id). Free; one Ctrl+Z puts it all back in the hidden scene.',
    classification: 'reversible',
    params: [
        { id: 'scene', type: 'string', required: true, description: 'The card\'s hidden scene id (from putCoverageCardOnCanvas).' },
        { id: 'to', type: 'string', required: true, description: 'The screenplay scene: its number in the script (1, 2…), its heading, or its id.' },
    ],
    run: async (args) => {
        try {
            const [{ attachCoverageToScene: attach }, { currentSceneScripts }] = await Promise.all([
                import('@/components/vpb/coverage-card'), import('@/components/coverage/coverage-actions'),
            ]);
            const want = String(args.to ?? '').trim();
            const norm = (t: string) => t.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
            const w = norm(want.replace(/^scene\s+/i, ''));
            const scripts = currentSceneScripts();
            const hit = scripts.find((x) => x.sceneId === want || String(x.number) === w) ?? scripts.find((x) => w && norm(x.heading) === w);
            if (!hit) return fail(`There is no scene "${want}" in the screenplay (it has ${scripts.length}: ${scripts.map((x) => `${x.number} = ${x.heading}`).join('; ') || 'none'}).`);
            const looseSceneId = String(args.scene ?? '').trim();
            const got = attach(looseSceneId, hit.sceneId);
            return { ok: true, message: got.words, say: got.words, data: { looseSceneId, sceneId: got.sceneId, shots: got.shots } };
        } catch (x) { return fail(x instanceof Error ? x.message : String(x)); }
    },
};

export const AD_BIBLE_CANVAS_TOOLS: ADTool[] = [putBibleOnCanvas, newBibleOnCanvas, pickLocationRoom, putCoverageCardOnCanvas, addCoverageCamera, attachCoverageToScene];
