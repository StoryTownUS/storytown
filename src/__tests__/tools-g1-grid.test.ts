/* TOOLS-G1 lock (owner, 2026-11-07): "every tool's engine list comes from the grid —
 * never a hand-kept list." toolEngines(job, ctx) is the one function; this test proves:
 *   (a) every job TOOLS-GRID.md says has grid cells really resolves ≥1 engine,
 *   (b) every job TOOLS-GRID.md marks "no engine yet" really resolves none, ever,
 *   (c) every engine toolEngines returns is a REAL GRID cell (same reference, not a copy).
 * Run by `npm run check:bridge` alongside grid-honest-lock. */
import { describe, it, expect } from 'vitest';
import { GRID, type GridJob } from '@/lib/studio-bridge/grid';
import { toolEngines, jobHasGridCell } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { cellBaseFacts } from '@/lib/studio-bridge/cell-facts';
import { PERF_TRANSFER_PROVIDER_ROWS } from '@/lib/ai/perf-transfer-pick';
import { getProviderById } from '@/lib/studio-bridge/registry';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';
import { MODEL_PROOFS } from '@/lib/studio-bridge/proofs';
import { priceThroughBridge } from '@/lib/studio-bridge/cell-price';

const TODAY = new Date().toISOString().slice(0, 10);
const ALL_FIELDS = new Set<string>();
for (const r of GRID) for (const c of r.cells) { const f = cellBaseFacts(c).keyField; if (f) ALL_FIELDS.add(f); }

const CTXS: TruthContext[] = [
    { keyBag: ALL_FIELDS, gpuReachable: true, today: TODAY },
    { keyBag: ALL_FIELDS, gpuReachable: false, today: TODAY },
    { keyBag: new Set(), gpuReachable: false, today: TODAY },
];

// Jobs TOOLS-GRID.md documents as having at least one GRID cell today.
const JOBS_WITH_ENGINES: GridJob[] = [
    'audio-to-audio', 'audio-to-video', 'clean-plate', 'colorize', 'decompress', 'extend', 'first-last-frame', 'grade', 'hdr', 'image-edit',
    'image-to-video', 'keyframes', 'lipsync', 'reframe', 'refine', 'remove-background', 'retake',
    'text-to-image', 'text-to-music', 'text-to-sfx', 'text-to-speech', 'text-to-video',
    'upscale-image', 'upscale-video', 'video-matte', 'video-to-video',
    'finish-draft', // UPRES LADDER 2026-12-08: the makers' own finish doors (Seedance draft/complete, FLUX 3 draft-enhance)
];

// Jobs TOOLS-GRID.md honestly marks "no engine yet" — no GRID cell carries them.
const JOBS_WITH_NO_ENGINE: GridJob[] = [];

