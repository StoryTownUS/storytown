/* t_cb54e38a: the true price quote — finishing tools must send the clip's REAL pixels/fps/length.
   `sourceFactsFor` is the pure helper that turns a resolved ClipMeta into the
   providerOptions shape the Studio Bridge manifests read (`sourceWidth`/`sourceHeight`/
   `sourceFps`/`durationSec` — see fal-flashvsr.ts ~line 142-149). */
import { describe, it, expect } from 'vitest';
import { sourceFactsFor } from '@/components/vpb/ltx/finishing-card-run';

describe('sourceFactsFor', () => {
    it('1920x1080 30fps 4s -> exact fields', () => {
        expect(sourceFactsFor({ width: 1920, height: 1080, fps: 30, duration: 4 })).toEqual({
            sourceWidth: 1920,
            sourceHeight: 1080,
            sourceFps: 30,
            durationSec: 4,
        });
    });

    it('missing meta -> {}', () => {
        expect(sourceFactsFor(undefined)).toEqual({});
        expect(sourceFactsFor(null)).toEqual({});
        expect(sourceFactsFor({})).toEqual({});
    });

    it('partial meta keeps only the real fields — never zero-fills the rest', () => {
        expect(sourceFactsFor({ width: 3840, height: 2160 })).toEqual({ sourceWidth: 3840, sourceHeight: 2160 });
    });

    it('never a fake exact number: zero/negative/non-finite fields are dropped, not sent as 0', () => {
        expect(sourceFactsFor({ width: 0, height: -5, fps: Number.NaN, duration: Infinity })).toEqual({});
    });
});
