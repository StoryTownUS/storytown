/* ═══════════════════════════════════════════════════════════════
   muybridge-connect.ts — ONE rule: what a cable MEANS is decided by
   WHAT it connects, never by which dot you managed to hit.

   OWNER (the owner, 2026-10-25 / t_f326192d):
     "cables connect to the WHOLE CARD, not to one dot … the app works
      out the meaning from WHAT is connected."
     · picture  → shot   = BLUE picture input. Fills the next free role in
                           order: first frame, then last frame, then keyframes
                           (the model's own limit). The role is changed in the
                           shot's Properties ▸ Inputs list, never by the dot.
     · sound    → shot   = GREEN sound input. A green sound CARD (`soundNode`)
                           counts as `sound` (t_50fc8b6f), and the wire lands on
                           the shot's own green `audio-in` port and MEANS the
                           timeline link (`linkShotToSound` — the SAME door
                           `soundClipId` rides; never a second truth).
     · shot/video → shot = GOLD  = the timeline order: the target goes right
                           after the source (the gold=timeline function).
     · anything that makes no sense (sound → picture …) = REFUSED, with a
       short plain sentence — never a silent drop.

   This module is the SINGLE source of that rule. Three doors call it:
     1. the canvas `isValidConnection` (lights the wire up / greys it),
     2. the canvas `onConnect` (writes the wire),
     3. the 1st AD's `connectNodes` tool (ad-muybridge-tools).
   Never re-derive the meaning anywhere else — a second copy drifts.

   Pure: no React, no DOM, no store. The node KIND is injected by the
   caller (the canvas knows its own Node union; tests pass a plain string).
   ═══════════════════════════════════════════════════════════════ */

/** What a card IS, for the purpose of reading a cable. Not a handle — a KIND of thing. */
export type ConnectNodeKind =
    | 'picture'      // a still / imported image / exported frame — feeds pictures
    | 'shot'         // a video shot card (segmentNode)
    | 'sound'        // a sound clip card (segmentNode with a sound job)
    | 'prompt'       // a prompt / direction card
    | 'output'       // a transition / output node
    | 'scene-audio'  // the per-scene audio lane
    | 'merge'        // TOOLS-B1: the Merge tool card (Foreground/Background/Matte in, clip out)
    | 'matte'        // TOOLS-B2: the Matte tool card (clip in, matte out)
    | 'finishing'    // TOOLS-B4: Refine Details / Upscale / Decompression (clip in, clip out)
    | 'bible'        // Job 4: a Story Bible card (one out point `bible-out`)
    | 'coverage'     // Job 4: a Coverage & Blocking card (one out point per camera, `camera:<shotId>`)
    | 'previs'       // previs-4-card: a Previs card (one out point `previs-out`) → a shot's Movement
    | 'edit'         // Job 4: the Edit tool card (a modifier whose toolKey is 'edit') — takes a Bible / camera cable
    | 'unknown';

/** What the cable turns out to BE. Colour follows this (blue / green / gold / bronze). */
export type ConnectMeaning = 'picture' | 'sound' | 'timeline' | 'prompt' | 'reference';

/** Job 4: the Story Bible / camera cable points (canvas-cables re-exports them). A camera's point = prefix + its shot id. */
export const REFERENCE_HANDLES = { bibleOut: 'bible-out', cameraPrefix: 'camera:', in: 'bible-in', previsOut: 'previs-out' } as const;
export const PREVIS_TARGET_REFUSAL = 'A Previs cable goes into a shot card — its Movement.';
export const REFERENCE_TARGET_REFUSAL = 'A Story Bible or camera cable goes into a shot card or an Edit card — or let go on empty canvas for a New picture.';
export const REFERENCE_SOUND_REFUSAL = 'A sound takes no Story Bible or camera cable — wire it into a picture shot.';

export interface ConnectRequest {
    sourceKind: ConnectNodeKind;
    targetKind: ConnectNodeKind;
}

export type ConnectResolution =
    | {
        ok: true;
        meaning: ConnectMeaning;
        /** The REAL target handle the wiring pass reads (the hub translates onto it). */
        targetHandle: string;
        /** The REAL source handle the wiring pass reads. */
        sourceHandle: string;
        /** picture → shot: the role this cable fills, by ORDER of arrival. */
        role?: 'first' | 'last' | 'keyframe';
    }
    | { ok: false; message: string };

/* ── THE WHOLE-CARD HUB. Every card carries ONE small source grab spot (`out`) to START
 * a drag, and its WHOLE BODY is one target (`in`) — so a cable dropped ANYWHERE on the
 * card connects. The two hub ids are NEUTRAL: they carry no role. The MEANING is read
 * from the two NODE KINDS by `resolveConnectionMeaning` and translated onto the REAL
 * handles below, which is what every downstream reader (wiring pass, job derivation,
 * deriveSequenceOrder, keyframes) still sees. */
export const CONNECT_HUB_OUT = 'out';
export const CONNECT_HUB_IN = 'in';

/* ── t_b69416f6 — THE PICTURE ZONES' CABLE STRIPS. ──
 * The owner's zones put a REAL source handle on each side strip of a card's PICTURE
 * (`.mb-zone--cable`): a drag from a strip STARTS a cable. Those strips are a SECOND
 * way to start the same drag the small `out` pip starts, so they must be read as the
 * SAME neutral hub source — otherwise `onConnect` would write the raw strip id
 * (`cable-left`) onto the wire and every downstream reader (the wiring pass, job
 * derivation, deriveSequenceOrder) would miss it.
 * The strip ids are therefore declared HERE, beside the hub ids, and every hub check
 * asks `isCableStripHandle` — never a string literal in the canvas. */
