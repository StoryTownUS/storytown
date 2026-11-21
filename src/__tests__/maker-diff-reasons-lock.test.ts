/* MAKER DIFFERENCES ARE TRUE lock (GPU smoke 2026-11-15, item 21: the Make box's "N differences from LTX's recipe").
   For the engines the Make box runs on your GPU by default, every difference has a plain reason, and the manifest's
   folded list is exactly maker-diff.json grouped by reason. A "the app names the saved file so it lands in your
   project" reason is only true when the file really is named into the project (text/image-to-video saved as "output"). */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

type Diff = { nodeId: string; input: string; official: unknown; ours: unknown; reason: string };
const DEFAULT_ENGINES = ['video-two-stage-hires', 'text-image-to-video', 'text-image-to-video-draft'];
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8'));

describe('maker differences: real and explained', () => {
    for (const d of DEFAULT_ENGINES) {
        it(`${d}: every difference has a reason, and the folded list counts them all`, () => {
            const diffs = json(`workflows/${d}/maker-diff.json`).differences as Diff[];
            const shown = json(`workflows/${d}/manifest.json`).makerDifferences as { reason: string; places: number }[];
            for (const x of diffs) expect(x.reason.trim().length, `${d} ${x.nodeId}.${x.input}`).toBeGreaterThan(20);
            expect(shown.reduce((n, r) => n + r.places, 0)).toBe(diffs.length);
            expect(new Set(shown.map((r) => r.reason))).toEqual(new Set(diffs.map((x) => x.reason)));
        });
    }
    it('"lands in your project" is true: those saves are named storytown/<recipe>', () => {
        const dirs = readdirSync('workflows').filter((d) => existsSync(`workflows/${d}/maker-diff.json`));
        const bad = dirs.flatMap((d) => (json(`workflows/${d}/maker-diff.json`).differences as Diff[])
            .filter((x) => x.reason.startsWith('The app names the saved file') && !String(x.ours).startsWith('storytown/'))
            .map((x) => `${d} ${x.nodeId}: ${String(x.ours)}`));
        expect(bad).toEqual([]);
    });
});
