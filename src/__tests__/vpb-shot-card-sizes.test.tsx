/* Coverage C15b: VpbShotCard size picker reads the ONE size table (12 sizes).
   - The picker option list equals sizeMenu('advanced') (12 entries, same order)
   - A shot with any of the 12 framing codes finds its matching option */

import { describe, it, expect } from 'vitest';

import { sizeMenu, LINE_SIZES } from '@/lib/coverage/lining';
import type { Framing } from '@/lib/schema';

describe('VpbShotCard size picker reads the ONE size table', () => {
    it('sizeMenu("advanced") returns 12 entries in the correct order', () => {
        const options = sizeMenu('advanced');
        expect(options).toHaveLength(12);
        expect(options.map(o => o.label)).toEqual([
            'Extreme Wide', 'Master', 'Wide', 'Full', 'Medium Wide', 'Medium',
            'Medium Close-Up', 'Close-Up', 'Big Close-Up', 'Extreme Close-Up', 'Insert', 'Macro',
        ]);
        expect(options.map(o => o.framing)).toEqual([
            'EWS', 'MST', 'WS', 'FS', 'MWS', 'MS', 'MCU', 'CU', 'BCU', 'ECU', 'INS', 'MAC',
        ]);
    });

    it('every one of the 12 framing codes has a matching option in the menu', () => {
        const options = sizeMenu('advanced');
        const framings: Framing[] = ['EWS', 'MST', 'WS', 'FS', 'MWS', 'MS', 'MCU', 'CU', 'BCU', 'ECU', 'INS', 'MAC'];
        
        for (const framing of framings) {
            const match = options.find(o => o.framing === framing);
            expect(match).toBeDefined();
            expect(match!.label).toBe(LINE_SIZES.find(s => s.framing === framing)!.label);
        }
    });

    it('the option list matches LINE_SIZES exactly (same objects, same order)', () => {
        const options = sizeMenu('advanced');
        expect(options).toBe(LINE_SIZES);
        // Verify identity, not just equality
        for (let i = 0; i < LINE_SIZES.length; i++) {
            expect(options[i]).toBe(LINE_SIZES[i]);
        }
    });

    it('a shot with shotFraming="FS" (Full) finds its option as selected', () => {
        const options = sizeMenu('advanced');
        const framing: Framing = 'FS';
        const match = options.find(o => o.framing === framing);
        expect(match).toBeDefined();
        expect(match!.label).toBe('Full');
        expect(match!.framing).toBe('FS');
    });

    it('all 12 framing codes can be found in the menu by their framing value', () => {
        const options = sizeMenu('advanced');
        const framings: Framing[] = ['EWS', 'MST', 'WS', 'FS', 'MWS', 'MS', 'MCU', 'CU', 'BCU', 'ECU', 'INS', 'MAC'];
        
        for (const framing of framings) {
            const match = options.find(o => o.framing === framing);
            expect(match).toBeDefined();
            expect(match!.framing).toBe(framing);
        }
    });
});
