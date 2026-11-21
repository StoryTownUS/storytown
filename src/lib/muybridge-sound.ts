/* ═══════════════════════════════════════════════════════════════════════
   Sound on the canvas — the PURE core (owner spec: sound-cards.md, 2026-10-25)

   Sound is an INGREDIENT: a green card holding NAME + in/out + length, whose
   green cable into a shot means "use this sound" (Audio to Video / lip-sync).
   A card may point at the SAME media as a timeline clip (no copy) and remember
   its source clip BY ID ("from timeline · 0:12").

   This module owns the decisions that both doors (the canvas card menu AND the
   timeline clip menu AND the AD tool) must agree on:

     1. `soundCardFromClip`  — a timeline audio clip → the card's payload.
        Same media key, same in/out; no bytes copied.
     2. `soundMenuActions`   — which rows a card's menu offers, and which is the
        DEFAULT. "Add on new track" is ALWAYS first and is the default;
        "Replace" is only ever a deliberate click. Never auto-replace.
     3. `placeNewSound`      — where a returning version lands: same start, a NEW
        audio track; warn LOUDLY when it would run into the next clip.
     4. `sourceLabel`        — the "from timeline · 0:12" / "Add at 0:12" text.

   Identity is BY ID everywhere (clip id, media key, node id). Never array
   position. Nothing here imports React or the editor — it is pure + tested.
   ═══════════════════════════════════════════════════════════════════════ */

/** Format a positive second count as m:ss, the way the timeline reads it. */
export function timecode(seconds: number): string {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
}

/* ── The card's payload — what a sound card NODE carries in `data` ──
 * Deliberately small and serializable: every field survives the project store
 * (autosave strips functions, keeps strings/bools/numbers). */
export interface SoundCardData {
    label: string;
    /** Durable vault key of the media — NEVER a blob: URL (house law). */
    mediaKey: string;
    /** Session-playable URL (may be a blob:; never persisted as durable). */
    audioUrl?: string | null;
    /** Source length in seconds of the PIECE the card holds (not the whole file). */
    duration: number;
    /** In/out INSIDE the source media, in seconds — the exact piece (no copy). */
    sourceIn: number;
    sourceOut: number;
    /** The timeline clip this card came from, BY ID (absent = not from the timeline). */
    sourceClipId?: string | null;
    /** The track the source clip sat on, by id (for "Replace"/rebuild). */
    sourceTrackId?: string | null;
    /** Start on the timeline at the moment it was sent (the "0:12" in the label). */
    sourceStart?: number | null;
}

/** The timeline clip fields this module reads (structural — no editor import). */
export interface TimelineAudioClipLike {
    id: string;
    trackId?: string | null;
    startTime: number;
    duration: number;
    trimStart?: number;
    speed?: number;
    type?: string;
}

/**
 * A timeline audio clip → the sound card's payload. NO bytes copied: the card
 * points at the same media key and carries the SAME in/out window, so the piece
 * is exact. `seenAt` is the clip's start when it was sent (kept for the label).
 *
 * Throws LOUDLY on a clip with no durable key — a card with no media key is a
 * blob-only card, which the house law forbids. Callers surface the sentence.
 */
export function soundCardFromClip(
    clip: TimelineAudioClipLike,
    media: { mediaKey?: string | null; audioUrl?: string | null; label?: string },
    opts: { seenAt?: number } = {},
): SoundCardData {
    if (!media.mediaKey || /^(blob:|data:)/.test(media.mediaKey)) {
        throw new Error('That sound has no durable media key yet, so it can’t go on the canvas — save it to the Bin first.');
    }
    const speed = clip.speed ?? 1;
    const sourceIn = clip.trimStart ?? 0;
    // Source out = where in the file this piece stops (in + length × speed) —
    // the SAME rule the timeline reader uses, so the piece is exactly the clip.
    const sourceOut = sourceIn + clip.duration * speed;
    return {
        label: media.label || 'Sound',
        mediaKey: media.mediaKey,
        audioUrl: media.audioUrl ?? null,
        duration: round3(clip.duration),
        sourceIn: round3(sourceIn),
        sourceOut: round3(sourceOut),
        sourceClipId: clip.id,
        sourceTrackId: clip.trackId ?? null,
        sourceStart: round3(opts.seenAt ?? clip.startTime),
    };
}

