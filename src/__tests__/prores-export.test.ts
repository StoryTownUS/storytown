import { describe, it, expect } from 'vitest';
import {
    buildProResFilterArgs,
    buildProResEncoderArgs,
    estimateProResBytes,
    decideProResSplit,
    formatBytesHuman,
    assertEncodedOutput,
    proresIntermediateSettings,
    PRORES_CODEC,
    PRORES_PROFILE_HQ,
    PRORES_PROFILE_4444,
    PRORES_PROFILE_4444_XQ,
    DEFAULT_PRORES_PROFILE,
    DEFAULT_PRORES_MEMORY_BUDGET_BYTES,
    PRORES_INTERMEDIATE_VP9_MBPS,
    type ProResSection,
} from '@/components/vpb/ltx/prores-export';

describe('buildProResFilterArgs', () => {
    it('scales, pads with transparent black, and converts to the profile pixel format', () => {
        const stages = buildProResFilterArgs(1920, 1080, PRORES_PROFILE_4444);
        expect(stages[0]).toBe('scale=1920:1080:force_original_aspect_ratio=decrease');
        expect(stages[1]).toBe('pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black@0');
        expect(stages[2]).toBe('format=yuva444p10le');
    });

    it('uses the non-alpha pixel format for a 422-family profile', () => {
        const stages = buildProResFilterArgs(1920, 1080, PRORES_PROFILE_HQ);
        expect(stages[2]).toBe('format=yuv422p10le');
    });

    it('throws on an invalid size instead of emitting a broken filter', () => {
        expect(() => buildProResFilterArgs(0, 1080)).toThrow();
        expect(() => buildProResFilterArgs(1920, -1)).toThrow();
    });
});

