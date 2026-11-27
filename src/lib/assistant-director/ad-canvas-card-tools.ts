/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the canvas CARD doors (AD-DOOR-1, 2026-11-08)
   ───────────────────────────────────────────────────────────────
   The Muybridge canvas's own hands, given to the AD: add / set a direction
   card (Prompt, Emotion, FX, Transition, Reframe, Group), a sticky note, the
   shot's words, a Bin item onto the canvas, Delete / Duplicate / Group /
   Ungroup. ONE action, TWO doors: every tool runs the SAME function the
   canvas menu, the card's own picker or the Bin drag runs, through
   `getCanvasCardDoors()` (muybridge-handle.ts, registered by
   MuybridgeNodeGraph). Values are checked against the REAL preset lists
   (canvas-card-door.ts → modifier-presets.ts) before anything is touched.
   The card is READ BACK (by id) before the AD says what it shows.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { getCanvasCardDoors, getCanvasConnector, type CanvasCardDoors } from '@/components/vpb/ltx/muybridge-handle';
import {
    checkCardValues, cardShownWords, cardHolds, canvasCardKindOf, CARD_WORD, CABLED_KINDS,
    EMOTION_IDS, FX_IDS, TRANSITION_IDS,
    type CanvasCardKind, type CanvasCardValues, type CardWrite,
} from '@/components/vpb/ltx/canvas-card-door';
import { INTENSITY_LABELS } from '@/components/vpb/modifier-presets';
import { useSegments } from '@/stores/segment-store';
import { shotName } from './ad-plain-names';

const CLOSED = 'The Muybridge canvas isn\'t open, so I can\'t reach its cards. Open the canvas first (openSection muybridge), then ask again.';
const ADDABLE = ['prompt', 'emotion', 'fx', 'transition', 'group'] as const;
/** 2026-11-10 (owner: "the crop should happen in the image tool"): no Crop / Reframe card — the hand can't make one. */
const NO_CROP_CARD = 'There is no Crop (Reframe) card — cropping lives in the Image editor. Crop a picture card on the canvas with ' +
    'cropOnCanvas, a Bin still with cropPicture; a shot\'s frame shape is setShotFormat. Nothing was changed.';

/** The card-value params every add/set tool shares (enum lists come from the real preset lists, never retyped). */
const VALUE_PARAMS = [
    { id: 'text', type: 'string', description: 'Prompt card / sticky note: the words.' },
    { id: 'emotion', type: 'enum', options: EMOTION_IDS, description: 'Emotion card: the feeling.' },
    { id: 'intensity', type: 'string', description: `Emotion card: ${INTENSITY_LABELS.join(' / ')} (or 0 / 1 / 2).` },
    { id: 'fx', type: 'enum', options: FX_IDS, description: 'FX card: the look.' },
    { id: 'fxSettings', type: 'object', description: 'FX card: the look\'s own knobs by key, e.g. {"warmth": 70}. Unknown knobs are refused, naming the real ones.' },
    { id: 'transition', type: 'enum', options: TRANSITION_IDS, description: 'Transition card: the transition.' },
    { id: 'seconds', type: 'number', description: 'Transition card: how long it lasts (0–10 s). Picking a transition starts from its own length.' },
    { id: 'name', type: 'string', description: 'Group: its name.' },
] as const;

const SPOT_PARAMS = [
    { id: 'nearCardId', type: 'string', description: 'Put it just right of this canvas card (an id from readCanvas / a tool result).' },
    { id: 'x', type: 'number', description: 'Canvas x (with y). Leave both out to land in the middle of the view.' },
    { id: 'y', type: 'number', description: 'Canvas y (with x).' },
] as const;

function valuesFrom(args: Record<string, unknown>): CanvasCardValues {
    return {
        text: args.text as string | undefined,
        emotion: args.emotion as string | undefined,
        intensity: args.intensity as string | number | undefined,
        fx: args.fx as string | undefined,
        fxParams: args.fxSettings as Record<string, number> | undefined,
        transition: args.transition as string | undefined,
        seconds: args.seconds as number | undefined,
        label: args.name as string | undefined,
    };
}

