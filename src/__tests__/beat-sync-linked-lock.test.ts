/* LOCK — rehearsal2 G2 (2026-11-27): shot 1E's words got "The music drives the motion — every action lands exactly on
   the beat" + "Beat sync line added" though the shot is NOT linked to music (beatSync defaults on). The line is added
   ONLY when the shot is really made from a sound clip on the timeline, by id (segments isSoundLinked); the take's
   "Beat sync line added" is read back from the words really sent, never from the setting. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withBeatLine, BEAT_LINE, appWordsOf } from '@/lib/maker-readback';

const words = { source: { kind: 'words' as const } };
const picture = { source: { kind: 'picture' as const, assetId: 'a1' } };
const linked = { source: { kind: 'sound' as const, clipId: 'clip-music' } };

describe('beat-sync line only on a shot linked to its music', () => {
    it('words / picture shots (beatSync default on) → no line, no "Beat sync line added"', () => {
        for (const seg of [words, picture, { ...picture, beatSync: true }]) {
            const sent = withBeatLine(seg, 'Leo runs.');
            expect(sent).toBe('Leo runs.');
            expect(appWordsOf({ prompt: 'Leo runs.' }, 'Leo runs.', sent).rewrites).not.toContain('Beat sync line added');
        }
    });
    it('a sound shot with no clip id, or un-linked → no line', () => {
        expect(withBeatLine({ source: { kind: 'sound' } }, 'x')).toBe('x');
        expect(withBeatLine({ ...linked, soundUnlinked: true }, 'x')).toBe('x');
    });
    it('linked by clip id → the line + said on the take; beatSync off → none', () => {
        const sent = withBeatLine(linked, 'Leo dances.');
        expect(sent).toBe(`Leo dances.\n${BEAT_LINE}`);
        expect(appWordsOf({ prompt: 'Leo dances.' }, 'Leo dances.', sent).rewrites).toContain('Beat sync line added');
        expect(withBeatLine({ ...linked, beatSync: false }, 'Leo dances.')).toBe('Leo dances.');
    });
    it('the shot runner adds it only through withBeatLine', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/vpb/ltx/use-segment-runner.ts'), 'utf8');
        expect(src).toMatch(/const syncedPrompt = withBeatLine\(seg, finalPrompt\)/);
        expect(src).not.toMatch(/The music drives the motion/);
    });
});
