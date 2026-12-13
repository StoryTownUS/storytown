/* maker-guides lock (owner GO 2026-12-10): the AD reads each MAKER'S OWN prompt guide, word for word.
   - every GRID engine whose maker has a guide page resolves to that maker's page(s) — never another maker's;
   - every page names its maker, its source URL(s) and its licence (open | maker-reserved) in its header;
   - maker-reserved pages sit in reserved/ (left out of the public copy: stays-private.txt) and open ones in open/;
   - the MiniMax H3 prompt guides (licence excludes US/EU/UK/Korea) and the Qwen-Image-2.1 rewriter (non-commercial)
     are absent from every page;
   - openSkill opens a page by its name or by a model's name; skill pages still win their own names. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { GRID } from '@/lib/studio-bridge/grid';
import { makerOf } from '@/lib/studio-bridge/model-maker';
import { MAKER_GUIDE_PAGES, guidesFor, loadMakerGuide, makerGuideHint } from '@/lib/assistant-director/ad-maker-guides';
import { OPEN_GUIDES } from '@/lib/maker-guides/open';
import { RESERVED_GUIDES } from '@/lib/maker-guides/reserved';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { MAKER_GUIDES } from '@/lib/credits';

const PUBLIC_COPY = Object.keys(RESERVED_GUIDES).length === 0; // make-public-copy.sh writes an empty reserved index
const makersWithPages = new Set(MAKER_GUIDE_PAGES.map((p) => p.maker));

/** Lines lifted from the excluded texts (MiniMax H3 base/ref video guides + H3 image skill; Qwen-Image-2.1 rewriter). */
const EXCLUDED_FINGERPRINTS = [
    'Builds a complete audiovisual timeline from text',
    'format differences specific to full-reference mode',
    'Choose a clear visual focus and build a finished scene or designed artifact around it',
    'Narrate the final state, such as',
    'an observer reporting what is in the frame',
    'there are TWO separate language decisions',
    'Two prompt-enhancer models that share one codebase',
];

describe('maker guides: engine → page', () => {
    it('has pages', () => expect(MAKER_GUIDE_PAGES.length).toBeGreaterThan(20));

    it("every GRID engine whose maker has a page resolves to that maker's page(s), and only theirs", () => {
        const bad: string[] = [];
        for (const row of GRID) {
            const maker = makerOf(row.name, row.maker);
            if (!makersWithPages.has(maker)) continue;
            const pages = guidesFor(row.name);
            if (!pages.length || pages.some((p) => p.maker !== maker)) bad.push(`${row.name} (${maker}) → ${pages.map((p) => p.name).join(', ') || 'nothing'}`);
        }
        expect(bad).toEqual([]);
    });

    it("every engine a page was written for is a model the app carries (GRID row) — never a model the page can't run", () => {
        const names = new Set(GRID.map((r) => r.name));
        const NOT_IN_GRID = new Set(['World Labs · Marble']); // the 3D-world door (worldlabsKey) is not a GRID picture/video row
        const unknown = MAKER_GUIDE_PAGES.flatMap((p) => p.engines.filter((e) => !names.has(e) && !NOT_IN_GRID.has(e)).map((e) => `${p.name}: ${e}`));
        expect(unknown).toEqual([]);
    });

    it('an engine with no page gets nothing (no guessing)', () => {
        expect(guidesFor('Topaz Precision')).toEqual([]);
        expect(guidesFor('Sync Lipsync 2.0')).toEqual([]);
        expect(guidesFor('')).toEqual([]);
    });

    it('the hint names the pages of the makers the director names, nothing else', () => {
        expect(makerGuideHint('make the next shot with kling')).toContain('maker-kling');
        expect(makerGuideHint('make the next shot with kling')).not.toContain('maker-google');
        expect(makerGuideHint('cut the timeline at 3 seconds')).toBe('');
    });
});