function spotFrom(args: Record<string, unknown>): { ok: true; at: { x?: number; y?: number; nearNodeId?: string } } | { ok: false; message: string } {
    const near = String(args.nearCardId ?? '').trim();
    const hasX = args.x != null, hasY = args.y != null;
    if (hasX !== hasY) return { ok: false, message: 'Give both x and y for a spot on the canvas (or neither).' };
    if (hasX && (!Number.isFinite(Number(args.x)) || !Number.isFinite(Number(args.y)))) return { ok: false, message: 'x and y must be numbers.' };
    return { ok: true, at: { ...(near ? { nearNodeId: near } : {}), ...(hasX ? { x: Number(args.x), y: Number(args.y) } : {}) } };
}

/** The card's own setNodes commits on React's next render: look a few times (≤1 s), by id. */
async function readCard(doors: CanvasCardDoors, cardId: string, ok: (d: Record<string, unknown>) => boolean = () => true) {
    for (let i = 0; i < 10; i++) {
        const n = doors.read(cardId);
        if (n && ok(n.data)) return n;
        await new Promise((res) => setTimeout(res, 100));
    }
    return doors.read(cardId);
}

const segIdOf = (s: string) => s.trim().replace(/^segment-/, '');

/* ─── addCanvasCard ─────────────────────────────────────────────── */
export const addCanvasCard: ADTool = {
    key: 'addCanvasCard',
    area: 'muybridge',
    label: 'Add a direction card to the canvas',
    description:
        'Add a direction card on the Muybridge canvas — the SAME as the canvas\'s right-click Add Node menu, already set: ' +
        'prompt (words), emotion (feeling + intensity), fx (a look + its knobs), transition (+ seconds), ' +
        'group (an empty named box; to box existing cards use groupCanvasCards). toShot cables a PROMPT or EMOTION card into ' +
        'that shot (only those two feed a shot). There is no crop card: crop with cropOnCanvas / cropPicture. One undo step (with toShot: two — the cable, then the card), free. Returns the new card id and what it shows.',
    classification: 'reversible',
    params: [
        { id: 'kind', type: 'enum', options: ADDABLE, required: true, description: `One of: ${ADDABLE.join(', ')}.` },
        ...VALUE_PARAMS,
        ...SPOT_PARAMS,
        { id: 'toShot', type: 'string', description: 'Prompt / emotion only: the shot id (readTimeline) to cable the card into.' },
    ],
    run: async (args) => {
        if (/^(reframe|crop)$/i.test(String(args.kind ?? '').trim())) return { ok: false, message: NO_CROP_CARD };
        const kind = (ADDABLE as readonly string[]).includes(String(args.kind)) ? (String(args.kind) as CanvasCardKind) : null;
        if (!kind) return { ok: false, message: `Which card? kind must be one of: ${ADDABLE.join(', ')}.` };
        const spot = spotFrom(args);
        if (!spot.ok) return { ok: false, message: spot.message };
        const chk = checkCardValues(kind, valuesFrom(args));
        if (!chk.ok) return { ok: false, message: chk.error };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const r = doors.add(kind, spot.at, chk.write);
        if (!r.ok) return { ok: false, message: `No ${CARD_WORD[kind]} card added: ${r.error}` };
        const node = await readCard(doors, r.cardId, (d) => !chk.write || cardHolds(chk.write, d));
        if (!node) return { ok: false, message: `I asked the canvas for a ${CARD_WORD[kind]} card but it is not on the canvas.` };
        const shows = cardShownWords(kind, node.data);
        let cable = '';
        const toShot = String(args.toShot ?? '').trim();
        if (toShot) {
            if (!CABLED_KINDS.includes(kind)) {
                cable = ` Not cabled: a ${CARD_WORD[kind]} card isn't cabled to shots — only Prompt and Emotion cards feed a shot.`;
            } else {
                const connect = getCanvasConnector();
                const c = connect ? connect(r.cardId, `segment-${segIdOf(toShot)}`) : null;
                cable = !c ? ' Not cabled: the canvas\'s cable door isn\'t open.'
                    : c.ok ? ` Cabled into shot ${segIdOf(toShot)}.${(c.message.match(/ That socket takes one cable.*$/) ?? [''])[0]}` : ` Not cabled: ${c.message}`;
            }
        }
        return {
            ok: true,
            message: `Added a ${CARD_WORD[kind]} card (card ${r.cardId}) — it shows ${shows}.${cable}`,
            say: `Added a ${CARD_WORD[kind]} card on the canvas — ${shows}.${cable}`,
            data: { cardId: r.cardId, kind, write: chk.write },
        };
    },
};