export const CABLE_STRIP_LEFT = 'cable-left';
export const CABLE_STRIP_RIGHT = 'cable-right';

/** True for a picture-zone cable strip handle (a drag from a side strip). */
export function isCableStripHandle(handle: string | null | undefined): boolean {
    return handle === CABLE_STRIP_LEFT || handle === CABLE_STRIP_RIGHT;
}

/** True when a connection (either end) started on a NEUTRAL hub source — the small
 *  `out` pip OR a picture-zone cable strip. Both mean "start a cable"; the MEANING
 *  comes from the two node kinds, never from which one the user grabbed. */
export function isHubSourceHandle(handle: string | null | undefined): boolean {
    return handle === CONNECT_HUB_OUT || isCableStripHandle(handle);
}

/** The real handles, named once. The hub never invents a port the readers don't know. */
export const CONNECT_HANDLES = {
    pictureOut: 'image-out',   // any picture source's output
    pictureIn: 'pictures',     // the ONE shot picture input (multi-consumer)
    promptOut: 'prompt-out',
    promptIn: 'prompt',        // the shot's prompt input
    sequenceOut: 'sequence-out', // gold: "what comes next" (timeline order)
    sequenceIn: 'sequence-in',
    audioOut: 'audio-out',     // a shot/sound clip's sound output
    /**
     * The GREEN sound input. Two cards render it, and they mean the same thing:
     *  · `MuybridgeSceneAudioNode` — the per-scene audio lane;
     *  · the SHOT card (`SegmentCard`, t_50fc8b6f) — the green cable MEANS the same
     *    timeline link `soundClipId` carries (`linkShotToSound`).
     * A shot card that does not render it would make React Flow drop the cable (error
     * 008) — mount the port before you ever write the wire.
     */
    audioIn: 'audio-in',
} as const;

/* ═══════════════════════════════════════════════════════════════
   TOOLS-B1 (2026-11-07) — THE MERGE CARD'S PORTS.

   Nuke-style Merge needs to know WHICH of its three inputs a cable landed on
   (Foreground / Background / Matte), not just the two node KINDS — so unlike
   every other card, Merge does NOT use the whole-card hub (`CONNECT_HUB_IN`).
   It renders three REAL target handles + one real source handle, and this
   small rule decides a drop onto one of the three inputs:
     · a picture or a clip (shot) card may feed ANY of the three — the Matte
       input "accepts any clip for now" (owner plan, phase B);
     · a Merge card's own output can never feed its own input (no self-loop);
     · anything else is refused with a plain sentence, same as every other door.
   The canvas calls this ONLY when `targetHandle` is one of `MERGE_HANDLES`'s
   three inputs; everything else still goes through `resolveConnectionMeaning`. */
export const MERGE_HANDLES = {
    fgIn: 'merge-fg-in',
    bgIn: 'merge-bg-in',
    matteIn: 'merge-matte-in',
    clipOut: 'merge-clip-out',
} as const;

const MERGE_INPUT_HANDLES: readonly string[] = [MERGE_HANDLES.fgIn, MERGE_HANDLES.bgIn, MERGE_HANDLES.matteIn];

/** True for a drop target that is one of the Merge card's three inputs. */
export function isMergeInputHandle(handle: string | null | undefined): boolean {
    return !!handle && MERGE_INPUT_HANDLES.includes(handle);
}

/** A clip-like source the Merge ports take: a picture, a shot/video card, or ANOTHER Merge
 *  card's own output (TOOLS-B1 review fix, hole 4: Nuke-style merge chaining). */
function isClipKind(kind: ConnectNodeKind): boolean {
    return kind === 'picture' || kind === 'shot' || kind === 'merge' || kind === 'finishing';
}

export interface MergeConnectRequest {
    sourceNodeId: string | null | undefined;
    targetNodeId: string | null | undefined;
    sourceKind: ConnectNodeKind;
    targetHandle: string;
    /** TOOLS-B5: the handle the drag STARTED on (e.g. a shot's GOLD `sequence-out`). Optional —
     *  `toolSourceHandle` maps it to the edge's real source handle. */
    sourceHandle?: string | null;
}

/** TOOLS-B5: a sound (shot sound, sound card, scene audio) — never a tool input. */
function isSoundKind(kind: ConnectNodeKind): boolean {
    return kind === 'sound' || kind === 'scene-audio';
}

/**
 * TOOLS-B5 — the REAL source handle a cable INTO a tool card is written on.
 * A drag may start on ANY of a card's grab spots — the small hub `out`, a picture-zone
 * cable strip, or a shot's GOLD `sequence-out` dot. Into a tool input it always means the
 * same thing ("this card's clip"), so the edge is written on the card's clip output:
 *   matte card → `matte-out` · Merge → `merge-clip-out` · finishing → `finish-clip-out`
 *   picture / shot → the hub `out` — NEVER `sequence-out`: a gold source handle would paint
 *   the cable gold AND make the order readers treat it as a timeline link (the shot would
 *   look moved in / out of its sequence).
 */
export function toolSourceHandle(sourceKind: ConnectNodeKind, _sourceHandle?: string | null): string {
    if (sourceKind === 'matte') return MATTE_HANDLES.matteOut;
    if (sourceKind === 'merge') return MERGE_HANDLES.clipOut;
    if (sourceKind === 'finishing') return FINISH_HANDLES.clipOut;
    // Every picture/shot grab spot (hub `out`, cable strip, gold `sequence-out`) = the same clip.
    return CONNECT_HUB_OUT;
}

