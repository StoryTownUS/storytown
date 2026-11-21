// Job 29: the docked AD margin and the Bible flip card live inside the app zoom (CSS `zoom: --app-zoom`), which
// scales their px lengths too — every screen-px dock width must be divided by --app-zoom.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { parseZoom, toZoomedPx, freeRoomPx } from '@/components/bible/flipCardRoom';

const css = (f: string) => readFileSync(path.resolve(__dirname, '../styles', f), 'utf8');

describe('zoom + docked AD CSS', () => {
    it('the zoom wrapper margin divides the dock width by --app-zoom', () => {
        const s = css('ad-window.css');
        const m = s.match(/\.pipeline-page-container\s*>\s*\.pipeline-zoom-wrapper\s*\{([^}]*)\}/);
        expect(m).not.toBeNull();
        expect(m![1].replace(/\s+/g, ' ')).toContain('margin-right: calc(var(--ad-dock-w, 0px) / var(--app-zoom, 1))');
    });

    it('the Bible flip card divides its screen-px room by --app-zoom', () => {
        const s = css('bible-studio.css');
        const lines = s.split('\n').filter(l => l.includes('--ad-dock-w') && !l.trim().startsWith('/*') && !l.includes('set by the AD window'));
        expect(lines.length).toBeGreaterThanOrEqual(3);
        for (const l of lines) expect(l).toContain('/ var(--app-zoom, 1)');
    });
});

describe('flip card zoom helpers', () => {
    it('reproduces Axon\'s numbers: 1900 window, 600 dock', () => {
        // 115%: the free room in the card's CSS px, times the zoom, is exactly the 1300 screen px left of the AD.
        expect(freeRoomPx(1900, 600, 1.15) * 1.15).toBeCloseTo(1300);
        expect(freeRoomPx(1900, 600, 0.8) * 0.8).toBeCloseTo(1300);
        expect(freeRoomPx(1900, 600, 1)).toBe(1300);
    });
    it('converts screen px to zoomed px and survives bad zoom values', () => {
        expect(toZoomedPx(230, 1.15)).toBeCloseTo(200);
        expect(toZoomedPx(100, 0)).toBe(100);
        expect(parseZoom('0.8')).toBe(0.8);
        expect(parseZoom('')).toBe(1);
        expect(parseZoom('nope')).toBe(1);
        expect(parseZoom('-2')).toBe(1);
    });
});
