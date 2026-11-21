// A shot made FOR a sound must still start from the storyboard picture.
//
// Bug (2026-10-19): use-segment-runner.ts's audio-to-video branch sliced the sound and
// skipped the picture entirely, so the fal LTX audio-to-video endpoint received audio_url
// + prompt but NO image_url — the shot came back from sound alone, never the frame the
// director wired into the card. The picture election now runs for EVERY picture-carrying
// job via resolveFrameSource(); these tests lock in that election so the a2v shortcut can
// never silently reappear.
import { describe, it, expect } from 'vitest';
import { resolveFrameSource } from '@/components/vpb/ltx/segment-provider-pick';

describe('resolveFrameSource (a shot made for a sound still starts from its picture)', () => {
    const seg = (assetId?: string) => ({ job: 'audio-to-video', source: { assetId } });

    // THE CHAIN IS GONE (t_2f9dcdbe): a saved project may still carry a `chainFrom` field, but it
    // is IGNORED — it never elects a frame. A shot starts on a WIRED picture, or on its own source
    // picture. (Old projects OPEN fine: the field simply has no effect.)
    it('an old chained card is IGNORED — the shot falls back to its own source picture', () => {
        expect(resolveFrameSource({ chainFrom: 'shot-1' } as never, seg('pic-a')))
            .toBe('source-asset');
    });

    it('a wired "first" picture wins for audio-to-video (the frame that was never sent)', () => {
        expect(resolveFrameSource({ startFrame: 'blob:first' }, seg('pic-a')))
            .toBe('wired-start');
    });

    it('the shot\u2019s own source picture is the fallback for audio-to-video', () => {
        expect(resolveFrameSource({}, seg('pic-a')))
            .toBe('source-asset');
    });

    it('a wired first picture beats the source picture', () => {
        expect(resolveFrameSource({ startFrame: 'blob:first' }, seg('pic-a')))
            .toBe('wired-start');
    });

    it('no picture anywhere \u2192 null (sound alone is legal for audio-to-video)', () => {
        expect(resolveFrameSource({}, seg(undefined))).toBeNull();
    });

    it('the same election applies to image-to-video and text-to-video (one code path)', () => {
        expect(resolveFrameSource({ startFrame: 'blob:first' }, { job: 'image-to-video', source: {} }))
            .toBe('wired-start');
        expect(resolveFrameSource({}, { job: 'image-to-video', source: { assetId: 'pic-a' } }))
            .toBe('source-asset');
        expect(resolveFrameSource({}, { job: 'text-to-video', source: {} }))
            .toBeNull();
    });
});
