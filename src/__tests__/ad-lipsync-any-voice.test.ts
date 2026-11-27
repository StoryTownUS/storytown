/* ═══════════════════════════════════════════════════════════════
   H-RUN-93 / H-RUN-94 (paid sound test 2026-11-11):
   - Sync Lipsync 2.0 (fal) failed: the shot lived only in this browser and fal needs a public link.
   - MiniMax H3 Max Lip Sync couldn't use the 5.8 s voice the AD had just made (timeline clip or canvas card), and the
     AD put a sound card on the canvas unasked to get at it.
   - Hedra without a key said "no exact price available yet"; LivePortrait was listed as lip-sync (it takes a video).
   Guard: lip-sync takes any voice in the project BY ID; browser media is read into bytes and hosted on fal before the
   job; Hedra says "needs a Hedra key" + "price not published by Hedra"; LivePortrait is perf transfer only.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const handle = vi.hoisted(() => ({
    clips: { 'clip-voice-1': 'ad/p1/voice-take-2' } as Record<string, string>,
    soundCards: { 'sound-abc': 'ad/p1/voice-card' } as Record<string, string>,
    nodes: [{ id: 'segment-shot1', type: 'segmentNode', data: {} }, { id: 'import-9', type: 'importNode', data: { mediaKey: 'bin/p1/clip9' } }],
}));
vi.mock('@/components/vpb/ltx/muybridge-handle', () => ({
    getClipKeyReader: () => (id: string) => (handle.clips[id] ? { kind: 'audio', mediaKey: handle.clips[id] } : null),
    readSoundCard: (id: string) => (handle.soundCards[id] ? { mediaKey: handle.soundCards[id] } : null),
    getToolCardRunDeps: () => ({
        getNodes: () => handle.nodes,
        getEdges: () => [],
        updateCardData: () => {},
        clipKeyOfNode: (id: string) => (id === 'segment-shot1' ? 'ad/p1/shot1-take' : undefined),
    }),
}));
vi.mock('@/lib/bin-store', () => ({ readBinAssets: () => [{ id: 'bin-voice-7', mediaKey: 'bin/p1/voice7' }] }));

import { mediaKeyOfId } from '@/lib/assistant-director/ad-media';
import { hostOnFal } from '@/lib/studio-bridge/manifests/lipsync';
import { soundCell, soundOptions } from '@/lib/studio-bridge/sound-cell';
import { GRID } from '@/lib/studio-bridge/grid';
import { cellFacts } from '@/lib/studio-bridge/cell-price';
import { priceLabelOf } from '@/lib/studio-bridge/cell-truth';

const ctx = (keys: string[]) => ({ keyBag: new Set(keys), gpuReachable: false, today: '2026-11-11' });

describe('H-RUN-94: lip-sync takes any voice in the project by id', () => {
    it.each([
        ['a timeline clip id (its current take)', 'clip-voice-1', 'ad/p1/voice-take-2'],
        ['a Bin item id', 'bin-voice-7', 'bin/p1/voice7'],
        ['a canvas sound card id', 'sound-abc', 'ad/p1/voice-card'],
        ['a canvas clip card id', 'import-9', 'bin/p1/clip9'],
        ['a shot id (its clip)', 'shot1', 'ad/p1/shot1-take'],
        ['a MediaKey as given', 'ad/p1/already-a-key', 'ad/p1/already-a-key'],
        ['a public link as given', 'https://cdn/x.mp3', 'https://cdn/x.mp3'],
    ])('%s', async (_, ref, key) => {
        expect(await mediaKeyOfId(ref)).toBe(key);
    });

    it('the lip-sync tool never asks for a sound card; sendSoundToCanvas is only for an asked card', () => {
        const src = (f: string) => readFileSync(join(__dirname, '..', 'lib', 'assistant-director', f), 'utf8');
        expect(src('ad-tools.ts')).toMatch(/NEVER put a sound on the canvas or the timeline to lip-sync it/);
        expect(src('ad-muybridge-tools.ts')).toMatch(/never as a step for another tool \(lipsync takes any sound/);
    });
});

describe('H-RUN-93: browser media reaches a fal lip-sync engine as a public link', () => {
    it('data: inputs are hosted on fal (the user\'s key) before the job; public links pass through', async () => {
        const up = vi.fn(async (_d: string, _k: string, name: string) => `https://fal.media/${name}`);
        const out = await hostOnFal({ image_url: 'data:image/png;base64,AA', audio_url: 'data:audio/mpeg;base64,AA', video_url: 'https://cdn/v.mp4', resolution: '768P' }, 'fal-key', up);
        expect(out).toEqual({ image_url: 'https://fal.media/image.png', audio_url: 'https://fal.media/audio.mp3', video_url: 'https://cdn/v.mp4', resolution: '768P' });
        expect(up.mock.calls.every((c) => c[1] === 'fal-key')).toBe(true);
    });

    it('a blob: link (page-local) is a loud refusal, nothing sent', async () => {
        const up = vi.fn();
        await expect(hostOnFal({ video_url: 'blob:http://x/1', audio_url: 'data:audio/wav;base64,AA' }, 'k', up)).rejects.toThrow(/only in your browser/);
        expect(up).not.toHaveBeenCalled();
    });

    it('the browser reads every lip-sync input into bytes first (like performance transfer)', () => {
        const src = readFileSync(join(__dirname, '..', 'lib', 'performance-actions.ts'), 'utf8');
        const body = src.slice(src.indexOf('export async function lipSync'), src.indexOf('export async function transferPerformance'));
        for (const k of ["toReadableMedia(o.audioUrl, 'audio')", "toReadableMedia(o.imageUrl, 'image')", "toReadableMedia(o.videoUrl, 'video')"]) expect(body).toContain(k);
        expect(body).not.toMatch(/audioUrl: o\.audioUrl/);
    });
});

describe('H-RUN-93: Hedra and LivePortrait say the truth', () => {
    it('Hedra with no key → "needs a Hedra key" + "price not published by Hedra" (never "no price yet")', () => {
        const r = soundCell('lipsync', 'Hedra Character-3', { seconds: 6, onto: 'image', resolution: '720p' }, ctx(['falKey']));
        expect('error' in r).toBe(true);
        if ('error' in r) {
            expect(r.error).toMatch(/needs a Hedra key/);
            expect(r.error).toMatch(/price not published by Hedra/);
            expect(r.error).not.toMatch(/no price yet|exact price/);
        }
    });

    it('the model list says Hedra\'s price words, not "no price yet"', () => {
        const cell = GRID.flatMap((r) => r.cells).find((c) => c.menuId === 'lipsync-router:hedra|character-3')!;
        expect(priceLabelOf(cellFacts(cell, 'lipsync'))).toBe('price not published by Hedra');
    });

    it('LivePortrait is not a lip-sync choice — perf transfer only', () => {
        const all = GRID.flatMap((r) => r.cells);
        expect(all.filter((c) => /live-?portrait/i.test(c.menuId) && c.jobs.includes('lipsync'))).toEqual([]);
        expect(all.some((c) => c.menuId === 'fal-live-portrait|fal-ai/live-portrait' && c.jobs.includes('video-to-video'))).toBe(true);
        expect(soundOptions('lipsync', { seconds: 6, onto: 'video' }, ctx(['falKey'])).map((o) => o.words).join(' ')).not.toMatch(/portrait/i);
        const r = soundCell('lipsync', 'LivePortrait', { seconds: 6, onto: 'video' }, ctx(['falKey']));
        expect('error' in r && r.error).toMatch(/not lip-sync .*perfTransfer/);
    });
});
