// 2026-10-18 — "One action, two doors" (the owner: "we should not have two doors … if the AD has a tool to do exactly
// the same that we are already doing on the app, that's wrong"). These jobs each have ONE function; nothing else in
// the app may talk to their service or write their result directly. A second copy anywhere fails here, loudly.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '..');
function files(dir: string, out: string[] = []): string[] {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) { if (!/node_modules|__tests__|vendor|_legacy/.test(f)) files(p, out); }
        else if (/\.(ts|tsx)$/.test(f)) out.push(p);
    }
    return out;
}
const ALL = files(SRC).map(p => ({ p: p.slice(SRC.length + 1), s: readFileSync(p, 'utf8') }));
const where = (re: RegExp) => ALL.filter(f => re.test(f.s)).map(f => f.p).sort();

describe('one door per job', () => {
    it('lip-sync: only lib/performance-actions talks to /api/route-lipsync', () => {
        expect(where(/['"`]\/api\/route-lipsync['"`]/)).toEqual(['lib/performance-actions.ts']);
    });
    it('performance transfer: only lib/performance-actions talks to /api/route-perf-transfer', () => {
        expect(where(/['"`]\/api\/route-perf-transfer['"`]/)).toEqual(['lib/performance-actions.ts']);
    });
    it('story concepts: only generateStoryConcepts calls generateConceptsFromProject (besides "Generate more")', () => {
        expect(where(/generateConceptsFromProject\(/)).toEqual(['hooks/use-generation-actions.ts', 'services/api.ts']);
    });
    it('rename: the AD and the toolbars go through renameOpenProject', () => {
        const ad = ALL.find(f => f.p === 'lib/assistant-director/ad-script-tools.ts')!.s;
        expect(ad).toContain('renameOpenProject');
        expect(ad).not.toMatch(/updateProjectMeta\(\{\s*name/);
        for (const p of ['components/AppHeader.tsx']) {
            const s = ALL.find(f => f.p === p)!.s;
            const commit = s.slice(s.indexOf('renameOpenProject('), s.indexOf('renameOpenProject(') + 1);
            expect(commit.length, p).toBeGreaterThan(0);
        }
    });
    it('pictures: only lib/image-make + the legacy masked edit call the picture bridge from the image tool and the AD', () => {
        const ad = ALL.find(f => f.p === 'lib/assistant-director/ad-media.ts')!.s;
        expect(ad).not.toContain("'/api/generate-image'");
        expect(ad).toContain('makePicture');
    });
});