describe('buildProResEncoderArgs', () => {
    it('emits prores_ks with the given profile and yuva444p10le for profile 4 (4444), with PCM audio when present', () => {
        const args = buildProResEncoderArgs({ input: 'master.webm', output: 'out.mov', width: 1920, height: 1080, hasAudio: true, profile: PRORES_PROFILE_4444 });
        expect(args).toContain('-c:v');
        expect(args[args.indexOf('-c:v') + 1]).toBe(PRORES_CODEC);
        expect(args[args.indexOf('-profile:v') + 1]).toBe('4');
        expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuva444p10le');
        expect(args[args.indexOf('-c:a') + 1]).toBe('pcm_s16le');
        expect(args[0]).toBe('-i');
        expect(args[1]).toBe('master.webm');
        expect(args[args.length - 1]).toBe('out.mov');
    });

    it('emits -profile:v 0 and yuv422p10le for profile 0 (Proxy)', () => {
        const args = buildProResEncoderArgs({ input: 'm.webm', output: 'o.mov', width: 1920, height: 1080, hasAudio: true, profile: 0 });
        expect(args[args.indexOf('-profile:v') + 1]).toBe('0');
        expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuv422p10le');
    });

    it('defaults to profile 4444 when no profile is given', () => {
        const args = buildProResEncoderArgs({ input: 'm.webm', output: 'o.mov', width: 1920, height: 1080, hasAudio: true });
        expect(args[args.indexOf('-profile:v') + 1]).toBe(String(DEFAULT_PRORES_PROFILE));
    });

    it('rejects an out-of-range profile', () => {
        expect(() => buildProResEncoderArgs({ input: 'm.webm', output: 'o.mov', width: 1920, height: 1080, hasAudio: true, profile: 6 })).toThrow();
    });

    it('uses -an (no audio stream) when the master has none', () => {
        const args = buildProResEncoderArgs({ input: 'm.webm', output: 'o.mov', width: 1280, height: 720, hasAudio: false });
        expect(args).toContain('-an');
        expect(args).not.toContain('-c:a');
    });

    it('refuses an output path that is not .mov', () => {
        expect(() => buildProResEncoderArgs({ input: 'm.webm', output: 'o.mp4', width: 1920, height: 1080, hasAudio: true })).toThrow();
    });

    it('places -ss/-to AFTER -i for frame-accurate section/shot trims, never before', () => {
        const args = buildProResEncoderArgs({ input: 'm.webm', output: 'o.mov', width: 1920, height: 1080, hasAudio: true, trimStartSec: 12.5, trimEndSec: 20 });
        const iIdx = args.indexOf('-i');
        const ssIdx = args.indexOf('-ss');
        const toIdx = args.indexOf('-to');
        expect(ssIdx).toBeGreaterThan(iIdx);
        expect(toIdx).toBeGreaterThan(ssIdx);
        expect(args[ssIdx + 1]).toBe('12.5');
        expect(args[toIdx + 1]).toBe('20');
    });

    it('throws when neither "input" nor "concatInputs" is given', () => {
        expect(() => buildProResEncoderArgs({ output: 'o.mov', width: 1920, height: 1080, hasAudio: true })).toThrow(/either "input" or "concatInputs"/);
    });

    describe('MUYB-EXPORT-PRORES-2: concatInputs (direct-from-source path)', () => {
        it('emits ONE -filter_complex concat straight to prores_ks with N inputs, never a second hand-written arg list', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1920,
                height: 1080,
                hasAudio: true, // ignored for concatInputs
                profile: PRORES_PROFILE_4444,
                fps: 24,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 1, durSec: 5, hasAudio: true },
                    { path: 'clip-b.mp4', trimStartSec: 2, durSec: 5, hasAudio: true },
                ],
            });
            expect(args[0]).toBe('-i');
            expect(args[1]).toBe('clip-a.mp4');
            expect(args[2]).toBe('-i');
            expect(args[3]).toBe('clip-b.mp4');
            const fcIdx = args.indexOf('-filter_complex');
            expect(fcIdx).toBeGreaterThanOrEqual(0);
            const filter = args[fcIdx + 1];
            expect(filter).toContain('trim=start=1:duration=5');
            expect(filter).toContain('trim=start=2:duration=5');
            expect(filter).toContain('concat=n=2:v=1:a=1');
            expect(args).toContain('-map');
            expect(args[args.indexOf('-c:v') + 1]).toBe(PRORES_CODEC);
            expect(args[args.indexOf('-profile:v') + 1]).toBe('4');
            expect(args[args.indexOf('-c:a') + 1]).toBe('pcm_s16le');
            expect(args[args.length - 1]).toBe('o.mov');
            // input/trimStartSec/trimEndSec/-ss/-to must never leak into the concat form.
            expect(args).not.toContain('-ss');
            expect(args).not.toContain('-to');
        });

        it('pads a silent slot with anullsrc when one piece has no audio but another does', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                fps: 30,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 0, durSec: 3, hasAudio: false },
                    { path: 'clip-b.mp4', trimStartSec: 0, durSec: 3, hasAudio: true },
                ],
            });
            const fcIdx = args.indexOf('-filter_complex');
            const filter = args[fcIdx + 1];
            expect(filter).toMatch(/anullsrc=channel_layout=stereo:sample_rate=48000:duration=3/);
            expect(filter).toContain('concat=n=2:v=1:a=1');
        });

        it('emits -an and no audio concat leg when no input has audio', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                fps: 30,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 0, durSec: 3, hasAudio: false },
                ],
            });
            const fcIdx = args.indexOf('-filter_complex');
            const filter = args[fcIdx + 1];
            expect(filter).not.toContain('anullsrc');
            expect(filter).toContain('concat=n=1:v=1:a=0');
            expect(args).toContain('-an');
            expect(args).not.toContain('-c:a');
        });

        it('review fix hole 1: never references [0:a] for an audio-less leg — anullsrc for leg 0, [1:a]atrim for leg 1', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                fps: 24,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 0, durSec: 4, hasAudio: false },
                    { path: 'clip-b.mp4', trimStartSec: 0, durSec: 4, hasAudio: true },
                ],
            });
            const fcIdx = args.indexOf('-filter_complex');
            const filter = args[fcIdx + 1];
            expect(filter).toContain('anullsrc=channel_layout=stereo:sample_rate=48000:duration=4');
            expect(filter).toContain('[1:a]atrim');
            expect(filter).not.toContain('[0:a]');
        });

        it('review fix hole 2: throws when "fps" is missing or <= 0 with concatInputs', () => {
            const base = {
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                concatInputs: [{ path: 'clip-a.mp4', trimStartSec: 0, durSec: 3, hasAudio: true }],
            };
            expect(() => buildProResEncoderArgs(base)).toThrow(/fps/i);
            expect(() => buildProResEncoderArgs({ ...base, fps: 0 })).toThrow(/fps/i);
            expect(() => buildProResEncoderArgs({ ...base, fps: -5 })).toThrow(/fps/i);
        });

        it('review fix hole 2: every video leg carries setsar=1 and fps=<export fps> — concat path only', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                fps: 24,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 0, durSec: 3, hasAudio: true },
                    { path: 'clip-b.mp4', trimStartSec: 0, durSec: 3, hasAudio: true },
                ],
            });
            const fcIdx = args.indexOf('-filter_complex');
            const filter = args[fcIdx + 1];
            for (const leg of filter.split(';')) {
                if (/\[v\d+\]$/.test(leg)) {
                    expect(leg).toContain('setsar=1');
                    expect(leg).toContain('fps=24');
                }
            }
            // The single-input path must stay untouched by this change.
            const single = buildProResEncoderArgs({ input: 'm.webm', output: 'o2.mov', width: 1280, height: 720, hasAudio: true });
            const singleFilter = single[single.indexOf('-vf') + 1];
            expect(singleFilter).not.toContain('setsar=1');
            expect(singleFilter).not.toContain('fps=');
        });

        it('review fix hole 3: every audio leg (real or silent) ends in one sound format (48kHz stereo s16)', () => {
            const args = buildProResEncoderArgs({
                output: 'o.mov',
                width: 1280,
                height: 720,
                hasAudio: true,
                fps: 24,
                concatInputs: [
                    { path: 'clip-a.mp4', trimStartSec: 0, durSec: 3, hasAudio: false },
                    { path: 'clip-b.mp4', trimStartSec: 0, durSec: 3, hasAudio: true },
                ],
            });
            const fcIdx = args.indexOf('-filter_complex');
            const filter = args[fcIdx + 1];
            for (const leg of filter.split(';')) {
                if (/\[a\d+\]$/.test(leg)) {
                    expect(leg).toContain('aresample=48000');
                    expect(leg).toContain('channel_layouts=stereo');
                }
            }
        });
    });
});