/** The ONE rule for a drop onto a Merge input port. See the block comment above. */
export function resolveMergeConnection(req: MergeConnectRequest): ConnectResolution {
    if (!isMergeInputHandle(req.targetHandle)) {
        return { ok: false, message: 'That is not one of the Merge card’s inputs.' };
    }
    if (req.sourceNodeId && req.targetNodeId && req.sourceNodeId === req.targetNodeId) {
        return { ok: false, message: 'A Merge card can’t feed its own input.' };
    }
    // TOOLS-B2: a Matte card's output is a matte — it feeds ONLY the Matte port, and its
    // cable gets its OWN dedicated source handle (MATTE_HANDLES.matteOut, dashed chalk
    // #ece6d8 — see `edgeKindColor`/`dressEdge` in muybridge-edges.tsx), never the hub.
    if (req.sourceKind === 'matte') {
        if (req.targetHandle !== MERGE_HANDLES.matteIn) {
            return { ok: false, message: 'A matte only feeds the Matte port.' };
        }
        return {
            ok: true,
            meaning: 'picture',
            sourceHandle: MATTE_HANDLES.matteOut,
            targetHandle: req.targetHandle,
        };
    }
    if (isSoundKind(req.sourceKind)) {
        return { ok: false, message: 'A sound can’t go into Merge.' };
    }
    if (!isClipKind(req.sourceKind)) {
        return { ok: false, message: 'Merge only takes a picture or a clip here.' };
    }
    return {
        ok: true,
        meaning: 'picture',
        sourceHandle: toolSourceHandle(req.sourceKind, req.sourceHandle),
        targetHandle: req.targetHandle,
    };
}

/* ═══════════════════════════════════════════════════════════════
   TOOLS-B2 (2026-11-07) — THE MATTE CARD'S PORTS.

   The Matte ("Alpha Gen") tool card takes ONE clip in and makes ONE matte out —
   its engine comes from `toolEngines('video-matte', ctx)` (the grid), never a
   hand-picked list. Like Merge, it needs a REAL per-port handle on its input
   (not the whole-card hub) so its wiring never collides with a shot's own
   picture/sound ports; its OUTPUT is also a REAL dedicated handle (not the hub)
   because a matte cable always carries the SAME meaning wherever it lands —
   see `resolveMergeConnection` above for the dashed-chalk branch when it feeds
   Merge's Matte port. */
export const MATTE_HANDLES = {
    clipIn: 'matte-clip-in',
    matteOut: 'matte-out',
} as const;

/** True for a drop target that is the Matte card's one clip input. */
export function isMatteInputHandle(handle: string | null | undefined): boolean {
    return handle === MATTE_HANDLES.clipIn;
}

export interface MatteConnectRequest {
    sourceNodeId: string | null | undefined;
    targetNodeId: string | null | undefined;
    sourceKind: ConnectNodeKind;
    targetHandle: string;
    /** TOOLS-B5: the handle the drag started on — see `toolSourceHandle`. */
    sourceHandle?: string | null;
}

/** The ONE rule for a drop onto the Matte card's clip input. */
export function resolveMatteConnection(req: MatteConnectRequest): ConnectResolution {
    if (!isMatteInputHandle(req.targetHandle)) {
        return { ok: false, message: 'That is not the Matte card’s clip input.' };
    }
    if (req.sourceNodeId && req.targetNodeId && req.sourceNodeId === req.targetNodeId) {
        return { ok: false, message: 'A Matte card can’t feed its own input.' };
    }
    if (isSoundKind(req.sourceKind)) {
        return { ok: false, message: 'A sound can’t go into Matte.' };
    }
    if (!isClipKind(req.sourceKind)) {
        return { ok: false, message: 'Matte only takes a picture or a clip here.' };
    }
    return {
        ok: true,
        meaning: 'picture',
        sourceHandle: toolSourceHandle(req.sourceKind, req.sourceHandle),
        targetHandle: req.targetHandle,
    };
}

/* ═══════════════════════════════════════════════════════════════
   TOOLS-B4 (2026-11-07) — THE FINISHING CARDS' PORTS (Refine Details / Upscale /
   Decompression). ONE clip in (left, level with the preview), ONE clip out (right).
   Real per-port handles like Matte's — never the whole-card hub — and NO gold
   order ports: a tool card never joins the shot sequence (owner). The OUTPUT is a
   clip, so it feeds Merge / Matte / another finishing card (`isClipKind`). */
export const FINISH_HANDLES = {
    clipIn: 'finish-clip-in',
    clipOut: 'finish-clip-out',
} as const;

/** True for a drop target that is a finishing card's one clip input. */
export function isFinishInputHandle(handle: string | null | undefined): boolean {
    return handle === FINISH_HANDLES.clipIn;
}

/** The ONE rule for a drop onto a finishing card's clip input. */
export function resolveFinishConnection(req: MatteConnectRequest): ConnectResolution {
    if (!isFinishInputHandle(req.targetHandle)) {
        return { ok: false, message: 'That is not this tool card’s clip input.' };
    }
    if (req.sourceNodeId && req.targetNodeId && req.sourceNodeId === req.targetNodeId) {
        return { ok: false, message: 'A tool card can’t feed its own input.' };
    }
    if (req.sourceKind === 'matte') {
        return { ok: false, message: 'A matte only feeds Merge’s Matte port.' };
    }
    if (isSoundKind(req.sourceKind)) {
        return { ok: false, message: 'A sound can’t go into this tool.' };
    }
    if (!isClipKind(req.sourceKind)) {
        return { ok: false, message: 'This tool only takes a picture or a clip here.' };
    }
    return { ok: true, meaning: 'picture', sourceHandle: toolSourceHandle(req.sourceKind, req.sourceHandle), targetHandle: req.targetHandle };
}

