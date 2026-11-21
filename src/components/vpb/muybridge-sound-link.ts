/* ═══════════════════════════════════════════════════════════════════════
   t_50fc8b6f — the GREEN CABLE's meaning: sound card → shot.

   OWNER RULE: a green cable from a sound card into a shot means "use this
   sound". That meaning ALREADY exists in the project as the shot's TIMELINE
   LINK — `Segment.source = {kind:'sound', clipId}` + `soundUnlinked`, the
   door `linkShotToSound` / `unlinkShots` in `@/lib/segments` write.

   So there is ONE truth, reached through TWO doors:
     · the green cable on the canvas (this module),
     · the timeline clip menu's Link / Unlink (the SAME `linkShotToSound`).
   The wire never invents a second field; a green cable whose payload is
   MISSING says so loudly (that is the honesty half — no silent no-op).

   What this module owns:
     1. `soundClipIdOfPayload(payload, sourceClipId?)` — the durable id a green
        cable carries. A sound card built from a timeline clip carries
        `sourceClipId` (the ONE durable identity, `muybridge-sound.ts`); a card
        made from a BIN asset carries none (and there is no clip to link to
        yet) — the caller then says "Save it to the timeline first".
     2. `soundLinkTargetOfNodeData(data)` — a SHOT card's `segmentId`, so the
        cable knows which shot it lands on.
     3. `soundLinkEdgeData({clipId, mediaKey, label})` — what goes on the edge's
        `data`, so the cable can be read back and undone.

   Pure: no React, no store, no editor import. Provable without a mount.

   TRAP (t_50fc8b6f): the SHOT card must MOUNT the target handle this rule names (`audio-in`).
   A rule that writes a wire to a port no card renders is a broken promise — React Flow drops
   the edge with error 008 and NOTHING is linked (that is the bug this card closed). And the
   reverse: cutting the green cable must run `unlinkShots` (it is NOT enough to hide the wire),
   or the shot stays `audio-to-video` with no cable to explain why.

   TRAP (t_a9c3ffe4): A REFUSED green cable is NOT DRAWN — no edge, no `edge.data`. This module
   used to export a refusal-on-edge data carrier; the user's drag then wrote a green edge with no
   link behind it while the AD's connect door drew NOTHING — one action, two doors, two answers:
   a lying light. It is DELETED, and the refusal now lives ONLY in the caller's warning toast
   (`MuybridgeNodeGraph`'s `onConnect` returns early, before the snapshot/edge write). Never
   re-add an edge-data carrier for a refusal; fix the rule, not the paint.
   ═══════════════════════════════════════════════════════════════════════ */

/** The ONE durable identity a green cable can carry: the source timeline CLIP's id. */
export interface SoundCablePayload {
    /** The clip this piece came off the timeline from, BY ID (never array position). */
    sourceClipId?: string | null;
    /** The durable media key of the piece (house law: a blob: URL is never durable). */
    mediaKey?: string | null;
    /** The card's own label, so the confirmation can name it. */
    label?: string | null;
    /** Where in the source file the piece starts (seconds) — the shot's `sourceIn`. */
    sourceIn?: number | null;
}

/**
 * The `clipId` a green cable means — `null` when the piece has no source clip, which is the
 * honest answer for a sound card that was never on the timeline (a Bin drag / a fresh import):
 * there is nothing to link to yet, and the caller must say so rather than pretend a link landed.
 * A `blob:`/`data:` id is refused too — those die with the page and can never be an identity.
 */
export function soundClipIdOfPayload(payload: SoundCablePayload | null | undefined): string | null {
    const id = payload?.sourceClipId;
    if (typeof id !== 'string' || !id) return null;
    if (/^(blob:|data:)/.test(id)) return null;
    return id;
}

/**
 * Which SHOT a green cable is landing on, read off the shot card's node data.
 * The shot card carries `segmentId`; null means the node isn't a shot card at all
 * (the caller refuses, loudly — never a silent no-op).
 */
export function soundLinkTargetOfNodeData(data: Record<string, unknown> | null | undefined): string | null {
    const id = data?.segmentId;
    return typeof id === 'string' && id ? id : null;
}

/** The `data` a green edge carries, so the cable's meaning can be read back (and undone). */
export function soundLinkEdgeData(args: { clipId: string; mediaKey?: string | null; label?: string | null }): Record<string, unknown> {
    return {
        meaning: 'sound',
        soundClipId: args.clipId,
        ...(args.mediaKey ? { soundMediaKey: args.mediaKey } : {}),
        ...(args.label ? { soundLabel: args.label } : {}),
    };
}

