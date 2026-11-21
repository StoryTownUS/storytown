import { describe, it, expect } from 'vitest';
import { stallLine, forDirector } from '@/lib/assistant-director/ad-loop';

describe('stallLine never shows notes meant for the AD', () => {
    it('drops "Tell the director…" / "Do not say…" from the quoted tool answer', () => {
        const msg = 'Still waiting for you to pick a place to save it. The save window is still open; nothing is saved yet. Tell the director plainly; the app will say when it is saved or cancelled. Do not say it was exported.';
        expect(forDirector(msg)).toBe('Still waiting for you to pick a place to save it. The save window is still open; nothing is saved yet.');
    });
    it('keeps a plain message as is', () => {
        expect(forDirector('The gap was not closed: clip is locked.')).toBe('The gap was not closed: clip is locked.');
    });
    it('the stall line itself is clean', () => {
        const line = stallLine('Export it. Go ahead.', [{ tool: 'exportProject', ok: false, message: 'Nothing was deleted. Tell the director plainly.' } as never], 'Exporting now.');
        if (line) expect(line).not.toMatch(/director/i);
    });
});