/* ─── setCanvasCard ─────────────────────────────────────────────── */
export const setCanvasCard: ADTool = {
    key: 'setCanvasCard',
    area: 'muybridge',
    label: 'Change a direction card on the canvas',
    description:
        'Change a direction card, sticky note or group on the canvas — the SAME as the card\'s own pickers (words, feeling + ' +
        'intensity, look + knobs, transition + seconds, group name). Not tool cards (setToolCard) and no crop (cropOnCanvas / cropPicture). Give the card id and only what changes; a ' +
        'value the card doesn\'t offer is refused, naming what it does. Free; reports what the card shows after.',
    classification: 'reversible',
    params: [
        { id: 'cardId', type: 'string', required: true, description: 'The canvas card id.' },
        ...VALUE_PARAMS,
    ],
    run: async (args) => {
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return { ok: false, message: 'Which card? Give its canvas card id.' };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const node = doors.read(cardId);
        if (!node) return { ok: false, message: `There is no card ${cardId} on the canvas.` };
        const kind = canvasCardKindOf(node);
        if (!kind) return { ok: false, message: `Card ${cardId} isn't a direction card, sticky note or group — tool cards are set with setToolCard.` };
        // Every picture tool card shares the reframe shell — its crop box is not a door (crop = the Image editor).
        if (kind === 'reframe') return { ok: false, message: `Card ${cardId} is a tool card, set with setToolCard. ${NO_CROP_CARD}` };
        const chk = checkCardValues(kind, valuesFrom(args), node.data, cardId);
        if (!chk.ok) return { ok: false, message: chk.error };
        if (!chk.write) return { ok: false, message: `Nothing to change — give what the ${CARD_WORD[kind]} card should show.` };
        const r = doors.set(cardId, chk.write);
        if (!r.ok) return { ok: false, message: r.error };
        const write = chk.write;
        const after = await readCard(doors, cardId, (d) => cardHolds(write, d));
        if (!after || !cardHolds(write, after.data)) return { ok: false, message: `The ${CARD_WORD[kind]} card didn't take the change — it still shows ${after ? cardShownWords(kind, after.data) : 'nothing (it is gone)'}.` };
        const shows = cardShownWords(kind, after.data);
        return {
            ok: true,
            message: `The ${CARD_WORD[kind]} card (card ${cardId}) now shows ${shows}.`,
            say: `The ${CARD_WORD[kind]} card now shows ${shows}.`,
            data: { cardId, kind, write },
        };
    },
};