/** "from timeline · 0:12" while the source clip exists; "Add at 0:12" when it is gone. */
export function sourceLabel(card: Pick<SoundCardData, 'sourceClipId' | 'sourceStart'>, sourceExists: boolean): string | null {
    if (card.sourceClipId == null || card.sourceStart == null) return null;
    return sourceExists
        ? `from timeline · ${timecode(card.sourceStart)}`
        : `Add at ${timecode(card.sourceStart)}`;
}

/* ── The card menu: which rows, and which one is the DEFAULT ──
 * Owner rule (sound-cards.md): "Add on new track" is ALWAYS first and is the
 * DEFAULT; "Replace" only fires on a deliberate click, and the old version is
 * kept (Bin + an earlier version) with Ctrl+Z to undo. Never auto-replace. */
export type SoundMenuAction = 'add-new-track' | 'replace' | 'add';

export interface SoundMenuRow {
    action: SoundMenuAction;
    label: string;
    hint: string;
    /** Exactly one row is the default — the top one, and it is always add-new-track. */
    isDefault: boolean;
}

/**
 * Rows a sound card's menu offers, in order. `isDefault` marks the row that a
 * bare / implicit "bring it back" action runs — ALWAYS "Add on new track".
 * A card with no source clip (a Bin / import / AD-made sound) has nothing to
 * bring back: it offers only "Add to the timeline".
 */
export function soundMenuActions(card: Pick<SoundCardData, 'sourceClipId'>): SoundMenuRow[] {
    if (card.sourceClipId == null) {
        return [{
            action: 'add',
            label: 'Add to the timeline',
            hint: 'Place this sound at the start of a new sound track',
            isDefault: true,
        }];
    }
    return [
        {
            action: 'add-new-track',
            label: 'Add on new track',
            hint: 'Same start time, a NEW sound track below — layer and mix',
            isDefault: true,
        },
        {
            action: 'replace',
            label: 'Replace the one on the timeline',
            hint: 'Swap the timeline version for this one — the old one is kept, Ctrl+Z undoes',
            isDefault: false,
        },
    ];
}

/** The default action for a card — the one an implicit "bring it back" runs. */
export function defaultSoundAction(card: Pick<SoundCardData, 'sourceClipId'>): SoundMenuAction {
    return soundMenuActions(card).find((r) => r.isDefault)!.action;
}

/* ── Placing a returning version ──
 * Owner rule: the new version KEEPS the start and its OWN length (never squeeze
 * music), and lands on a NEW audio track. When that piece would run into the
 * next clip on any existing track we WARN — never clip the sound silently. */

export interface PlaceNewSoundArgs {
    /** The card's start (the "0:12" it remembers), seconds. */
    start: number;
    /** The card's OWN length in seconds. */
    duration: number;
    /** Existing audio clips, each with a start + end (their ids, for the message). */
    existing: ReadonlyArray<{ id: string; start: number; end: number }>;
}

export interface PlaceNewSoundPlan {
    start: number;
    end: number;
    duration: number;
    /** Plain-sentence warning when the piece would overlap a neighbouring clip. */
    warning: string | null;
    /** The ids of the clips it would run into (identity, never position). */
    collidesWith: string[];
}

/**
 * Plan where a returning version lands: at its remembered start, with its own
 * length, on a NEW track. Reports (loudly) any existing clip whose span the piece
 * would run into — the caller toasts the warning and still places it (the user
 * asked for a new track; layering is allowed, the warning is the honesty).
 */
export function placeNewSound(args: PlaceNewSoundArgs): PlaceNewSoundPlan {
    const start = Math.max(0, round3(args.start));
    const duration = Math.max(0, round3(args.duration));
    const end = round3(start + duration);
    const collides = args.existing.filter((c) => start < c.end && c.start < end).map((c) => c.id);
    const warning = collides.length
        ? `This sound runs into ${collides.length === 1 ? 'the next clip' : `${collides.length} clips`} on the timeline (${timecode(start)}–${timecode(end)}). It is on its own track, so nothing is overwritten — shorten it if you want a clean join.`
        : null;
    return { start, end, duration, warning, collidesWith: collides };
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