/* GUIDE-FRAMES leftover (owner GO 2026-12-09, change-cards mockup v1 "Leo — space-suit look" wired into Replace
   Character): a Change it card's picture slot (Character / Style / Background / Reference picture) takes a cable from a
   PICTURE card — the same per-port tool-input rule as Merge / Matte / finishing. The card reads the wired card's Bin
   picture into the slot (MuybridgeModifierNode `useWiredPicture`). */
export const CHANGE_HANDLES = { pictureIn: 'change-picture-in' } as const;

/** The ONE rule for a drop onto a Change it card's picture slot. */
export function resolveChangePictureConnection(req: MatteConnectRequest): ConnectResolution {
    if (req.targetHandle !== CHANGE_HANDLES.pictureIn) return { ok: false, message: 'That is not this card’s picture slot.' };
    if (req.sourceNodeId && req.targetNodeId && req.sourceNodeId === req.targetNodeId) return { ok: false, message: 'A tool card can’t feed its own input.' };
    if (req.sourceKind !== 'picture') return { ok: false, message: 'This slot takes a picture card (a still from the Bin or a storyboard picture).' };
    return { ok: true, meaning: 'picture', sourceHandle: toolSourceHandle(req.sourceKind, req.sourceHandle), targetHandle: req.targetHandle };
}

/* ═══════════════════════════════════════════════════════════════
   TOOLS-B5 (2026-11-07) — WIRES INTO TOOL CARDS: ONE door for every tool input.
   While a wire is dragged over a tool card, the card shows each input as a big drop
   zone (ToolCardShell). The user drops on the zone he wants and the cable connects to
   EXACTLY that input — never "the first free one". Every tool input (Merge's three,
   Matte's clip in, a finishing card's clip in) is decided HERE by the per-card rules
   above; the canvas, the zones' greyed state and the cable colour all read this file.
   ═══════════════════════════════════════════════════════════════ */

/** What a tool input carries — decides the cable colour (clip = purple, matte = dashed chalk). */
export type ToolInputKind = 'clip' | 'matte';

/** The kind of a tool card's input handle, or null when it isn't a tool input. */
export function toolInputKindOf(handle: string | null | undefined): ToolInputKind | null {
    if (!handle) return null;
    if (handle === MERGE_HANDLES.matteIn) return 'matte';
    if (handle === MERGE_HANDLES.fgIn || handle === MERGE_HANDLES.bgIn) return 'clip';
    if (handle === MATTE_HANDLES.clipIn || handle === FINISH_HANDLES.clipIn || handle === CHANGE_HANDLES.pictureIn) return 'clip';
    return null;
}

/** True for any tool card input handle (Merge / Matte / finishing). */
export function isToolInputHandle(handle: string | null | undefined): boolean {
    return toolInputKindOf(handle) !== null;
}

/** The ONE rule for a cable into ANY tool input: dispatches to that card's own rule. */
export function resolveToolInputConnection(req: MergeConnectRequest): ConnectResolution {
    if (isMergeInputHandle(req.targetHandle)) return resolveMergeConnection(req);
    if (isMatteInputHandle(req.targetHandle)) return resolveMatteConnection(req);
    if (isFinishInputHandle(req.targetHandle)) return resolveFinishConnection(req);
    if (req.targetHandle === CHANGE_HANDLES.pictureIn) return resolveChangePictureConnection(req);
    return { ok: false, message: 'That is not one of this tool card’s inputs.' };
}

