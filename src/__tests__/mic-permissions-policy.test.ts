/* The AD's mic needs the site to allow the microphone. `microphone=()` made the browser
   refuse silently (no Allow prompt) — this pins it to our own pages. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
describe('Permissions-Policy lets our own pages use the microphone', () => {
    it('microphone=(self), never microphone=()', () => {
        const src = readFileSync('src/middleware.ts', 'utf8');
        expect(src).toMatch(/microphone=\(self\)/);
        expect(src).not.toMatch(/microphone=\(\)/);
    });
});
