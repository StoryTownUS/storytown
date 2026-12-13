/* proofs-change-it (2026-12-10) — Kling O3 Edit's height floor is refused BEFORE paying.
   Live: a Change it card sent Take 1 (1472×624) and fal refused AFTER Go ahead: "Video dimensions are too small. Minimum
   height is 720 pixels. Found 624 pixels height." The floor (`sourceMinPx: 720`) was on the manifest, but the Change it
   card and its run never gave the decider the take's size. Now ONE refusal (`sourceRefusal`, video-cell) is said by the
   shot decider, the card's Size rows (changeCardSizes) and the run (restyle handler, before /api/route-video). */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { sourceRefusal } from '@/components/vpb/ltx/video-cell';
import { changeCardSizes } from '@/components/vpb/run-modifier';
import { getProviderById } from '@/lib/studio-bridge/registry';

const K = 'fal-kling-o3-edit';
const OWNER = 'Kling 3.0 Omni Edit needs a clip at least 720 px tall — this take is 624. Upscale it first or pick another model.';

describe('Kling O3 Edit height floor', () => {
    it('the manifest declares the floor (720 px tall)', () => {
        expect(getProviderById(K)?.sourceMinPx).toBe(720);
    });

    it('a 624-tall take is refused in the owner\'s words; a 704-tall one too; 720 and a tall portrait pass', () => {
        expect(sourceRefusal('Kling 3.0 Omni Edit', K, { w: 1472, h: 624 })).toBe(`${OWNER} Nothing was spent.`);
        expect(sourceRefusal('Kling 3.0 Omni Edit', K, { w: 1152, h: 704 })).toMatch(/at least 720 px tall — this take is 704\. Upscale it first or pick another model\./);
        expect(sourceRefusal('Kling 3.0 Omni Edit', K, { w: 1280, h: 720 })).toBeNull();
        expect(sourceRefusal('Kling 3.0 Omni Edit', K, { w: 720, h: 1280 })).toBeNull(); // fal's rule is the height
        expect(sourceRefusal('Kling 3.0 Omni Edit', K, null)).toBeNull(); // unread → fal's own loud refusal stays the guard
        expect(sourceRefusal('Seedance 2.5', 'fal-seedance-2.5', { w: 1472, h: 624 })).toBeNull(); // no floor declared
    });

    // change-it-polish-3 (owner 2026-12-11): a Change it card no longer refuses — the take is SENT scaled up to 720 high
    // (same shape) and comes back fitted to its pixels. Locked in change-it-polish-3-lock.test.ts; shots still refuse.
    it('the Change it card sends it scaled up instead (no refusal)', async () => {
        const cell = { pick: `${K}|kling-o3-edit-standard`, run: { manifestId: K, modelId: 'kling-o3-edit-standard' }, words: 'Kling 3.0 Omni Edit (Standard) · fal.ai', send: {}, notes: [], usd: 1 };
        const s = await changeCardSizes('restyle', {}, 5, { w: 1472, h: 624 }, async () => cell as never);
        expect(s.error).toBeUndefined();
        expect(s.rows[0]?.label).toMatch(/^sent at 1698 × 720 — Kling 3.0 Omni Edit needs 720 px high; comes back 1472 × 624$/);
    });

    it('the run checks the SENT clip (scaled up when short) before it is sent to the maker', () => {
        const run = fs.readFileSync(path.join(process.cwd(), 'src/components/vpb/run-modifier.ts'), 'utf8');
        const check = run.indexOf('sourceRefusal(cell.words, cell.run.manifestId, up ?? srcPx)');
        expect(check).toBeGreaterThan(0);
        expect(check).toBeLessThan(run.indexOf("routePost('/api/route-video'", check));
    });
});