/** "Foreground, Background or Matte" — the input names as one plain list. */
export function inputList(labels: readonly string[]): string {
    if (labels.length <= 1) return labels[0] ?? 'an input';
    return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

export type ToolDropDecision =
    | { action: 'connect'; targetHandle: string }
    | { action: 'note'; message: string };

/**
 * TOOLS-B5 — a wire LET GO over a tool card. `zoneHandle` = the input of the zone (or the
 * input dot) under the pointer; null when the pointer is on the card but outside every zone.
 * Outside a zone NOTHING connects — a short note names the zones (never a silent refusal,
 * never "the first free input"). Whether the zone can TAKE the wire is the next question,
 * answered by `resolveToolInputConnection`.
 */
export function resolveToolDrop(input: { zoneHandle: string | null | undefined; inputLabels: readonly string[] }): ToolDropDecision {
    if (input.zoneHandle && isToolInputHandle(input.zoneHandle)) {
        return { action: 'connect', targetHandle: input.zoneHandle };
    }
    return { action: 'note', message: `Drop on ${inputList(input.inputLabels)}.` };
}

/**
 * The ONE rule. Given what is on each end, say what the cable means — or refuse
 * it with a short plain sentence the user reads in a toast.
 */
export function resolveConnectionMeaning(req: ConnectRequest): ConnectResolution {
    const { sourceKind, targetKind } = req;

    // ── Job 4: Story Bible card / Coverage camera → shot or Edit card : the entry goes along as an @mention. ──
    // The camera's source handle is the PREFIX here — the caller appends the camera's shot id.
    if (sourceKind === 'bible' || sourceKind === 'coverage') {
        if (targetKind === 'shot' || targetKind === 'edit') {
            return { ok: true, meaning: 'reference', sourceHandle: sourceKind === 'bible' ? REFERENCE_HANDLES.bibleOut : REFERENCE_HANDLES.cameraPrefix, targetHandle: REFERENCE_HANDLES.in };
        }
        return { ok: false, message: targetKind === 'sound' ? REFERENCE_SOUND_REFUSAL : REFERENCE_TARGET_REFUSAL };
    }

    // ── previs-4-card: Previs card → shot : the picked take is the shot's Movement (read at run time, canvas-cables). ──
    if (sourceKind === 'previs') {
        if (targetKind === 'shot') return { ok: true, meaning: 'reference', sourceHandle: REFERENCE_HANDLES.previsOut, targetHandle: REFERENCE_HANDLES.in };
        return { ok: false, message: targetKind === 'sound' ? REFERENCE_SOUND_REFUSAL : PREVIS_TARGET_REFUSAL };
    }

    // ── picture → shot : BLUE. The next free role is filled by the shooter's hand. ──
    if (sourceKind === 'picture' && targetKind === 'shot') {
        return { ok: true, meaning: 'picture', sourceHandle: CONNECT_HANDLES.pictureOut, targetHandle: CONNECT_HANDLES.pictureIn };
    }

    // ── sound → shot : GREEN. A shot can take its sound. ──
    if (sourceKind === 'sound' && targetKind === 'shot') {
        return { ok: true, meaning: 'sound', sourceHandle: CONNECT_HANDLES.audioOut, targetHandle: CONNECT_HANDLES.audioIn };
    }
    // A shot's sound can also feed ANOTHER shot (music under a picture). Same green port. ──
    if (sourceKind === 'sound' && targetKind === 'sound') {
        return { ok: true, meaning: 'sound', sourceHandle: CONNECT_HANDLES.audioOut, targetHandle: CONNECT_HANDLES.audioIn };
    }
    // A shot's own sound (a made clip) can also feed the scene audio lane.
    if (sourceKind === 'shot' && targetKind === 'scene-audio') {
        return { ok: true, meaning: 'sound', sourceHandle: CONNECT_HANDLES.audioOut, targetHandle: CONNECT_HANDLES.audioIn };
    }
    if (sourceKind === 'sound' && targetKind === 'scene-audio') {
        return { ok: true, meaning: 'sound', sourceHandle: CONNECT_HANDLES.audioOut, targetHandle: CONNECT_HANDLES.audioIn };
    }

    // ── shot/video → shot : GOLD = the timeline order. The target goes right after the source. ──
    if (sourceKind === 'shot' && targetKind === 'shot') {
        return { ok: true, meaning: 'timeline', sourceHandle: CONNECT_HANDLES.sequenceOut, targetHandle: CONNECT_HANDLES.sequenceIn };
    }

    // ── prompt → shot : the shot's words come from a prompt card. ──
    if (sourceKind === 'prompt' && targetKind === 'shot') {
        return { ok: true, meaning: 'prompt', sourceHandle: CONNECT_HANDLES.promptOut, targetHandle: CONNECT_HANDLES.promptIn };
    }

    // ── Everything else is a REFUSAL — short, plain, never silent. ──
    return { ok: false, message: refusalMessage(sourceKind, targetKind) };
}

/** The plain sentence a refusal shows. One line, the user's words. */
export function refusalMessage(sourceKind: ConnectNodeKind, targetKind: ConnectNodeKind): string {
    if (targetKind === 'picture') return 'A picture takes no cables — pictures only feed shots.';
    if (targetKind === 'prompt') return 'A prompt card takes a prompt cable only.';
    if (targetKind === 'output') return 'An output takes a shot, not this.';
    // (sound → sound is ACCEPTED now — see resolveConnectionMeaning: a green cable between two
    //  shots means the same sound link. The old refusal sentence is gone, not kept dead here.)
    if (sourceKind === 'unknown' || targetKind === 'unknown') return 'Those two cards can’t be connected.';
    return 'That cable makes no sense here — it was not made.';
}

/** Colour by meaning — blue pictures, green sound, gold timeline, bronze prompt. */
export function meaningColor(meaning: ConnectMeaning): string {
    if (meaning === 'picture') return '#4f8ef7';   // blue
    if (meaning === 'sound')   return '#64d082';   // green
    if (meaning === 'timeline') return '#d2a23c';  // gold
    return '#b3793a';                              // bronze (prompt)
}

/* ═══════════════════════════════════════════════════════════════
   t_db1fc890 — THE COMPASS CABLE. The DIRECTION of the drag picks GOLD or BLUE.

   OWNER (the owner, 2026-10-26): "I can only drag a blue cable. I need to drag
   the GOLD cable — gold means sequence: one image after another… think of a
   compass: if I move the mouse DOWN (or UP) it becomes BLUE. If I move SIDEWAYS
   it becomes GOLD… And where it connects: if I connect to the SIDE of a card it
   is gold, to the TOP or BOTTOM it is blue."

   A drag starts from a NEUTRAL hub source (`out`, or a picture-zone CABLE STRIP),
   so it carries no role: today the MEANING is read from the two node kinds alone
   and a picture→shot drag always came out blue. These two helpers add the ONE
   fact the kinds can't tell you — the DIRECTION of the hand:

     · `cableKindForDrag`  = the COMPASS. Paints the LIVE line while the mouse
                             moves. Sideways (|angle| ≤ 35°) = 'sequence' (gold),
                             otherwise 'belonging' (blue). Under 12 px of travel
                             it stays blue, so a fresh drag never flickers gold.
     · `cableKindForDrop`  = where it LANDS. This is the owner's rule and it WINS:
                             the target card's LEFT / RIGHT quarter = 'sequence';
                             top ∕ bottom ∕ centre = 'belonging'.
     · `buildCompassConnection` = the ONE builder the canvas' connect path runs
                             for a gold drop. It hands back the REAL handle pair
                             (`sequence-out` → `sequence-in`, the gold the wiring
                             pass already reads) plus the DIRECTION (target on the
                             RIGHT = next; on the LEFT = before — the pair swaps),
                             or a LOUD refusal when a card can't carry gold.
   Pure: no React, no DOM, no store.
   ═══════════════════════════════════════════════════════════════ */

/** What the compass says a cable is: 'sequence' = GOLD (timeline order),
 *  'belonging' = the blue picture/sound meaning (today's rule). */
export type CableKind = 'sequence' | 'belonging';

/** The gold cone: a drag within ±35° of horizontal counts as SIDEWAYS. */
export const COMPASS_GOLD_DEG = 35;
/** Below this much travel the direction is meaningless — stay 'belonging'
 *  so a drag does not flash gold on its first pixel. */
export const COMPASS_MIN_TRAVEL_PX = 12;
/** A side quarter of the target card = "this cable means order". */
export const COMPASS_SIDE_QUARTER = 0.25;

/**
 * THE COMPASS. Given the drag's displacement from its start (screen or flow px —
 * only the ANGLE matters), say which colour the live line should be. Sideways
 * (|angle from horizontal| ≤ 35°) = 'sequence' (gold); otherwise 'belonging'.
 * Below `COMPASS_MIN_TRAVEL_PX` of travel: 'belonging' (today's default).
 */
export function cableKindForDrag(dx: number, dy: number): CableKind {
    const travel = Math.hypot(dx, dy);
    if (travel < COMPASS_MIN_TRAVEL_PX) return 'belonging';
    const fromHorizontal = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI); // 0…180
    const angle = fromHorizontal > 90 ? 180 - fromHorizontal : fromHorizontal; // fold to 0…90
    return angle <= COMPASS_GOLD_DEG ? 'sequence' : 'belonging';
}

