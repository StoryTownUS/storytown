/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's Storyboard page (owner GO 2026-11-25, storyboard-page)
   Source: ~/StoryTown/internal/ad-skills/storyboard/SKILL.md, copied VERBATIM into ad-skills.ts.
   It rides on every Storyboard message and names every Storyboard tool by its real key.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { getADSkill, openSkillText } from '@/lib/assistant-director/ad-skills';
import { SECTION_SKILLS, skillsToAttach, attachSkills, ATTACH_CAP, SKILL_PAGE_LIMIT } from '@/lib/assistant-director/ad-skill-attach';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';

const page = getADSkill('storyboard')!;
const named = new Set([...page.body.matchAll(/`([^`]+)`/g)].map((m) => m[1]));

describe('the Storyboard page', () => {
    it('exists, rides first on the Storyboard', () => {
        expect(page).toBeTruthy();
        expect(SECTION_SKILLS.storyboard[0]).toBe('storyboard');
    });

    it('every backticked word is a real AD tool', () => {
        expect([...named].filter((k) => !getADTool(k))).toEqual([]);
    });

    it('names every Storyboard-area tool', () => {
        expect(AD_TOOLS.filter((t) => t.area === 'storyboard' && !named.has(t.key)).map((t) => t.key)).toEqual([]);
    });

    it('"which shots need a picture?" on the Storyboard attaches it, and everything attached fits the cap', () => {
        const n = skillsToAttach('storyboard', 'which shots need a picture?');
        expect(n).toContain('storyboard');
        expect(n).toContain('pictures'); // "picture" stays the pictures page's word
        const a = attachSkills(n);
        expect(a.left).toEqual([]);
        expect(a.text.length).toBeLessThanOrEqual(ATTACH_CAP);
        const r = openSkillText('storyboard');
        expect(r.ok && r.text.length).toBeLessThanOrEqual(SKILL_PAGE_LIMIT);
    });

    const src = join(homedir(), 'StoryTown/internal/ad-skills/storyboard/SKILL.md');
    // Env-free: the owner's page lives outside the repo; on CI it is absent → this one check is skipped.
    it.skipIf(!existsSync(src))('the TS body === the SKILL.md body (verbatim), description === frontmatter', () => {
        const [, fm, ...rest] = readFileSync(src, 'utf8').split('---\n');
        expect(page.body).toBe(rest.join('---\n').replace(/^\n+|\n+$/g, ''));
        expect(fm).toContain(`description: ${page.description}\n`);
    });
});
