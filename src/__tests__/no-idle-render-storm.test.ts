/* Speed card (t_9e393d67): while idle, the hidden Shot List and Bible re-rendered ~9×/s, each time printing a
   per-render console line. Root causes fixed: the Shot List read the WHOLE project (any write, e.g. a Bible picture
   or autosave stamp, redrew it) and the Bible's picture refresh wrote the store once per card, one IDB read at a
   time, with a fresh blob: URL every visit. These checks keep the noisy logs and the wide subscription out. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const shotList = src('src/components/ShotListPanel.tsx');
const bible = src('src/components/bible/BibleStudio.tsx');

describe('no per-render logs, no whole-project subscription', () => {
    it('the per-render log lines are gone', () => {
        for (const s of [shotList, bible]) {
            expect(s).not.toContain('[ShotPipeline:RENDER]');
            expect(s).not.toContain('FIX LOADED');
            expect(s).not.toContain('projectBibleEntities raw state');
            expect(s).not.toContain('derivedBibles mapped state');
        }
    });
    it('the Shot List reads scenes + shots, not the whole project', () => {
        expect(shotList).not.toMatch(/useProjectStore\(\(s\) => s\.project\)/);
        expect(shotList).toContain('useProjectStore((s) => s.project?.scenes)');
        expect(shotList).toContain('useProjectStore((s) => s.project?.shotRows)');
    });
    it('the Bible picture refresh uses the shared URL cache and writes only changed cards', () => {
        expect(bible).toContain("await import('@/lib/media-url-cache')");
        expect(bible).not.toMatch(/const \{ getMediaUrl \} = await import\('@\/lib\/media-store'\)/);
        expect(bible).toMatch(/\.imageUrl !== r\.url/);
    });
});
