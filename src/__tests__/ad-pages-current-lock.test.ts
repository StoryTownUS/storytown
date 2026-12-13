/* ═══════════════════════════════════════════════════════════════
   LOCK · the AD's skill pages can't fall behind the app (owner 2026-11-24)
   The gaps live in ONE data file (ad-unpaged-tools.ts); each list there may only shrink.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { AD_SKILLS, MODEL_LIST_SKILL, getADSkill, openSkillText } from '@/lib/assistant-director/ad-skills';
import { SECTION_SKILLS, WORD_SKILLS } from '@/lib/assistant-director/ad-skill-attach';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import {
    KNOWN_UNPAGED, PAGES_TO_WRITE, INDEX_ONLY_PAGES, KNOWN_MODEL_MISMATCH,
} from '@/lib/assistant-director/ad-unpaged-tools';

/** Same reading as ad-skills.test: a tool is "named" when its key is backticked in a page body. */
const named = new Set(AD_SKILLS.flatMap((s) => [...s.body.matchAll(/`([^`]+)`/g)].map((m) => m[1])));
const listed = Object.entries(KNOWN_UNPAGED).flatMap(([area, keys]) => keys.map((key) => ({ area, key })));

describe('every AD tool is named on a skill page, or listed in KNOWN_UNPAGED', () => {
    it('a NEW tool on no page fails', () => {
        const known = new Set(listed.map((l) => l.key));
        const fresh = AD_TOOLS.filter((t) => !named.has(t.key) && !known.has(t.key)).map((t) => `${t.area}: ${t.key}`);
        expect(fresh, 'add it to its section page (backticked) — never to KNOWN_UNPAGED').toEqual([]);
    });
    it('a listed tool that is now on a page fails (the list may only shrink)', () => {
        const nowPaged = listed.filter((l) => named.has(l.key)).map((l) => l.key);
        expect(nowPaged, 'remove it from KNOWN_UNPAGED').toEqual([]);
    });
    it('every listed key is a real tool, under its own department, once', () => {
        expect(listed.filter((l) => getADTool(l.key)?.area !== l.area).map((l) => `${l.area}: ${l.key}`)).toEqual([]);
        expect(new Set(listed.map((l) => l.key)).size).toBe(listed.length);
    });
    it('today: 338 tools, (shot-lengths 2026-12-01 +1 new, named (setPrevisLength)); (previs-4-card 2026-11-30 +1 new, named (cablePrevisToShot)); (previs-3-print 2026-11-30 +2 new, named (printShotPrevis, listPrevisTakes)); (previs-2c 2026-11-30 +4 new, named (addPersonStep, removePersonStep, addCameraKey, removeCameraKey)); (previs-2b 2026-11-30 +1 new, named (setShotCameraInRoom)); (previs-2-play 2026-11-30 +2 new, named (playShotInRoom, playSceneInRoom)); (previs-1b 2026-11-30 +1 new, named (setPersonBody)); (previs-1 2026-11-30 +1 new, named (setPersonAction)); (blocking-3d 2026-11-29 +1 new, named (seeShotInRoom)); (set-viewer 2026-11-29 +2 new, named (openLocationSet, takeSetPicture)); (rehearsal-5 2026-11-28 +1 new, named (setClipOn)); (cutout-as-take 2026-11-27 +1 new, named (lookAtTimelineFrame)); 35 on no page (coat-versions 2026-11-26 +1 new, named (setBiblePictureVersion); leftovers-ad 2026-11-26 +1 new, named (keepShotTake); muybridge-playhead 2026-11-26 +1 new, named (setPlayhead); muybridge-page 2026-11-26 named moveClips / relinkShotClip / sendSoundToCanvas / bringSoundToTimeline: 4 off the list, +2 new (addDraftShot, addCardToTimeline); write-page 2026-11-26 named all 30 write + story tools + readProject / renameProject / exportScreenplay: 33 off the list, +4 new; bible-page 2026-11-26 named all 30 bible tools: 18 off the list, +4 new; audit 2026-11-24; storyboard-page 2026-11-25 named all 20 storyboard tools + lookAtPicture; coverage-page 2026-11-25 named all 74 coverage tools: 65 off the list, +4 new)', () => {
        expect(AD_TOOLS).toHaveLength(339);// take-reuse +1 2026-12-11 (reuseTakeRecipe); 
        expect(listed.length).toBeLessThanOrEqual(35);
    });
});

describe('every skill page is reachable; every empty section is listed', () => {
    const attached = new Set([...Object.values(SECTION_SKILLS).flat(), ...WORD_SKILLS.map(([n]) => n)]);
    /** A page that rides inside another attached page's text (the model list). */
    const ridesWith = (name: string) => {
        const body = getADSkill(name)!.body;
        return [...attached].some((a) => a !== name && (() => { const r = openSkillText(a); return r.ok && r.text.includes(body); })());
    };
    it('attached by section or word, or rides shared, or index-only with a reason', () => {
        const lost = AD_SKILLS.map((s) => s.name).filter((n) => !attached.has(n) && !ridesWith(n) && !INDEX_ONLY_PAGES[n]);
        expect(lost).toEqual([]);
        expect(ridesWith(MODEL_LIST_SKILL)).toBe(true);
        for (const [n, why] of Object.entries(INDEX_ONLY_PAGES)) {
            expect(getADSkill(n), n).toBeTruthy();
            expect(attached.has(n) || ridesWith(n), `${n} is attached now — remove it from INDEX_ONLY_PAGES`).toBe(false);
            expect(why.length, n).toBeGreaterThan(10);
        }
    });
    it('PAGES_TO_WRITE = exactly the sections with an empty slot (may only shrink)', () => {
        const empty = AD_PAGES.filter((p) => SECTION_SKILLS[p].length === 0);
        expect([...PAGES_TO_WRITE].sort()).toEqual([...empty].sort());
        expect(PAGES_TO_WRITE.length).toBeLessThanOrEqual(1); // 2026-11-26 (write written); 2026-11-26 (bible written); 2026-11-25 (storyboard + coverage written)
    });
});

describe('the model-list page names only models the app offers (Studio Bridge registry)', () => {
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    // The names the app's menus show: model name, maker + model name, and the technical name.
    const appNames = PROVIDERS.flatMap((p) => (p.models ?? []).flatMap((m) =>
        [m.name, `${p.organization} ${m.name}`, m.technicalName ?? ''].filter(Boolean).map(norm)));
    // "Veo 3.1" matches "Veo 3.1 (Standard)"; "LTX 2.3" matches "LTX 2.3 Quality …" — whole words only.
    const offered = (name: string) => appNames.some((a) => a === name || (a.startsWith(name) && /[\s(]/.test(a[name.length])));
    /** First choice + Then cells of the table; "Nano Banana Pro (edit)" → "Nano Banana Pro". Prose sections are not read. */
    const pageNames = getADSkill(MODEL_LIST_SKILL)!.body.split('\n')
        .filter((l) => l.startsWith('|') && !l.startsWith('|---') && !l.startsWith('| Job '))
        .flatMap((l) => l.split('|').slice(2, 4).flatMap((c) => c.split(' · ')))
        .map((n) => norm(n.replace(/\s*\([^)]*\)\s*$/, '')))
        .filter(Boolean);

    it('reads the table (sanity)', () => {
        expect(pageNames.length).toBeGreaterThan(40);
        expect(offered(norm('Nano Banana Pro'))).toBe(true);
        expect(offered(norm('Sora 2'))).toBe(false);
    });
    it('every name is offered, or pinned in KNOWN_MODEL_MISMATCH (may only shrink)', () => {
        const wrong = [...new Set(pageNames.filter((n) => !offered(n)))];
        expect(wrong.sort()).toEqual(KNOWN_MODEL_MISMATCH.map(norm).sort());
    });
});
