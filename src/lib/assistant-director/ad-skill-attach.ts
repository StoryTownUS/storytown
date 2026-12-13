/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the APP attaches the skill pages (owner 2026-11-24)
   ───────────────────────────────────────────────────────────────
   Audit: in every recorded run the AD opened a skill page on its own 0 times.
   So the app picks the pages for each director message (the section the
   director is on + plain words in their message + departments opened) and
   sends them WHOLE at the end of that message's page context (on the latest
   message, after every cache-stable part — ad-send-order). Never cut: a page
   that does not fit the cap is left out and NAMED ("openSkill it").
   Pages + the model list come from ad-skills.ts (openSkillText); no second registry.
   Lock: __tests__/ad-skill-attach-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import type { ADPage } from './ad-types';
import { getADSkill, MODEL_LIST_SKILL, openSkillText } from './ad-skills';

/**
 * The section the director is on → its pages (first = always rides). An EMPTY slot = no page written yet
 * (a later job writes develop / bible / training). Typed on ADPage: a new page needs a slot.
 * Timeline: muybridge-editing is the router page (tiny); the timeline page itself always rides first.
 */
export const SECTION_SKILLS: Readonly<Record<ADPage, readonly string[]>> = {
    welcome: ['getting-started'],
    develop: ['write'], // write-page 2026-11-26
    bible: ['bible'], // bible-page 2026-11-26
    coverage: ['coverage'],
    storyboard: ['storyboard'],
    timeline: ['muybridge-timeline', 'muybridge-editing'],
    training: [],
};

/**
 * Plain words in the director's message → a page. Words taken from each page's own description /
 * "When a director wants it" lines. ONE table. ponytail: keyword regexes, no AI call — misses a
 * paraphrase; the index + openSkill still cover it.
 */
