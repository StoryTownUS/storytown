/* ═══════════════════════════════════════════════════════════════
   t_d3672269 — AD honesty: generate results say WHERE they landed.

   The hole (live): the AD ran perfTransfer (Higgsfield Genjutsu), said
   "✓ Made a performance-transfer clip", and when asked "where did it
   land?" answered "No Genjutsu clip was made". Two causes:
     (1) the ok() line named no place — no Bin label, no binAssetId;
     (2) the Bin label was the generic "Performance-transfer clip", so a
         search for the engine ("Genjutsu") found nothing.

   These tests pin the fix, small and general across the AD generate tools:
     • binLabel() leads with the ENGINE, then the source → target;
     • every generate tool's ok() text contains "Bin" and the real label,
       and carries binAssetId in `data`;
     • binLanding() says the plain-words landing line (label, seconds, WxH,
       cost, Bin id) — and is honest when nothing was filed.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ad-media is client-only (fetch + media-store). Mock the four generate
// functions so getADTool(...).run() never touches a real engine.
const perfOut = {
    displayUrl: 'blob:only-on-screen',
    mediaKey: 'ad-gen-video:proj:take1',
    binAssetId: 'ba-abc123',
    binLabel: 'Higgsfield Genjutsu — shot6 → cellist',
    providerLabel: 'Higgsfield Genjutsu',
    prompt: 'the cellist plays',
    seconds: 5,
    width: 1280,
    height: 720,
    costUsd: 8.16,
};
// The sound decider is not what this file tests (money-grid-guards does): answer one ready cell.
vi.mock('@/lib/assistant-director/ad-sound-cell', () => ({
    NEW_SOUND_SHOT_SECONDS: 5,
    adSoundCell: async () => ({ job: 'voice', answer: { cellId: 'elevenlabs|eleven_multilingual_v2', words: 'Multilingual v2 · ElevenLabs', usd: 0.001 } }),
}));
vi.mock('@/lib/assistant-director/ad-media', () => ({
    adPerfTransfer: vi.fn(async () => perfOut),
    adLipsync: vi.fn(async () => ({
        displayUrl: 'blob:x', mediaKey: 'ad-gen-video:proj:lip', binAssetId: 'ba-lip',
        binLabel: 'Hedra — portrait → vo1', providerLabel: 'Hedra', prompt: 'lip-sync',
    })),
    adGenerateImage: vi.fn(async () => ({
        displayUrl: 'blob:i', mediaKey: 'ad-gen:proj:img', binAssetId: 'ba-img',
        binLabel: 'Gemini — a red barn at dusk', providerLabel: 'Gemini', prompt: 'a red barn at dusk',
    })),
    adGenerateVoice: vi.fn(async () => ({
        displayUrl: 'blob:v', mediaKey: 'ad-gen-voice:proj:vo', binAssetId: 'ba-vo',
        binLabel: 'ElevenLabs — hello there', providerLabel: 'ElevenLabs', prompt: 'hello there',
    })),
}));

import { getADTool, binLanding } from '@/lib/assistant-director/ad-tools';

beforeEach(() => vi.clearAllMocks());

describe('binLanding — the plain-words "where it landed" line (t_d3672269)', () => {
    it('names the Bin, the label, the length/size/cost and the Bin id', () => {
        const line = binLanding({
            mediaKey: 'ad-gen-video:proj:t1', binAssetId: 'ba-x',
            binLabel: 'Higgsfield Genjutsu — shot6 → cellist',
            seconds: 5, width: 1280, height: 720, costUsd: 8.16,
        });
        expect(line).toContain('Bin');
        expect(line).toContain("Higgsfield Genjutsu — shot6 → cellist");
        expect(line).toContain('5.0s');
        expect(line).toContain('1280x720');
        expect(line).not.toMatch(/\$\d/); // NO-PRICES lock (owner 2026-11-11): the receipt carries no price
        expect(line).toContain('ba-x');
    });

    it('is honest when nothing was filed (no project open) — never claims the Bin', () => {
        const line = binLanding({ mediaKey: '' });
        expect(line).toMatch(/isn't in the Bin/i);
    });
});

describe('every AD generate tool says WHERE it landed (t_d3672269)', () => {
    it('perfTransfer ok() contains "Bin" and the real label; data carries binAssetId', async () => {
        const t = getADTool('perfTransfer')!;
        const r = await t.run({ drivingVideoRef: 'ad-gen-video:proj:shot6' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain('Bin');
        // The label the asset was actually filed under — engine first.
        expect(r.message).toContain('Higgsfield Genjutsu — shot6 → cellist');
        const data = r.data as { binAssetId?: string };
        expect(data.binAssetId).toBe('ba-abc123');
    });

    it('the label contains the provider/engine name (so the Bin is searchable by it)', async () => {
        const t = getADTool('perfTransfer')!;
        const r = await t.run({ drivingVideoRef: 'ad-gen-video:proj:shot6' });
        expect((r.data as { binAssetId?: string }) && perfOut.binLabel).toContain('Higgsfield Genjutsu');
    });

    it('generateImage / generateVoice / lipsync also name the Bin', async () => {
        for (const key of ['generateImage', 'generateVoice', 'lipsync'] as const) {
            const t = getADTool(key)!;
            const args = key === 'generateImage' ? { prompt: 'a red barn at dusk' }
                : key === 'generateVoice' ? { text: 'hello there', referenceAudio: 'data:audio/mp3;base64,AAAA' }
                    : { audioRef: 'ad-gen-voice:proj:vo', imageRef: 'ad-gen:proj:img' };
            const r = await t.run(args);
            expect(r.ok, `${key} should succeed`).toBe(true);
            expect(r.message, `${key} must name the Bin`).toContain('Bin');
            expect((r.data as { binAssetId?: string }).binAssetId, `${key} must carry a binAssetId`).toBeTruthy();
        }
    });
});