/* ─── setShotPrompt ─────────────────────────────────────────────── */
export const setShotPrompt: ADTool = {
    key: 'setShotPrompt',
    area: 'muybridge',
    label: 'Write a shot\'s words',
    description:
        'Write the words a shot is made from — the SAME field as the shot card\'s words box (nothing is made, nothing is ' +
        'spent; use makeSegment to make it). mode \'set\' (default) puts these words in; \'add\' adds them after the words ' +
        'already there. If the shot already has different words, the director is asked first.',
    classification: 'reversible',
    params: [
        { id: 'segmentId', type: 'string', required: true, description: 'The shot id from readTimeline.' },
        { id: 'words', type: 'string', required: true, description: 'The words.' },
        { id: 'mode', type: 'enum', options: ['set', 'add'], description: 'set (default) or add after the words already there.' },
    ],
    destroys: (args) => {
        if (args.mode === 'add') return null;
        const seg = useSegments.getState().segments.find((s) => s.id === segIdOf(String(args.segmentId ?? '')));
        const before = (seg?.prompt ?? '').trim();
        if (!seg || !before || before === String(args.words ?? '').trim()) return null;
        return `Put new words on this shot? Its words now are “${before.length > 80 ? `${before.slice(0, 80)}…` : before}”. Ctrl+Z brings them back.`;
    },
    run: async (args) => {
        const segmentId = segIdOf(String(args.segmentId ?? ''));
        if (!segmentId) return { ok: false, message: 'Which shot? Give its id (readTimeline lists them).' };
        if (typeof args.words !== 'string') return { ok: false, message: 'Give the words as text.' };
        const mode = args.mode == null ? 'set' : String(args.mode);
        if (mode !== 'set' && mode !== 'add') return { ok: false, message: 'mode must be set or add.' };
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };
        const words = args.words.trim();
        const prompt = mode === 'add' && seg.prompt.trim() ? `${seg.prompt.trimEnd()} ${words}` : words;
        // The SAME write the shot card's words box makes (SegmentCard: update(seg.id, { prompt })).
        useSegments.getState().update(segmentId, { prompt });
        const now = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (now?.prompt !== prompt) return { ok: false, message: 'The shot didn\'t keep the words — its words box still shows the old ones.' };
        const name = shotName(segmentId, useSegments.getState().segments);
        return {
            ok: true,
            message: `Shot ${segmentId}'s words are now: “${prompt}”. Nothing was made — makeSegment makes it.`,
            say: `${name.charAt(0).toUpperCase()}${name.slice(1)}'s words are now: “${prompt}”.`,
            data: { segmentId, prompt },
        };
    },
};

/* ─── putOnCanvas ───────────────────────────────────────────────── */
export const putOnCanvas: ADTool = {
    key: 'putOnCanvas',
    area: 'muybridge',
    label: 'Put a Bin item on the canvas',
    description:
        'Put a picture, clip or sound from the Bin on the Muybridge canvas as its own card — the SAME as dragging it from ' +
        'the Bin onto the canvas. Give the Bin item id (listBin). Free, one undo step. Returns the new card id; cable it ' +
        'with connectNodes.',
    classification: 'reversible',
    params: [
        { id: 'binItemId', type: 'string', required: true, description: 'The Bin item id from listBin.' },
        ...SPOT_PARAMS,
    ],
    run: async (args) => {
        const assetId = String(args.binItemId ?? '').trim();
        if (!assetId) return { ok: false, message: 'Which Bin item? Give its id (listBin lists them).' };
        const spot = spotFrom(args);
        if (!spot.ok) return { ok: false, message: spot.message };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        // Job 4: the SAME on-screen, never-on-a-card spot as the Bin drag's other doors (visibleSpot) — `free`.
        const r = doors.putBinAsset(assetId, { ...spot.at, free: true });
        if (!r.ok) return { ok: false, message: r.error };
        const node = await readCard(doors, r.cardId);
        if (!node) return { ok: false, message: 'I asked the canvas for the card but it is not on the canvas.' };
        const label = String(node.data.label ?? 'Bin item');
        return {
            ok: true,
            message: `“${label}” is on the canvas (card ${r.cardId}).`,
            say: `“${label}” is on the canvas.`,
            data: { cardId: r.cardId, binItemId: assetId },
        };
    },
};