const CHANGE_IT_WORDS = /\b(change it|change (?:it )?cards?|restyle\w*|reimagin\w*|relight\w*|replace (?:the )?(?:character|actor|background)|edit video|vfx|day (?:to|for) night|clean plate|guide frames?|recast|act[- ]two|aleph|genjutsu|ray ?3)\b/i;
export const WORD_SKILLS: readonly (readonly [string, RegExp])[] = [
    ['muybridge-timeline', /\b(timeline|trim|split|ripple|tracks?|in ?\/ ?out|export|premiere|davinci|resolve)\b/i],
    ['muybridge-canvas', /\b(canvas|cables?|crop|recreate|step inside|replace character)\b/i],
    ['muybridge-finishing', /\b(upscal\w*|topaz|finish(ing)? the film|grade|grading|hdr|4k|matte|merge|decompression|refine details?)\b/i],
    // storyboard-page (2026-11-25): Storyboard-only words — never 'picture' (that stays the pictures page's word, anywhere).
    ['storyboard', /\b(storyboard|keep selected|safe lines|frame shape|prompt composer|older takes)\b/i],
    // coverage-page (2026-11-25): Coverage-only words — never the Storyboard's / pictures' words.
    ['coverage', /\b(coverage|floor ?plan|blocking|shot ?list|technical script|film rules?|cinematographer)\b/i],
    // bible-page (2026-11-26): Story Bible-only words — never 'picture' / 'character' / 'voice' (the pictures / sound pages' words).
    ['bible', /\b(story ?bible|bible|cast tiers?|background (?:people|cast|groups?)|film look|look presets?|visual signature|loras?)\b/i],
    // write-page (2026-11-26): Write-only words — never 'script' alone ('technical script' stays Coverage's).
    ['write', /\b(screenplay|writer'?s room|loglines?|treatments?|beat ?sheets?|film check|spell[- ]?check|scene headings?|import (?:the |a |my )?script)\b/i],
    ['pictures', /\b(pictures?|images?|stills?|photos?|portraits?|relight\w*)\b/i],
    ['video', /\b(videos?|animat\w*|lip[- ]?sync\w*|make it move)\b/i],
    // ad-voice-flow: "read line 24" / "read the line" and "hear Leo say …" too — never a bare "say" ("say what you see").
    ['sound', /\b(voices?|voiceovers?|line reads?|music|sounds?|sfx|audio|dialogue|songs?|reads? (?:the )?line|hear \S+(?: \S+)? say(?:ing)?)\b/i],
    ['ltx-prompts', /\bltx\b/i],
    ['gpu-finishing', /\b(8k|tiled fusion|alpha|reframe|sdr|exrs?|aces)\b/i],
    // AD-CHANGE-IT (owner 2026-12-09): the Change it cards — both halves (how-to + every model) ride together.
    ['change-it', CHANGE_IT_WORDS],
    ['change-it-models', CHANGE_IT_WORDS],
    ['gpu-change', /\b(clean plate|day (to|for) night|water|remove or replace|layout to render|union control|reimagine)\b/i],
    ['gpu-repair', /\b(restore|colou?ri[sz]e|deblur|out of focus|black and white|vhs)\b/i],
    ['gpu-motion', /\b(slow[- ]?mo(tion)?|cinemagraph|ingredients)\b/i],
    ['gpu-sound', /\b(foley|dub|dubbing|new lines?)\b/i],
    ['pod-fix', /\b(pods?|runpod|model files?|missing model|wrong folder)\b/i],
];

/** Departments the AD opened this request (listMoreTools) → their page. */
export const AREA_SKILLS: Readonly<Record<string, string>> = {
    muybridge: 'muybridge-editing',
    sound: 'sound',
};

/**
 * Total attached text per message. ~24k chars ≈ 6k tokens: the two biggest pages together
 * (video 10.9k + muybridge-timeline 9.3k) + the router fit; more than that is a page the AD can open itself.
 */
export const ATTACH_CAP = 24_000;
/** Largest one page may be (body + the model list when it rides). Today's largest = video ~10.9k. */
export const SKILL_PAGE_LIMIT = 12_000;

export const ATTACH_HEAD = 'Skill pages for this message (attached by the app — follow them; no need to openSkill these):';

/** The pages for this director message, in order (section → words in the order they appear → opened departments), no duplicates. */
export function skillsToAttach(page: string | null | undefined, directorText: string, loadedAreas: readonly string[] = []): string[] {
    const section = page ? SECTION_SKILLS[page as ADPage] ?? [] : [];
    const text = directorText ?? '';
    const words = WORD_SKILLS
        .map(([name, re]) => ({ name, at: text.search(re) }))
        .filter((m) => m.at >= 0)
        .sort((a, b) => a.at - b.at) // stable: ties keep table order
        .map((m) => m.name);
    const areas = loadedAreas.map((a) => AREA_SKILLS[a]).filter(Boolean);
    return [...new Set([...section, ...words, ...areas])].filter((n) => getADSkill(n));
}

export interface AttachedSkills {
    /** Pages sent whole, in order. */
    attached: string[];
    /** Pages that fit the message but not the cap — named in the head line. */
    left: string[];
    /** The block for the page context ('' = nothing attached or left). */
    text: string;
}

/** The attached block: whole pages up to `cap`; the model list rides once (with the first page that carries it). */
export function attachSkills(names: readonly string[], cap = ATTACH_CAP): AttachedSkills {
    const list = getADSkill(MODEL_LIST_SKILL)!.body;
    const attached: string[] = [];
    const left: string[] = [];
    const bodies: string[] = [];
    let used = 0;
    let listSent = false;
    for (const name of names) {
        const r = openSkillText(name);
        if (!r.ok) throw new Error(r.message); // skillsToAttach only gives real names — loud if a table is wrong
        const carriesList = r.text.endsWith(`\n\n${list}`);
        const text = carriesList && listSent ? r.text.slice(0, -(list.length + 2)) : r.text;
        const piece = `\n\n=== skill page: ${name} ===\n${text}`;
        if (used + piece.length > cap) { left.push(name); continue; }
        used += piece.length;
        listSent ||= carriesList;
        attached.push(name);
        bodies.push(piece);
    }
    if (!attached.length && !left.length) return { attached, left, text: '' };
    const head = [
        ATTACH_HEAD + (attached.length ? ` ${attached.join(', ')}${listSent ? ' (with the model list)' : ''}.` : ' none fit.'),
        left.length ? ` Also fits: ${left.join(', ')} — openSkill it.` : '',
    ].join('');
    return { attached, left, text: head + bodies.join('') };
}
