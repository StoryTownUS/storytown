/**
 * LOCK (owner 2026-11-29: "anything that the user clicks, any new window, any new section, and it has a delay, we need
 * the orange horse running"): every door to an app page goes through the ONE page-go door — `goToPage(router, href)`
 * (page-loader-store.ts, re-exported by page-loader.tsx: beginPageSwitch + router.push) — or, for a <Link> that must stay a link (middle-click), calls
 * `beginPageSwitch` in its onClick. A bare router.push / <Link href> skips the horse (slow internet = "frozen app").
 * router.replace = redirects only, each allow-listed with its reason.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '..');
const SKIP = [/\/vendor\//, /\/_legacy\//, /\/app\/landing\//, /\/app\/dev\//, /\/academy\//, /\/__tests__\//, /\.test\.tsx?$/,
    /\/components\/ui\/page-loader-store\.ts$/]; // the helper itself

/** Deliberate router.replace calls: redirects, not clicks. file (from src/) → reason. */
const REPLACE_OK: Record<string, string> = {
    'app/page.tsx': 'the start page redirects into the app (return mode / deep-link ?mode=) — no click, nothing on screen to keep',
    'app/(pipeline)/layout.tsx': "the sign-in bounce, and cleaning OpenRouter's ?or_connect= off the address bar (same page)",
    'app/connect/openrouter/page.tsx': "OpenRouter's connect callback sends you back where you were",
    'components/providers/editor-provider.tsx': 'the editor swaps a missing project id for a new one (same page)',
};

function files(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) files(p, out);
        else if (/\.tsx?$/.test(e.name) && !SKIP.some((r) => r.test(p))) out.push(p);
    }
    return out;
}

describe('page-door lock: every app-page door shows the horse', () => {
    const all = files(SRC).map((f) => ({ rel: path.relative(SRC, f).split(path.sep).join('/'), text: fs.readFileSync(f, 'utf8') }));

    it('no bare router.push — use goToPage(router, href)', () => {
        const bad = all.flatMap(({ rel, text }) => text.split('\n').map((l, i) => ({ rel, n: i + 1, l }))
            .filter(({ l }) => /\brouter\.push\(/.test(l) && !/^\s*(\/\/|\*)/.test(l)).map(({ rel, n, l }) => `${rel}:${n}  ${l.trim()}`));
        expect(bad, 'bare router.push skips the page loader — call goToPage(router, href)').toEqual([]);
    });

    it('router.replace only in the allow-listed redirect files', () => {
        const bad = all.filter(({ rel, text }) => /\brouter\.replace\(/.test(text) && !(rel in REPLACE_OK)).map(({ rel }) => rel);
        expect(bad, 'a new router.replace: use goToPage for a click, or allow-list a redirect here with its reason').toEqual([]);
    });

    it('every <Link> calls beginPageSwitch in its onClick', () => {
        const bad: string[] = [];
        for (const { rel, text } of all) {
            for (const m of text.matchAll(/<Link\b(?:=>|[^>])*>/g)) {
                if (!/onClick=\{[^}]*beginPageSwitch\(/.test(m[0])) bad.push(`${rel}: ${m[0].slice(0, 90)}`);
            }
        }
        expect(bad, '<Link href> skips the page loader — add onClick={() => beginPageSwitch(href)}').toEqual([]);
    });

    // muybridge-menus-one-action (2026-11-29): a plain <a href="/bible"> RELOADS the whole app (no horse, the store's
    // "open this card" lost). App pages go through <Link> + beginPageSwitch (or goToPage). A new tab (target=_blank) is fine.
    /** Plain <a href> kept on purpose: file → reason. */
    const PLAIN_A_OK: Record<string, string> = {
        'app/lab/page.tsx': 'the Model Lab\'s "back to the start page" (href="/") — leaving the Lab is a fresh start',
        'components/AppHeader.tsx': 'the Lab-only "Back" (href="/") — the same fresh start out of the Lab',
    };
    it('no plain <a href> to an app page', () => {
        const bad: string[] = [];
        for (const { rel, text } of all) {
            for (const m of text.matchAll(/<a\b(?:=>|[^>])*>/g)) {
                if (rel in PLAIN_A_OK && /href="\/"/.test(m[0])) continue; // only the start-page link, nothing else there
                if (/href=\{?["'`]\/(?!api\/)/.test(m[0]) && !/target=["']_blank["']/.test(m[0])) bad.push(`${rel}: ${m[0].slice(0, 90)}`);
            }
        }
        expect(bad, 'a plain <a href="/page"> reloads the whole app — use <Link href onClick={() => beginPageSwitch(href)}>').toEqual([]);
    });

    it('the helper is the one door: beginPageSwitch + router.push', () => {
        const src = fs.readFileSync(path.join(SRC, 'components/ui/page-loader-store.ts'), 'utf8');
        expect(src).toMatch(/export function goToPage\([\s\S]*?\): void \{\s*beginPageSwitch\(href\);\s*router\.push\(href\);/);
    });
});
