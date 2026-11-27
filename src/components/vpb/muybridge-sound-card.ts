/* ── Sound on the canvas — the ONE door's canvas-independent half (owner spec: sound-cards.md)
   A green SOUND CARD holds a piece of sound (media key + in/out, its own length) and can be
   wired into a shot (green cable = "use this sound"). It arrives from FOUR places, all through
   the SAME function:

     • Bin drag ("Send to Canvas")  ─┐
     • import / AD-made music/voice ─┼─► `placeSoundCard` → one `soundNode` on the canvas
     • timeline clip → "Send to Canvas" ┘
     • a video card's "Export audio"   (tree-owned below, `exportAudioCardPosition`)

   Bridging a TIMELINE clip is the same door: `soundCardFromClip` (in `@/lib/muybridge-sound`)
   turns the clip into the card's payload (same media + in/out, no copy) and this module builds
   the node. Identity is by id / media key, never array position. Nothing here imports React Flow
   — it returns plain node objects for the canvas to place, so the door is provable without a
   mount and `MuybridgeNodeGraph.tsx` stays thin. */

import { soundCardFromClip, type SoundCardData, type TimelineAudioClipLike } from '@/lib/muybridge-sound';

/** The green sound card this module builds and the canvas places. */
export interface SoundNode {
    id: string;
    type: 'soundNode';
    position: { x: number; y: number };
    data: Record<string, unknown>;
}

/** The payload a non-timeline source (Bin / import / AD-made / Export-audio) hands in. */
export interface SoundCardSeed {
    label: string;
    mediaKey: string;
    audioUrl?: string | null;
    duration: number;
    sourceIn?: number;
    sourceOut?: number;
    /** Present only when the sound came off the timeline (drives "from timeline · 0:12"). */
    sourceClipId?: string | null;
    sourceTrackId?: string | null;
    sourceStart?: number | null;
}

/** A fresh, collision-free node id — identity by generation, never array position. */
export function newSoundNodeId(now: number, rand: string): string {
    return `sound-${now}-${rand}`;
}

/** Sound cards are 260px wide in CSS (`.muybridge-sound-node`) — used to place them clear of a card. */
export const SOUND_CARD_WIDTH = 260;

/** Where "Export audio" puts the new sound card: NEXT TO the video card, clear of it. */
export function exportAudioCardPosition(
    cardPos: { x: number; y: number },
    cardWidth: number,
    cardHeight: number,
): { x: number; y: number } {
    return { x: cardPos.x + cardWidth + 60, y: cardPos.y + Math.max(0, cardHeight - 120) };
}

/** The seed a clicked position maps to for a Bin / import sound dropped on the canvas. */
export function soundSeedFromBinAsset(asset: {
    label?: string;
    mediaKey: string;
    audioUrl?: string | null;
    duration?: number;
}): SoundCardSeed {
    return {
        label: asset.label || 'Sound',
        mediaKey: asset.mediaKey,
        audioUrl: asset.audioUrl ?? null,
        duration: asset.duration ?? 0,
        sourceIn: 0,
        sourceOut: asset.duration ?? 0,
    };
}

/**
 * Build the `soundNode` for a card whose payload is already known (a Bin/import/AD-made sound,
 * or the result of `soundCardFromClip`). Pure: it only shapes the node. The canvas owns the
 * setNodes + ONE undo snapshot.
 */
export function buildSoundNode(
    payload: SoundCardData | SoundCardSeed,
    position: { x: number; y: number },
    opts: { now?: number; rand?: string } = {},
): SoundNode {
    const now = opts.now ?? Date.now();
    const rand = opts.rand ?? Math.random().toString(36).slice(2, 8);
    const id = newSoundNodeId(now, rand);
    const data: Record<string, unknown> = {
        label: payload.label,
        mediaKey: payload.mediaKey,
        audioUrl: payload.audioUrl ?? null,
        duration: payload.duration,
        sourceIn: payload.sourceIn ?? 0,
        sourceOut: payload.sourceOut ?? payload.duration,
        sourceClipId: payload.sourceClipId ?? null,
        sourceTrackId: payload.sourceTrackId ?? null,
        sourceStart: payload.sourceStart ?? null,
    };
    return { id, type: 'soundNode', position, data };
}

/**
 * THE ONE DOOR (canvas half): a TIMELINE audio clip → a green sound card holding exactly that
 * piece. Same media key + in/out (no copy); the card remembers the clip BY ID. Throws LOUDLY
 * (via `soundCardFromClip`) when the clip has no durable key — never a blob-only card.
 */
export function buildSoundNodeFromClip(
    clip: TimelineAudioClipLike,
    media: { mediaKey?: string | null; audioUrl?: string | null; label?: string },
    position: { x: number; y: number },
    opts: { seenAt?: number; now?: number; rand?: string } = {},
): SoundNode {
    const payload = soundCardFromClip(clip, media, { seenAt: opts.seenAt });
    return buildSoundNode(payload, position, opts);
}
