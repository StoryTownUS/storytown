import { readFileSync } from 'fs';
import { describe, it, expect } from 'vitest';
import {
    PIXEL_SIZES, pixelSize, sizeText, settingsWithPixels, UNKNOWN_SIZES, pixelOffers, SIZE_NOT_MEASURED,
} from '@/lib/studio-bridge/pixel-sizes';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { VIDEO_SAME_MODEL_DOORS } from '@/lib/ai/video-router';

const live = PROVIDERS.filter(p => !p.comingSoon);
/** Models a manifest can run: its own list, plus same-model door models routed to it. */
function modelsOf(manifestId: string): string[] {
    const m = live.find(p => p.id === manifestId);
    if (!m) return [];
    const doorModels = Object.values(VIDEO_SAME_MODEL_DOORS).flat()
        .filter(d => d.provider === manifestId && d.model).map(d => d.model as string);
    return [...(m.models ?? []).map(x => x.id), ...doorModels];
}

describe('real pixels table (owner rule 2026-11-06)', () => {
    it('every key points at a live manifest + model', () => {
        for (const key of Object.keys(PIXEL_SIZES)) {
            const i = key.indexOf(':');
            const manifestId = i < 0 ? key : key.slice(0, i);
            const models = modelsOf(manifestId);
            expect(models.length, `${key}: no live manifest`).toBeGreaterThan(0);
            if (i < 0) expect((live.find(p => p.id === manifestId)!.models ?? []).length, `${key}: multi-model manifest needs :model`).toBe(1);
            else expect(models, key).toContain(key.slice(i + 1));
        }
    });

    it('every entry has a size, a source and a ref', () => {
        for (const [key, bySetting] of Object.entries(PIXEL_SIZES)) {
            for (const [setting, byAspect] of Object.entries(bySetting)) {
                for (const [aspect, p] of Object.entries(byAspect)) {
                    const where = `${key} ${setting} ${aspect}`;
                    expect(Number.isInteger(p.w) && p.w > 0 && Number.isInteger(p.h) && p.h > 0, where).toBe(true);
                    expect(['maker', 'measured', 'ours'], where).toContain(p.source);
                    expect(p.ref, where).toBeTruthy();
                    if (p.source === 'maker') expect(p.ref, where).toMatch(/^https?:\/\//);
                    else if (p.source === 'ours') expect(p.ref, where).toMatch(/^src\/\S+/);
                    else expect(p.ref, where).toMatch(/^real run \d{4}-\d{2}-\d{2}$/);
                }
            }
        }
    });

    it('measured seeds read back', () => {
        const seeds: Array<[string, string | undefined, string, string, string]> = [
            ['fal-veo31', 'veo-3.1', '720p', '16:9', '1280×720'],
            ['openrouter-video', 'google/veo-3.1-lite', '720p', '16:9', '1280×720'],
            ['openrouter-video', 'alibaba/wan-3.0', '480p', '16:9', '854×480'],
            ['openrouter-video', 'minimax/hailuo-3', '1440p', '16:9', '2560×1440'],
            ['openrouter-video', 'minimax/hailuo-3-max', '480p', '16:9', '832×480'],
            ['openrouter-video', 'black-forest-labs/flux-3-video', '720p', '16:9', '1280×704'],
            ['fal-flux3', 'flux-3', '720p', '16:9', '1280×704'],
            ['openrouter-video', 'x-ai/grok-imagine-video-1.5', '480p', '16:9', '848×480'],
            ['fal-grok-video', 'grok-imagine-1.5', '720p', '16:9', '1280×720'],
            ['google-omni', 'gemini-omni-1.2-flash', '720p', '16:9', '1280×720'],
            ['fal-kling-v4', 'kling-v4', '720p', '16:9', '1280×720'],
            ['fal-kling-v4-flash', 'kling-v4-flash', '720p', '16:9', '1280×720'],
            ['luma-ray-video', 'ray-3.2', '720p', '16:9', '1280×720'],
            ['fal-kling-v3', 'kling-v3.0-pro', '1080p', '16:9', '1920×1080'],
            ['runway', 'gen4.5', '720p', '16:9', '1280×720'],
            ['runway', 'aleph2', '720p', '16:9', '1920×1080'],
            ['fal-minimax-h3', 'minimax-h3', '720p', '16:9', '1344×768'],
            ['openai', 'gpt-image-2', 'fixed', '16:9', '1536×1024'],
            ['openai', 'gpt-image-2.6-sunburst', 'fixed', '16:9', '1536×1024'],
            ['google-nano-banana-21', 'gemini-nano-banana-2.1', '1K', '16:9', '1376×768'],
        ];
        for (const [m, model, s, a, want] of seeds) {
            expect(sizeText(m, model, s, a), `${m} ${model} ${s}`).toBe(want);
            expect(pixelSize(m, model, s, a)?.source, `${m} ${model} ${s}`).toBe('measured');
        }
    });

    it('maker-doc numbers read back', () => {
        expect(pixelSize('ltx-direct', 'ltx-2-5-fast', '4k', '9:16')).toMatchObject({ w: 2160, h: 3840, source: 'maker' });
        expect(sizeText('nano-banana', 'gemini-3-pro-image', '2K', '21:9')).toBe('3168×1344');
        expect(sizeText('openai', 'gpt-image-2', 'fixed', '9:16')).toBe('1024×1536');
    });

    it('unknown → "exact size shown after the first take", never a label', () => {
        expect(sizeText('fal-kling', 'kling-v2.6', '1080p', '16:9')).toBe(SIZE_NOT_MEASURED);
        const texts: string[] = [];
        for (const o of pixelOffers()) for (const s of o.settings) for (const a of o.aspects) texts.push(sizeText(o.manifestId, o.modelId, s, a));
        for (const o of pixelOffers()) for (const r of settingsWithPixels(o.manifestId, o.modelId, o.aspects[0])) texts.push(r.text);
        for (const t of texts) {
            expect(t).not.toMatch(/\b\d{3,4}[pP]\b|\b[0-9.]+K\b|\b4k\b/);
            expect(t === SIZE_NOT_MEASURED || /^\d+×\d+$/.test(t), t).toBe(true);
        }
    });

    it('every offered setting × shape has a number or is in UNKNOWN_SIZES', () => {
        const unknown = new Set(UNKNOWN_SIZES().map(u => `${u.manifestId}|${u.modelId}|${u.setting}|${u.aspect}`));
        const offers = pixelOffers();
        expect(offers.length).toBeGreaterThan(20);
        for (const o of offers) {
            expect(o.aspects, `${o.key} offers no fixed shape`).not.toContain('auto');
            for (const s of o.settings) for (const a of o.aspects) {
                const has = pixelSize(o.manifestId, o.modelId, s, a) !== null;
                expect(has || unknown.has(`${o.manifestId}|${o.modelId}|${s}|${a}`), `${o.key} ${s} ${a}`).toBe(true);
                expect(has && unknown.has(`${o.manifestId}|${o.modelId}|${s}|${a}`)).toBe(false);
            }
        }
    });

    it('settingsWithPixels lists the offered settings with real pixels', () => {
        expect(settingsWithPixels('fal-minimax-h3', 'minimax-h3', '16:9')).toEqual([
            { setting: '720p', text: '1344×768', size: expect.objectContaining({ w: 1344, h: 768 }) },
            { setting: '1440p', text: '2560×1440', size: expect.objectContaining({ w: 2560, h: 1440 }) },
            { setting: '4k', text: SIZE_NOT_MEASURED, size: null },
        ]);
    });

    // Owner 2026-11-13: "the model size is provided by the capabilities, this is well known, documented information."
    // A door running the SAME model as a door already in the table must not say "unknown" for that setting × shape.
    it('no door is unknown where the same model has a number under another door', () => {
        const offers = pixelOffers();
        const PICTURE_SAME_MODEL: Array<Array<{ provider: string; model?: string }>> = [
            [{ provider: 'nano-banana', model: 'gemini-3.1-flash-image' }, { provider: 'fal-nano-banana', model: 'nano-banana-2' }, { provider: 'openrouter-image' }],
            [{ provider: 'nano-banana', model: 'gemini-3-pro-image' }, { provider: 'fal-nano-banana', model: 'nano-banana-pro' }],
        ];
        const groups = [...Object.values(VIDEO_SAME_MODEL_DOORS), ...PICTURE_SAME_MODEL];
        const unknown = new Set(UNKNOWN_SIZES().map(u => `${u.manifestId}|${u.modelId}|${u.setting}|${u.aspect}`));
        const offerOf = (d: { provider: string; model?: string }) => offers.find(o => o.manifestId === d.provider && (!d.model || o.modelId === d.model));
        for (const group of groups) {
            const doors = group.map(offerOf).filter((o): o is NonNullable<typeof o> => !!o);
            for (const a of doors) for (const b of doors) {
                if (a === b) continue;
                for (const s of a.settings) for (const asp of a.aspects) {
                    if (!pixelSize(a.manifestId, a.modelId, s, asp) || !b.settings.includes(s) || !b.aspects.includes(asp)) continue;
                    expect(unknown.has(`${b.manifestId}|${b.modelId}|${s}|${asp}`), `${b.key} ${s} ${asp} is unknown but ${a.key} has it`).toBe(false);
                }
            }
        }
    });

    it('every maker number names an http(s) doc page', () => {
        for (const [key, bySetting] of Object.entries(PIXEL_SIZES)) for (const [s, byAspect] of Object.entries(bySetting)) for (const [a, p] of Object.entries(byAspect)) {
            if (p.source === 'maker') expect(p.ref, `${key} ${s} ${a}`).toMatch(/^https?:\/\/\S+/);
        }
    });

    it('docs/pixels/needs-a-run.md lists every door UNKNOWN_SIZES() still has', () => {
        const md = readFileSync('docs/pixels/needs-a-run.md', 'utf8');
        for (const u of UNKNOWN_SIZES()) expect(md, `${u.manifestId}:${u.modelId} ${u.setting} ${u.aspect}`).toContain(`\`${u.manifestId}:${u.modelId}\``);
    });
});
