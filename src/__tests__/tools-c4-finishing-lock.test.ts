/* TOOLS-C4 LOCK (owner, 2026-11-08): "no manifest silently missing." Every PROVIDERS model
 * whose OWN declared `ModelSpec.capabilities` include a finishing-job ability (upscale-video,
 * refine, decompress, clean-plate, video-matte, grade, colorize, hdr) must be EITHER a GRID
 * cell for that job OR named in TO_STUDY_SHELF with a reason. Catches the exact bug this card
 * fixes: a manifest/model exists (fal-seedvr had PRORES4444 output) but never became a grid
 * cell because nothing studied it — this test fails loudly the moment that happens again,
 * instead of the gap only ever surfacing when a human notices a tool only has one engine.
 *
 * Scope note: only MODEL-level `capabilities` are checked (never a manifest's wide top-level
 * list) — that is the ONLY place TOOLS-G2a lets an ability live (see types.ts, grid.ts
 * GridCell.abilities doc). A manifest's top-level `capabilities` only decides the medium-wide
 * JOB a model falls into when the model itself declares nothing finer (modelJobs(),
 * menu-models-builder.ts) — it is never itself a "this model does upscale-video" claim.
 */
import { describe, it, expect } from 'vitest';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { GRID } from '@/lib/studio-bridge/grid';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models-builder';
import type { Capability } from '@/lib/studio-bridge/types';

/** The exact finishing jobs the owner's card named (TOOLS-C1/C2/C3/C4). */
const FINISHING_JOBS = ['upscale-video', 'refine', 'decompress', 'clean-plate', 'video-matte', 'grade', 'colorize', 'hdr'] as const;

/** Reverse of CAPABILITY_TO_JOB, finishing jobs only: which Capability names mean which job. */
const FINISHING_CAPABILITIES = (Object.keys(CAPABILITY_TO_JOB) as Capability[])
    .filter((c) => (FINISHING_JOBS as readonly string[]).includes(CAPABILITY_TO_JOB[c] ?? ''));

/** TOOLS-C4 (2026-11-08): manifests the owner's card named but this pass did not wire — kept
 *  here with a REASON instead of silently missing. Grows only when a real gap is found and
 *  deliberately deferred; shrinks the moment it's wired (then delete the line, don't leave it
 *  stale — the whole point of this shelf is that nothing sits on it without a live reason). */
export const TO_STUDY_SHELF: Record<string, string> = {};

describe('TOOLS-C4 lock — every finishing-capability model is a grid cell or on the shelf with a reason', () => {
    it('no manifest model with a declared finishing ability is silently missing', () => {
        const bad: string[] = [];
        for (const p of PROVIDERS) {
            for (const m of p.models) {
                const abilities = (m.capabilities ?? []).filter((c) => FINISHING_CAPABILITIES.includes(c));
                if (!abilities.length) continue;
                const id = `${p.id}|${m.id}`;
                for (const ability of abilities) {
                    const job = CAPABILITY_TO_JOB[ability];
                    if (!job) continue; // unreachable given FINISHING_CAPABILITIES's own filter, kept for type narrowing
                    const onGrid = GRID.some((row) => row.cells.some((c) =>
                        c.door.manifestId === p.id && c.doorModelId === m.id && c.jobs.includes(job as never)));
                    const onShelf = Object.prototype.hasOwnProperty.call(TO_STUDY_SHELF, id) && !!TO_STUDY_SHELF[id];
                    if (!onGrid && !onShelf) bad.push(`${id}: declares '${ability}' (job '${job}') — not a GRID cell, not on TO_STUDY_SHELF`);
                }
            }
        }
        expect(bad, bad.join('\n')).toEqual([]);
    });

    it('TO_STUDY_SHELF never names a manifest|model that is ALSO already a live GRID cell (stale shelf entry — delete it)', () => {
        const stale = Object.keys(TO_STUDY_SHELF).filter((id) => {
            const [manifestId, modelId] = id.split('|');
            return GRID.some((row) => row.cells.some((c) => c.door.manifestId === manifestId && c.doorModelId === modelId));
        });
        expect(stale, `wired now — delete from TO_STUDY_SHELF:\n${stale.join('\n')}`).toEqual([]);
    });

    it('the 4 jobs THIS card targets (upscale-video/refine/decompress/clean-plate) each have ≥1 GRID cell', () => {
        // Scoped to this card's own targets, not the full FINISHING_JOBS list — 'hdr' is still a
        // Job NAME ONLY (capability-map.ts, finishing-tool.ts) with zero cells on purpose, and
        // 'grade'/'colorize'/'video-matte' already have cells from earlier cards (TOOLS-C1/C3);
        // asserting those here would make this test about cards this one didn't touch.
        const scoped = ['upscale-video', 'refine', 'decompress', 'clean-plate'] as const;
        const missing = scoped.filter((job) => !GRID.some((row) => row.cells.some((c) => c.jobs.includes(job as never))));
        expect(missing, `jobs with ZERO grid cells: ${missing.join(', ')}`).toEqual([]);
    });
});
