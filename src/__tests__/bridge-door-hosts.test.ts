/**
 * BRIDGE-L1 — every maker host the Studio Bridge's manifests call must be in the lock.
 *
 * scripts/bridge-door-hosts.json is the one list of AI-maker hosts the Bridge is allowed to know
 * about; scripts/check-bridge-door.mjs uses it to fail any file OUTSIDE manifests/ that calls a maker
 * directly. This test closes the other half: it reads every manifest source file, pulls out the real
 * request URL(s) (the literal / template-literal value of a `url:` field or a `fetch(...)` call target,
 * resolving local `const NAME = '...'` endpoint constants), and asserts each one matches a HOSTS pattern.
 * A new manifest wired to an unlisted host fails this test loudly, naming the file and the URL — the
 * host has to be added to scripts/bridge-door-hosts.json (and reviewed) before the provider ships.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const MANIFESTS_DIR = path.join(ROOT, 'src/lib/studio-bridge/manifests');
const HOSTS: string[] = JSON.parse(readFileSync(path.join(ROOT, 'scripts/bridge-door-hosts.json'), 'utf8'));
const HOSTS_REGEX = new RegExp(HOSTS.map(h => h.replace(/\./g, '\\.')).join('|'));

function stripComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** Resolve `${NAME}` refs against a same-file const map, up to a few levels of chaining. */
function resolveTemplate(value: string, consts: Record<string, string>): string {
    let out = value;
    for (let i = 0; i < 4; i++) {
        const next = out.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (m, name) => consts[name] ?? m);
        if (next === out) break;
        out = next;
    }
    return out;
}

/** Every real request URL a manifest file makes — from `url:` fields and `fetch(...)` call targets. */
function extractCallUrls(text: string): string[] {
    const stripped = stripComments(text);

    const consts: Record<string, string> = {};
    const constRe = /(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*(`[^`]*`|'[^']*'|"[^"]*")/g;
    let m: RegExpExecArray | null;
    while ((m = constRe.exec(stripped))) consts[m[1]] = m[2].slice(1, -1);
    for (const name of Object.keys(consts)) consts[name] = resolveTemplate(consts[name], consts);

    const urls: string[] = [];
    const addFromLiteral = (raw: string) => urls.push(resolveTemplate(raw, consts));
    const addFromIdent = (name: string) => { if (consts[name]) urls.push(consts[name]); };

    // url: '...' / url: `...` / url: '' (built dynamically elsewhere — skip empties)
    for (const mm of stripped.matchAll(/\burl:\s*(`[^`]*`|'[^']*'|"[^"]*")/g)) {
        const v = mm[1].slice(1, -1);
        if (v) addFromLiteral(v);
    }
    // url: SOME_CONST  (bare identifier)
    for (const mm of stripped.matchAll(/\burl:\s*([A-Z][A-Z0-9_]*)\s*[,}]/g)) addFromIdent(mm[1]);
    // fetch('...') / fetch(`...`)
    for (const mm of stripped.matchAll(/\bfetch\(\s*(`[^`]*`|'[^']*'|"[^"]*")/g)) addFromLiteral(mm[1].slice(1, -1));
    // fetch(SOME_CONST, ...)
    for (const mm of stripped.matchAll(/\bfetch\(\s*([A-Z][A-Z0-9_]*)\s*[,)]/g)) addFromIdent(mm[1]);

    // Only URLs that actually resolved to something starting with http(s) are real outbound calls —
    // a leftover unresolved `${...}` or an empty string isn't a maker host.
    return urls.filter(u => /^https?:\/\//.test(u));
}

function manifestFiles(): string[] {
    return readdirSync(MANIFESTS_DIR).filter(f => f.endsWith('.ts'));
}

describe('BRIDGE-L1: every manifest maker host is in the lock', () => {
    it('scripts/bridge-door-hosts.json is non-empty', () => {
        expect(HOSTS.length).toBeGreaterThan(0);
    });

    it('every real request URL in manifests/** matches a HOSTS pattern', () => {
        const misses: string[] = [];
        for (const file of manifestFiles()) {
            const text = readFileSync(path.join(MANIFESTS_DIR, file), 'utf8');
            for (const url of extractCallUrls(text)) {
                if (!HOSTS_REGEX.test(url)) misses.push(`${file}  ${url}`);
            }
        }
        expect(misses, 'add these hosts to scripts/bridge-door-hosts.json').toEqual([]);
    });

    it('a fake manifest calling an unlisted host would be caught (sanity check on the extractor)', () => {
        const fake = `
            const FAKE = 'https://totally-not-a-real-maker.example.com/v1';
            export const manifest = {
                requestTransformer: () => ({ url: \`\${FAKE}/generate\`, method: 'POST' as const, headers: {}, body: {} }),
            };
        `;
        const urls = extractCallUrls(fake);
        expect(urls).toEqual(['https://totally-not-a-real-maker.example.com/v1/generate']);
        expect(urls.some(u => HOSTS_REGEX.test(u))).toBe(false);
    });
});
