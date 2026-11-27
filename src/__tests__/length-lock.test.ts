// LENGTH LOCK (owner 2026-11-13): "you don't allow the length that the model doesn't allow — it's locked by the
// application itself, at the short end and at the long end." One list per engine (`shotLengths` — the run door's own
// lengths inside the model's), the card / Make box offer only it, picking an engine SETS the shot to it, said plainly.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { doorDurations, doorSeconds, nearestLength, snappedLengthWords } from '@/lib/studio-bridge/reference-images';
import { BRIDGE_PROVIDER_ALIASES } from '@/components/vpb/ltx/segment-provider-pick';
import { shotLengths, lockedLength } from '@/components/vpb/ltx/video-cell';
import { useSegments, takeLengthNotice } from '@/stores/segment-store';
import type { Segment } from '@/lib/segments';

const src = (p: string) => readFileSync(p, 'utf8');
const SHOT_JOBS = ['text-to-video', 'image-to-video', 'first-last-frame', 'keyframes'];

describe('the rows offered ⊆ the lengths the run door really makes', () => {
    it('every video cell: each offered length is sent as-is by its door (no silent round-up, no billed-more)', () => {
        let checked = 0;
        for (const m of CAPABILITY_MAP) for (const spec of m.jobs) {
            if (!SHOT_JOBS.includes(spec.job)) continue;
            const reg = getProviderById(m.manifestId) ? m.manifestId : BRIDGE_PROVIDER_ALIASES[m.manifestId] ?? m.manifestId;
            const door = doorDurations(reg);
            for (const d of shotLengths({ model: m, spec }, spec.job)) {
                if (door.length) expect(door, `${m.manifestId}|${m.modelId} ${spec.job} offers ${d} s`).toContain(d);
                expect(doorSeconds(reg, d), `${m.manifestId}|${m.modelId} ${spec.job} ${d} s`).toBe(d);
                checked++;
            }
        }
        expect(checked).toBeGreaterThan(50);
    });
    it('LTX-2.5 Fast on fal: never 5 s, never 7 s — only the door\'s own lengths', () => {
        const m = CAPABILITY_MAP.find((x) => x.manifestId === 'fal-ltx' && x.modelId === 'ltx-2-5-fast')!;
        const ls = shotLengths({ model: m, spec: m.jobs.find((j) => j.job === 'text-to-video')! }, 'text-to-video');
        expect(ls[0]).toBe(6);
        expect(ls).not.toContain(5);
        expect(ls).not.toContain(7);
        expect(nearestLength(ls, 5)).toBe(6);
        expect(nearestLength(ls, 99)).toBe(ls[ls.length - 1]);
    });
    it('the card and the Make box read the rows from shotLengths (one source)', () => {
        expect(src('src/components/vpb/SegmentSettings.tsx')).toMatch(/shotLengths\(chosen, job\)/); // FIX O1: job = shotJobOf(seg), the Start from's job
        expect(src('src/components/assistant-director/MakeBox.tsx')).toMatch(/plan\.durationRows/);
    });
});

describe('picking an engine SETS the shot to a length it makes — at once, said plainly', () => {
    const shot = (o: Partial<Segment> = {}): Segment => ({ id: 'seg-c', timelineId: 't', trackId: 'v1', start: 0, duration: 5, job: 'text-to-video',
        source: { kind: 'words' }, prompt: 'a walk', status: 'empty', createdAt: 0, updatedAt: 0, ...o } as Segment);
    beforeEach(() => { useSegments.setState({ segments: [shot()] }); takeLengthNotice('seg-c'); });
    it('5 s shot → LTX-2.5 Fast (fal) → 6 s in the store, one notice, no "billed" words', () => {
        useSegments.getState().update('seg-c', { modelPick: 'fal-ltx|ltx-2-5-fast' });
        const s = useSegments.getState().segments[0];
        expect(s.duration).toBe(6);
        const words = takeLengthNotice('seg-c');
        expect(words).toMatch(/is now 6 s — LTX-2\.5 Fast.* makes 6, 8/);
        expect(words).not.toMatch(/billed|at least/);
        expect(takeLengthNotice('seg-c')).toBe('');   // said once
    });
    it('the long end too: a 30 s shot on LTX-2.5 Pro (fal) → 10 s', () => {
        useSegments.setState({ segments: [shot({ duration: 30 })] });
        useSegments.getState().update('seg-c', { modelPick: 'fal-ltx|ltx-2-5-pro' });
        expect(useSegments.getState().segments[0].duration).toBe(10);
    });
    it('a length the engine makes is left alone; a made take\'s own measured length is never snapped', () => {
        useSegments.setState({ segments: [shot({ duration: 8 })] });
        useSegments.getState().update('seg-c', { modelPick: 'fal-ltx|ltx-2-5-fast' });
        expect(useSegments.getState().segments[0].duration).toBe(8);
        useSegments.getState().update('seg-c', { clipId: 'clip-1', duration: 6.04, status: 'done' });
        expect(useSegments.getState().segments[0].duration).toBe(6.04);
        expect(lockedLength({ ...shot({ duration: 6.04 }), modelPick: 'fal-ltx|ltx-2-5-fast' })).toBeNull();
    });
    it('the AD says the snap in its own words ("made at 6 s — the shortest … makes")', () => {
        expect(snappedLengthWords('LTX-2.5 Fast', [6, 8, 10], 5)).toMatch(/^made at 6 s, not 5 s — the shortest LTX-2\.5 Fast makes \(6, 8 or 10 s\)$/);
        expect(snappedLengthWords('LTX-2.5 Fast', [6, 8, 10], 12)).toMatch(/the longest/);
        expect(snappedLengthWords('LTX-2.5 Fast', [6, 8, 10], 8)).toBe('');
        const ad = src('src/lib/assistant-director/ad-muybridge-tools.ts');
        expect((ad.match(/takeLengthNotice\(/g) ?? []).length).toBeGreaterThanOrEqual(4); // make · setVideoEngine (×2) · setShotFormat
        expect(src('src/components/vpb/ltx/use-segment-runner.ts')).toMatch(/lockShotLength\(segmentId\)/);
    });
});

describe('no "makes at least … billed" warning anywhere the director looks', () => {
    it('the card, the Make box and the decider\'s notes', () => {
        for (const f of ['src/components/vpb/SegmentSettings.tsx', 'src/components/vpb/SegmentCard.tsx', 'src/components/assistant-director/MakeBox.tsx', 'src/components/vpb/ltx/video-cell.ts']) {
            expect(src(f), f).not.toMatch(/makes \$\{[^}]*\}?at least|made \(and billed\)|billedLengthWords|you pay for/);
        }
        expect(src('src/lib/studio-bridge/reference-images.ts')).not.toMatch(/export function billedLengthWords/);
    });
});
