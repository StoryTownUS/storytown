/**
 * No extra footage (owner, v1.98) — the runner's slice law:
 * the audio slice is exactly the shot's own length (seg.duration), and the
 * reported seconds is the ACTUAL sliced length (the last shot clamps at the
 * sound's end).
 */
import { describe, it, expect } from 'vitest';
import { wavActualDuration } from '@/components/vpb/ltx/use-segment-runner';

/** Build a minimal WAV blob with a data chunk of `seconds` at 48 kHz stereo. */
function synthWav(seconds: number, rate = 48000, channels = 2, bitsPerSample = 16): Blob {
    const frames = Math.floor(seconds * rate);
    const dataBytes = frames * channels * (bitsPerSample / 8);
    const buf = new ArrayBuffer(44 + dataBytes);
    const dv = new DataView(buf);
    const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, channels, true); dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * channels * bitsPerSample / 8, true);
    dv.setUint16(32, channels * bitsPerSample / 8, true); dv.setUint16(34, bitsPerSample, true);
    str(36, 'data'); dv.setUint32(40, dataBytes, true);
    return new Blob([buf], { type: 'audio/wav' });
}

describe('wavActualDuration (seconds = ACTUAL slice, never the request)', () => {
    it('reads 6 s from a 6 s slice (the shot\'s own length)', async () => {
        const d = await wavActualDuration(synthWav(6));
        expect(d).toBeCloseTo(6, 3);
    });

    it('reads the clamped truth: a 3.9 s slice reports 3.9, not the requested 6', async () => {
        // The last shot of Klotho: sourceIn near the music's end — the slice clamps.
        const d = await wavActualDuration(synthWav(3.9));
        expect(d).toBeCloseTo(3.9, 3);
    });

    it('handles a 4 s slice (the shot\'s own length, no tails)', async () => {
        const d = await wavActualDuration(synthWav(4));
        expect(d).toBeCloseTo(4, 3);
    });

    it('returns 0 for a blob too short to parse — the caller treats that as loud-failure territory', async () => {
        const d = await wavActualDuration(new Blob([new Uint8Array(8)], { type: 'audio/wav' }));
        expect(d).toBe(0);
    });
});
