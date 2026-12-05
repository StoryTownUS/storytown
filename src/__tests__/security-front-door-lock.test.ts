// @vitest-environment node
/* LOCK (owner 2026-11-26, security-front-door): the public copy has a real security front door —
   SECURITY.md (GitHub's template, a private reporting route, the honesty line), an SBOM + THIRD-PARTY-NOTICES made at
   every release (a failure STOPS the release), the private-only workflows left out, and a README section whose badges
   are only live GitHub workflow statuses (never Scorecard / Best Practices).
   scripts/release/ is not exported, so those checks run only where it exists (the private repo). */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');
const HONESTY = /"Installed locally" does NOT mean "AI runs locally"/;
const lines = (p: string) => read(p).split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

describe('SECURITY.md', () => {
    const s = read('SECURITY.md');
    it('carries the honesty line and the BYOK truth', () => {
        expect(s).toMatch(HONESTY);
        expect(s).toMatch(/Only your own GPU \/ ComfyUI keeps everything on\s+your machine/);
    });
    it('names a private reporting route and never the public issues', () => {
        expect(s).toMatch(/private vulnerability reporting/i);
        expect(s).toMatch(/Report a vulnerability/);
        expect(s).toMatch(/do not report security vulnerabilities through public GitHub issues/);
    });
    it('says supported versions, no bug bounty, and credits GitHub\'s template', () => {
        expect(s).toMatch(/## Supported Versions/);
        expect(s).toMatch(/no bug bounty/i);
        expect(s).toContain('https://github.com/github/.github/blob/main/SECURITY.md');
        expect(s).not.toMatch(/\bopen source\b(?! repositor)/i);   // "source available", never "open source" alone
    });
});

describe.skipIf(!existsSync(path.join(ROOT, 'scripts/release')))('release step (private repo only)', () => {
    it('exports SECURITY.md through the allow-list', () => {
        expect(lines('scripts/release/public-docs.txt')).toContain('SECURITY.md');
    });
    it('keeps the private-only workflows out, and the useful ones in', () => {
        const priv = lines('scripts/release/stays-private.txt');
        for (const w of ['owasp-zap.yml', 'sync-xray.yml', 'lab-lock.yml']) expect(priv).toContain(`.github/workflows/${w}`);
        for (const w of ['codeql.yml', 'typecheck.yml', 'tests.yml']) expect(priv.some((p) => `.github/workflows/${w}`.startsWith(p))).toBe(false);
        expect(priv.some((p) => '.github/dependabot.yml'.startsWith(p))).toBe(false);
    });
    it('the public copy gets the security-only Dependabot file (no routine bump PRs; the next release would overwrite them)', () => {
        const sh = read('scripts/release/make-public-copy.sh');
        expect(sh).toContain('cp "$HERE/dependabot-public.yml" "$OUT.new/.github/dependabot.yml"');
        const pub = read('scripts/release/dependabot-public.yml');
        const limits = pub.match(/^\s+open-pull-requests-limit:\s*(\d+)/gm) ?? [];
        expect(limits.length).toBe((pub.match(/^\s+- package-ecosystem:/gm) ?? []).length);
        for (const l of limits) expect(l).toMatch(/:\s*0$/);
    });
    it('makes the SBOM + THIRD-PARTY-NOTICES before the safety scan, and stops loudly if either fails', () => {
        const sh = read('scripts/release/make-public-copy.sh');
        expect(sh).toMatch(/npx --yes @cyclonedx\/cyclonedx-npm --omit dev --output-file "\$OUT\.new\/sbom\.cdx\.json"/);
        expect(sh).toMatch(/\|\| \{ rm -f "\$OUT\.new\/node_modules"; fail "the SBOM \(cyclonedx-npm\) could not be made/);
        expect(sh).toMatch(/\[ -s "\$OUT\.new\/sbom\.cdx\.json" \] \|\| fail /);
        expect(sh).toMatch(/third-party-notices\.mjs"[^\n]*THIRD-PARTY-NOTICES\.md"\s*\\\n\s*\|\| fail /);
        expect(sh.indexOf('cyclonedx-npm')).toBeLessThan(sh.indexOf('echo "4/6 safety scan'));
        expect(existsSync(path.join(ROOT, 'scripts/release/third-party-notices.mjs'))).toBe(true);
    });
    it('README-public has the Security section, the honesty line, and only real badges', () => {
        const r = read('scripts/release/README-public.md');
        expect(r).toMatch(/^## Security & transparency$/m);
        expect(r).toMatch(HONESTY);
        expect(r).toContain('SECURITY.md');
        expect(r).toContain('sbom.cdx.json');
        expect(r).toContain('THIRD-PARTY-NOTICES.md');
        const badges = [...r.matchAll(/\[!\[[^\]]*\]\(([^)]+)\)\]/g)].map((m) => m[1]);
        expect(badges.length).toBeGreaterThan(0);
        for (const b of badges) expect(b).toMatch(/^https:\/\/github\.com\/StoryTownUS\/storytown\/actions\/workflows\/(codeql|typecheck)\.yml\/badge\.svg/);
        expect(r.replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/scorecard|best practices|bestpractices/i);
    });
});
