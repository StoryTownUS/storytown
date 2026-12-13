/* ═══════════════════════════════════════════════════════════════
   AD-K1 · Skills: the index is always sent, openSkill loads a page.
   Text: ~/StoryTown/internal/ad-skills/<name>/SKILL.md (copied verbatim into ad-skills.ts).
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { AD_SKILLS, AD_SKILLS_HEADER, skillIndex, openSkillText, getADSkill } from '@/lib/assistant-director/ad-skills';
import { operationsFor, AD_OPERATIONS } from '@/lib/assistant-director/ad-persona-operations';
import { AD_TOOLS, getADTool, toolsFor } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { MEDIA_CHECKED, SELF_CHECKED, CONFIRMS, NOT_CHECKED_YET } from '@/lib/assistant-director/ad-change-check';
import { LEARNED_FROM } from '@/lib/credits';
import { KNOWN_UNPAGED } from '@/lib/assistant-director/ad-unpaged-tools';

const MUYBRIDGE = ['muybridge-editing', 'muybridge-canvas', 'muybridge-timeline', 'muybridge-finishing'];
const GPU_PAGES = ['gpu-finishing', 'gpu-change', 'gpu-repair', 'gpu-motion', 'gpu-sound', 'ltx-prompts']; // LTX GPU tools are full AD citizens (2026-11-12); ltx-prompts = LTX's prompting guide (maker-length-builds 2026-11-15)
const CHANGE_IT = ['change-it', 'change-it-models']; // shared, attached by words; their second half is generated (ad-change-it-page)
const NAMES = ['getting-started', 'pictures', 'video', 'sound', ...MUYBRIDGE, 'pod-fix', 'model-list', ...GPU_PAGES, 'storyboard', 'coverage', 'bible', 'write', ...CHANGE_IT]; // change-it + change-it-models: AD-CHANGE-IT 2026-12-09; write: write-page 2026-11-26; bible: bible-page 2026-11-26; coverage: coverage-page 2026-11-25; storyboard: storyboard-page 2026-11-25; pod-fix: owner 2026-11-12 (Training Studio branch);

describe('the skills registry', () => {
    it('has the pages in send order; only the model list and the GPU tool family pages are shared', () => {
        expect(AD_SKILLS.map((s) => s.name)).toEqual(NAMES);
        expect(AD_SKILLS.filter((s) => s.shared).map((s) => s.name)).toEqual(['model-list', ...GPU_PAGES, ...CHANGE_IT]);
        for (const s of AD_SKILLS) {
            expect(s.description.length, s.name).toBeGreaterThan(20);
            expect(s.body.startsWith('# '), s.name).toBe(true);
            expect(s.body).not.toMatch(/^---/); // frontmatter is NOT part of the body
        }
    });

    it('every backticked tool key in every skill body is a real AD tool', () => {
        const missing: string[] = [];
        for (const s of AD_SKILLS) {
            for (const m of s.body.matchAll(/`([^`]+)`/g)) {
                if (!getADTool(m[1])) missing.push(`${s.name}: ${m[1]}`);
            }
        }
        expect(missing).toEqual([]);
    });

    it('every Muybridge-area tool is named on at least one Muybridge page', () => {
        const pages = MUYBRIDGE.map((n) => getADSkill(n)!.body).join('\n');
        const unnamed = AD_TOOLS.filter((t) => t.area === 'muybridge' && !pages.includes(`\`${t.key}\``)).map((t) => t.key);
        // The 2026-11-10 gap (moveClips, relinkShotClip) closed: muybridge-page 2026-11-26 named them (KNOWN_UNPAGED.muybridge is gone).
        // Kept here: a Muybridge tool must sit on a MUYBRIDGE page, not just any page.
        expect(unnamed).toEqual(KNOWN_UNPAGED.muybridge ?? []);
    });
});

describe('the index (always sent)', () => {
    const index = skillIndex();

    it('is the header + one line per non-shared skill, under ~1600 characters', () => {
        const lines = index.split('\n');
        expect(lines[0]).toBe(AD_SKILLS_HEADER);
        expect(lines.slice(1)).toEqual(AD_SKILLS.filter((s) => !s.shared).map((s) => `- ${s.name}: ${s.description}`));
        expect(index.length).toBeLessThanOrEqual(2110) // write-page 2026-11-26: +the Write line (1980 → 2110); bible-page 2026-11-26: +the Story Bible line (1850 → 1980); coverage-page 2026-11-25: +the Coverage line (1720 → 1850); storyboard-page 2026-11-25: +the Storyboard line (1600 → 1720); 4 Muybridge lines (owner-approved frontmatter, verbatim);
    });

    it('the model list is not in the index', () => {
        expect(index).not.toContain('model-list');
        expect(index).not.toContain(getADSkill('model-list')!.description);
    });

    it('appears in operationsFor on every page, byte-identical, after the procedures', () => {
        for (const page of [...AD_PAGES, null, undefined]) {
            const ops = operationsFor(page);
            expect(ops.startsWith(AD_OPERATIONS)).toBe(true);
            expect(ops.endsWith('\n' + index), String(page)).toBe(true);
            expect(ops.split(index)).toHaveLength(2);
        }
        expect(operationsFor('timeline', ['coverage', 'story']).endsWith('\n' + index)).toBe(true);
    });
});

describe('openSkill (the tool)', () => {
    const tool = getADTool('openSkill')!;

    it('is registered after every older tool (111 later tools, enhanceFace first), in project (every page), free and reversible', () => {
        expect(tool).toBeTruthy();
        expect(AD_TOOLS[AD_TOOLS.length - 153].key).toBe('openSkill'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); write-page +4 2026-11-26 (setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes appended deleteBinItem +1 (openSettings removed by owner) // TOOLS-AD6 readToolCards +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(AD_TOOLS[AD_TOOLS.length - 152].key).toBe('enhanceFace'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); write-page +4 2026-11-26 (setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; AD-FIX F2 +2 (listLineReads, setApproval); S24 +5 voice / line-read tools; Step 3 +11 technical-script tools; Step 2 readScriptAgain +1; gpu-smoke-fixes-2 saveProjectToCloud +1; gpu-activity cancelGpuJob +1; gpu-test-holes lookAtPicture +1; ad-takes-drawer showTakesDrawer +1; ; muybridge-holes appended deleteBinItem +1 (openSettings removed by owner) // AD-F9 appended showBinItem + renameBinItem; GRID 4e listModels; TOOLS-G3 readToolEngines + TOOLS-D2 +2; TOOLS-H4 +4; REPORTS-C +1; TOOLS-AD5 +1; TOOLS-AD6 +1 ; AD-DOOR-1 +9 canvas card tools ; AD-DOOR-3 +10 ; Job 1 Bible-on-canvas +2 ; Job 2 pickLocationRoom +1 ; Job 3 Coverage & Blocking +2 ; clip-move moveClips +1 ; clip-relink relinkShotClip +1 // canvas doors appended readCanvas + cropOnCanvas + exportShotAudio (+3) ; LTX citizens +2 listGpuTools / checkClipTakes ; Training Studio +4 ; Make box p2 +2 (fillMakeBox, readMakeBox) ; Training captionTrainingClips +1 ; Project LoRAs +3; Long trainings +continueTraining 2026-11-19; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
        expect(tool.area).toBe('project');
        expect(tool.classification).toBe('reversible');
        for (const page of AD_PAGES) expect(toolsFor(page).some((t) => t.key === 'openSkill'), page).toBe(true);
    });

    it('openSkill(pictures) returns the pictures page + the model list', async () => {
        const r = await tool.run({ name: 'pictures' }, {} as never);
        expect(r.ok).toBe(true);
        const text = (r.data as { text: string }).text;
        expect(text).toBe(`${getADSkill('pictures')!.body}\n\n${getADSkill('model-list')!.body}`);
        expect(r.message).toMatch(/pictures/);
    });

    it('video and sound carry the model list too; getting-started does not', () => {
        for (const n of ['video', 'sound']) {
            const r = openSkillText(n);
            expect(r.ok && r.text.endsWith(getADSkill('model-list')!.body), n).toBe(true);
        }
        const g = openSkillText('getting-started');
        expect(g.ok && g.text).toBe(getADSkill('getting-started')!.body);
    });

    it('an unknown name is a loud error naming the real skills', async () => {
        const r = await tool.run({ name: 'nope' }, {} as never);
        expect(r.ok).toBe(false);
        expect(r.message).toContain('"nope"');
        for (const n of NAMES) expect(r.message).toContain(n);
        const empty = openSkillText(undefined);
        expect(empty.ok).toBe(false);
    });

    it('sits in exactly one of the 5 check lists (look-only)', () => {
        const lists = [
            LOOK_ONLY_TOOLS.has('openSkill'),
            MEDIA_CHECKED.has('openSkill'),
            'openSkill' in SELF_CHECKED,
            'openSkill' in CONFIRMS,
            'openSkill' in NOT_CHECKED_YET,
        ];
        expect(lists.filter(Boolean)).toHaveLength(1);
        expect(LOOK_ONLY_TOOLS.has('openSkill')).toBe(true);
    });
});

describe('credits', () => {
    it('the Kling skill (aedev-tools) has its own line, no duplicate links', () => {
        const kling = LEARNED_FROM.filter((t) => t.link === 'https://github.com/aedev-tools/kling-3-prompting-skill');
        expect(kling).toHaveLength(1);
        expect(kling[0].licence).toBe('MIT');
        const links = LEARNED_FROM.map((t) => t.link);
        expect(new Set(links).size).toBe(links.length);
    });
});

describe('AD-UPSCALE-NUDGE · never blame a key the user holds', () => {
    it('getting-started says "No engine in the app" is the app\'s gap, not a key problem; Settings → Keys only when the tool names a missing key', () => {
        const body = getADSkill('getting-started')!.body;
        const line = body.split('\n').find((l) => l.includes('No engine in the app'));
        expect(line).toBeDefined();
        expect(line).toMatch(/not a key/);
        expect(line).toMatch(/Settings → Keys/);
        expect(line).toMatch(/needs a … key|no key in this browser/);
    });
});