/** A card's box, in whatever coordinate space the drop point is measured in. */
export interface CableRect { x: number; y: number; width: number; height: number }

/**
 * WHERE IT LANDS decides the FINAL kind (the owner's rule — it beats the compass).
 * The target card's LEFT or RIGHT quarter → 'sequence' (gold); top / bottom /
 * centre → 'belonging' (blue). A point outside the card is 'belonging'.
 */
export function cableKindForDrop(pointX: number, pointY: number, targetRect: CableRect): CableKind {
    if (pointX < targetRect.x || pointX > targetRect.x + targetRect.width) return 'belonging';
    if (pointY < targetRect.y || pointY > targetRect.y + targetRect.height) return 'belonging';
    const inner = pointX - targetRect.x;
    const w = targetRect.width || 1;
    const inLeft = inner <= w * COMPASS_SIDE_QUARTER;
    const inRight = inner >= w * (1 - COMPASS_SIDE_QUARTER);
    return inLeft || inRight ? 'sequence' : 'belonging';
}

/* ── t_a3557818 — WHERE THE POINTER IS DRIVES THE DROP SIDE, NEVER CALL ORDER. ──
 * React Flow calls `onConnect` BEFORE `onConnectEnd`, so reading a "last drop" ref that
 * `onConnectEnd` writes is ALWAYS one gesture stale (usually null) — the gold branch never
 * ran and a sideways drop connected nothing. The drop side must come from the POINTER the
 * canvas tracked during the drag, converted to the target card's own box:
 *     px = flowPoint.x - nodeAbs.x      py = flowPoint.y - nodeAbs.y
 * and handed to `cableKindForDrop`. Pure, so the ORDER bug is pinned by a unit test. */

/** A card's absolute FLOW position + measured size (React Flow `internals.positionAbsolute`). */
export interface NodeAbsBox { x: number; y: number; width: number; height: number }

/**
 * The pointer's position INSIDE the target card, in flow px, from a pointer point already
 * converted to flow coordinates. `null` when the point is not over the card's box or the
 * card box is unusable (no measured size) — the caller then treats the drop as 'belonging'.
 */
export function dropPointInsideCard(
    flowPoint: { x: number; y: number },
    nodeAbs: NodeAbsBox,
): { px: number; py: number } | null {
    if (!nodeAbs || !(nodeAbs.width > 0) || !(nodeAbs.height > 0)) return null;
    const px = flowPoint.x - nodeAbs.x;
    const py = flowPoint.y - nodeAbs.y;
    if (px < 0 || px > nodeAbs.width || py < 0 || py > nodeAbs.height) return null;
    return { px, py };
}

/**
 * THE DROP, FROM THE POINTER — the ONE door the canvas' gold branch asks (t_a3557818).
 * `clientPt` = the last pointer SCREEN px of the drag; `screenToFlow` = React Flow's
 * `screenToFlowPosition`. Maps the screen point to flow coordinates, insets it into the
 * target card's box, and reads the compass. Returns `null` when the pointer is not over
 * the card (or the card box is unusable) — never a guess.
 */
export function dropFromPointer(
    clientPt: { x: number; y: number },
    screenToFlow: (p: { x: number; y: number }) => { x: number; y: number },
    nodeAbs: NodeAbsBox,
): { px: number; py: number; kind: CableKind } | null {
    const flow = screenToFlow({ x: clientPt.x, y: clientPt.y });
    if (!flow) return null;
    const inside = dropPointInsideCard(flow, nodeAbs);
    if (!inside) return null;
    // `cableKindForDrop` measures against a rect's OWN origin, so hand it a zero-origin
    // box of the card's size — px/py are already card-relative.
    const kind = cableKindForDrop(inside.px, inside.py, { x: 0, y: 0, width: nodeAbs.width, height: nodeAbs.height });
    return { px: inside.px, py: inside.py, kind };
}

