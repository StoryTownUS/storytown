// @vitest-environment jsdom
//
// Alejandro's correction (2026-10-19): this is NOT an import bug. In his real Klotho export
// (temp-soundtrack.xml) only the first audio track ("temp-soundtrack.wav", the rough mix) is cut
// — on purpose, to mark the ~90s program length. The other audio tracks are deliberately FULL-LENGTH
// instrument stems (wind / drum / synthesizer / strings), one per ensemble instrument, left untrimmed
// so every stem's full original take survives the import. This test proves the importer already
// brings all of that in faithfully: track 1 keeps its cut, the stem tracks come in full length and
// in sync (same start, same instrument-to-track mapping) — so NO change to timeline-import.ts is made.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseTimelineXml, type ParsedClip } from '../vendor/ltx-editor/frontend/lib/timeline-import';

const fixture = readFileSync(join(__dirname, 'fixtures/klotho-temp-soundtrack.xml'), 'utf-8');

function byTrack(clips: ParsedClip[]): Map<number, ParsedClip[]> {
    const m = new Map<number, ParsedClip[]>();
    for (const c of clips) {
        if (!m.has(c.trackIndex)) m.set(c.trackIndex, []);
        m.get(c.trackIndex)!.push(c);
    }
    for (const list of m.values()) list.sort((a, b) => a.startTime - b.startTime);
    return m;
}

describe('XML import: Klotho multi-stem audio comes in faithfully', () => {
    it('parses the real export without error', () => {
        const parsed = parseTimelineXml(fixture, 'temp-soundtrack.xml');
        expect(parsed).not.toBeNull();
    });

    it('imports exactly 5 audio tracks: the mix + 4 instrument stems, stereo pairs merged', () => {
        const parsed = parseTimelineXml(fixture, 'temp-soundtrack.xml')!;
        // The 6th stereo pair in the XML (lines 385/390) carries no clipitems at all — an
        // empty track Premiere still wrote out — so it contributes no clips and is correctly
        // dropped rather than imported as a silent empty stem.
        expect(parsed.audioTrackCount).toBe(5);
        const audioClips = parsed.clips.filter(c => c.trackType === 'audio');
        const tracks = byTrack(audioClips);
        expect(tracks.size).toBe(5);
    });

    it('track 1 (the mix) is the ONLY audio track that is cut', () => {
        const parsed = parseTimelineXml(fixture, 'temp-soundtrack.xml')!;
        const audioClips = parsed.clips.filter(c => c.trackType === 'audio');
        const tracks = byTrack(audioClips);
        const names = [...tracks.entries()].map(([idx, clips]) => ({ idx, name: clips[0].name, count: clips.length }));
        const mix = names.find(t => t.name === 'temp-soundtrack.wav');
        expect(mix).toBeDefined();
        // Cross Fade transition in the source -> parser keeps BOTH sides of the cut (resolveTransitionOverlaps
        // turns the dissolve into a clean butt-cut), so the mix track still shows 2 segments.
        expect(mix!.count).toBe(2);

        const stemNames = ['wind', 'drum', 'synthesizer', 'strings'];
        for (const stem of stemNames) {
            const t = names.find(n => n.name.includes(stem));
            expect(t, `expected a track for stem "${stem}"`).toBeDefined();
            expect(t!.count, `stem "${stem}" should be ONE full-length clip, not cut`).toBe(1);
        }
    });

    it('the 4 instrument stems are full length and all start in sync with each other', () => {
        const parsed = parseTimelineXml(fixture, 'temp-soundtrack.xml')!;
        const audioClips = parsed.clips.filter(c => c.trackType === 'audio');
        const tracks = byTrack(audioClips);
        const stemNames = ['wind', 'drum', 'synthesizer', 'strings'];
        const stemClips = stemNames.map(stem => {
            const entry = [...tracks.values()].find(clips => clips[0].name.includes(stem));
            return entry![0];
        });
        // All 4 stems are the SAME source clip in the XML: start=0, end=6866 @ 30fps NTSC
        // (<ntsc>TRUE</ntsc> -> the real rate is 30000/1001 ≈ 29.97, which the parser applies).
        const ntscFps = 30000 / 1001;
        const expectedDuration = 6866 / ntscFps;
        for (const c of stemClips) {
            expect(c.startTime).toBeCloseTo(0, 6);
            expect(c.duration).toBeCloseTo(expectedDuration, 2);
        }
        // "In sync": every stem starts at the same timeline position (they're meant to play together).
        const starts = stemClips.map(c => c.startTime);
        expect(new Set(starts.map(s => s.toFixed(3))).size).toBe(1);
    });

    it('the mix (track 1) is shorter than the full-length stems — it sets the ~90s program length', () => {
        const parsed = parseTimelineXml(fixture, 'temp-soundtrack.xml')!;
        const audioClips = parsed.clips.filter(c => c.trackType === 'audio');
        const tracks = byTrack(audioClips);
        const mixClips = [...tracks.values()].find(clips => clips[0].name === 'temp-soundtrack.wav')!;
        const mixEnd = Math.max(...mixClips.map(c => c.startTime + c.duration));
        const ntscFps = 30000 / 1001;
        const stemDuration = 6866 / ntscFps;
        expect(mixEnd).toBeLessThan(stemDuration);
        expect(mixEnd).toBeCloseTo(2530 / ntscFps, 1); // the mix's own last clip ends at frame 2530 (NTSC) — ~84.4s
    });
});
