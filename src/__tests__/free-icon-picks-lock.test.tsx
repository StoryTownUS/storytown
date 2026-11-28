// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';

/* LOCK (owner job public-icons, 2026-11-27): the public copy ships no Iconly files (paid, may not be
   redistributed), so NEXT_PUBLIC_STORYTOWN_ICONS=free draws the Lucide twin (free-icon-picks.ts).
   The live site (flag unset) stays EXACTLY Iconly. */

const ROOT = path.resolve(__dirname, '../..');

async function load() {
    vi.resetModules();
    const picks = await import('../components/icons/iconly-picks-data');
    const free = await import('../components/icons/free-icon-picks');
    const { IconlyHoverIcon } = await import('../components/icons/IconlyHoverIcon');
    const { iconly } = await import('../components/icons/iconly-component');
    return { ...picks, ...free, IconlyHoverIcon, iconly };
}

afterEach(() => { vi.unstubAllEnvs(); });

describe('free icon twin', () => {
    it('every ICONLY_PICKS key has a Lucide twin', async () => {
        const { ICONLY_PICKS, FREE_ICON_PICKS } = await load();
        const missing = Object.keys(ICONLY_PICKS).filter((k) => !(FREE_ICON_PICKS as Record<string, unknown>)[k]);
        expect(missing).toEqual([]);
    });

    it('live default (flag unset) still uses /icons/iconly/', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_ICONS', '');
        const { ICONLY_PICKS, IconlyHoverIcon, iconly, FREE_ICONS } = await load();
        expect(FREE_ICONS).toBe(false);
        const Menu = iconly('copy');
        const html = renderToStaticMarkup(<>
            <IconlyHoverIcon gif={ICONLY_PICKS.bin.gif} png={ICONLY_PICKS.bin.png} />
            <Menu className="h-4" />
        </>);
        expect(html).toContain('src="/icons/iconly/bin.png"');
        expect(html).toContain('src="/icons/iconly/copy.png"');
        expect(html).not.toContain('<svg');
    });

    it('free mode draws every pick as Lucide, never an /icons/iconly/ path', async () => {
        vi.stubEnv('NEXT_PUBLIC_STORYTOWN_ICONS', 'free');
        const { ICONLY_PICKS, IconlyHoverIcon, iconly, FREE_ICONS } = await load();
        expect(FREE_ICONS).toBe(true);
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const keys = Object.keys(ICONLY_PICKS) as (keyof typeof ICONLY_PICKS)[];
        const html = renderToStaticMarkup(<>{keys.map((k) => {
            const Menu = iconly(k);
            return <span key={k}><IconlyHoverIcon gif={ICONLY_PICKS[k].gif} png={ICONLY_PICKS[k].png} /><Menu /></span>;
        })}</>);
        expect(html).not.toContain('/icons/iconly/');
        expect(html).not.toContain('<img');
        expect(html.match(/<svg/g)?.length).toBe(keys.length * 2);
        expect(err).not.toHaveBeenCalled();
        err.mockRestore();
    });

    // scripts/release/ stays private (left out of the public copy): checked wherever it exists.
    const releaseSh = path.join(ROOT, 'scripts/release/make-public-copy.sh');
    it.skipIf(!existsSync(releaseSh))('the release step sets the flag in the public copy and fails on any /icons/iconly/ left', () => {
        const sh = readFileSync(releaseSh, 'utf8');
        expect(sh).toContain("NEXT_PUBLIC_STORYTOWN_ICONS: 'free'");
        expect(sh).toMatch(/icons\/iconly\/.*fail|fail.*icons\/iconly\//);
    });
});