/** A card that can carry a GOLD cable: a STORYBOARD card — a picture or a shot.
 *  Nothing else can (a prompt, a sound card, the scene-audio lane …).
 *  ⚠️ A `picture` here is a `shot-N` canvas card (a `cardNode`/`shotCard`): its node
 *  TYPE maps to 'picture' AND its id is a timeline position, which is what makes it
 *  orderable. A LOOSE import (`importNode`, id `pic-N`) is also kind 'picture' but has
 *  NO timeline position, so `isTimelineCard` below is the second half of the test —
 *  without it a gold drop onto a loose import would pass this builder and then fail
 *  inside `runGoldCable` with a different sentence (a double refusal, not one). */
export function canCarryGold(kind: ConnectNodeKind): boolean {
    return kind === 'picture' || kind === 'shot';
}

/** A node id that names a REAL timeline position (`shot-{index}`) — the ONLY ids
 *  `applyTimelineRequest` / `deriveSequenceOrder` can order. A loose import has none. */
export function isTimelineCard(nodeId: string | null | undefined): boolean {
    return /^shot-\d+$/.test(nodeId ?? '');
}

/** The ONE plain sentence a gold refusal shows. */
export const GOLD_REFUSAL = 'Gold cables join pictures and shots in order.';

export type CompassConnection =
    | { ok: true; meaning: 'timeline'; source: string; target: string; sourceHandle: string; targetHandle: string }
    | { ok: false; message: string };

/**
 * Build the REAL gold connection for a dropped compass cable — or refuse loudly.
 *
 * DIRECTION (owner): the target on the RIGHT of the source comes NEXT; the target
 * on the LEFT comes BEFORE, so the pair is SWAPPED (the wire always runs
 * left-card → right-card, whatever direction the hand dragged).
 *
 * Only 'sequence' is this builder's job: a 'belonging' drop belongs to
 * `resolveConnectionMeaning` (today's blue rule), so it refuses here and the
 * caller falls back — never a second copy of that rule.
 */
export function buildCompassConnection(
    source: string,
    target: string,
    kind: CableKind,
    sourceKind: ConnectNodeKind,
    targetKind: ConnectNodeKind,
    srcRect: CableRect,
    tgtRect: CableRect,
): CompassConnection {
    if (kind !== 'sequence') return { ok: false, message: GOLD_REFUSAL };
    if (!canCarryGold(sourceKind) || !canCarryGold(targetKind)) {
        return { ok: false, message: GOLD_REFUSAL };
    }
    // BOTH ends must sit at a REAL timeline position, or the door `runGoldCable` opens
    // (`applyTimelineRequest`) has nothing to order — refuse HERE with the ONE sentence
    // rather than let it fail later with a second, different one.
    if (!isTimelineCard(source) || !isTimelineCard(target)) {
        return { ok: false, message: GOLD_REFUSAL };
    }
    const targetIsRightOfSource = tgtRect.x >= srcRect.x;
    const from = targetIsRightOfSource ? source : target;
    const to = targetIsRightOfSource ? target : source;
    return {
        ok: true,
        meaning: 'timeline',
        source: from,
        target: to,
        sourceHandle: CONNECT_HANDLES.sequenceOut,
        targetHandle: CONNECT_HANDLES.sequenceIn,
    };
}

/**
 * Map a node TYPE STRING (React Flow's `node.type`) + its data to a ConnectNodeKind.
 * Injected facts keep this pure — the canvas passes the sound flag.
 * `nodeType` is the React Flow node type; the caller adds `isSound` for a segmentNode.
 */
export function nodeKindFromType(nodeType: string | undefined, isSound?: boolean, data?: Record<string, unknown>): ConnectNodeKind {
    // Job 4: the Edit card's node type follows its tool's kind — it is known by its toolKey.
    if (data?.toolKey === 'edit') return 'edit';
    switch (nodeType) {
        case 'bibleNode':
            return 'bible';
        case 'coverageNode':
            return 'coverage';
        case 'previsNode':
            return 'previs';
        case 'importNode':
        case 'cardNode':
        case 'shotCard':
            return 'picture';
        case 'segmentNode':
            return isSound ? 'sound' : 'shot';
        // The GREEN SOUND CARD (MuybridgeSoundNode) is a sound in its own right — before
        // t_50fc8b6f it had no case here, fell to 'unknown', and every green cable was
        // refused with "Those two cards can't be connected." (`isSound` is irrelevant for
        // this type: a soundNode IS a sound card; the node's own data carries the piece.)
        // TRAP (t_50fc8b6f): a NODE TYPE STRING that isn't in this switch resolves 'unknown',
        // and 'unknown' REFUSES every cable with the generic sentence — so a card type added
        // to `nodeTypes` in MuybridgeNodeGraph.tsx MUST get a case here in the same change, or
        // its cables silently never connect (the green card shipped that way).
        case 'soundNode':
            return 'sound';
        case 'promptNode':
        case 'emotionNode':
            return 'prompt';
        case 'output':
            return 'output';
        case 'sceneAudioNode':
            return 'scene-audio';
        case 'mergeNode':
            return 'merge';
        case 'matteNode':
            return 'matte';
        // TOOLS-B4: the three finishing cards (finishing-cards.ts FINISHING_CARDS nodeType).
        case 'refineNode':
        case 'upscaleNode':
        case 'decompressNode':
        // TOOLS-B7: Grade has the same ports (one clip in, one clip out).
        case 'gradeNode':
            return 'finishing';
        default:
            return 'unknown';
    }
}

