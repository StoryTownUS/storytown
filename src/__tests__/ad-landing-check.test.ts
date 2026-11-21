import { describe, it, expect } from 'vitest';
import { claimsIn, checkLanding, type LandingReaders } from '@/lib/assistant-director/ad-landing-check';
import { verifyLanding } from '@/lib/assistant-director/ad-executor';

const PNG = { size: 200_000, type: 'image/png' };
const MP4 = { size: 3_000_000, type: 'video/mp4' };
const MP3 = { size: 90_000, type: 'audio/mpeg' };

function readers(over: Partial<{ files: Record<string, { size: number; type: string }>; bin: Record<string, string>;
    clips: Record<string, { kind: string; mediaKey: string | null }>; shots: Record<string, string> }> = {}): LandingReaders {
    const files = over.files ?? {}, bin = over.bin ?? {}, clips = over.clips ?? {}, shots = over.shots ?? {};
    return {
        readFile: async (k) => files[k] ?? null,
        binItem: (id) => (bin[id] ? { mediaKey: bin[id] } : null),
        timelineClip: (id) => clips[id] ?? null,
        shotPicture: (id) => shots[id] ?? null,
    };
}

describe('claimsIn — what a result says it made', () => {
    it('generateImage shape', () => {
        const c = claimsIn('generateImage', { image: { url: 'blob:x', mediaKey: 'gen:1', binAssetId: 'b1' }, binAssetId: 'b1' });
        expect(c).toEqual([{ kind: 'image', mediaKey: 'gen:1', binAssetId: 'b1', what: 'the image' }]);
    });
    it('a Muybridge take', () => {
        expect(claimsIn('makeSegment', { ok: true, segmentId: 's', clipId: 'c1', take: 2 })[0]).toMatchObject({ clipId: 'c1' });
    });
    it('makeShotPicture', () => {
        expect(claimsIn('makeShotPicture', { shotId: 'r1', warnings: [] })[0]).toMatchObject({ kind: 'image', shotId: 'r1' });
    });
    it('reads and free tools claim nothing', () => {
        expect(claimsIn('readTimeline', { clips: [], shots: [] })).toEqual([]);
        expect(claimsIn('openSection', undefined)).toEqual([]);
        expect(claimsIn('setSegmentPicture', { shotId: 'r1' })).toEqual([]);   // shotId alone, not a make tool
    });
    it('no key = said "on screen only" already → nothing durable to check', () => {
        expect(claimsIn('generateImage', { image: { url: 'blob:x' } })).toEqual([]);
    });
});

describe('checkLanding — read it back', () => {
    it('passes when file + Bin are really there', async () => {
        const v = await checkLanding(claimsIn('generateImage', { image: { mediaKey: 'gen:1', binAssetId: 'b1' } }),
            readers({ files: { 'gen:1': PNG }, bin: { b1: 'gen:1' } }));
        expect(v.ok).toBe(true);
        expect(v.checked.join(' ')).toMatch(/saved .*KB/);
    });
    it.each([
        ['no file', {}, 'no file is saved'],
        ['empty file', { 'gen:1': { size: 3, type: 'image/png' } }, 'empty'],
        ['wrong kind', { 'gen:1': MP3 }, 'a sound, not a picture'],
    ])('fails loudly: %s', async (_n, files, msg) => {
        const v = await checkLanding(claimsIn('generateImage', { image: { mediaKey: 'gen:1' } }), readers({ files }));
        expect(v.ok).toBe(false);
        expect(v.problems.join(' ')).toContain(msg);
    });
    it('fails when the Bin item is missing or holds another file', async () => {
        const c = claimsIn('generateImage', { image: { mediaKey: 'gen:1', binAssetId: 'b1' } });
        expect((await checkLanding(c, readers({ files: { 'gen:1': PNG } }))).problems.join(' ')).toContain('not in the Bin');
        expect((await checkLanding(c, readers({ files: { 'gen:1': PNG }, bin: { b1: 'gen:9' } }))).problems.join(' ')).toContain('different file');
    });
    it('a take: clip must be on the timeline with a saved file behind it', async () => {
        const c = claimsIn('makeSegment', { segmentId: 's', clipId: 'c1', take: 1 });
        expect((await checkLanding(c, readers())).problems.join(' ')).toContain('not on the timeline');
        expect((await checkLanding(c, readers({ clips: { c1: { kind: 'video', mediaKey: null } } }))).problems.join(' ')).toContain('lost on reload');
        expect((await checkLanding(c, readers({ clips: { c1: { kind: 'video', mediaKey: 'k' } }, files: { k: MP4 } }))).ok).toBe(true);
        expect((await checkLanding(c, readers({ clips: { c1: { kind: 'audio', mediaKey: 'k' } }, files: { k: MP3 } }))).ok).toBe(true);
        expect((await checkLanding(c, readers({ clips: { c1: { kind: 'image', mediaKey: 'k' } }, files: { k: PNG } }))).ok).toBe(true);
    });
    it('a reading error is a failure, never a pass', async () => {
        const r = readers(); r.readFile = async () => { throw new Error('vault closed'); };
        const v = await checkLanding(claimsIn('generateImage', { image: { mediaKey: 'gen:1' } }), r);
        expect(v.ok).toBe(false); expect(v.problems[0]).toContain('vault closed');
    });
    it('the shot card must hold a real picture', async () => {
        const c = claimsIn('makeShotPicture', { shotId: 'r1' });
        expect((await checkLanding(c, readers())).problems.join(' ')).toContain('card has no picture');
        expect((await checkLanding(c, readers({ shots: { r1: 'shot-img:1' }, files: { 'shot-img:1': PNG } }))).ok).toBe(true);
    });
});

describe('verifyLanding — what the AD gets', () => {
    it('a green with nothing behind it becomes a loud failure', async () => {
        const out = await verifyLanding('generateImage', { ok: true, message: 'Made an image with FLUX.', data: { image: { mediaKey: 'gen:1' } } }, readers());
        expect(out.ok).toBe(false);
        expect(out.message).toContain('result check failed');
        expect(out.message).toContain('Do NOT tell the director it was made');
    });
    it('a real result gains a Checked line', async () => {
        const out = await verifyLanding('generateImage', { ok: true, message: 'Made an image.', data: { image: { mediaKey: 'gen:1' } } }, readers({ files: { 'gen:1': PNG } }));
        expect(out.ok).toBe(true);
        expect(out.message).toMatch(/Checked: the image is saved/);
    });
    it('tools that make nothing pass through untouched', async () => {
        const r = { ok: true, message: 'Opened the storyboard.' };
        expect(await verifyLanding('openSection', r, readers())).toBe(r);
    });
});
