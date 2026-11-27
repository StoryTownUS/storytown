/* ═══════════════════════════════════════════════════════════════
   Muybridge — the browser's grey yes/no box is GONE (t_4f65471a).

   window.confirm is the grey "localhost:3000 says" box: it looks foreign
   AND it FREEZES the whole page (nothing renders, the AD stops, test
   drivers hang) until someone clicks. Both Muybridge spots now use
   StoryTown's own `askConfirm` (src/components/ui/confirm-host.tsx):

     1. StoryTownMenuItems.tsx — the take row's "Delete take N".
     2. MuybridgeNodeGraph.tsx — the gold-cable delete, "Take shot B off
        the timeline?". That path is ALSO reachable by the AD, so the box
        must be asked for every door — never an auto-yes.

   These are source contracts on purpose: the canvas is a ~6000-line
   component whose confirm sites are not individually mountable, and the
   bug being prevented is a text-level regression (someone re-adding
   window.confirm). Fails LOUDLY when a native box comes back.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

/** A native browser box: window.confirm, window.alert, or a bare confirm(/alert(
 *  call — but NOT `askConfirm(`, not `onConfirm`, and not a comment/message that
 *  merely NAMES window.confirm. */
function nativeBoxSites(source: string): string[] {
    const hits: string[] = [];
    source.split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, ''); // drop a trailing line comment
        if (/\bwindow\.(confirm|alert)\s*\(/.test(code)) hits.push(`${i + 1}: ${line.trim()}`);
        else if (/(?<![.\w$])(confirm|alert)\s*\(/.test(code)) hits.push(`${i + 1}: ${line.trim()}`);
    });
    return hits;
}

describe('Muybridge never asks with the browser box (t_4f65471a)', () => {
    const menu = read('components/vpb/ltx/StoryTownMenuItems.tsx');
    const graph = read('components/vpb/MuybridgeNodeGraph.tsx');
    const panel = read('components/vpb/MuybridgePanel.tsx');

    it('spot 1 — "Delete take N" uses askConfirm, with the verb and danger', () => {
        expect(menu).toContain("from '@/components/ui/confirm-host'");
        expect(menu).toMatch(/askConfirm\(\{\s*message:\s*`Delete take \$\{takeNo\}\?`,\s*okLabel:\s*'Delete',\s*danger:\s*true\s*\}\)/);
        // The handler must be async and the delete must sit BEHIND the answer.
        expect(menu).toMatch(/onClick=\{async \(e\) => \{[\s\S]{0,600}?await askConfirm[\s\S]{0,300}?handleDeleteTake\(contextClip\.id\)/);
    });

    it('spot 2 — "Take shot off the timeline?" uses askConfirm, never an auto-yes', () => {
        expect(graph).toContain("from '@/components/ui/confirm-host'");
        // The one door the panel's prop and the canvas's own fallback both go through.
        expect(graph).toMatch(/const confirmOffTimeline = useCallback\(async \(question: string\)[\s\S]{0,300}?if \(props\.onConfirm\) return await props\.onConfirm\(question\);[\s\S]{0,200}?askConfirm\(\{ message: question, okLabel: 'Take off', danger: true \}\)/);
        // The question reaches the door and the take-off waits for the answer.
        expect(graph).toContain('await confirmOffTimeline(`Take shot ${label} off the timeline?`)');
        expect(graph).toMatch(/if \(!\(await confirmOffTimeline[\s\S]{0,400}?applyTimelineRequest\(allIdx, \{ mode: 'takeOff', shot: toIdx \}\)/);
        // NO `: true` fallback — "no way to ask" must never mean "delete it".
        expect(graph).not.toMatch(/window\.confirm[\s\S]{0,120}?\?\s*true/);
    });

    it('spot 2 — the AD-reaching path still gets the box (the prop is wired, not bypassed)', () => {
        // The canvas takes onConfirm as a prop and the panel supplies the SAME box.
        expect(graph).toMatch(/onConfirm\?: \(question: string\) => boolean \| Promise<boolean>/);
        expect(panel).toMatch(/onConfirm=\{\(question\) => askConfirm\(\{ message: question, okLabel: 'Take off', danger: true \}\)\}/);
    });

    it('no native browser box survives in either spot', () => {
        expect(nativeBoxSites(menu)).toEqual([]);
        expect(nativeBoxSites(graph)).toEqual([]);
    });

    it('no alert( anywhere in the Muybridge canvas lane', () => {
        for (const f of ['components/vpb/ltx/StoryTownMenuItems.tsx', 'components/vpb/MuybridgeNodeGraph.tsx']) {
            expect(read(f)).not.toMatch(/(?<![.\w$])alert\s*\(/);
        }
    });
});