describe('maker guides: the pages', () => {
    it('each page: maker, source URL(s), fetched date and licence in its header; licence class matches its folder', async () => {
        for (const p of MAKER_GUIDE_PAGES) {
            expect(p.sources.length, p.name).toBeGreaterThan(0);
            for (const s of p.sources) expect(s, p.name).toMatch(/^https?:\/\//);
            expect(p.licenceLine, p.name).toMatch(new RegExp(`licence: ${p.licence}\\s*$`));
            expect(p.name in (p.licence === 'open' ? OPEN_GUIDES : RESERVED_GUIDES) || (PUBLIC_COPY && p.licence === 'maker-reserved'), p.name).toBe(true);
            expect(p.name in (p.licence === 'open' ? RESERVED_GUIDES : OPEN_GUIDES), p.name).toBe(false);
            const text = await loadMakerGuide(p.name);
            if (text === undefined) continue; // public copy: maker-reserved text left out
            const head = text.slice(0, text.indexOf('\n## ') > 0 ? text.indexOf('\n## ') : 3000);
            expect(head, p.name).toMatch(/^# /);
            expect(head, p.name).toMatch(/^Maker: .+/m);
            expect(head, p.name).toMatch(/^Source: https?:\/\/\S+ \(fetched \d{4}-\d{2}-\d{2}\)/m);
            expect(head, p.name).toMatch(/^Licence: .+ — licence: (open|maker-reserved)$/m);
            expect(head, p.name).toContain('For the AD only');
            expect(text.length, `${p.name}: split it (≤ 60,000)`).toBeLessThanOrEqual(60_000);
        }
    });

    it('the MiniMax H3 prompt guides and the Qwen-Image-2.1 rewriter are in no page', async () => {
        for (const p of MAKER_GUIDE_PAGES) {
            for (const s of p.sources) expect(s, p.name).not.toMatch(/h3-prompt|h3-image|VIDEO_PROMPT_WRITING_GUIDE|MiniMax-H3|qwen-image-2\.1|Qwen-Image-2\.1|system_prompt_(t2i|edit)/i);
            const text = await loadMakerGuide(p.name);
            for (const f of EXCLUDED_FINGERPRINTS) expect(text ?? '', `${p.name}: "${f}"`).not.toContain(f);
        }
    });

    it('maker-reserved pages stay out of the public copy (stays-private.txt) and the copy gets an empty index', () => {
        const root = path.resolve(__dirname, '../..');
        if (PUBLIC_COPY) return;
        const priv = readFileSync(path.join(root, 'scripts/release/stays-private.txt'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
        expect(priv).toContain('src/lib/maker-guides/reserved/');
        expect(priv.some((l) => 'src/lib/maker-guides/open/x.ts'.startsWith(l.trim()))).toBe(false);
        expect(readFileSync(path.join(root, 'scripts/release/make-public-copy.sh'), 'utf8')).toContain('maker-guides/reserved/index.ts');
    });

    it('/credits has one row per guide page, with its link and licence', () => {
        expect(MAKER_GUIDES).toHaveLength(MAKER_GUIDE_PAGES.length);
        for (const c of MAKER_GUIDES) {
            expect(c.link).toMatch(/^https?:\/\//);
            expect(c.licence).toBeTruthy();
        }
    });
});

describe('maker guides: openSkill', () => {
    const tool = getADTool('openSkill')!;
    // Public copy: Kling 4.0's first page is maker-reserved and left out, so openSkill must say so plainly (never a blank page).
    it.runIf(PUBLIC_COPY)("public copy: a left-out maker page says it isn't in this copy", async () => {
        const r = await tool.run({ name: 'Kling 4.0' }, {} as never) as { ok: boolean; message?: string };
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/not in this copy/);
    });
    it.skipIf(PUBLIC_COPY)("opens a page by a model's name, lazily, whole", async () => {
        const page = guidesFor('Kling 4.0')[0];
        const r = await tool.run({ name: 'Kling 4.0' }, {} as never) as { ok: boolean; data: { skill: string; text: string } };
        expect(r.ok).toBe(true);
        expect(r.data.skill).toBe(page.name);
        expect(r.data.text.startsWith((await loadMakerGuide(page.name)) ?? '∅')).toBe(true);
    });
    it('opens a page by its own name', async () => {
        const name = MAKER_GUIDE_PAGES.find((p) => p.licence === 'open')!.name;
        const r = await tool.run({ name }, {} as never) as { ok: boolean; data: { skill: string } };
        expect(r.data.skill).toBe(name);
    });
    it('a skill page keeps its own name ("video" is the video page, not a video model)', async () => {
        const r = await tool.run({ name: 'video' }, {} as never) as { data: { skill: string } };
        expect(r.data.skill).toBe('video');
    });
});
