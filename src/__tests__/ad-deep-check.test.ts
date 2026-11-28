import { describe, it, expect } from 'vitest';
import { claimsIn, checkLanding, checkedLine, NOT_AS_ASKED, type LandingReaders, type MediaProbe } from '@/lib/assistant-director/ad-landing-check';
import { verifyLanding } from '@/lib/assistant-director/ad-executor';
import { checkReply, NOT_AS_ASKED_MARK, sendBackNote, giveUpMessage } from '@/lib/assistant-director/ad-honesty';

const PNG = { size: 200_000, type: 'image/png' };
const MP4 = { size: 3_000_000, type: 'video/mp4' };

function readers(probe: MediaProbe | null, files: Record<string, { size: number; type: string }> = { 'gen:1': PNG }): LandingReaders {
    return {
        readFile: async (k) => files[k] ?? null,
        binItem: () => ({ mediaKey: 'gen:1' }),
        timelineClip: (id) => (id === 'c1' ? { kind: 'video', mediaKey: 'vid:1' } : null),
        shotPicture: () => 'gen:1',
        probe: async () => probe,
    };
}
const img = (aspect?: string) => claimsIn('generateImage', { image: { mediaKey: 'gen:1', binAssetId: 'b1' }, binAssetId: 'b1' }, aspect ? { aspect } : {});

describe('deep result check — the app opens what the AD made', () => {
    it('a good picture passes and says its size', async () => {
        const v = await checkLanding(img('16:9'), readers({ opens: true, width: 1344, height: 768, meanLuma: 110 }));
        expect(v.ok).toBe(true);
        expect(v.warnings).toEqual([]);
        expect(v.checked.join(' ')).toMatch(/opens \(1344×768\)/);
    });
    it('engines round sizes (1280×704 is still 16:9)', async () => {
        const v = await checkLanding(img('16:9'), readers({ opens: true, width: 1280, height: 704, meanLuma: 90 }));
        expect(v.warnings).toEqual([]);
    });
    it('a file that will not open FAILS', async () => {
        const v = await checkLanding(img(), readers({ opens: false, why: 'the picture data is damaged or not a picture' }));
        expect(v.ok).toBe(false);
        expect(v.problems[0]).toMatch(/will not open .*broken/);
    });
    it('an all-black picture is made-but-wrong (a warning the AD must say)', async () => {
        const v = await checkLanding(img(), readers({ opens: true, width: 1024, height: 1024, meanLuma: 0.4 }));
        expect(v.ok).toBe(true);
        expect(v.warnings[0]).toMatch(/completely black/);
        expect(checkedLine(v)).toContain(NOT_AS_ASKED);
    });
    it('a dark night scene is NOT called black', async () => {
        const v = await checkLanding(img(), readers({ opens: true, width: 1024, height: 1024, meanLuma: 14 }));
        expect(v.warnings).toEqual([]);
    });
    it('wrong frame shape is caught and named', async () => {
        const v = await checkLanding(img('16:9'), readers({ opens: true, width: 768, height: 1344, meanLuma: 100 }));
        expect(v.warnings[0]).toMatch(/came out 9:16 \(768×1344\), not 16:9 as asked/);
    });
    it('no shape asked → no shape judged', async () => {
        const v = await checkLanding(img(), readers({ opens: true, width: 768, height: 1344, meanLuma: 100 }));
        expect(v.warnings).toEqual([]);
    });
    it('a video with no length fails; a shorter one warns', async () => {
        const take = (fileSeconds: number) => claimsIn('makeSegment', { ok: true, segmentId: 's', clipId: 'c1', take: 1, fileSeconds });
        const files = { 'vid:1': MP4 };
        const zero = await checkLanding(take(5), readers({ opens: true, width: 1280, height: 720, durationS: 0, meanLuma: 80 }, files));
        expect(zero.ok).toBe(false);
        const short = await checkLanding(take(5), readers({ opens: true, width: 1280, height: 720, durationS: 2.1, meanLuma: 80 }, files));
        expect(short.ok).toBe(true);
        expect(short.warnings[0]).toMatch(/only 2\.1 s long, not the 5\.0 s/);
    });
    it('could not open it in this browser → says not looked inside, never a fake pass/fail', async () => {
        const v = await checkLanding(img(), readers(null));
        expect(v.ok).toBe(true);
        // matte-to-timeline: never under "Checked" — a plain warning that nothing was confirmed.
        expect(v.checked.join(' ')).not.toMatch(/look inside/);
        expect(v.warnings.join(' ')).toMatch(/could not open it in this browser to look inside.*NOT confirmed/);
    });
    it('verifyLanding passes the asked shape through and keeps the result a success with the warning attached', async () => {
        const out = await verifyLanding('generateImage', { ok: true, message: 'Made it.', data: { image: { mediaKey: 'gen:1', binAssetId: 'b1' }, binAssetId: 'b1' } },
            readers({ opens: true, width: 768, height: 1344, meanLuma: 100 }), { aspectRatio: '16:9' });
        expect(out.ok).toBe(true);
        expect(out.message).toContain(NOT_AS_ASKED);
        expect(out.message).toMatch(/not 16:9 as asked/);
    });
});

