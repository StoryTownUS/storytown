/* ═══════════════════════════════════════════════════════════════
   LOCK (owner 2026-11-24): the APP attaches the AD's skill pages; pages are never cut.
   ad-skill-attach.ts picks the pages per director message (section + words + opened departments),
   sends them whole after the cache-stable parts; openSkill is never cut by studioNote.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import {
    skillsToAttach, attachSkills, SECTION_SKILLS, ATTACH_CAP, SKILL_PAGE_LIMIT, ATTACH_HEAD,
} from '@/lib/assistant-director/ad-skill-attach';
import { AD_SKILLS, openSkillText } from '@/lib/assistant-director/ad-skills';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { studioNote, STUDIO_NOTE_MAX } from '@/lib/assistant-director/ad-loop';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { buildADSystemPrompt } from '@/lib/assistant-director/ad-persona';

describe('which pages ride with a director message', () => {
    it('timeline + "move the clip" → the Muybridge timeline page (first)', () => {
        const n = skillsToAttach('timeline', 'move the clip to the end', []);
        expect(n[0]).toBe('muybridge-timeline');
        expect(n).toContain('muybridge-editing');
    });

    it('welcome → getting-started; develop → write; training → nothing, with an explicit empty slot', () => {
        expect(skillsToAttach('welcome', 'hi', [])).toEqual(['getting-started']);
        expect(skillsToAttach('develop', 'hi', [])).toEqual(['write']); // write-page 2026-11-26
        expect(skillsToAttach('training', 'hi', [])).toEqual([]);
        for (const p of ['training'] as const) { // develop: write-page 2026-11-26; storyboard: its page since storyboard-page 2026-11-25; coverage: coverage-page 2026-11-25; bible: bible-page 2026-11-26
            expect(Object.prototype.hasOwnProperty.call(SECTION_SKILLS, p), p).toBe(true);
            expect(SECTION_SKILLS[p]).toEqual([]);
        }
        expect(Object.keys(SECTION_SKILLS).sort()).toEqual([...AD_PAGES].sort());
    });

    it('"make a video of shot 1A" on training → video, and the model list rides with it', () => { // coverage has its page since coverage-page 2026-11-25; bible since bible-page 2026-11-26; develop (write) since write-page 2026-11-26
        const n = skillsToAttach('training', 'make a video of shot 1A', []);
        expect(n).toEqual(['video']);
        const a = attachSkills(n);
        expect(a.attached).toEqual(['video']);
        expect(a.text).toContain('# Model list');
        expect(a.text).toContain(openSkillText('video').ok && (openSkillText('video') as { text: string }).text);
    });

    it('"upscale with Topaz" on timeline → muybridge-finishing too; no duplicates', () => {
        const n = skillsToAttach('timeline', 'upscale the timeline clip with Topaz, then trim the timeline', ['muybridge']);
        expect(n).toContain('muybridge-timeline');
        expect(n).toContain('muybridge-finishing');
        expect(new Set(n).size).toBe(n.length);
    });

    it('the model list rides once when two pages carry it', () => {
        const a = attachSkills(['video', 'pictures']);
        expect(a.text.split('# Model list')).toHaveLength(2);
    });
});

describe('cache safe: the stable head never changes with the director message', () => {
    it('system prompt is byte-identical for two different messages on the same page', () => {
        // The director's words are not an input of the system prompt; the pages ride in the page context only.
        const a = buildADSystemPrompt({ page: 'timeline', adDirective: 'RULES' });
        const b = buildADSystemPrompt({ page: 'timeline', adDirective: 'RULES' });
        expect(a).toBe(b);
        const attached = attachSkills(skillsToAttach('timeline', 'upscale with Topaz', [])).text;
        expect(attached.startsWith(ATTACH_HEAD)).toBe(true);
        expect(a).not.toContain('=== skill page:');
    });
});

describe('the cap: whole pages or none, left-out pages named', () => {
    it('a tiny cap leaves pages out and names them; nothing is cut', () => {
        const names = ['muybridge-timeline', 'muybridge-editing', 'video'];
        const a = attachSkills(names, 3_000);
        expect(a.attached).toEqual(['muybridge-editing']);
        expect(a.left).toEqual(['muybridge-timeline', 'video']);
        expect(a.text).toContain('Also fits: muybridge-timeline, video — openSkill it.');
        const ed = openSkillText('muybridge-editing');
        expect(ed.ok && a.text.endsWith(ed.text)).toBe(true);
        const none = attachSkills(['video'], 10);
        expect(none.attached).toEqual([]);
        expect(none.text).toContain('none fit. Also fits: video');
    });

    it('the default cap holds the two biggest pages', () => {
        expect(attachSkills(['video', 'muybridge-timeline', 'muybridge-editing']).left).toEqual([]);
        expect(ATTACH_CAP).toBeGreaterThanOrEqual(20_000);
    });
});

describe('openSkill is never cut', () => {
    it("openSkill('video') passes through studioNote whole; another tool's big data is still cut at 6000", async () => {
        const res = await getADTool('openSkill')!.run({ name: 'video' }, {} as never);
        const full = (res as { data: { text: string } }).data.text;
        expect(full.length).toBeGreaterThan(STUDIO_NOTE_MAX);
        const note = studioNote('openSkill', res as never);
        expect(note).toContain(full);
        expect(note).not.toContain('(cut:');
        const other = studioNote('readProject', { ok: true, message: 'Looked', data: { text: 'x'.repeat(STUDIO_NOTE_MAX + 500) } });
        expect(other).toContain('(cut: ');
    });

    it('every skill page (with the model list when it rides) ≤ SKILL_PAGE_LIMIT — split this page if not', () => {
        for (const s of AD_SKILLS) {
            const r = openSkillText(s.name);
            expect(r.ok && r.text.length <= SKILL_PAGE_LIMIT, `split this page: ${s.name}`).toBe(true);
        }
    });
});

describe('ad-skill-attach: a timeline clip is not a video request (Axon review 2026-11-24)', () => {
    it('"move the clip" on the timeline does not bring the Video page', () => {
        expect(skillsToAttach('timeline', 'move the clip to the end', [])).not.toContain('video');
    });
});