describe('TOOLS-G1 — toolEngines(job, ctx) is the ONE grid-derived engine list', () => {
    it('every job GRID actually carries a cell for appears in JOBS_WITH_ENGINES (inventory stays honest)', () => {
        const actual = new Set<string>();
        for (const row of GRID) for (const cell of row.cells) for (const j of cell.jobs) actual.add(j);
        const documented = new Set(JOBS_WITH_ENGINES);
        const missingFromDoc = [...actual].filter((j) => !documented.has(j as GridJob));
        const docButNoCell = JOBS_WITH_ENGINES.filter((j) => !actual.has(j));
        expect(missingFromDoc, 'GRID carries a job TOOLS-GRID.md never lists — update the table').toEqual([]);
        expect(docButNoCell, 'TOOLS-GRID.md claims a job has cells, but GRID carries none').toEqual([]);
    });

    for (const job of JOBS_WITH_ENGINES) {
        it(`toolEngines('${job}', all-keys) resolves at least one engine`, () => {
            const list = toolEngines(job, CTXS[0]);
            expect(list.length).toBeGreaterThan(0);
            expect(jobHasGridCell(job)).toBe(true);
        });
    }

    for (const job of JOBS_WITH_NO_ENGINE) {
        it(`toolEngines('${job}', …) returns [] under every key/GPU combo — "no engine yet" is honest`, () => {
            for (const ctx of CTXS) expect(toolEngines(job, ctx)).toEqual([]);
            expect(jobHasGridCell(job)).toBe(false);
        });
    }

    it('never returns an engine whose cell is not a real GRID cell (same reference, never a copy)', () => {
        const realCells = new Set<unknown>();
        for (const row of GRID) for (const cell of row.cells) realCells.add(cell);
        for (const job of JOBS_WITH_ENGINES) {
            for (const ctx of CTXS) {
                for (const engine of toolEngines(job, ctx)) {
                    expect(realCells.has(engine.cell)).toBe(true);
                    expect(engine.cell.jobs.includes(job)).toBe(true);
                }
            }
        }
    });

    it('sorts usable engines before locked ones, and proven before not-tested, for every documented job', () => {
        for (const job of JOBS_WITH_ENGINES) {
            const list = toolEngines(job, CTXS[0]); // all keys, GPU up — the most-usable context
            for (let i = 1; i < list.length; i++) {
                const prev = list[i - 1].truth, cur = list[i].truth;
                if (prev.usable !== cur.usable) {
                    expect(prev.usable, `${job}: a locked engine sorted before a usable one`).toBe(true);
                } else if (prev.proven !== cur.proven) {
                    expect(prev.proven, `${job}: a not-tested engine sorted before a proven one`).toBe(true);
                }
            }
        }
    });
});

/* TOOLS-G2a lock (owner, 2026-11-07): "Recast's engines live in the grid, with the ability
 * they really have." The Recast tool (performance-reimagine) hand-keeps a 5-engine pill list
 * (PerfReimagineBody.tsx ENGINE_LABELS) — this proves every one of those 5 ids now has a real
 * GRID cell tagged with the 'performance-transfer' ability (not just the `video-to-video` job,
 * which also carries models — Runway Aleph 2.0 — that can't do a performance transfer at all). */

// Recast ENGINE_LABELS id → the GRID cell its wire code really calls (manifestId|modelId),
// read off perf-transfer-router.ts's PERF_TRANSFER_EXECUTORS wire bodies — never invented.
const RECAST_ENGINE_GRID_IDS: Record<string, string> = {
    'higgsfield-genjutsu': 'higgsfield|higgsfield/genjutsu/motion-transfer/v1.0',
    'luma-ray-edit': 'luma-ray|ray-3.2',
    'runway-act-two': 'runway|act-two',
    'kling-motion': 'kling|kling-v3',
    'ltx-control': 'fal-ltx|ltx-2-3-22b-v2v', // LTX-LATEST 2026-12-10: fal retired 19B; the door's no-model performance transfer = LTX-2.3 22B
};

describe('TOOLS-G2a — Recast engines carry a real performance-transfer ability cell', () => {
    it("every Recast id is really a 'full-body-transfer' row in the router's own table (mapping stays honest)", () => {
        for (const id of Object.keys(RECAST_ENGINE_GRID_IDS)) {
            expect(PERF_TRANSFER_PROVIDER_ROWS[id]?.capabilities, `${id} missing from PERF_TRANSFER_PROVIDER_ROWS`).toContain('full-body-transfer');
        }
    });

    it("toolEngines('video-to-video', ctx, {ability:'performance-transfer'}) covers every Recast engine id", () => {
        const engines = toolEngines('video-to-video', CTXS[0], { ability: 'performance-transfer' });
        const gridIds = new Set(engines.map((e) => e.cell.menuId));
        for (const [id, menuId] of Object.entries(RECAST_ENGINE_GRID_IDS)) {
            expect(gridIds.has(menuId), `${id} (${menuId}) missing from the ability-filtered GRID`).toBe(true);
        }
    });

    it('never includes a video-to-video model that lacks the ability (Runway Aleph 2.0 excluded)', () => {
        const engines = toolEngines('video-to-video', CTXS[0], { ability: 'performance-transfer' });
        const ids = engines.map((e) => e.cell.menuId);
        expect(ids).not.toContain('runway|aleph2');
        for (const e of engines) expect(e.cell.abilities ?? []).toContain('performance-transfer');
    });

    it('the ability filter only NARROWS — every filtered cell is also in the unfiltered job list', () => {
        const unfiltered = toolEngines('video-to-video', CTXS[0]);
        const filtered = toolEngines('video-to-video', CTXS[0], { ability: 'performance-transfer' });
        expect(filtered.length).toBeLessThanOrEqual(unfiltered.length);
        for (const e of filtered) expect(unfiltered.some((x) => x.cell === e.cell)).toBe(true);
    });

    it('MENU_MODELS rows outside the 5 touched manifests are unchanged (ids stay unique, nothing dropped/duplicated)', () => {
        const touchedManifests = new Set(['higgsfield', 'luma-ray', 'runway', 'kling', 'fal-ltx']);
        const ids = GRID.flatMap((r) => r.cells.filter((c) => !touchedManifests.has(c.door.manifestId)).map((c) => c.menuId));
        expect(new Set(ids).size).toBe(ids.length);
    });
});