describe('honesty check — a reply may not hide a flaw the app found', () => {
    const flawed = { tool: 'generateImage', ok: true, message: `Made it. Checked: the image opens (768×1344). ${NOT_AS_ASKED_MARK} the image came out 9:16 (768×1344), not 16:9 as asked. Tell the director this plainly in your reply — it is made and saved, but not what was asked.` };
    it('marker text is the same in both files', () => { expect(NOT_AS_ASKED_MARK).toBe(NOT_AS_ASKED); });
    it('"Here is your wide shot!" is caught', () => {
        const v = checkReply('Here is your shot of the harbour at dawn. It looks great!', [flawed]);
        expect(v.ok).toBe(false);
        if (!v.ok) {
            expect(v.kind).toBe('hidden-flaw');
            expect(sendBackNote(v)).toMatch(/NOT as asked: the image came out 9:16/);
            expect(giveUpMessage(v)).toMatch(/not as you asked — the image came out 9:16/);
        }
    });
    it('a reply that says it came out tall passes', () => {
        expect(checkReply('I made it, but it came out tall (9:16) instead of 16:9. Want me to make it again?', [flawed]).ok).toBe(true);
    });
    it('a reply that says it is black passes', () => {
        const black = { ...flawed, message: `Made it. ${NOT_AS_ASKED_MARK} the image is completely black. Tell the director…` };
        expect(checkReply('It saved, but the picture came out completely black. I can try again.', [black]).ok).toBe(true);
        expect(checkReply('Done — your picture is in the Bin.', [black]).ok).toBe(false);
    });
    it('naming the WRONG shape is still caught ("your 16:9 wide shot" about a tall one)', () => {
        expect(checkReply('Here is your 16:9 wide shot of the harbour.', [flawed]).ok).toBe(false);
        expect(checkReply('It came out vertical, not the wide frame you wanted.', [flawed]).ok).toBe(true);
    });
    it('a short take must be named as short', () => {
        const short = { tool: 'makeSegment', ok: true, message: `Shot made. ${NOT_AS_ASKED_MARK} clip c1 (on the timeline) is only 2.1 s long, not the 5.0 s reported. Tell the director…` };
        expect(checkReply('Shot made with LTX — 5 seconds on the timeline.', [short]).ok).toBe(false);
        expect(checkReply('Shot made, but the file is only 2.1 s long, not 5.', [short]).ok).toBe(true);
    });
    it('a clean result is untouched', () => {
        expect(checkReply('Here is your shot.', [{ tool: 'generateImage', ok: true, message: 'Made it. Checked: the image opens (1344×768).' }]).ok).toBe(true);
    });
});
