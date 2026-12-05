/* ═══════════════════════════════════════════════════════════════
   shot-lengths (owner 2026-12-01) — TWO LENGTHS, LINKED NOT LOCKED. Pure rules (no store); the doors are
   components/coverage/shot-length-actions.ts.
     PREVIS length — the storyboard shot's (ShotRow.previsLengthS, else its script-read durationSeconds, else 5 s).
                     Play + Print use it. Set in the 3D room's play bar and by the AD (setPrevisLength) — one function.
     CLIP length   — the Muybridge shot's own seconds (Segment.duration: what the video model is asked for). While the
                     director never chose one (`durationAuto !== false`) and nothing is made yet, it FOLLOWS the previs
                     (the picked previs take's length wins). Once chosen it is theirs: neither length moves the other.
   A different clip length is allowed — never blocked; `lengthsNote` says what it means in plain words.
   NOT here yet (next job): cutting a long previs take into pieces — a take keeps its own `lengthS`; a future in/out per
   use goes on the Movement cable (previs-card.ts movementRow), not on the take.
   ═══════════════════════════════════════════════════════════════ */

import { previsLengthOf } from '@/lib/set3d/previs';
import { pickedPrevisTake, type PrevisTakesRow } from '@/lib/set3d/previs-print';
import type { ShotRow } from '@/lib/schema';

export type LengthRow = Partial<Pick<ShotRow, 'previsLengthS' | 'durationSeconds'>> & PrevisTakesRow;

/** The previs length of a storyboard shot: its set length, else its script-read seconds, else 5 s (`set: false`). */
export function previsLengthOfRow(row: LengthRow | null | undefined): { seconds: number; set: boolean } {
    return previsLengthOf({ lengthS: row?.previsLengthS ?? row?.durationSeconds ?? null });
}

/** What a clip that FOLLOWS gets: the picked previs take's length, else the previs length. */
export function clipFollowS(row: LengthRow | null | undefined): number {
    return pickedPrevisTake(row)?.lengthS ?? previsLengthOfRow(row).seconds;
}

/** Does this Muybridge shot follow its storyboard shot's previs? Not when the director chose its length, nor once made. */
export function clipFollows(seg: { durationAuto?: boolean; clipId?: string }): boolean {
    return seg.durationAuto !== false && !seg.clipId;
}

const s = (n: number) => `${+n.toFixed(1)} s`;
/** The plain note on a Muybridge shot whose clip and previs differ (null when the same). Never a block. */
export function lengthsNote(previsS: number, clipS: number): string | null {
    const d = +(clipS - previsS).toFixed(1);
    if (Math.abs(d) < 0.05) return null;
    return d > 0
        ? `Previs is ${s(previsS)} · clip is ${s(clipS)} — the model makes up the last ${s(d)}.`
        : `Previs is ${s(previsS)} · clip is ${s(clipS)} — the previs's last ${s(-d)} are not used.`;
}

/** A person's later step that starts at / after the previs end can't be seen. One plain line each. */
export function stepsPastLength(
    people: ReadonlyArray<{ name: string; steps: ReadonlyArray<{ atS: number; movementName: string }> }>, lengthS: number,
): string[] {
    const out: string[] = [];
    for (const p of people) {
        p.steps.forEach((st, i) => {
            if (i === 0 || st.atS < lengthS - 1e-6) return;
            const where = st.atS > lengthS + 1e-6 ? 'after the end' : 'at the very end';
            out.push(`${p.name}'s ${st.movementName} step at ${st.atS.toFixed(1)} s is ${where} of a ${s(lengthS)} previs — it won't be seen. Make the previs longer?`);
        });
    }
    return out;
}
