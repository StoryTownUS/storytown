/**
 * STABLE SHOT NAMES (owner 2026-11-27, "fix it"; LOCKS.md). Live: adding a green-screen shot renamed every lettered
 * Muybridge shot ("Shot A" became "Shot B" …) because letters were given by timeline position. Now a plain shot gets
 * its letter ONCE (`Segment.shotLetter`, stored by the canvas pass) and keeps it; a new shot takes the next letter
 * after the highest ever given (the store's `letterTop`), so a deleted shot's letter is never reused.
 */
import { describe, it, expect } from 'vitest';
import { nameShots, shotLetterTop, NO_LETTER_TOP, type Segment, type ShotLetterTop } from '@/lib/segments';
import { useSegments } from '@/stores/segment-store';

const seg = (id: string, start: number, extra: Partial<Segment> = {}) =>
    ({ id, start, timelineId: 'tl', job: 'text-to-video', createdAt: 0, ...extra }) as Segment;
const noCode = () => undefined;

/** What the app does on each change: name (canvas pass), store the letter once, raise the top (store commit). */
function film() {
    let shots: Segment[] = [];
    let top: ShotLetterTop = NO_LETTER_TOP;
    const pass = () => {
        const names = nameShots(shots, noCode, top);
        shots = shots.map((s) => (s.shotLetter ? s : { ...s, shotLetter: names.get(s.id) }));
        top = shotLetterTop(shots, top);
        return (id: string) => nameShots(shots, noCode, top).get(id);
    };
    return {
        add: (s: Segment) => { shots = [...shots, s]; return pass(); },
        move: (id: string, start: number) => { shots = shots.map((s) => (s.id === id ? { ...s, start } : s)); return pass(); },
        remove: (id: string) => { shots = shots.filter((s) => s.id !== id); return pass(); },
    };
}

describe('stable shot names', () => {
    it('A, B, C — a shot added before A is D; moving C first keeps C; a deleted B is never given again', () => {
        const f = film();
        f.add(seg('a', 0)); f.add(seg('b', 5));
        let name = f.add(seg('c', 10));
        expect(['a', 'b', 'c'].map(name)).toEqual(['A', 'B', 'C']);
        name = f.add(seg('green', -5));          // before A on the timeline
        expect(['a', 'b', 'c', 'green'].map(name)).toEqual(['A', 'B', 'C', 'D']);
        name = f.move('c', -10);                 // C to the front
        expect(['c', 'a', 'b'].map(name)).toEqual(['C', 'A', 'B']);
        f.remove('b');
        name = f.add(seg('e', 20));
        expect(name('e')).not.toBe('B');
        expect(name('e')).toBe('E');
        f.remove('e');                           // the highest letter deleted …
        name = f.add(seg('f', 30));
        expect(name('f')).toBe('F');             // … is not given again either
    });

    it('sound shots the same (SA, SB): a sound added first does not rename them', () => {
        const f = film();
        f.add(seg('m', 0, { job: 'text-to-music' }));
        let name = f.add(seg('vo', 4, { job: 'text-to-speech' }));
        expect([name('m'), name('vo')]).toEqual(['SA', 'SB']);
        name = f.add(seg('fx', -2, { job: 'text-to-music' }));
        expect([name('m'), name('vo'), name('fx')]).toEqual(['SA', 'SB', 'SC']);
    });

    it('an old project (no stored letters) gets exactly today\'s order; storyboard codes still win', () => {
        const old = [seg('c', 20), seg('a', 0), seg('b', 5)];
        const n = nameShots(old, noCode);
        expect([n.get('a'), n.get('b'), n.get('c')]).toEqual(['A', 'B', 'C']);
        const coded = nameShots([seg('x', 0, { shotLetter: 'A' }), seg('y', 5)], (id) => (id === 'x' ? '1A' : undefined));
        expect([coded.get('x'), coded.get('y')]).toEqual(['1A', 'B']);   // 'A' stays x's for when it is unlinked
    });

    it('a duplicated shot does not take its parent\'s letter (the store keeps it on the one already there)', () => {
        useSegments.setState({ projectId: '', segments: [seg('a', 0, { shotLetter: 'A' })], letterTop: { pic: 0, snd: -1 } });
        useSegments.getState().add(seg('copy', -5, { shotLetter: 'A', createdAt: -1 }));
        const byId = new Map(useSegments.getState().segments.map((s) => [s.id, s.shotLetter]));
        expect(byId.get('a')).toBe('A');
        expect(byId.get('copy')).toBeUndefined();
        expect(nameShots(useSegments.getState().segments, noCode, useSegments.getState().letterTop).get('copy')).toBe('B');
    });

    it('every door that names a shot passes through the stored letter', async () => {
        const { readFileSync } = await import('node:fs');
        const graph = readFileSync('src/components/vpb/MuybridgeNodeGraph.tsx', 'utf8');
        expect(graph).toMatch(/nameShots\(segmentList, codeOf, useSegments\.getState\(\)\.letterTop\)/);
        expect(graph).toMatch(/update\(seg\.id, \{ shotLetter: name \}\)/);
        expect(readFileSync('src/lib/assistant-director/ad-plain-names.ts', 'utf8')).toMatch(/shotLetter: s\.shotLetter/);
    });
});