describe('formatBytesHuman', () => {
    it('formats across units', () => {
        expect(formatBytesHuman(0)).toBe('0 B');
        expect(formatBytesHuman(500)).toBe('500 B');
        expect(formatBytesHuman(2.5 * 1024 ** 3)).toBe('2.50 GB');
    });
});

describe('estimateProResBytes', () => {
    it('orders profiles by the Apple white-paper target rates: HQ < 4444 < 4444 XQ', () => {
        const hq = estimateProResBytes(60, 1920, 1080, PRORES_PROFILE_HQ);
        const p4444 = estimateProResBytes(60, 1920, 1080, PRORES_PROFILE_4444);
        const xq = estimateProResBytes(60, 1920, 1080, PRORES_PROFILE_4444_XQ);
        expect(hq).toBeLessThan(p4444);
        expect(p4444).toBeLessThan(xq);
    });

    it('scales with resolution (4K is ~4x the pixels of 1080p)', () => {
        const at1080p = estimateProResBytes(60, 1920, 1080, PRORES_PROFILE_4444);
        const at4k = estimateProResBytes(60, 3840, 2160, PRORES_PROFILE_4444);
        expect(at4k).toBeCloseTo(at1080p * 4, -4);
    });

    it('is zero for a non-positive duration', () => {
        expect(estimateProResBytes(0, 1920, 1080)).toBe(0);
        expect(estimateProResBytes(-5, 1920, 1080)).toBe(0);
    });
});

