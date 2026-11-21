// SEAMLESS CUTS lock (owner 2026-11-13): "when it's about to start the new segment it goes black for a
// second … it should be smooth." The monitor pre-loads EVERY video clip starting within the preroll
// window (any track, by id) and keeps the outgoing frame on screen until the incoming has a frame.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { clipsToPreload } from '../vendor/ltx-editor/frontend/views/editor/preroll';
import type { TimelineClip } from '../vendor/ltx-editor/frontend/types/project-model';

const clip = (id: string, trackIndex: number, startTime: number, duration: number, type: TimelineClip['type'] = 'video'): TimelineClip =>
  ({ id, trackIndex, startTime, duration, type, asset: { type: type === 'audio' ? 'audio' : type === 'image' ? 'image' : 'video' } } as unknown as TimelineClip);

describe('clipsToPreload', () => {
  const clips = [
    clip('base', 0, 0, 10),            // playing on V1
    clip('stacked', 2, 4, 6),          // V3 starts mid-way through base
    clip('next', 0, 10, 5),            // same-track back-to-back
    clip('far', 1, 20, 5),             // beyond the window
    clip('sound', 3, 4.2, 3, 'audio'), // not a picture
    clip('still', 1, 4.5, 2, 'image'), // stills don't need a video element
  ];

  it('pre-loads a clip stacked on a higher track that starts mid-way', () => {
    expect(clipsToPreload(clips, 3, 1.5).map(c => c.id)).toEqual(['stacked']);
  });
  it('pre-loads the same-track back-to-back next clip', () => {
    expect(clipsToPreload(clips, 9, 1.5).map(c => c.id)).toEqual(['next']);
  });
  it('leaves clips beyond the window (and already-started ones) alone', () => {
    expect(clipsToPreload(clips, 12, 1.5)).toEqual([]);
    expect(clipsToPreload(clips, 4, 1.5).map(c => c.id)).not.toContain('stacked');
  });
  it('identity by id, not array position', () => {
    const ids = clipsToPreload([...clips].reverse(), 3, 1.5).map(c => c.id);
    expect(ids).toEqual(['stacked']);
  });
});

describe('ProgramMonitor never paints black between two clips', () => {
  const src = readFileSync('src/vendor/ltx-editor/frontend/views/editor/ProgramMonitor.tsx', 'utf8');
  it('uses the any-track preroll (the end-only getNextVideoClipRef is gone)', () => {
    expect(src).not.toMatch(/getNextVideoClipRef/);
    expect(src.match(/clipsToPreload\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
  it('holds the outgoing frame until the incoming has a decoded frame', () => {
    expect(src).toMatch(/const incomingHasFrame = video\.readyState >= 2 && !video\.seeking/);
    expect(src).toMatch(/if \(incomingHasFrame\) heldPoolPathRef\.current = ''/);
    expect(src).toMatch(/pooledVideo\.style\.opacity = held \? '1' : '0'/);
    expect(src).toMatch(/video\.style\.opacity = heldPath \? '0' : '1'/);
    // the old instant hide of the outgoing video at the switch must not come back
    expect(src).not.toMatch(/oldVid\.style\.opacity = '0'/);
  });
});