/* ─── deleteCanvasCard ──────────────────────────────────────────── */
function cardWords(cardId: string): string {
    const n = getCanvasCardDoors()?.read(cardId);
    if (!n) return `card ${cardId}`;
    const kind = canvasCardKindOf(n);
    if (kind) return `the ${CARD_WORD[kind]} card (${cardShownWords(kind, n.data)})`;
    return n.data.label ? `the “${String(n.data.label)}” card` : `card ${cardId}`;
}

export const deleteCanvasCard: ADTool = {
    key: 'deleteCanvasCard',
    area: 'muybridge',
    label: 'Delete a card from the canvas',
    description:
        'Delete a card from the Muybridge canvas (with its cables) — the SAME as the card menu\'s Delete. Not for shots ' +
        '(a shot is the timeline\'s; use the shot tools). The director is asked first. Ctrl+Z brings it back.',
    classification: 'reversible',
    params: [{ id: 'cardId', type: 'string', required: true, description: 'The canvas card id.' }],
    destroys: (args) => `Delete ${cardWords(String(args.cardId ?? '').trim())} from the canvas? Its cables go with it. Ctrl+Z brings it back.`,
    run: async (args) => {
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return { ok: false, message: 'Which card? Give its canvas card id.' };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const words = cardWords(cardId);
        const r = doors.remove(cardId);
        if (!r.ok) return { ok: false, message: r.error };
        for (let i = 0; i < 10 && doors.read(cardId); i++) await new Promise((res) => setTimeout(res, 100));
        if (doors.read(cardId)) return { ok: false, message: `${words} is still on the canvas.` };
        return { ok: true, message: `Deleted ${words} (card ${cardId}). Ctrl+Z brings it back.`, say: `Deleted ${words}. Ctrl+Z brings it back.`, data: { cardId } };
    },
};

/* ─── duplicateCanvasCard ───────────────────────────────────────── */
export const duplicateCanvasCard: ADTool = {
    key: 'duplicateCanvasCard',
    area: 'muybridge',
    label: 'Duplicate a card on the canvas',
    description: 'Make a copy of a canvas card next to it — the SAME as the card menu\'s Duplicate (not for shots). Free, one undo step. Returns the copy\'s id.',
    classification: 'reversible',
    params: [{ id: 'cardId', type: 'string', required: true, description: 'The canvas card id to copy.' }],
    run: async (args) => {
        const cardId = String(args.cardId ?? '').trim();
        if (!cardId) return { ok: false, message: 'Which card? Give its canvas card id.' };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const r = doors.duplicate(cardId);
        if (!r.ok) return { ok: false, message: r.error };
        const node = await readCard(doors, r.cardId);
        if (!node) return { ok: false, message: 'I asked the canvas for a copy but it is not on the canvas.' };
        const words = cardWords(r.cardId);
        return { ok: true, message: `Copied it: ${words} (card ${r.cardId}).`, say: `Copied it: ${words}.`, data: { cardId: r.cardId, from: cardId } };
    },
};

/* ─── groupCanvasCards / ungroupCanvasCards ─────────────────────── */
const idList = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v ?? '').split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean);