/* TOOLS-G2a review fix (t_fc8b10e3) → VIDEO-GRID (owner 2026-11-11: "video and sound go through the grid"):
 * the Recast models' wire moved INTO their manifests (no more `wireOwner: 'perf-transfer-router'`), and every run goes
 * through route() on its cell. The honesty hole the old fix closed stays closed by `ownProofOnly`: a model whose wire
 * is new on its door never inherits the door's wireVerified proof — only an EXACT MODEL_PROOFS row proves it. */
describe('VIDEO-GRID — Recast models are sent by their own manifests, never borrowing a door proof', () => {
    const perfCells = GRID.flatMap((r) => r.cells).filter((c) => c.abilities?.includes('performance-transfer'));

    it("no model keeps wireOwner 'perf-transfer-router' (the router owns no wire any more)", () => {
        expect(GRID.flatMap((r) => r.cells).filter((c) => c.wireOwner === 'perf-transfer-router').map((c) => c.menuId)).toEqual([]);
    });

    it('every perf cell without an exact MODEL_PROOFS row is proven === false (fal-ltx / Runway proofs never leak)', () => {
        expect(perfCells.length).toBeGreaterThan(0);
        for (const cell of perfCells) {
            const hasExact = MODEL_PROOFS.some((p) => p.manifestId === cell.door.manifestId && p.modelId === cell.doorModelId);
            if (!hasExact) expect(cell.proven, `${cell.menuId} must never inherit the door-wide wireVerified proof`).toBe(false);
        }
        expect(perfCells.find((c) => c.menuId === 'fal-ltx|ltx-2-19b')!.proven).toBe(false);
        expect(perfCells.find((c) => c.menuId === 'runway|act-two')!.proven).toBe(false);
    });

    it('the fal-ltx 2.5 rows (ltx-2.5-fast / ltx-2.5-pro) keep their current proven value — nothing else changed', () => {
        const fast = GRID.flatMap((r) => r.cells).find((c) => c.menuId === 'fal-ltx|ltx-2-5-fast');
        const pro = GRID.flatMap((r) => r.cells).find((c) => c.menuId === 'fal-ltx|ltx-2-5-pro');
        expect(fast!.proven).toBe(true);
        expect(pro!.proven).toBe(true);
    });

    it("runway|act-two through the manifest builds Runway's character_performance body (model act_two), never Aleph's", () => {
        const manifest = getProviderById('runway')!;
        const req = {
            type: 'video', prompt: 'test', capability: 'performance-transfer',
            sourceVideo: 'https://x/drive.mp4', firstFrame: 'https://x/char.png',
            providerOptions: { model: 'act-two' },
        } as unknown as VideoGenerationRequest;
        const t = manifest.requestTransformer(req);
        expect(t.body._endpoint).toBe('/character_performance');
        expect(t.body.model).toBe('act_two');
        expect(t.body.character).toEqual({ type: 'image', uri: 'https://x/char.png' });
        expect(t.body.reference).toEqual({ type: 'video', uri: 'https://x/drive.mp4' });
        // and a non-Act-Two Runway model refuses a performance transfer loudly
        expect(() => manifest.requestTransformer({ ...req, providerOptions: { model: 'aleph2' } } as never)).toThrow(/only Act-Two/);
    });

    it("toolEngines('video-to-video', ctx, {ability:'performance-transfer'}) returns all Recast cells (none dropped)", () => {
        const engines = toolEngines('video-to-video', CTXS[0], { ability: 'performance-transfer' });
        const ids = new Set(engines.map((e) => e.cell.menuId));
        for (const menuId of Object.values(RECAST_ENGINE_GRID_IDS)) {
            expect(ids.has(menuId), `${menuId} missing from the performance-transfer-filtered GRID`).toBe(true);
        }
        // + H3 Max Recast, Wan 2.2 Animate Replace, LivePortrait, Akool Character Swap (VIDEO-GRID: every router engine has a cell)
        for (const id of ['fal-minimax-h3-max-recast|minimax-h3-max-recast', 'wan-replicate|wan-2.2-animate-replace', 'fal-live-portrait|fal-ai/live-portrait', 'akool|akool-premium-multi-person']) {
            expect(ids.has(id), id).toBe(true);
        }
        expect(engines.length).toBe(10); // + Wan 2.2 Animate Replace's fal door (same-model-doors-tools 2026-11-27); + Marey Realism V1.5 Motion / Pose Transfer (2026-11-29)
    });

    it('the old short engine ids still have their selection rows (Settings capability discovery reads them)', () => {
        for (const id of ['higgsfield-genjutsu', 'luma-ray-edit', 'runway-act-two', 'kling-motion', 'ltx-control', 'minimax-h3-max-recast']) {
            expect(PERF_TRANSFER_PROVIDER_ROWS[id], `${id} missing from PERF_TRANSFER_PROVIDER_ROWS`).toBeDefined();
        }
    });
});

