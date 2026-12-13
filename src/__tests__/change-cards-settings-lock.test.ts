/**
 * CHANGE-CARDS-SETTINGS lock (owner GO 2026-12-09, "this is what we need and yes test it"). LOCKS.md row "Change it cards:
 * right models + each model's real settings".
 *   1. each Change card's model list = ability truth (ModelSpec.capabilities ∋ the card's gridAbility) — LivePortrait
 *      (face only) never off Replace Character;
 *   2. each model's settings rows == its maker's field list (fixtures/maker-fields, read from fal's OpenAPI / the maker's
 *      own docs) minus the fields the door itself owns (each with its reason) — no invented row, no missing field;
 *   3. a set row reaches the maker's body under the maker's own field name (each manifest's requestTransformer), and
 *      run-modifier hands the card's values to the route untouched;
 *   4. every slider sits centred on the maker's default; no row shows a price or calls the engine "auto".
 */
import { describe, it, expect, vi } from 'vitest';
import { TOOLS, TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { changeEngineRows, engineSettings } from '@/components/vpb/change-card-facts';
import { PROVIDERS, getProviderById } from '@/lib/studio-bridge/registry';
import { sliderCentre } from '@/lib/studio-bridge/card-settings';
import { strengthToPos } from '@/lib/picture-settings';
import type { CardSetting, GenerationRequest } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import MAKER from './fixtures/maker-fields/change-card-engines.json';

const ALL: TruthContext = { keyBag: new Set(['falKey', 'runwayKey', 'lumaKey', 'klingAccessKey', 'klingSecretKey', 'akoolKey', 'higgsfieldKey', 'openrouterKey', 'replicateKey', 'googleKey']), gpuReachable: true, today: '2026-12-09' };
const CHANGE = TOOLS.filter(t => t.inputMedia === 'video' && t.gridJob === 'video-to-video' && t.runState === 'byok');
const cloudRows = (key: string) => changeEngineRows(TOOL_BY_KEY[key]!, ALL, '').filter(r => !r.id.startsWith('comfyui|'));
const ENGINES = [...new Set(CHANGE.flatMap(t => cloudRows(t.key).map(r => r.id)))];
type Maker = { source: string; read: string; fields: string[]; doorOwned: Record<string, string>; under?: string; note?: string };
const makers = MAKER as Record<string, Maker>;
const spec = (pick: string) => { const [m, id] = pick.split('|'); return getProviderById(m)?.models.find(x => x.id === id); };

describe('1 · each card lists only the engines whose maker docs do its job', () => {
    it('the seven Change cards are all here, each with its own ability', () => {
        expect(CHANGE.map(t => t.key).sort()).toEqual(['edit-video', 'performance-reimagine', 'relight', 'replace-bg-video', 'replace-char', 'restyle', 'vfx']);
        for (const t of CHANGE) expect(t.gridAbility, t.key).toBeTruthy();
    });
    for (const t of CHANGE) it(`${t.key}: every cloud engine has '${t.gridAbility}', and every model with it is listed`, () => {
        const rows = cloudRows(t.key).map(r => r.id);
        for (const id of rows) expect(spec(id)?.capabilities, `${t.key} lists ${id}`).toContain(t.gridAbility);
        const truth = PROVIDERS.flatMap(p => p.models
            .filter(m => (m.capabilities as readonly string[] | undefined)?.includes(t.gridAbility!)).map(m => `${p.id}|${m.id}`));
        expect([...new Set(rows)].sort(), `${t.key} = ability truth`).toEqual([...new Set(truth)].sort());
    });
    it('LivePortrait (face only) sits on Replace Character only', () => {
        for (const t of CHANGE) {
            const has = cloudRows(t.key).some(r => r.id === 'fal-live-portrait|fal-ai/live-portrait');
            expect(has, t.key).toBe(t.key === 'replace-char');
        }
    });
});

describe('2 · each model shows every setting its maker allows, nothing it does not', () => {
    it('every cloud engine on a Change card has its maker list on file', () => {
        expect(ENGINES.filter(e => !makers[e]).sort()).toEqual([]);
    });
    for (const [id, m] of Object.entries(makers)) it(`${id}: rows + door-owned == the maker's fields (${m.source})`, () => {
        const rows = engineSettings(id).map(f => m.under ? f.sendAs.replace(new RegExp(`^${m.under}\\.`), '') : f.sendAs);
        const covers = (field: string) => rows.some(r => r === field || r.startsWith(`${field}.`));
        // no invented row: each row lands on a maker field (or inside one, e.g. Luma's controls.pose.enabled)
        for (const r of rows) expect(m.fields.some(f => r === f || r.startsWith(`${f}.`)), `${id}: row ${r} is the maker's`).toBe(true);
        // nothing missing: each maker field is a row or the door's own (with its reason), never both
        for (const f of m.fields) expect(covers(f) !== (f in m.doorOwned), `${id}: ${f} is ${covers(f) ? 'a row AND door-owned' : 'neither a row nor door-owned'}`).toBe(true);
        for (const f of Object.keys(m.doorOwned)) expect(m.fields, `${id}: door-owned ${f} is a maker field`).toContain(f);
        if (!m.fields.length) expect(rows, `${id}: no doc = no row (${m.note})`).toEqual([]);
    });
    it('the shown rows: main ones on the card, the rest under More settings — each engine has at least one main row', () => {
        for (const id of ENGINES) {
            const rows = engineSettings(id);
            if (rows.length) expect(rows.some(f => !f.advanced), id).toBe(true);
        }
    });
});

/** A value that is NOT the maker's default, so the row really has to send it. */
function sample(f: CardSetting): unknown {
    switch (f.kind) {
        case 'slider': return f.def === f.max ? f.min : f.max;
        case 'switch': return !f.def;
        case 'choice': return (f.choices.find(c => c.value !== f.def) ?? f.choices[0]).value;
        case 'number': return 7;
        case 'text': return 'a test word';
        case 'media': return Array.from({ length: Math.min(2, f.max) }, (_, i) => `https://example.test/${f.key}-${i}.${f.media === 'image' ? 'png' : f.media === 'video' ? 'mp4' : 'mp3'}`);
    }
}
function wired(f: CardSetting, v: unknown): unknown {
    if (f.kind !== 'media') return v;
    const list = v as string[];
    return f.wire === 'one' ? list[0] : f.wire === 'url-object' ? { url: list[0] } : f.wire === 'kling-elements' ? list.map(u => ({ frontal_image_url: u })) : list;
}
const at = (o: unknown, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);
/** Settings the maker only takes together (its own rule): set alongside the row under test. */
const NEEDS: Record<string, Record<string, unknown>> = { exr_export: { hdr: true }, 'video.exr_export': { hdr: true } };
/** An engine the maker only runs with its guide frames (LTX 2.5 Shot Edit: keyframes required) — the strip's own wire. */
const GUIDE: Record<string, Record<string, unknown>> = { 'fal-ltx|ltx-2-5-shot-edit': { keyframes: ['https://example.test/look.png'], keyframe_times: [0.5] } };

describe('3 · a set row reaches the maker under its own field name', () => {
    for (const id of ENGINES) {
        const fields = engineSettings(id);
        if (!fields.length) continue;
        const [door, model] = id.split('|');
        const required = Object.fromEntries(fields.filter(f => f.kind === 'media' && f.required).map(f => [f.key, sample(f)]));
        for (const f of fields) it(`${id}: ${f.key} → ${f.sendAs}`, async () => {
            const manifest = getProviderById(door)!;
            const caps = spec(id)!.capabilities as readonly string[];
            const v = sample(f);
            const extra = Object.fromEntries(Object.entries(NEEDS[f.key] ?? {}).map(([k, x]) => [fields.find(g => g.key === k || g.sendAs.endsWith(`.${k}`))?.key ?? k, x]));
            const req = {
                capability: caps.includes('video-to-video') ? 'video-to-video' : 'performance-transfer',
                prompt: 'night, wet streets', sourceVideo: 'https://example.test/clip.mp4', firstFrame: 'https://example.test/char.png',
                resolution: '720p', duration: 5, aspectRatio: '16:9',
                providerOptions: { model, cardSettings: { ...GUIDE[id], ...required, ...extra, [f.key]: v } },
            } as unknown as GenerationRequest;
            const out = await manifest.requestTransformer(req);
            const got = at(out.body, f.sendAs), want = wired(f, v);
            // a list the door also fills (Seedance's @Video1 = the card's clip) carries the card's items after the door's own
            if (Array.isArray(got) && Array.isArray(want) && got.length > want.length) expect(got.slice(-want.length), `${id} sends ${f.sendAs}`).toEqual(want);
            else expect(got, `${id} sends ${f.sendAs}`).toEqual(want);
        });
    }
});

describe('3b · run-modifier hands the card values to the route untouched', () => {
    it('changeCardSettings keeps the maker keys and refuses a missing required picture before anything is spent', async () => {
        vi.resetModules();
        vi.doMock('@/lib/ai/media-access', async (o) => ({ ...(await o<object>()), toReadableMedia: async (k: string) => `https://example.test/${k}` }));
        const { changeCardSettings } = await import('@/components/vpb/run-modifier');
        const lp = 'fal-live-portrait|fal-ai/live-portrait';
        expect(await changeCardSettings(lp, { smile: 1.5, flag_do_crop: false })).toEqual({ smile: 1.5, flag_do_crop: false });
        await expect(changeCardSettings('higgsfield|higgsfield/genjutsu/motion-transfer/v1.0', {})).rejects.toThrow(/Nothing was spent/);
        expect(await changeCardSettings('comfyui|ltx-relight', { x: 1 })).toBeUndefined();
        vi.doUnmock('@/lib/ai/media-access');
    });
});

describe('4 · the rows read honestly', () => {
    const all = ENGINES.flatMap(id => engineSettings(id).map(f => ({ id, f })));
    it('every slider is centred on the maker default (no default = the middle of its range)', () => {
        for (const { id, f } of all) {
            if (f.kind !== 'slider') continue;
            expect(sliderCentre(f), `${id}: ${f.key}`).toBe(f.def ?? (f.min + f.max) / 2);
            // a default ON the range's end (LivePortrait wink 0 of 0–25) has no other half: the knob rests at that end
            const c = sliderCentre(f), pos = strengthToPos(c, { min: f.min, max: f.max, def: c });
            expect(pos, `${id}: ${f.key} knob on the default`).toBe(c === f.min ? 0 : 50);
            if (f.def !== undefined) expect(f.def >= f.min && f.def <= f.max, `${id}: ${f.key} default inside the maker range`).toBe(true);
        }
    });
    it('no price words and no engine "auto" in any row', () => {
        for (const { id, f } of all) {
            const words = [f.label, ...(f.kind === 'choice' ? f.choices.map(c => c.label) : [])];
            for (const w of words) {
                expect(w, `${id}: ${f.key}`).not.toMatch(/\$|credit|price|cost|per second/i);
                expect(w, `${id}: ${f.key}`).not.toMatch(/^auto$/i);
            }
        }
    });
});

describe('5 · the AD sets the same rows (one action, two doors)', () => {
    it('setToolCard settings: maker key in, read back from the card; a wrong key / value is refused, nothing set', async () => {
        vi.doMock('@/lib/studio-bridge/browser-truth', async (o) => ({ ...(await o<object>()), browserTruthContext: () => ALL }));
        const { setChangeCard } = await import('@/lib/assistant-director/ad-change-card');
        const nodes: { id: string; type: string; data: Record<string, unknown> }[] = [
            { id: 'c1', type: 'fxNode', data: { toolKey: 'replace-char', toolParams: { preferredProvider: 'fal-live-portrait|fal-ai/live-portrait' } } }];
        const deps = { getNodes: () => nodes, updateCardData: (id: string, d: Record<string, unknown>) => { const n = nodes.find(x => x.id === id)!; n.data = { ...n.data, ...d }; } } as never;
        const ok = await setChangeCard('c1', nodes[0], { settings: { smile: 1.5 } }, deps);
        expect(ok.ok, ok.message).toBe(true);
        expect((nodes[0].data.toolParams as { settings: unknown }).settings).toEqual({ smile: 1.5 });
        expect(ok.message).toMatch(/Smile \(setting smile\)/);
        const bad = await setChangeCard('c1', nodes[0], { settings: { smile: 9 } }, deps);
        expect(bad.ok).toBe(false);
        expect(bad.message).toMatch(/-2 to 2/);
        const unknown = await setChangeCard('c1', nodes[0], { settings: { strength: 1 } }, deps);
        expect(unknown.ok).toBe(false);
        expect(unknown.message).toMatch(/not a setting of this engine/);
        expect((nodes[0].data.toolParams as { settings: unknown }).settings).toEqual({ smile: 1.5 });
        vi.doUnmock('@/lib/studio-bridge/browser-truth');
    });
});
