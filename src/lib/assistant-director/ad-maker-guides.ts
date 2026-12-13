/* ═══════════════════════════════════════════════════════════════
   Assistant Director — each MAKER'S OWN prompt guide (owner GO 2026-12-10:
   "if they are there why not use it — we copy to use their models").
   ───────────────────────────────────────────────────────────────
   The pages are the makers' words, copied verbatim (house rule #1) from
   ~/StoryTown/internal/ad-skills/maker-<page>/SKILL.md by scripts/sync-maker-guides.mjs
   into src/lib/maker-guides/ (pages.ts = the list; open/ + reserved/ = one lazy chunk per page).
   Too big for the skill-page cap (SKILL_PAGE_LIMIT), so they are NOT AD_SKILLS:
   openSkill takes a page name OR a model's name and loads the text only then.
   Engine → page: the pages that list the engine (most specific first); else the
   pages of its maker (studio-bridge/model-maker makerOf). No page → nothing.
   reserved/ is left out of the public copy (scripts/release/stays-private.txt);
   there its index is empty and opening such a page says so, loudly.
   AD instructions only — never rendered to the director as page text.
   Lock: __tests__/maker-guides-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { makerOf, makersNamedIn } from '@/lib/studio-bridge/model-maker';
import { MAKER_GUIDE_PAGES } from '@/lib/maker-guides/pages';
import { OPEN_GUIDES } from '@/lib/maker-guides/open';
import { RESERVED_GUIDES } from '@/lib/maker-guides/reserved';

export interface MakerGuidePage {
    name: string;
    /** The maker as the Models page names it (makerOf). */
    maker: string;
    licence: 'open' | 'maker-reserved';
    description: string;
    /** GRID row names this page was written for. */
    engines: readonly string[];
    sources: readonly string[];
    licenceLine: string;
}

export { MAKER_GUIDE_PAGES };

const norm = (s: string) => s.toLowerCase().split(' · ')[0].replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]+/g, '');

export function getMakerGuide(name: string): MakerGuidePage | undefined {
    return MAKER_GUIDE_PAGES.find((p) => p.name === name);
}

/** The guide pages for a model name ("Kling 4.0", "veo", "Seedance 2.5 · fal.ai"), most specific first. [] = none. */
export function guidesFor(engine: string): MakerGuidePage[] {
    const q = norm(engine);
    if (q.length < 2) return [];
    const listed = MAKER_GUIDE_PAGES
        .filter((p) => p.engines.some((e) => norm(e) === q || (q.length >= 3 && norm(e).includes(q))))
        .sort((a, b) => a.engines.length - b.engines.length);
    if (listed.length) return listed;
    const maker = makerOf(engine, '');
    return maker ? MAKER_GUIDE_PAGES.filter((p) => p.maker === maker) : [];
}

export async function loadMakerGuide(name: string): Promise<string | undefined> {
    const load = OPEN_GUIDES[name] ?? RESERVED_GUIDES[name];
    return load ? load() : undefined;
}

export type MakerGuideResult = { ok: true; name: string; text: string } | { ok: false; message: string };

/** openSkill's maker door: a page name or a model name → that page's text. undefined = not a maker guide name. */
export async function openMakerGuide(raw: unknown): Promise<MakerGuideResult | undefined> {
    const asked = typeof raw === 'string' ? raw.trim() : '';
    if (!asked) return undefined;
    const exact = getMakerGuide(asked.toLowerCase());
    const pages = exact ? [exact] : guidesFor(asked);
    if (!pages.length) return undefined;
    const [page, ...more] = pages;
    const text = await loadMakerGuide(page.name);
    if (text === undefined) {
        return { ok: false, message: `${page.name} is ${page.maker}'s own text (licence: ${page.licence}) and is not in this copy of Storyi — write from the video / pictures / sound page instead.` };
    }
    const tail = more.length ? `\n\n---\nMore of the maker's guide for ${asked}: ${more.map((p) => `openSkill ${p.name}`).join(', ')}.` : '';
    return { ok: true, name: page.name, text: text + tail };
}

/** One line per guide page of each maker the director's words name — the AD opens the page itself (no text sent). */
export function makerGuideHint(directorText: string): string {
    const makers = makersNamedIn(directorText ?? '');
    const pages = MAKER_GUIDE_PAGES.filter((p) => makers.includes(p.maker));
    if (!pages.length) return '';
    return ['Maker prompt guides for the models named here — openSkill the page before writing or improving a prompt for one:',
        ...pages.map((p) => `- ${p.name}: ${p.description}`)].join('\n');
}