describe('decideProResSplit', () => {
    const sections: ProResSection[] = [
        { id: 'shot-1', startSec: 0, endSec: 30 },
        { id: 'shot-2', startSec: 30, endSec: 60 },
        { id: 'shot-3', startSec: 60, endSec: 90 },
    ];

    it('does not split when the estimate fits the budget', () => {
        const d = decideProResSplit(1 * 1024 ** 3, DEFAULT_PRORES_MEMORY_BUDGET_BYTES, sections, 90);
        expect(d.split).toBe(false);
        expect(d.unsplittable).toBeFalsy();
    });

    it('splits by section when the whole exceeds budget but each section fits', () => {
        const total = 5 * 1024 ** 3; // 5 GB over a 2 GB budget, 90s total -> ~1.67GB/section
        const d = decideProResSplit(total, DEFAULT_PRORES_MEMORY_BUDGET_BYTES, sections, 90);
        expect(d.split).toBe(true);
        expect(d.unsplittable).toBeFalsy();
        expect(d.perSection).toHaveLength(3);
        for (const s of d.perSection!) {
            expect(s.bytes).toBeLessThan(DEFAULT_PRORES_MEMORY_BUDGET_BYTES);
        }
    });

    it('refuses (unsplittable) when there is only one section/whole-cut and it is over budget', () => {
        const d = decideProResSplit(5 * 1024 ** 3, DEFAULT_PRORES_MEMORY_BUDGET_BYTES, [{ id: 'whole', startSec: 0, endSec: 90 }], 90);
        expect(d.unsplittable).toBe(true);
        expect(d.reason).toMatch(/cannot split further/i);
    });

    it('refuses (unsplittable) when even the largest single section still exceeds budget after splitting', () => {
        const lopsided: ProResSection[] = [
            { id: 'shot-1', startSec: 0, endSec: 5 },
            { id: 'shot-2', startSec: 5, endSec: 85 }, // huge single shot
        ];
        const d = decideProResSplit(20 * 1024 ** 3, DEFAULT_PRORES_MEMORY_BUDGET_BYTES, lopsided, 90);
        expect(d.split).toBe(true);
        expect(d.unsplittable).toBe(true);
        expect(d.reason).toMatch(/still over budget/i);
    });

    it('never silently drops data — a decision always carries a human-readable reason', () => {
        const d = decideProResSplit(100, DEFAULT_PRORES_MEMORY_BUDGET_BYTES, sections, 90);
        expect(typeof d.reason).toBe('string');
        expect(d.reason.length).toBeGreaterThan(0);
    });
});

describe('assertEncodedOutput (review fix hole 1 — loud errors)', () => {
    it('throws naming the label when the exec code is non-zero', () => {
        expect(() => assertEncodedOutput(1, new Uint8Array([1, 2, 3]), 'shot-1')).toThrow(/shot-1/);
        expect(() => assertEncodedOutput(1, new Uint8Array([1, 2, 3]), 'shot-1')).toThrow(/code 1/);
    });

    it('throws when the bytes are empty, even with a zero exec code', () => {
        expect(() => assertEncodedOutput(0, new Uint8Array(0), 'shot-2')).toThrow(/empty/i);
    });

    it('throws when the read value is not a Uint8Array at all', () => {
        expect(() => assertEncodedOutput(0, 'not-bytes', 'shot-3')).toThrow(/empty/i);
        expect(() => assertEncodedOutput(0, undefined, 'shot-3')).toThrow();
    });

    it('returns the bytes unchanged on a real, non-empty, zero-code encode', () => {
        const bytes = new Uint8Array([9, 9, 9]);
        expect(assertEncodedOutput(0, bytes, 'shot-4')).toBe(bytes);
    });
});

describe('proresIntermediateSettings (review fix hole 3 — never a low-quality intermediate)', () => {
    it('forces quality to the highest the VP9 intermediate path supports, regardless of the input', () => {
        expect(proresIntermediateSettings({ quality: 2 }).quality).toBe(PRORES_INTERMEDIATE_VP9_MBPS);
        expect(proresIntermediateSettings({ quality: 18 }).quality).toBe(PRORES_INTERMEDIATE_VP9_MBPS);
        expect(proresIntermediateSettings({ quality: 999 }).quality).toBe(PRORES_INTERMEDIATE_VP9_MBPS);
    });

    it('carries every other field through untouched', () => {
        const out = proresIntermediateSettings({ quality: 8, width: 1920, height: 1080, fps: 24, codec: 'vp9' as const });
        expect(out.width).toBe(1920);
        expect(out.height).toBe(1080);
        expect(out.fps).toBe(24);
        expect(out.codec).toBe('vp9');
    });
});