/* ── t_0abff331 — THE CARD'S ABSOLUTE BOX, FROM THE APP'S OWN NODE. ──────────────
   `nodeRectRef` used to read `n.internals?.positionAbsolute` off `nodesRef.current`.
   Those are the APP's USER nodes — the live shape is `{id, type, position, data,
   measured}` and they carry NO `internals` (only React Flow's nodeLookup does, behind
   `getInternalNode()`). So the rect was ALWAYS null live, `dropFromPointer` never ran,
   the drop kind was undefined and `resolveSideDrop` returned 'cancel' — every sideways
   gold drop silently connected nothing, while the unit fixtures (which FAKED
   `internals`) stayed green.

   This helper is the ONE place a card rect is read, from what actually exists:
   the ABSOLUTE position comes from React Flow's internal node when the canvas supplies
   it (`positionAbsolute`, parent-aware), and ONLY falls back to the user node's own
   `position` when there is no internal node AND the card is TOP-LEVEL (`!parentId` —
   a child's `position` is parent-relative, so it is not an absolute box).
   Size comes from `measured` (React Flow fills it in once the card is rendered), on
   the internal node when present, else the user node. Pure → testable without React. */
export function cardRectFrom(
    userNode: { position?: { x: number; y: number }; parentId?: string | null; measured?: { width?: number; height?: number } | null } | null | undefined,
    internalNode?: { internals?: { positionAbsolute?: { x: number; y: number } }; position?: { x: number; y: number }; measured?: { width?: number; height?: number } | null } | null | undefined,
): NodeAbsBox | null {
    if (!userNode) return null;
    const abs = internalNode?.internals?.positionAbsolute
        ?? (!userNode.parentId ? internalNode?.position ?? userNode.position : undefined);
    if (!abs) return null;
    const w = internalNode?.measured?.width ?? userNode.measured?.width;
    const h = internalNode?.measured?.height ?? userNode.measured?.height;
    if (!w || !h) return null;
    return { x: abs.x, y: abs.y, width: w, height: h };
}

/** Where a side-strip DROP lands, as far as the canvas's release handler is concerned. */
export type SideDropDecision = 'gold' | 'blue' | 'cancel' | 'none' | 'unreadable';

/** The ONE sentence a drop that landed ON a card but could not be judged shows. */
export const UNREADABLE_DROP_MESSAGE = "Couldn't read where the cable landed — try again";

/**
 * THE ONE DECISION the release handler asks: what should a HUB drag's release DO?
 *
 * WHY THIS EXISTS (t_5605f2b2): both picture-zone CABLE STRIPS are React Flow
 * `type="source"` handles (`muybridge-card-zones.tsx`). In React Flow's default STRICT
 * connection mode a source→source release is not a connection, so xyflow DROPS the
 * gesture before `isValidConnection` / `onConnect` ever run — a sideways gold drop
 * painted the line gold and then connected nothing. The gesture is therefore finished in
 * `handleConnectEnd`, and this pure helper carries the whole rule so it is testable
 * without a canvas (no `connectionMode="loose"` — that would let every blue cable land
 * backwards).
 *
 * Rules, in order:
 *  - `madeEdge` — React Flow already made the connection in `onConnect` (a legacy
 *    dot-to-dot drag, or XYFlow resolving the pair): NOTHING to do → 'none'. This is the
 *    DOUBLE-RUN GUARD; without it the release handler would repeat the edge it just made.
 *  - not `fromHub` — the gesture did not start on a hub source (`out` pip / cable strip):
 *    a legacy drag XYFlow refused is simply a cancel → 'none'.
 *  - `kind === 'sequence'` → 'gold' (the timeline-order door).
 *  - `kind === 'belonging'` → 'blue' (the ordinary blue card cable).
 *  - `overNodeId` SET but `kind` MISSING → 'unreadable' (t_0abff331): the release landed ON
 *    a card, so something was meant — but the rect or the pointer was missing and the drop
 *    could not be judged. That must SHOUT, never a silent nothing (the old `nodeRectRef`
 *    returned null live for every real card, so EVERY sideways drop fell here and vanished).
 *  - `overNodeId` null (released over EMPTY canvas) → 'cancel' — plain and SILENT, the
 *    correct end for a cable let go over nothing.
 */
export function resolveSideDrop(input: {
    fromHub: boolean;
    madeEdge: boolean;
    overNodeId: string | null | undefined;
    kind: CableKind | null | undefined;
}): SideDropDecision {
    if (input.madeEdge) return 'none';
    if (!input.fromHub) return 'none';
    if (!input.overNodeId) return 'cancel';
    if (input.kind === 'sequence') return 'gold';
    if (input.kind === 'belonging') return 'blue';
    return 'unreadable';
}

/* ⚠️ THERE IS DELIBERATELY NO `pointFromFlowish` FALLBACK HERE (removed in t_5605f2b2).
   It read `onConnectEnd`'s `state.to`, and `state.to` is NOT one coordinate space: xyflow
   sets it to the target handle's FLOW point only when the release was VALID
   (`to: result.toHandle && isValid ? rendererPointToPoint(…) : position`) and to a raw
   SCREEN point when it was invalid — exactly the case this handler exists for. The fallback
   is `state.pointer` instead, which is always screen px (`getEventPosition(event,
   containerBounds)`), the same space as `lastPointerRef`. See `MuybridgeNodeGraph.tsx`. */
