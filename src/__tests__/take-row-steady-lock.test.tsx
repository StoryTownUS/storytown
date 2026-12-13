// @vitest-environment jsdom
/** LOCK — TAKE ROW STEADY (owner 2026-12-11: "the take row jumps and looks inconsistent").
 *  Header = "TAKE · <name>" (Original / the MODEL — take-maker-honest 2026-12-11: the card only in the hover). The row under it NEVER moves while stepping
 *  takes: same elements, same classes (fixed-width number box + size slot), one line, size always shown ("size unknown"
 *  when unknown). ‹ and › are the SAME Iconly chevron (‹ mirrored) — never a different icon. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

vi.mock('@/components/ui/confirm-host', () => ({ askConfirm: async () => false }));
import { StoryTownTakeRow } from '@/components/vpb/ltx/StoryTownMenuItems';

const takes = [
    { url: 'a', width: 1472, height: 624, settings: { Model: 'Kling 4.0 Flash' } },
    { url: 'b', width: 1472, height: 624, settings: { Model: 'LTX 2.3 Quality', 'Made with': 'Day to Night' } },
    { url: 'c', width: 4420, height: 1872, settings: { Model: 'Kling 3.0 Omni Edit (4K)' } },
    { url: 'd' },
];
const asset = { id: 'as1', type: 'video', prompt: 'p', path: '/x.mp4', duration: 5, takes, activeTakeIndex: 0 };

function render(takeIndex: number) {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    act(() => { root.render(<StoryTownTakeRow contextClip={{ id: 'c1', takeIndex } as never} liveAsset={asset as never} handleClipTakeChange={() => {}} handleDeleteTake={() => {}} />); });
    const row = el.querySelector('[data-take-label]')!;
    /** The row's shape: every element's tag + classes + inline style, in order (text left out). */
    const shape = [row, ...row.querySelectorAll('*')].map(n => `${n.tagName}.${n.getAttribute('class') ?? ''}|${n.getAttribute('style') ?? ''}`);
    const out = { header: el.querySelector('[data-take-header]')!.textContent, size: row.querySelector('[data-take-size]')!.textContent, shape, row };
    act(() => root.unmount());
    return out;
}

describe('take-row-steady-lock', () => {
    const all = takes.map((_, i) => render(i));

    it('header names the take: Original / the model / "maker not recorded" (never blank)', () => {
        expect(all.map(r => r.header)).toEqual(['Take · Original', 'Take · LTX 2.3 Quality', 'Take · Kling 3.0 Omni Edit (4K)', 'Take · maker not recorded']);
    });

    it('the row never moves: identical elements + classes for every take; size always in its slot, one line', () => {
        // disabled state differs only by the attribute, never by class/shape
        expect(new Set(all.map(r => r.shape.join('\n'))).size).toBe(1);
        expect(all.map(r => r.size)).toEqual(['1472 × 624', '1472 × 624', '4420 × 1872', 'size unknown']);
        const n = all[0].row.querySelector('[data-take-n]')!.className, size = all[0].row.querySelector('[data-take-size]')!.className;
        expect(n).toMatch(/\bw-\[\d+px\]/); expect(size).toMatch(/\bw-\[\d+px\]/);
        expect(all[0].row.className).toMatch(/tabular-nums/);
        expect(all[0].row.querySelectorAll('[data-take-size] *, [data-take-model], [data-take-original]').length).toBe(0);
    });

    it('‹ and › are the same Iconly icon, ‹ mirrored', () => {
        const prev = all[1].row.querySelector('[data-take-icon="prev"]')!, next = all[1].row.querySelector('[data-take-icon="next"]')!;
        expect(prev.querySelector('img')!.getAttribute('src')).toBe(next.querySelector('img')!.getAttribute('src'));
        expect((prev as HTMLElement).style.transform).toBe('scaleX(-1)');
        expect((all[0].row.querySelector('[aria-label="Previous take"]') as HTMLButtonElement).disabled).toBe(true);
        expect((all[3].row.querySelector('[aria-label="Next take"]') as HTMLButtonElement).disabled).toBe(true);
    });
});
