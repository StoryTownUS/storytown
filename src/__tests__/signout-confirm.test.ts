// Owner 2026-11-03: the yes/no box (Sign out, Clear chat, Delete…) was see-through — `bg-background`
// compiles to nothing. And Sign out shows a random film-set joke.
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { pickSignOffJoke } from '../lib/loading-jokes';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('confirm box is a solid window', () => {
    it('never uses the empty bg-background class; has its own solid themed style', () => {
        const tsx = read('components/ui/alert-dialog.tsx');
        expect(tsx).not.toMatch(/"bg-background /);
        expect(tsx).toContain('st-alert');
        const css = read('components/ui/alert-dialog.css');
        expect(css).toMatch(/\.st-alert \{[^}]*background: #12161f/);
        expect(css).toMatch(/data-theme="light"\] \.st-alert \{[^}]*background: #e2e4e7/);
    });
});

describe('sign-off joke', () => {
    it('plain Sign out shows only the joke; full sign-out still warns the keys go', () => {
        const s = read('components/SettingsPanel.tsx');
        expect(s).toContain('const joke = pickSignOffJoke(locale)');
        expect(s).toContain(': { message: joke }');
        expect(s).not.toContain('Your API keys stay saved');
    });
    it('picks a one-line joke per locale, English fallback', () => {
        expect(pickSignOffJoke('en', () => 0)).toBe("That's a wrap. Craft services is closing too.");
        expect(pickSignOffJoke('es', () => 0)).toMatch(/rodaje/);
        expect(pickSignOffJoke('xx', () => 0.999)).toBeTruthy();
        for (let i = 0; i < 50; i++) expect(pickSignOffJoke('en').includes('\n')).toBe(false);
    });
});
