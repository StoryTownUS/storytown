/* Make box — "Making for: <target> ▾" (owner 2026-11-12). Identity by id, never a guess:
   - follows the selection: exactly ONE selected shot card (useSegments.selectedIds), else exactly one selected
     timeline clip that IS a shot's clip (seg.clipId) → that shot; anything else = no target (the line says so);
   - the director can pick "a new card" or another shot (by id + the shot's name);
   - a target id that no longer exists is REFUSED before Generate, never run on another shot. Pure, no JSX. */

export const NEW_CARD = 'new' as const;
export type MakeTarget = string | typeof NEW_CARD | null;

interface SegLike { id: string; clipId?: string; prompt?: string }

/** The shot the selection points at, or null (none, several, or a clip that is no shot's). */
export function followSelection(selectedIds: readonly string[], selectedClipIds: readonly string[], segments: readonly SegLike[]): string | null {
    if (selectedIds.length === 1) return segments.some((s) => s.id === selectedIds[0]) ? selectedIds[0] : null;
    if (selectedIds.length > 1) return null;
    if (selectedClipIds.length !== 1) return null;
    return segments.find((s) => !!s.clipId && s.clipId === selectedClipIds[0])?.id ?? null;
}

/** The plain refusal for a target, or null when Generate may go. Picture always makes a new card. */
export function targetRefusal(target: MakeTarget, segments: readonly SegLike[], mode: 'picture' | 'video'): string | null {
    if (mode === 'picture' || target === NEW_CARD) return null;
    if (!target) return 'Pick what this video is for: a shot, or "a new card". Nothing was made.';
    if (!segments.some((s) => s.id === target)) return 'That shot is no longer in the film — pick another shot or "a new card". Nothing was made.';
    return null;
}

/** "Shot 1A — Maya walks in…" — the shot's card name (the canvas's own label) + the start of its words. */
export function targetWords(seg: SegLike, label: string | undefined): string {
    const name = label ? `Shot ${label}` : 'Shot (no name yet)';
    const words = (seg.prompt ?? '').trim();
    return words ? `${name} — ${words.length > 32 ? `${words.slice(0, 31)}…` : words}` : name;
}
