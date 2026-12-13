/* ═══════════════════════════════════════════════════════════════
   CHANGE IT POLISH 3 lock (live AD rerun from Shot 1A Take 1 = 1472 × 624, 2026-12-10 21:30–22:11).
   1. Wan 2.2 Animate Replace made 832×480, landed 784×480. Cause: NOT a second landing — Replace Character lands through the
      ONE landing (land-change-output), and 784×480 is 832×480 cropped to 1152:704's shape: the card SENT the 1152×704 take.
      Locks: the one landing fits 832×480 to Take 1 as 832×352 (crop, never upscale); the Go-ahead names the take each card
      sends and flags cards of one shot that send DIFFERENT takes.
   2. Kling O3 Edit: fal 422 "min height 720" on a 624-high take → the take is SENT scaled up to 720 high (same shape) and
      comes back fitted to 1472 × 624; card Size row + Go-ahead say it; the Go-ahead prices the SENT copy.
   3. The promise = final pixels whenever a real run of the model from THIS source size is known (pixel-table observations).
   4. The Day to Night card is "Day to Night" (header, AD, Go-ahead, landed take) — never its tool key's "Relight".
   5. A batch Go-ahead says which card of the shot is held back and why (and a ready card left out).
   Mocked: no ffmpeg / network / paid call.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { landChangeOutput, type LandChangeDeps } from '@/components/vpb/land-change-output';
import { takeFit } from '@/lib/shape-fit';
import { sourceSendUp } from '@/components/vpb/ltx/video-cell';
import { changeSentUpWords, changeCardSizes, changeMadeSize, changeSizeLabel } from '@/components/vpb/run-modifier';
import { changeCardName } from '@/components/vpb/change-card-facts';
import { changeToolOf, batchChangeNotes } from '@/lib/assistant-director/ad-change-card';

const read = (p: string) => readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const T1 = { w: 1472, h: 624 };
const DN = 'fal-ltx-quality-effects|ltx-2-3-quality-day-to-night';
const K = 'fal-kling-o3-edit';

async function land(made: { w: number; h: number }, src: { w: number; h: number }) {
    const said: string[] = [];
    const deps: LandChangeDeps = {
        fetchBlob: async () => new Blob(['maker'], { type: 'video/mp4' }),
        cacheUrl: (k) => `cache:${k}`,
        putMediaToBin: async () => undefined,
        addSegmentVersion: async () => ({ ok: true }),
        binLabel: async () => 'x',
        say: (n) => said.push(n),
        readShape: async () => made,
        fit: async (_b, m, s) => { const f = takeFit(m, s)!; return { blob: new Blob([`${f.out.w}x${f.out.h}`], { type: 'video/mp4' }) }; },
    };
    const r = await landChangeOutput({ outUrl: 'https://fal/made.mp4', mediaKey: 'mod-replace-char:p:c:t1', fallbackLabel: 'Replace Character',
        tool: { key: 'replace-char', label: 'Replace Character', outputMedia: 'video' }, shot: { segmentId: 'seg-1a', src, engine: 'wan' },
        bin: { recipe: { tool: 'replace-char', params: {}, engine: 'wan', timestamp: 0 }, recipeLine: 'Replace Character' } }, deps);
    return { r, said, landed: r.ok ? await r.blob.text() : '' };
}

describe('1 — Wan Replace Character lands through THE one landing', () => {
    it('832×480 on Take 1 (1472×624) → 832×352: cropped to the shot, never upscaled', async () => {
        const { landed, said } = await land({ w: 832, h: 480 }, T1);
        expect(landed).toBe('832x352');
        expect(said.join()).toMatch(/832 × 352 \(made at 832 × 480, cropped to your shot\)/);
    });
    it('the live 784×480 = the same landing given the 1152×704 take as the SENT source (the card sent that take)', async () => {
        expect((await land({ w: 832, h: 480 }, { w: 1152, h: 704 })).landed).toBe('784x480');
    });
    it('Replace Character is a BRIDGE handler whose result goes to buildOnModifierRun → landChangeOutput (no own landing)', () => {
        const rm = read('components/vpb/run-modifier.ts');
        const h = rm.slice(rm.indexOf("'replace-char': async (input, params)"), rm.indexOf("'sfx-gen': async"));
        expect(h).toMatch(/return \[\{ imageUrl: made\.videoUrl \}\]/);
        expect(h).not.toMatch(/addSegmentVersion|putMediaToBin|fitTakeToSource/);
        expect(read('components/vpb/MuybridgeNodeGraph.tsx').match(/landChangeOutput\(\{/g)?.length).toBe(1);
    });
    it('the Go-ahead names the take each card sends (one card, and a batch flags different takes)', () => {
        const cc = read('lib/assistant-director/ad-change-card.ts');
        const ask = cc.slice(cc.indexOf('export async function changeCardAskWords'));
        expect(ask).toMatch(/changeCardSourceLine\(node\)/);
        expect(cc).toMatch(/These cards send DIFFERENT takes/);
    });
});

describe('2 — Kling O3 Edit: sent scaled up to its 720-px floor, comes back in the take\'s pixels', () => {
    it('1472×624 → sent 1698×720 (same shape, even width); 720+ and no-floor engines send as is', () => {
        expect(sourceSendUp(K, T1)).toEqual({ w: 1698, h: 720, minPx: 720 });
        expect(sourceSendUp(K, { w: 1280, h: 720 })).toBeNull();
        expect(sourceSendUp('fal-seedance-2.5', T1)).toBeNull();
        expect(sourceSendUp(K, null)).toBeNull();
    });
    it('the words: sent size, the maker\'s floor, the final pixels (take-fit of the sent copy back to the take)', () => {
        expect(changeSentUpWords('Kling 3.0 Omni Edit (Standard) · fal.ai', sourceSendUp(K, T1)!, T1))
            .toBe('sent at 1698 × 720 — Kling 3.0 Omni Edit needs 720 px high; comes back 1472 × 624');
    });
    it('the card\'s Size row says it (no refusal)', async () => {
        const cell = { pick: `${K}|kling-o3-edit-standard`, run: { manifestId: K, modelId: 'kling-o3-edit-standard' }, words: 'Kling 3.0 Omni Edit (Standard) · fal.ai', send: {}, notes: [], usd: 1 };
        const s = await changeCardSizes('restyle', {}, 5, T1, async () => cell as never);
        expect(s.error).toBeUndefined();
        expect(s.rows[0]?.label).toBe('sent at 1698 × 720 — Kling 3.0 Omni Edit needs 720 px high; comes back 1472 × 624');
    });
    it('the run scales the SENT copy before /api/route-video; the Go-ahead prices + sizes the SENT copy', () => {
        const rm = read('components/vpb/run-modifier.ts');
        const at = rm.indexOf('if (up) clip = await sendScaledUp(clip, up, cell.words);');
        expect(at).toBeGreaterThan(0);
        expect(at).toBeLessThan(rm.indexOf("routePost('/api/route-video'", at));
        const b = read('lib/assistant-director/ad-budget.ts');
        expect(b).toMatch(/sourceSendUp\(c\.run\.manifestId, src\)/);
        expect(b).toMatch(/changeCardCell\(ctool\.key, p, seconds, undefined, up\)/);
        expect(b).toMatch(/changeSentUpWords\(c\.words, up, src, made\)/);
    });
    it('the grid cell says the floor and the sent-scaled rule', async () => {
        const { GRID } = await import('@/lib/studio-bridge/grid');
        const cell = GRID.flatMap((r) => r.cells).find((c) => c.door.manifestId === K && c.fitsToShot);
        expect(cell?.fitsToShot).toMatch(/Min height 720 px .* SENT as a copy scaled up to 720 high, same shape/);
    });
});

describe('3 — the promise is the final pixels when a real run from this source size is known', () => {
    it('Day to Night from Take 1 (the live Go-ahead said "shown after the first take"): "1472 × 624 (made at 1472 × 640, cropped to your shot)"', () => {
        const c = { sizeText: null, run: { manifestId: 'fal-ltx-quality-effects', modelId: 'ltx-2-3-quality-day-to-night' }, send: { resolution: '720p' } };
        const made = changeMadeSize(c, T1);
        expect(made).toEqual({ w: 1472, h: 640 });
        expect(changeSizeLabel(made, T1)).toBe('1472 × 624 (made at 1472 × 640, cropped to your shot)');
    });
    it('unknown stays honest', () => {
        expect(changeSizeLabel(null, T1)).toMatch(/exact size shown after the first take/);
    });
});

describe('4 — the card\'s shown name', () => {
    it('a Relight card on the Day to Night engine is "Day to Night"; on another engine it is "Relight"', async () => {
        expect(changeCardName('relight', 'Relight', { preferredProvider: DN })).toBe('Day to Night');
        expect(changeCardName('relight', 'Relight', { preferredProvider: `${K}|kling-o3-edit-standard` })).toBe('Relight');
        expect((await changeToolOf({ id: 'c', data: { toolKey: 'relight', toolParams: { preferredProvider: DN } } }))?.label).toBe('Day to Night');
    });
    it('the card header and the landed take use it', () => {
        expect(read('components/vpb/MuybridgeModifierNode.tsx')).toMatch(/header-label">\{change \? changeCardName\(/);
        expect(read('components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/label: \(await import\('\.\/change-card-facts'\)\)\.changeCardName\(toolKey, tool\.label, params\)/);
    });
});

describe('5 — a batch Go-ahead says which card is held back and why', () => {
    afterEach(async () => { (await import('@/components/vpb/ltx/muybridge-handle')).registerToolCardRunDeps(null); });
    it('the Shot Edit card on the same shot with no model → "Held back — … no model picked yet"; a ready card left out is named', async () => {
        const nodes = [
            { id: 'a', data: { toolKey: 'relight', toolParams: { preferredProvider: DN } } },
            { id: 'b', data: { toolKey: 'edit-video', toolParams: {} } },
            { id: 'c', data: { toolKey: 'relight', toolParams: { preferredProvider: DN } } },
            { id: 'z', data: { toolKey: 'restyle', toolParams: {} } }, // another shot — never named
        ];
        const edges = [{ source: 'segment-s1', target: 'a' }, { source: 'segment-s1', target: 'b' }, { source: 'segment-s1', target: 'c' }, { source: 'segment-s2', target: 'z' }];
        const notes = await batchChangeNotes(['a'], { getNodes: () => nodes as never, getEdges: () => edges as never });
        expect(notes.find((l) => l.includes('card b'))).toMatch(/^Held back — The Edit Video card \(card b\) has no model picked yet/);
        expect(notes.find((l) => l.includes('card c'))).toMatch(/^Not in this Go-ahead: the Day to Night card \(card c\)/);
        expect(notes.join()).not.toMatch(/card z/);
    });
    it('the batch ask and the batch reply carry the lines', () => {
        const t = read('lib/assistant-director/ad-muybridge-tools.ts');
        expect(t).toMatch(/batchNotes\.set\(batch\.join\(','\), await \(await import\('\.\/ad-change-card'\)\)\.batchChangeNotes\(batch, dd\)\)/);
        expect(t).toMatch(/price of each is below\.\$\{batchNotes\.get/);
        expect(t).toMatch(/Say these to the director in this reply \(which card and why\)/);
    });
});