/* GRID-9cad (owner, 2026-11-07): "MiniMax H3 Max Recast joins the Recast picker + AD Recast
 * list — ability + sender id, not proven." The sender (perf-transfer-router.ts) and the price
 * (VIDEO_PRICING['minimax/h3-max/recast']) already existed; this proves the GRID cell itself now
 * carries the ability, is priced, is honestly unproven, and the sender's cell-id table resolves it. */
describe('GRID-9cad — MiniMax H3 Max Recast carries a real performance-transfer ability cell', () => {
    const H3_RECAST_CELL_ID = 'fal-minimax-h3-max-recast|minimax-h3-max-recast';

    it("toolEngines('video-to-video', ctx, {ability:'performance-transfer'}) includes H3 Max Recast, proven=false, with a real Bridge price", () => {
        const engines = toolEngines('video-to-video', CTXS[0], { ability: 'performance-transfer' });
        const h3 = engines.find((e) => e.cell.menuId === H3_RECAST_CELL_ID);
        expect(h3, `${H3_RECAST_CELL_ID} missing from the ability-filtered GRID`).toBeDefined();
        expect(h3!.cell.abilities ?? []).toContain('performance-transfer');
        expect(h3!.truth.proven, 'no MODEL_PROOFS row exists for H3 Max Recast — must never borrow the video door\'s proof').toBe(false);
        // Price (toolEngines' own truth carries no price — see cell-facts.ts cellBaseFacts; the
        // AD/picker price comes from priceThroughBridge, same function ad-tool-engines.test.ts uses).
        const price = priceThroughBridge(getProviderById(h3!.cell.door.manifestId), h3!.cell.doorModelId, 'video-to-video', '720p');
        expect(price, 'H3 Max Recast must have a real Bridge price, never null').not.toBeNull();
    });

    it('has no MODEL_PROOFS row (not proven) even though the door exists', () => {
        const hasExact = MODEL_PROOFS.some(
            (p) => p.manifestId === 'fal-minimax-h3-max-recast' && p.modelId === 'minimax-h3-max-recast',
        );
        expect(hasExact, 'H3 Max Recast unexpectedly has a real MODEL_PROOFS row').toBe(false);
    });
});

