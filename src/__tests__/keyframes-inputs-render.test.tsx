// @vitest-environment node
/* t_e40a799e — the KEYFRAMES picture list, RENDERED (Inputs tab).
 *
 * The unit file (`keyframes-inputs.test.ts`) pins the data; this one pins the DOM the owner
 * asked for: a NUMBERED list (1, 2, 3 …), each row a thumbnail + its number + its time in
 * seconds as an editable number, and a `+ Add picture` row at the end until the model's cap.
 * It renders the REAL `PicturesRow` in SegmentSettings — never a copy.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PicturesRow } from '../components/vpb/SegmentSettings';
import type { Segment } from '@/lib/segments';

const K = (n: number) => `shot:p1:pic-${n}`;
const seg = (p: Partial<Segment>): Segment => ({
    id: 'seg-1', timelineId: 'tl1', trackId: 'v1', start: 0, duration: 10, job: 'keyframes',
    prompt: '', status: 'empty', createdAt: 0, updatedAt: 0, ...p,
} as Segment);

describe('Keyframes picture list — rendered DOM', () => {
    const html = renderToStaticMarkup(
        <PicturesRow seg={seg({ keyframes: [{ key: K(1), at: 0 }, { key: K(2), at: 0.9 }, { key: K(3), at: 2.9 }] })} cap={10} update={() => {}} />,
    );

    it('numbers every picture 1..N in time order', () => {
        expect(html).toContain('>1<');
        expect(html).toContain('>2<');
        expect(html).toContain('>3<');
        expect(html).not.toContain('>4<');
    });

    it('each row shows its time as an editable number in seconds', () => {
        expect(html).toContain('value="0.0"');
        expect(html).toContain('value="0.9"');
        expect(html).toContain('value="2.9"');
        expect(html).toContain('aria-label="Picture 1 time in seconds"');
        expect(html).toContain('aria-label="Picture 2 time in seconds"');
        expect(html).toMatch(/>s</);           // the plain "s" unit beside the number
    });

    it('lists all its pictures with one shared "Pictures" heading and the count', () => {
        expect(html).toContain('Pictures');
        expect(html).toContain('3 of 10');
    });

    it('offers + Add picture while under the model’s cap', () => {
        expect(html).toContain('+ Add picture');
        const full = renderToStaticMarkup(
            <PicturesRow seg={seg({ keyframes: Array.from({ length: 10 }, (_, i) => ({ key: K(i + 1), at: i })) })} cap={10} update={() => {}} />,
        );
        expect(full).not.toContain('+ Add picture');   // full run — nothing more to add
    });
});