export const groupCanvasCards: ADTool = {
    key: 'groupCanvasCards',
    area: 'muybridge',
    label: 'Group cards on the canvas',
    description: 'Put two or more canvas cards in one named group box — the SAME as Group Selected. Free, one undo step. Returns the group id.',
    classification: 'reversible',
    params: [
        { id: 'cardIds', type: 'string', required: true, description: 'The card ids, comma separated (two or more).' },
        { id: 'name', type: 'string', description: 'The group\'s name.' },
    ],
    run: async (args) => {
        const ids = [...new Set(idList(args.cardIds))];
        if (ids.length < 2) return { ok: false, message: 'A group needs at least two cards — give two or more card ids.' };
        if (args.name != null && typeof args.name !== 'string') return { ok: false, message: 'The group\'s name must be text.' };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const r = doors.group(ids, args.name as string | undefined);
        if (!r.ok) return { ok: false, message: r.error };
        const node = await readCard(doors, r.cardId);
        if (!node) return { ok: false, message: 'I asked the canvas for the group but it is not on the canvas.' };
        const inside = (node.data.childNodeIds as string[] | undefined) ?? [];
        const missing = ids.filter((id) => !inside.includes(id));
        const nm = node.data.label ? ` “${String(node.data.label)}”` : '';
        return {
            ok: true,
            message: `Grouped ${inside.length} cards in group${nm} (group ${r.cardId}).${missing.length ? ` Not in it: ${missing.join(', ')} (groups can't go inside a group).` : ''}`,
            say: `Grouped ${inside.length} cards${nm ? ` as${nm}` : ''}.`,
            data: { groupId: r.cardId, cardIds: inside },
        };
    },
};

export const ungroupCanvasCards: ADTool = {
    key: 'ungroupCanvasCards',
    area: 'muybridge',
    label: 'Ungroup cards on the canvas',
    description: 'Undo a group box — the SAME as the group\'s Ungroup: the cards stay where they are, only the box goes. Free, one undo step.',
    classification: 'reversible',
    params: [{ id: 'groupId', type: 'string', required: true, description: 'The group\'s card id.' }],
    run: async (args) => {
        const groupId = String(args.groupId ?? '').trim();
        if (!groupId) return { ok: false, message: 'Which group? Give its card id.' };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const r = doors.ungroup(groupId);
        if (!r.ok) return { ok: false, message: r.error };
        for (let i = 0; i < 10 && doors.read(groupId); i++) await new Promise((res) => setTimeout(res, 100));
        if (doors.read(groupId)) return { ok: false, message: 'The group box is still on the canvas.' };
        return { ok: true, message: `Ungrouped (group ${groupId}) — the cards stay on the canvas.`, say: 'Ungrouped — the cards stay on the canvas.', data: { groupId } };
    },
};

/* ─── addStickyNote ─────────────────────────────────────────────── */
export const addStickyNote: ADTool = {
    key: 'addStickyNote',
    area: 'muybridge',
    label: 'Add a sticky note to the canvas',
    description: 'Put a sticky note with words on the Muybridge canvas — the SAME as Add Node ▸ Sticky Note. A note only: it feeds no shot. Free, one undo step.',
    classification: 'reversible',
    params: [{ id: 'text', type: 'string', required: true, description: 'The note\'s words.' }, ...SPOT_PARAMS],
    run: async (args): Promise<ADToolResult> => {
        if (typeof args.text !== 'string') return { ok: false, message: 'Give the note\'s words as text.' };
        const spot = spotFrom(args);
        if (!spot.ok) return { ok: false, message: spot.message };
        const doors = getCanvasCardDoors();
        if (!doors) return { ok: false, message: CLOSED };
        const write: CardWrite = { kind: 'sticky', text: args.text };
        const r = doors.add('sticky', spot.at, write);
        if (!r.ok) return { ok: false, message: `No sticky note added: ${r.error}` };
        const node = await readCard(doors, r.cardId, (d) => cardHolds(write, d));
        if (!node || !cardHolds(write, node.data)) return { ok: false, message: 'I asked the canvas for a sticky note but it is not there with those words.' };
        return { ok: true, message: `Added a sticky note (card ${r.cardId}): ${cardShownWords('sticky', node.data)}.`, say: `Added a sticky note: ${cardShownWords('sticky', node.data)}.`, data: { cardId: r.cardId, kind: 'sticky', write } };
    },
};

/** In registry order (appended LAST in AD_TOOLS so the cached tool prefix stays byte-identical). */
export const AD_CANVAS_CARD_TOOLS: ADTool[] = [
    addCanvasCard, setCanvasCard, setShotPrompt, putOnCanvas, deleteCanvasCard,
    duplicateCanvasCard, groupCanvasCards, ungroupCanvasCards, addStickyNote,
];
