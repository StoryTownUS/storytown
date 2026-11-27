/**
 * Story tab: the beat / treatment drag handle sits top-center of the card,
 * away from the ⋯ options button at the right (owner: "they look merged").
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const css = readFileSync(join(__dirname, '../styles/writing-modes.css'), 'utf8');

function rule(selector: string): string {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = css.match(new RegExp(`(^|\\n)${esc}\\s*\\{([^}]*)\\}`));
    if (!m) throw new Error(`no rule for ${selector}`);
    return m[2];
}

describe.each(['.ws-beat-grip', '.ws-treatment-grip'])('%s', (sel) => {
    const body = rule(sel);
    it('is centered at the top, not on the right', () => {
        expect(body).not.toMatch(/right:\s*8px/);
        expect(body).toMatch(/left:\s*50%/);
        expect(body).toMatch(/transform:\s*translateX\(-50%\)/);
        expect(body).toMatch(/top:\s*2px/);
    });
    it('keeps grab cursor and hover reveal', () => {
        expect(body).toMatch(/cursor:\s*grab/);
        expect(body).toMatch(/opacity:\s*0/);
    });
    it('is visible in the light theme', () => {
        expect(css).toContain(`[data-theme='light'] ${sel}`);
    });
});
