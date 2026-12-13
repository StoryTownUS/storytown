/* SOURCE-SIZE TRUTH lock (owner 2026-12-08, proof runs on shot 1A Take 1 — a MEASURED 1472 × 624 take):
   the pay card said 1280 × 720 (the asked size), Gemini Omni Flash was refused by fal (422 "target must be higher than
   the source"), Crystal came back 1914 × 810 for a size computed from the wrong source.
   Locks: every upscale engine's list for a 1472 × 624 clip keeps 2.36:1 (±1%), never offers a size the engine can't
   make (not bigger, over its top), and the promise == what the engine is told to make (its own wire field); the result
   check allows the makers' rounding; the measured size is THE source; a take named by id is never switched to. */
import { describe, it, expect, afterEach } from 'vitest';
import { GRID } from '@/lib/studio-bridge/grid';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { upscaleOutputs, fitsBox } from '@/lib/studio-bridge/upscale-outputs';
import type { GenerationRequest } from '@/lib/studio-bridge/types';
import { madeMissWords, sizeMismatch } from '@/components/vpb/ltx/made-size';
import { sourceSizeOf, measuredSourceSize, SIZE_UNREAD } from '@/components/vpb/ltx/source-size';
import { finishMenu, upscaleMenu, addUpscaleCard } from '@/components/vpb/ltx/finish-choices';
import { registerClipKeyReader, registerToolCardAdder, registerToolCardRunDeps } from '@/components/vpb/ltx/muybridge-handle';

const SRC = { w: 1472, h: 624 };
const shape = SRC.w / SRC.h;
const engines = GRID.flatMap((r) => r.cells).filter((c) => c.jobs.includes('upscale-video') && !c.routedOnly && c.door.manifestId !== 'comfyui')
    .map((c) => ({ id: `${c.door.manifestId}|${c.doorModelId}`, manifest: getProviderById(c.door.manifestId)!, spec: getProviderById(c.door.manifestId)?.models.find((m) => m.id === c.doorModelId) }))
    .filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i);

describe('every upscale engine, a 1472 × 624 clip', () => {
    it('the GRID has the upscale engines, each with its maker rule on file', () => {
        expect(engines.length).toBeGreaterThanOrEqual(12);
        for (const e of engines) expect(e.spec?.upscaleRule, e.id).toBeDefined();
    });

    for (const e of engines) {
        it(`${e.id}: keeps 2.36:1, only sizes it can make, promise == what it is told to make`, () => {
            const rows = upscaleOutputs(e.id, SRC);
            expect(rows.length, e.id).toBeGreaterThan(0);
            const max = e.spec!.upscaleMaxShortEdge ?? 2160;
            for (const r of rows) {
                expect(Math.abs(r.w / r.h / shape - 1), `${e.id} ${r.label}`).toBeLessThanOrEqual(0.01);
                expect(r.w > SRC.w && r.h > SRC.h, `${e.id} ${r.label} bigger than the clip`).toBe(true);
                if (!r.target) expect(fitsBox(r, max), `${e.id} ${r.label} inside its top`).toBe(true);
                expect(r.label.startsWith(`${r.w} × ${r.h}`) || !!r.target, r.label).toBe(true); // real pixels first
                // the wire: the engine's own request for THIS row
                const req = { type: 'video', capability: 'video-to-video', prompt: '', sourceVideo: 'data:video/mp4;base64,AAAA', duration: 5,
                    providerOptions: { width: r.w, height: r.h, ...(r.target ? { upscaleTarget: r.target } : {}), sourceWidth: SRC.w, sourceHeight: SRC.h, durationSec: 5 } } as unknown as GenerationRequest;
                const out = e.manifest.requestTransformer(req) as { body?: Record<string, unknown> } & Record<string, unknown>;
                const body = (out.body ?? out) as Record<string, unknown>;
                const rule = e.spec!.upscaleRule!;
                if (rule.kind === 'enum') {
                    expect(body[rule.field], `${e.id} ${r.label}`).toBe(r.target); // the maker size picked = the one sent
                    expect(r.confirmed).toBe(false); // the doc gives no pixels for a wide clip → "size confirmed after first run"
                } else {
                    const f = Number(body[rule.field]);
                    const made = { w: Math.round(SRC.w * f), h: Math.round(SRC.h * f) }; // the doc: "multiplies the dimensions"
                    expect(Math.abs(made.w - r.w) <= 2 && Math.abs(made.h - r.h) <= 2, `${e.id} ${r.label} → ×${f} makes ${made.w} × ${made.h}`).toBe(true);
                    if (r.confirmed) expect(madeMissWords(r, made, SRC, e.id)).toBeNull();
                }
            }
        });
    }

    it('Gemini: 720p is NOT offered for 1472 × 624 (fal refused it: "target must be higher than the source")', () => {
        const rows = upscaleOutputs('fal-gemini-omni-upscale|gemini-omni-flash-1.2-upscale', SRC);
        expect(rows.map((r) => r.target)).toEqual(['1080p', '4k']);
        expect(rows.every((r) => r.label.includes('size confirmed after first run'))).toBe(true);
    });

    it('a free-factor engine offers width-match AND height-match in the clip\'s shape (owner: "whatever combination")', () => {
        const labels = upscaleOutputs('fal-crystal-video-upscaler|crystal-video-upscaler', SRC).map((r) => `${r.w} × ${r.h}`);
        // src × factor as Crystal REALLY returns it — each side floored to even (live 2026-12-08: asked 2548 × 1080, made 2546 × 1080)
        expect(labels).toEqual(expect.arrayContaining(['1920 × 812', '3840 × 1626', '2546 × 1080', '5094 × 2160', '2944 × 1248']));
        // a 4K-top engine stops at the 3840 × 2160 box — never 5096 × 2160
        const flash = upscaleOutputs('fal-flashvsr-plus|flashvsr-plus', SRC).map((r) => `${r.w} × ${r.h}`);
        expect(flash).toContain('3840 × 1628');
        expect(flash).not.toContain('5095 × 2160');
    });
});

