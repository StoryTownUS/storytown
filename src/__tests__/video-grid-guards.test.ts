/* VIDEO-GRID guards (owner 2026-11-11: "Video and sound go through the grid"; H-RUN-80 approval).
   Pins: ONE video decider (video-cell.ts) — picked cell = cell run = price shown = usage ledger; a named engine runs
   or refuses loudly (never best available, never the hand catalog); the pay card's cell rides into the run; every
   video sender goes through the decider; "show me first" never auto-runs under a cap; "Go ahead received" without
   a click is held back. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const truth = vi.hoisted(() => ({ keys: ['falKey', 'higgsfieldKey'] as string[] }));
vi.mock('@/lib/studio-bridge/browser-truth', () => {
    const ctx = () => ({ keyBag: new Set(truth.keys), gpuReachable: false, today: '2026-11-11' });
    return { browserTruthContext: ctx, browserTruthContextNow: async () => ctx() };
});
let pid: string | null = 'p-video-grid';
vi.mock('@/stores/ad-budget-store', async (orig) => ({ ...(await orig<typeof import('@/stores/ad-budget-store')>()), currentProjectId: () => pid }));

import { videoCell, matchVideoRows, doorResolution, ranAnotherCell, rowWords, type VideoCell } from '@/components/vpb/ltx/video-cell';
import { rankModels } from '@/lib/capability-map';
import { CAPABILITY_MAP, MENU_MODELS } from '@/lib/menu-models';
import { estimateADJobAsync, budgetVerdict, type BudgetVerdict } from '@/lib/assistant-director/ad-budget';
import { executeADTool, costlyGate } from '@/lib/assistant-director/ad-executor';
import { askedToSeeFirst } from '@/lib/assistant-director/ad-loop';
import { checkReply, NO_CLICK_MARK } from '@/lib/assistant-director/ad-honesty';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useADBudgetStore } from '@/stores/ad-budget-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';

const ctx = () => ({ keyBag: new Set(truth.keys), gpuReachable: false, today: '2026-11-11' });
const ok = (a: Awaited<ReturnType<typeof videoCell>>): VideoCell => { if ('error' in a) throw new Error(a.error); return a; };
const kling4Flash = MENU_MODELS.find((m) => m.manifestId === 'fal-kling-v4-flash');

beforeEach(() => { truth.keys = ['falKey', 'higgsfieldKey']; pid = 'p-video-grid'; useADBudgetStore.setState({ byProject: {} }); useADSettingsStore.setState({ approvalByProject: {} }); });

describe('the decider — named = runs, or a loud refusal', () => {
    it('LIVE: Kling 4.0 Flash (fal) for image-to-video is runnable — the grid, not the hand catalog, says "ready"', async () => {
        expect(kling4Flash).toBeDefined();
        const cell = ok(await videoCell({ job: 'image-to-video', want: `${kling4Flash!.manifestId}|${kling4Flash!.modelId}`, seconds: 5 }, { filmResolution: '720p' }));
        expect(cell.pick).toBe(`${kling4Flash!.manifestId}|${kling4Flash!.modelId}`);
        expect(cell.bridgeId).toBe('fal-kling-v4-flash');
        expect(cell.named).toBe(true);
    });

    it('LIVE: "Higgsfield Cinema Studio 4.0 direct" names the Higgsfield cell (never best available)', async () => {
        const cell = ok(await videoCell({ job: 'text-to-video', want: 'Higgsfield Cinema Studio 4.0 direct', seconds: 5 }, { filmResolution: '1080p' }));
        expect(cell.pick.startsWith('higgsfield|')).toBe(true);
        // Cinema Studio makes 480p/720p: the 1080p film size is clamped AND said before the run.
        expect(cell.send.resolution).toBe('720p');
        expect(cell.notes.join(' ')).toMatch(/doesn't make 1080p/);
        // The card's price IS this send's (720p, 5 s) — live it quoted ≈$1.05 and billed $2.3112.
        expect(cell.usd).toBeCloseTo(2.3112, 3);
    });

    it('a name the keys can\'t run → refusal listing what IS ready; nothing spent', async () => {
        const a = await videoCell({ job: 'text-to-video', want: 'No Such Engine 9', seconds: 5 });
        expect('error' in a && a.error).toMatch(/Nothing was spent/);
        expect('error' in a && a.error).toMatch(/Ready for/);
    });

    it('no keys → refusal (never a silent engine)', async () => {
        truth.keys = [];
        const a = await videoCell({ job: 'text-to-video', seconds: 5 });
        expect('error' in a).toBe(true);
    });

    it('best available is NAMED before the run (the first runnable row — the Model menu\'s own pick)', async () => {
        const cell = ok(await videoCell({ job: 'text-to-video', seconds: 5 }));
        expect(cell.named).toBe(false);
        const top = rankModels(CAPABILITY_MAP, 'text-to-video', ctx(), 5).find((r) => r.unlocked && r.model.wired !== false)!;
        expect(cell.words).toBe(rowWords(top));
    });

    it('the length sent is the door\'s real length, said before the run when it differs', async () => {
        const cell = ok(await videoCell({ job: 'text-to-video', want: 'Higgsfield Cinema Studio 4.0', seconds: 1 }, { filmResolution: '720p' }));
        expect(cell.send.seconds).toBe(4);
        expect(cell.notes.join(' ')).toMatch(/4 s/);
    });

    it('matchVideoRows: ambiguous words → more than one row (the caller refuses, never guesses)', () => {
        const ranked = rankModels(CAPABILITY_MAP, 'text-to-video', ctx(), 5);
        expect(matchVideoRows(ranked, 'fal.ai').length).toBeGreaterThan(1);
    });

    it('doorResolution: offered → kept; bigger → the largest under it; nothing declared → kept', () => {
        expect(doorResolution(['480p', '720p'], '720p')).toBe('720p');
        expect(doorResolution(['480p', '720p'], '4k')).toBe('720p');
        expect(doorResolution(['1080p'], '480p')).toBe('1080p');
        expect(doorResolution([], '1080p')).toBe('1080p');
    });

    it('a different provider answering is a swap, said loudly; the same door under its catalog spelling is not', () => {
        const c = { pick: 'fal-ltx|ltx-2-5-fast', bridgeId: 'ltx-video', run: { manifestId: 'fal-ltx' }, words: 'LTX 2.5 Fast · fal.ai' };
        expect(ranAnotherCell(c, 'fal-ltx')).toBe('');
        expect(ranAnotherCell(c, 'ltx-video')).toBe('');
        expect(ranAnotherCell(c, 'fal-minimax-h3-max')).toMatch(/not LTX 2.5 Fast/);
    });
});

describe('card cell == sent cell == ledger cell; priced send == sent send', () => {
    it('generateVideo: the pay card prices the decider\'s cell + send, and the ask carries that cell into the run', async () => {
        const tool = getADTool('generateVideo')!;
        const args = { prompt: 'a lighthouse at dusk', engine: 'Higgsfield Cinema Studio 4.0', durationSeconds: 5 };
        const est = await estimateADJobAsync(tool, args);
        const cell = ok(await videoCell({ job: 'text-to-video', want: args.engine, seconds: 5, aspect: '16:9' }));
        expect(est.cellId).toBe(cell.pick);
        expect(est.usd).toBeCloseTo(cell.usd!, 6);
        expect(est.quote?.seconds).toBe(cell.send.seconds);
        const out = await executeADTool({ tool: 'generateVideo', args });
        expect(out.status).toBe('needs-approval');
        if (out.status === 'needs-approval') {
            expect(out.args.cell).toBe(cell.pick); // the yes runs THIS cell (the runner refuses any other)
            expect(out.prompt).toContain(cell.words.split(' · ')[0]);
        }
    });

    it('a named engine the keys can\'t run is refused BEFORE any card (nothing spent)', async () => {
        const out = await executeADTool({ tool: 'generateVideo', args: { prompt: 'x y z', engine: 'No Such Engine 9' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was spent/);
    });

    it('the runner sends exactly the decider\'s send (source pin: seconds, size, provider, model, pin check)', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/vpb/ltx/use-segment-runner.ts'), 'utf8');
        expect(src).toMatch(/const cell = await videoCell\(/);
        expect(src).toMatch(/duration: cell\.send\.seconds/);
        expect(src).toMatch(/resolution: cell\.send\.resolution/);
        expect(src).toMatch(/id: cell\.bridgeId/);
        expect(src).toMatch(/modelId: cell\.modelId/);
        expect(src).toMatch(/pin && pin !== cell\.pick/);
        expect(src).not.toMatch(/resolveVideoProvider\(/);
    });

    it('the ledger records the model that ran (not the provider id twice)', () => {
        const src = readFileSync(join(process.cwd(), 'src/app/api/generate-video/route.ts'), 'utf8');
        expect(src).not.toMatch(/model: result\.provider,/);
        expect(src).toMatch(/model: result\.model \?\? result\.provider/);
    });
});

describe('no video sender without the decider', () => {
    const SENDS = /['"`]\/api\/(generate-video|route-video|route-perf-transfer)['"`]/;
    // Files that send a video job — each must take its engine from videoCell. KNOWN_OUTSIDE is EMPTY (2026-11-11:
    // the old panel's batch / keyframed buttons and the storyboard "Generate video" now ask the decider) — keep it so.
    const KNOWN_OUTSIDE = new Set<string>([]);
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/__tests__|node_modules|app[\\/]api/.test(p)) walk(p); } else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    walk(join(process.cwd(), 'src'));
    const rel = (p: string) => p.slice(process.cwd().length + 1).replace(/\\/g, '/');
    const code = (p: string) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const senders = files.filter((p) => SENDS.test(code(p))).map(rel);
    // The two shared senders: clip-ai (animate / changeVideo) and performance-actions (transferPerformance) take a
    // provider handed in; their callers must be decider-fed.
    const SHARED = new Set(['src/components/vpb/ltx/clip-ai.ts', 'src/lib/performance-actions.ts', 'src/components/vpb/ltx/video-cell.ts']);

    it('every direct sender uses the decider (or is a known legacy door, listed)', () => {
        const bad = senders.filter((f) => !SHARED.has(f) && !KNOWN_OUTSIDE.has(f) && !/videoCell\(/.test(readFileSync(join(process.cwd(), f), 'utf8')));
        expect(bad).toEqual([]);
    });
    it('the known-outside list stays empty — no video sender skips the decider', () => {
        expect([...KNOWN_OUTSIDE]).toEqual([]);
    });
    it('the four buttons that used to skip the decider call videoCell before they send (and check the swap after)', () => {
        for (const f of ['src/components/vpb/MuybridgePanel.tsx', 'src/hooks/vpb-video-generation.ts']) {
            const src = code(join(process.cwd(), f));
            expect(src, f).toMatch(/videoCell\(/);
            expect(src, f).toMatch(/videoCellLine\(/);
            expect(src, f).toMatch(/ranAnotherCell\(/);
            expect(src, f).not.toMatch(/selectedVideoProvider\s*,?\s*\n?\s*(?:provider|preferredProvider)\s*:/);
        }
        // The Recast card's line + Run (PerfReimagineBody → run-modifier performance-reimagine) and Replace Character.
        const body = code(join(process.cwd(), 'src/components/vpb/PerfReimagineBody.tsx'));
        expect(body).toMatch(/videoCell\(/);
        expect(body).toMatch(/videoCellLine\(/);
        expect(body).not.toMatch(/~\$0\.30/); // the hand-kept price range is gone
        const rm = code(join(process.cwd(), 'src/components/vpb/run-modifier.ts'));
        const recast = rm.slice(rm.indexOf("'performance-reimagine':"), rm.indexOf("'performance-reimagine':") + 12000);
        expect(recast).toMatch(/videoCell\(/);
        expect(recast).toMatch(/transferPerformance\(\{\s*\n?\s*cell,/);
        // The Change it canvas cards (Replace Character included) show the decider's line, like the AD card —
        // CHANGE-CARDS-HONEST: their Size row + line come from run-modifier changeCardSizes (the same ask Make it sends).
        const node = code(join(process.cwd(), 'src/components/vpb/MuybridgeModifierNode.tsx'));
        expect(node).toMatch(/m\.changeCardSizes\(tool\.key/);
        expect(code(join(process.cwd(), 'src/components/vpb/run-modifier.ts'))).toMatch(/videoCellLine\(c\)/);
    });
    it('every caller of animate / changeVideo / transferPerformance (paid) asks the decider first', () => {
        const callers = files.map(rel).filter((f) => !SHARED.has(f) && /\b(animate|changeVideo)\(\{|transferPerformance\(\{/.test(readFileSync(join(process.cwd(), f), 'utf8')));
        // No exemptions (2026-11-11): the Recast card and the old panel's perf button ask the decider too.
        const bad = callers.filter((f) => !/videoCell\(/.test(readFileSync(join(process.cwd(), f), 'utf8')));
        expect(bad).toEqual([]);
        // …and transferPerformance itself can't be called without the decided cell.
        expect(readFileSync(join(process.cwd(), 'src/lib/performance-actions.ts'), 'utf8')).toMatch(/cell: import\('@\/components\/vpb\/ltx\/video-cell'\)\.VideoCell;/);
    });
    it('the perf router never tries a second engine after a failure', () => {
        const src = readFileSync(join(process.cwd(), 'src/lib/ai/perf-transfer-router.ts'), 'utf8');
        expect(src).not.toMatch(/Every performance engine your keys reach failed/);
        expect(src).not.toMatch(/continue;\s*\n\s*}\s*\n\s*}\s*\n\s*throw/);
    });
});

describe('perf transfer goes through the grid (VIDEO-GRID, owner 2026-11-11)', () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
    it('the perf router calls no maker: no maker URL, no direct fetch to one, no executeManifest bypass', () => {
        const src = read('src/lib/ai/perf-transfer-router.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        for (const maker of ['lumalabs', 'runwayml', 'klingai', 'queue.fal.run', 'replicate.com', 'akool', 'higgsfield.ai', 'fal.run'])
            expect(src, maker).not.toContain(maker);
        expect(src).not.toMatch(/executeManifest\(/);
        expect(src).toMatch(/route\(sbReqFor\(cell\), keyBag, \{ preferredProvider: cell\.run\.manifestId \}\)/); // same-model-doors-tools: the cell may move to the SAME model's next door
        expect(src).toMatch(/model: cell\.modelId/);
    });
    it('/api/route-perf-transfer requires a cell (400 before any key is read), re-decides it, and records the cell\'s model', () => {
        const src = read('src/app/api/route-perf-transfer/route.ts');
        expect(src).toMatch(/typeof body\.cell !== 'string'/);
        expect(src).toMatch(/runPerfTransferCell\(/);
        expect(src).toMatch(/model: result\.model/);
        const router = read('src/lib/ai/perf-transfer-router.ts');
        expect(router).toMatch(/truthFromKeyBag\(keyBag\)/); // the server's own key bag decides (grid gate)
        expect(router).toMatch(/cell\.pick !== want/);
    });
    it('a missing cell is refused before anything runs', async () => {
        const { POST } = await import('@/app/api/route-perf-transfer/route');
        const { NextRequest } = await import('next/server');
        const res = await POST(new NextRequest('http://x/api/route-perf-transfer', { method: 'POST', body: JSON.stringify({ drivingVideoUrl: 'https://x/a.mp4' }) }));
        expect(res.status).toBe(400);
        expect(JSON.stringify(await res.json())).toMatch(/Nothing was spent/);
    });
    it("no model keeps wireOwner 'perf-transfer-router'", async () => {
        const { PROVIDERS } = await import('@/lib/studio-bridge/registry');
        const owned = PROVIDERS.flatMap((p) => p.models.filter((m) => m.wireOwner === 'perf-transfer-router').map((m) => `${p.id}|${m.id}`));
        expect(owned).toEqual([]);
    });
    it('resolveAndPricePerfTransfer is gone (the perf price is THE video decider\'s)', () => {
        expect(read('src/lib/assistant-director/ad-budget.ts')).not.toMatch(/resolveAndPricePerfTransfer|PERF_ENGINE_PRICING/);
    });
});

describe('H-RUN-80 — a paid run needs the card\'s click', () => {
    const fits = (): BudgetVerdict => budgetVerdict(getADTool('generateVideo')!, {}, { capUsd: 100, capSince: null } as never, 0.5, 0, null);
    it('"show me … before" never auto-runs under a cap that fits', () => {
        expect('ask' in costlyGate(fits(), 'smart', true, () => 'Make it?', true)).toBe(true);
        expect('run' in costlyGate(fits(), 'smart', false, () => 'Make it?', false)).toBe(true); // a cap may pre-approve
    });
    it('the director\'s words that mean "show me first"', () => {
        for (const w of ['Show me the price before you make it', 'wait for my go', "don't make it yet", 'ask me first', 'Let me see the card first'])
            expect(askedToSeeFirst(w), w).toBe(true);
        for (const w of ['Make the shot', 'go ahead', 'show me the shot']) expect(askedToSeeFirst(w), w).toBe(false);
    });
    it('Smart, no cap: a go word is not a click — the card asks; Off runs', () => {
        const none = budgetVerdict(getADTool('generateVideo')!, {}, { capUsd: null, capSince: null } as never, 0.5, 0, null);
        expect('ask' in costlyGate(none, 'smart', true, () => 'x')).toBe(true);
        expect('run' in costlyGate(none, 'off', false, () => 'x')).toBe(true);
    });
    it('"Go ahead received" next to a no-click receipt is held back', () => {
        const v = checkReply('Go ahead received — the shot is made.', [{ tool: 'generateVideo', ok: true, message: `Shot made. ${NO_CLICK_MARK} — it ran because approval is Off.)` }]);
        expect(v.ok).toBe(false);
        if (!v.ok) expect(v.kind).toBe('false-approval');
        expect(checkReply('Go ahead received — the shot is made.', [{ tool: 'generateVideo', ok: true, message: 'Shot made.' }]).ok).toBe(true);
    });
});
