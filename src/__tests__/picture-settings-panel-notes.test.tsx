// Job 25 — no developer notes in AI tool panels + Thinking level hidden for Nano Banana Pro.
// Uses react-dom/server (the repo has no @testing-library installed).
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PictureSettingsRows } from '@/components/PictureSettingsRows';
import { PICTURE_SPECS, pictureSpec, pictureValuesToSend, showWhen } from '@/lib/picture-settings';

const html = (providerId: string, modelId?: string) => {
    const spec = pictureSpec(providerId)!;
    return renderToStaticMarkup(
        <PictureSettingsRows spec={spec} sent={pictureValuesToSend(providerId, undefined) ?? {}} modelId={modelId} onChange={() => {}} />,
    );
};

describe('Job 25 — the panel never draws info fields', () => {
    it('no provider draws an info row or any info text', () => {
        const ids = Object.keys(PICTURE_SPECS);
        expect(ids.length).toBeGreaterThan(0);
        for (const id of ids) {
            const out = html(id);
            expect(out).not.toContain('data-kind="info"');
            for (const f of PICTURE_SPECS[id].fields) {
                if (f.kind === 'info') {
                    expect(out).not.toContain(f.text);
                    expect(out).not.toContain(`>${f.label}<`);
                }
            }
        }
    });

    it('the info texts are still kept in code as maker facts', () => {
        const infos = Object.values(PICTURE_SPECS).flatMap((s) => s.fields.filter((f) => f.kind === 'info'));
        expect(infos.length).toBeGreaterThan(0);
        expect(infos.every((f) => !showWhen(f, undefined))).toBe(true);
    });

    it('real warnings became short hints (≤ 8 words) under their setting', () => {
        expect(html('fal-seedream-edit')).toContain('Off needs fal.ai account approval.');
        const topaz = html('fal-topaz-upscale');
        expect(topaz).toContain('Used by Wonder 3 and 3.5 only.');
        expect(topaz).toContain('Used by Wonder 3 and Recovery only.');
        for (const s of Object.values(PICTURE_SPECS)) for (const f of s.fields) {
            if (f.hint) expect(f.hint.trim().split(/\s+/).length).toBeLessThanOrEqual(8);
        }
    });
});

describe('Job 25 — Thinking level only for Nano Banana 2', () => {
    it('hidden for Nano Banana Pro (gemini-3-pro-image)', () => {
        expect(html('nano-banana', 'gemini-3-pro-image')).not.toContain('Thinking level');
    });
    it('shown for Nano Banana 2 (gemini-3.1-flash-image)', () => {
        expect(html('nano-banana', 'gemini-3.1-flash-image')).toContain('Thinking level');
    });
    it('what is sent is unchanged — the panel filter never touches the values', () => {
        // The manifest (studio-bridge/manifests/nano-banana.ts) keeps gating the wire by model id.
        expect(pictureValuesToSend('nano-banana', undefined)!.thinkingLevel).toBe('minimal');
    });
});