describe('the result check', () => {
    it('Crystal\'s 1914 × 810 for a promised 1920 × 814 is DONE (rounding); a real miss stays loud', () => {
        expect(madeMissWords({ w: 1920, h: 814 }, { w: 1914, h: 810 }, SRC)).toBeNull();
        expect(madeMissWords({ w: 1920, h: 814 }, { w: 1920, h: 1080 }, SRC, 'Crystal')).toBe('Crystal made 1920 × 1080, not the 1920 × 814 asked');
        expect(sizeMismatch({ width: 2548, height: 1080, sizeAfterRun: true, sourceWidth: 1472, sourceHeight: 624 }, { w: 2560, h: 1088 })).toBeNull();
        expect(sizeMismatch({ width: 2548, height: 1080, sizeAfterRun: true, sourceWidth: 1472, sourceHeight: 624 }, { w: 1920, h: 1080 })).toMatch(/not the clip's own shape/);
    });
});

describe('sourceSizeOf = the measured take, never the asked size', () => {
    it('measured pixels, else measure once (stored), else the plain refusal', async () => {
        expect(sourceSizeOf({ width: 1472, height: 624 })).toEqual(SRC);
        expect(sourceSizeOf({})).toBeNull();
        const stored: unknown[] = [];
        expect(await measuredSourceSize({}, async () => ({ width: 1472, height: 624 }), (s) => stored.push(s))).toEqual(SRC);
        expect(stored).toEqual([SRC]);
        expect(await measuredSourceSize({}, async () => ({}))).toEqual({ error: SIZE_UNREAD });
        expect(SIZE_UNREAD).toBe("I can't read this clip's size — open it once in the viewer");
    });
    it('Kling Finish reads the measured size (1472 × 624 passes — long side; 4420 wide → refused), and an unmeasured clip is refused, never guessed', () => {
        const m = finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 1472, h: 624, seconds: 5 } })!;
        expect(m.rows[0].off).toBeUndefined();
        expect(m.note).toMatch(/from 1472 × 624/);
        const big = finishMenu({ pick: 'fal-kling-v3|kling-v3.0-pro', aspect: '16:9', clip: { w: 4420, h: 1872, seconds: 5 } })!;
        expect(big.rows[0].off).toMatch(/this one is 4420 px/);
        const ctx = { keyBag: new Set(['falKey']), gpuReachable: false, today: '2026-12-08' } as never;
        const unread = upscaleMenu({ aspect: '16:9', clip: { seconds: 5 }, ctx }).flatMap((g) => g.engines);
        expect(unread.length).toBeGreaterThan(0);
        expect(unread.every((e) => !!e.off)).toBe(true);
        expect(unread.find((e) => e.id.startsWith('fal-crystal'))?.off).toBe(SIZE_UNREAD);
    });
});

describe('the AD upscales a take BY ID — the shown take is never switched', () => {
    afterEach(() => { registerClipKeyReader(null); registerToolCardAdder(null); registerToolCardRunDeps(null); });
    it('addUpscaleCard(takeKey): sizes from THAT take, the card pinned to it', () => {
        const patches: Record<string, unknown>[] = [];
        registerClipKeyReader(() => ({ kind: 'video', mediaKey: 'vault:shown', width: 2944, height: 1248,
            takes: [{ take: 1, key: 'vault:t1', active: false, width: 1472, height: 624 }, { take: 2, key: 'vault:shown', active: true, width: 2944, height: 1248 }] }));
        registerToolCardAdder(() => ({ ok: true, cardId: 'up-1' }));
        registerToolCardRunDeps({ getNodes: () => [], getEdges: () => [], updateCardData: (_id: string, p: Record<string, unknown>) => { patches.push(p); } } as never);
        const r = addUpscaleCard('clip-1', { engine: 'fal-crystal-video-upscaler|crystal-video-upscaler', takeKey: 'vault:t1' });
        expect(r.ok).toBe(true);
        expect(patches[0]).toMatchObject({ sourceTakeKey: 'vault:t1', settings: { width: 1698, height: 720 } }); // Crystal's smallest from 1472 × 624 (height-match 720)
        expect((r as { message: string }).message).toMatch(/1472 × 624 →/);
        // a size the engine can't make from THAT take is refused, listing what it makes
        const no = addUpscaleCard('clip-1', { engine: 'fal-crystal-video-upscaler|crystal-video-upscaler', takeKey: 'vault:t1', w: 1280, h: 720 });
        expect(no).toMatchObject({ ok: false });
        expect((no as { error: string }).error).toMatch(/can't make 1280 × 720 from this 1472 × 624 clip/);
    });
});
