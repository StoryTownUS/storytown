/* ═══════════════════════════════════════════════════════════════
   AD-T2 · The AD sees its page's tools + a "more tools" door.
   Owner-approved lists: ~/StoryTown/internal/ad-per-page-lists-2026-11-04.md
   Design: ad-tool-structure-design-2026-11-04 §1 rows 1-4 + §2.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    AD_TOOLS, getADTool, describeADTools, describeADToolsFor, toolsFor, isToolShown,
    notShownMessage, MORE_TOOLS_KEY, parseMoreToolsAreas,
} from '@/lib/assistant-director/ad-tools';
import { AD_AREAS, AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { internalTools } from '@/lib/assistant-director/ad-outside';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { loadedAreasOf, planJobFor } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';

/** The reading tools of the owner-approved list (5 project + 21 department) + readFilmCheck + AD-T6 listProjects. */
const READING = [
    'readProject', 'listBin', 'readProjectBudget', 'readActionLog', 'lookUpPrice',
    'listFilmLooks', 'listConcepts', 'scriptMap', 'readScene', 'findInScript', 'showCastTiers', 'bibleStatus',
    'listPictureModels', 'readTimeline', 'readPlayOrder', 'listVideoEngines', 'readCoverage', 'readFloorPlan',
    'readRoom', 'describeFloorPlanSide', 'checkCoverageRules', 'explainFilmRule', 'describeShotPlacement',
    'readBackgroundCast', 'readLocationSet3D', 'readShotBackgroundCrop', 'readFilmCheck',
    'listProjects',
    'listModels', // GRID 4e: every model in the app grid (reading tool, every page)
    'readToolEngines', // TOOLS-G3: a tool's engine picker, read from toolEngines (reading tool, every page)
    'listClipVersions', // TOOLS-H4: a clip's version history — read-only, every page
    'readToolCards', // TOOLS-AD6: every tool card's state on the canvas — read-only, every page
    'readCanvas', // canvas doors: every card on the canvas — read-only, every page
    'readTrainingStudio', // Training Studio (2026-11-12): the studio + the live GPU run — read-only, every page
    'readMakeBox', // Make box phase 2 (2026-11-13): the box's state — read-only, every page
    'cloudGpuStatus', // Cloud GPU (2026-11-13): the rented GPU asked live — read-only, every page
    'readRecipeSettings', 'readTakeWords', // maker transparency (2026-11-14): a recipe's maker settings / a take's words — read-only, every page
    'readStoryboard', // storyboard-doors-1 (2026-11-25): the board as the cards show it — read-only, every page
    'lookAtPicture', // gpu-test-holes H4 (2026-11-15): a paid LOOK at a still / take frame (ask card) — changes nothing, every page
    'lookAtTimelineFrame', // cutout-as-take (2026-11-27): a paid LOOK at the composite program picture (ask card) — changes nothing, every page
];

const REAL = AD_TOOLS.filter((t) => t.key !== MORE_TOOLS_KEY);

describe('reading tools are marked explicitly', () => {
    it('exactly the 41 approved tools carry reads: true', () => {
        expect(READING).toHaveLength(41); // cutout-as-take +lookAtTimelineFrame 2026-11-27; // storyboard-doors-1 +readStoryboard 2026-11-25; // gpu-test-holes +1 lookAtPicture 2026-11-15; maker transparency +2 2026-11-14; // merge 2026-11-13: readMakeBox + cloudGpuStatus both kept
        const marked = AD_TOOLS.filter((t) => t.reads === true).map((t) => t.key).sort();
        expect(marked).toEqual([...READING].sort());
    });
});

describe('per-page sets match the approved table', () => {
    // Proposal table counts (of the 175 shipped tools; AD-F1 +1 readFilmCheck everywhere; AD-E1 +2 exportProject + exportScreenplay, area project; AD-A7 +1 authorshipStatus, area project; AD-M2a +4 notebook tools, area project; KEY-G2 +2 guest tools, area guests = welcome only; AD-T4 +4 picture tools, area muybridge = timeline only; AD-K1 +1 openSkill, area project; AD-T4b +1 enhanceFace, area muybridge = timeline only; AD-T6 +3 project tools, area project = every page, +1 deleteScene, area write) — each +1 for listMoreTools.
    // S24 line reads 2026-11-16: +pickCharacterVoice +previewVoice (area bible) +makeLineRead +makeSceneReads +pickLineRead (area coverage)
    const COUNTS: Record<string, number> = { welcome: 69, develop: 96, bible: 94, coverage: 151, storyboard: 87, timeline: 170, training: 77 }; // take-reuse 2026-12-11: +reuseTakeRecipe (area muybridge, timeline only). // shot-lengths 2026-12-01: coverage +1 (setPrevisLength); previs-4-card 2026-11-30: coverage +1 (cablePrevisToShot); previs-3-print 2026-11-30: coverage +2 (printShotPrevis, listPrevisTakes); previs-2c 2026-11-30: coverage +4 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2b 2026-11-30: +setShotCameraInRoom (area coverage). previs-2-play 2026-11-30: +playShotInRoom +playSceneInRoom (area coverage). previs-1b 2026-11-30: +setPersonBody (area bible). previs-1 2026-11-30: +setPersonAction (area coverage). blocking-3d 2026-11-29: +seeShotInRoom (area coverage). set-viewer 2026-11-29: +openLocationSet +takeSetPicture (area bible → the bible page). rehearsal-5 2026-11-28: +setClipOn (area muybridge, timeline only). cutout-as-take 2026-11-27: +lookAtTimelineFrame (reading tool, every page +1). coat-versions 2026-11-26: +setBiblePictureVersion (area bible → the bible page). leftovers-ad 2026-11-26: +keepShotTake (area storyboard). muybridge-playhead 2026-11-26: +setPlayhead (area muybridge → the timeline page). bible-page 2026-11-26: +renameBibleCard +setPersonOnScreen +setLocationDetails +setLookRows (area bible → the bible page). coverage-page 2026-11-25: +askCinematographer +useCinematographerPicks +removeGroupArea +removeGroupWalk (area coverage: coverage page +4); storyboard-doors-3 2026-11-25: +setSceneColor +editSceneNotes +insertStoryboardShot +setShotShape +extractCharactersFromPicture (area storyboard: storyboard page +5); storyboard-doors-1 2026-11-25: +readStoryboard (reading, every page +1) −pickShotForMoment (area storyboard: storyboard page 0 net); F-9 2026-11-24: +switchTimeline (area muybridge, timeline only); Finish the film 2026-11-23: +finishFilm (area muybridge); Long trainings 2026-11-19: +continueTraining (area training); Project LoRAs 2026-11-19: +newProjectLora +setProjectLora (area bible) +openTraining (area training); Training captions 2026-11-19: +captionTrainingClips (area training); VIDEO-J2 2026-11-17: +setStartFrom (area muybridge, timeline only); // AD-FIX H2 2026-11-17: pickCharacterVoice + previewVoice everyPage (+2 on every page but bible); // AD-FIX F2 2026-11-17: +setApproval (area project: every page) +listLineReads (area coverage); // gpu-smoke-fixes-2 +saveProjectToCloud 2026-11-15 (area project: every page); gpu-activity +cancelGpuJob 2026-11-15 (area cloudgpu: timeline + training); gpu-test-holes 2026-11-15: +lookAtPicture (reading tool, every page +1) // ad-takes-drawer 2026-11-15: +showTakesDrawer (area project, every page) // maker transparency 2026-11-14: +readRecipeSettings +readTakeWords (reading, every page) +setRecipeSetting (area muybridge, timeline only) // shot-mode 2026-11-14: +setShotInput (area muybridge, timeline only) // merge 2026-11-13: Make box p2 + Cloud GPU (cloudGpuStatus every page; rent/extend/stop timeline+training) — Make box p2 2026-11-13: +fillMakeBox (area project) +readMakeBox (reading) = +2 every page; // Training Studio 2026-11-12: +readTrainingStudio (every page +1); training page = project + reading tools + 3 training tools; // LTX citizens: +listGpuTools +checkClipTakes (area muybridge, timeline only) // muybridge-holes: +deleteBinItem (openSettings removed by owner) (area project, every page: +2 each) // TOOLS-G3 readToolEngines + TOOLS-D2: +addToolCard +makeToolCard (area muybridge). GRID 4e: +listModels (reading tool, every page); AD-P2: +switchPersonality (always set); AD-F9: +showBinItem +renameBinItem (area project). TOOLS-H4: +listClipVersions (reading tool, every page: +1 to welcome/develop/bible/coverage/storyboard) +sendToolCardToTimeline +setClipVersion +putClipVersionAbove (area muybridge, timeline only: +4 total on timeline) REPORTS-C: +reportBug (area project, every page: +1 each) TOOLS-AD5: +setToolCard (area muybridge, timeline only) TOOLS-AD6: +readToolCards (reading tool, every page: +1 each) AD-DOOR-1: +9 canvas card tools (area muybridge, timeline only) AD-DOOR-3: +10 media/export/picture tools (area muybridge, timeline only) Job 1 Bible on the canvas: +putBibleOnCanvas +newBibleOnCanvas (area muybridge, timeline only) Job 2 location steps: +pickLocationRoom (area muybridge, timeline only) Job 3 Coverage & Blocking card: +putCoverageCardOnCanvas +addCoverageCamera (area muybridge, timeline only) Job 4 cables: +attachCoverageToScene (area muybridge, timeline only) clip-move: +moveClips (area muybridge, timeline only) clip-relink: +relinkShotClip (area muybridge, timeline only) canvas doors: +readCanvas (reading tool, every page: +1 each) +cropOnCanvas +exportShotAudio (area muybridge, timeline only)
    // Step 2 2026-11-16: +readScriptAgain (area write = develop only)
    // Step 3 2026-11-16: +11 technical-script tools (area coverage = coverage only; readTechScript is NOT reads:true)
    for (const [page, n] of Object.entries(COUNTS)) {
        it(`${page}: ${n} + listMoreTools`, () => {
            const set = toolsFor(page);
            expect(set.filter((t) => t.key !== MORE_TOOLS_KEY)).toHaveLength(n);
            expect(set.some((t) => t.key === MORE_TOOLS_KEY)).toBe(true);
        });
    }
    it('the full list stays 326 tools (+ the listMoreTools door)', () => {
        // TOOLS-H4: +4 (sendToolCardToTimeline, listClipVersions, setClipVersion, putClipVersionAbove), 194 → 198.
        // REPORTS-C: +1 reportBug, 198 → 199.
        // TOOLS-AD5: +1 setToolCard, 199 → 200.
        // TOOLS-AD6: +1 readToolCards, 200 → 201.
        // AD-DOOR-1: +9 canvas card tools (addCanvasCard … addStickyNote), 201 → 210; AD-DOOR-2 +17 timeline edit tools → 227; AD-DOOR-3 +10 media/export/picture tools → 237; Job 1 +2 Bible-on-canvas tools → 239; Job 2 +1 pickLocationRoom → 240; Job 3 +2 putCoverageCardOnCanvas / addCoverageCamera → 242; Job 4 +1 attachCoverageToScene → 243; clip-move +1 moveClips → 244; clip-relink +1 relinkShotClip → 245; canvas doors +3 readCanvas / cropOnCanvas / exportShotAudio → 248; muybridge-holes +2 deleteBinItem / openSettings → 250.
        expect(REAL).toHaveLength(338); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2b +1 2026-11-30 (setShotCameraInRoom); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); previs-1b +1 2026-11-30 (setPersonBody); previs-1 +1 2026-11-30 (setPersonAction); blocking-3d +1 2026-11-29 (seeShotInRoom); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); rehearsal-5 +1 2026-11-28 (setClipOn); cutout-as-take +1 2026-11-27 (lookAtTimelineFrame); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); muybridge-page +2 2026-11-26 (addDraftShot, addCardToTimeline); write-page +4 2026-11-26 (setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk) 2026-11-25; storyboard-doors-3 +5 Storyboard doors 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; Long trainings +continueTraining 2026-11-19; Project LoRAs +3 (newProjectLora, setProjectLora, openTraining) 2026-11-19; Training captions +captionTrainingClips 2026-11-19; VIDEO-J2 +setStartFrom 2026-11-17; // AD-FIX F2 +listLineReads +setApproval 2026-11-17; S24 +5 voice / line-read tools 2026-11-16; Step 3 +11 technical-script tools 2026-11-16; Step 2 +readScriptAgain 2026-11-16; gpu-smoke-fixes-2 +saveProjectToCloud; gpu-activity +cancelGpuJob 2026-11-15 (area cloudgpu: timeline + training); gpu-test-holes +1 lookAtPicture 2026-11-15; ad-takes-drawer +1 showTakesDrawer 2026-11-15; maker transparency +3 2026-11-14; // + setShotInput 2026-11-14 (shot-mode); // Make box p2 +2 (fillMakeBox, readMakeBox) 2026-11-13; Training Studio +4 2026-11-12; // openSettings removed by owner 2026-11-11; LTX GPU tools +runGpuTool 2026-11-11; LTX citizens +listGpuTools +checkClipTakes 2026-11-12 // + Cloud GPU +4 (merge 2026-11-13)
    });
});

describe('order = registry order (provider cache)', () => {
    it('every page set is a registry-order subsequence, also with departments opened', () => {
        const index = new Map(AD_TOOLS.map((t, i) => [t.key, i]));
        for (const page of AD_PAGES) {
            for (const loaded of [[], ['coverage'], ['sound', 'write']]) {
                const idx = toolsFor(page, loaded).map((t) => index.get(t.key)!);
                expect(idx).toEqual([...idx].sort((a, b) => a - b));
            }
        }
    });
    it('the shown catalog lines appear in registry order', () => {
        const text = describeADToolsFor('coverage');
        const shown = toolsFor('coverage').map((t) => text.indexOf(`- ${t.key}(`));
        expect(shown.every((i) => i >= 0)).toBe(true);
        expect(shown).toEqual([...shown].sort((a, b) => a - b));
    });
});

describe('every tool reachable from every page', () => {
    it('shown on the page, or named in "More tools" and opened by listMoreTools(its department)', () => {
        for (const page of AD_PAGES) {
            const text = describeADToolsFor(page);
            for (const t of REAL) {
                if (isToolShown(t, page)) continue;
                const line = text.split('\n').find((l) => l.startsWith(`- ${t.area} — `));
                expect(line, `${t.key} on ${page}`).toBeDefined();
                expect(line!.split(': ').pop()!.split(', ')).toContain(t.key);
                expect(isToolShown(t, page, [t.area])).toBe(true);
            }
        }
    });
    it('the More-tools block lists only departments with hidden tools; Coverage page hides no coverage tool', () => {
        const text = describeADToolsFor('coverage');
        expect(text).toMatch(/^More tools \(/m);
        expect(text).not.toMatch(/^- coverage — /m);
        expect(text).toMatch(/^- muybridge — /m);
        // every department opened → no More-tools block at all
        expect(describeADToolsFor('welcome', AD_AREAS.map((a) => a.id))).not.toMatch(/^More tools \(/m);
    });
});

describe('the full list (MCP) is unchanged', () => {
    it('describeADTools() is byte-identical to the AD-T1 pin and has no door tool', () => {
        const pin = readFileSync(join(__dirname, 'fixtures', 'ad-describe-tools.main-2026-11-04.txt'), 'utf8');
        expect(describeADTools()).toBe(pin);
        expect(describeADTools()).not.toContain(MORE_TOOLS_KEY);
    });
    it('the internal MCP list is still every one of the 302 tools, without the door', () => {
        // TOOLS-H4: +4 (sendToolCardToTimeline, listClipVersions, setClipVersion, putClipVersionAbove), 194 → 198.
        // REPORTS-C: +1 reportBug, 198 → 199.
        // TOOLS-AD5: +1 setToolCard, 199 → 200.
        // TOOLS-AD6: +1 readToolCards, 200 → 201.
        // AD-DOOR-1: +9 canvas card tools (addCanvasCard … addStickyNote), 201 → 210; AD-DOOR-2 +17 timeline edit tools → 227; AD-DOOR-3 +10 media/export/picture tools → 237; Job 1 +2 Bible-on-canvas tools → 239; Job 2 +1 pickLocationRoom → 240; Job 3 +2 putCoverageCardOnCanvas / addCoverageCamera → 242; Job 4 +1 attachCoverageToScene → 243; clip-move +1 moveClips → 244; clip-relink +1 relinkShotClip → 245; canvas doors +3 readCanvas / cropOnCanvas / exportShotAudio → 248; muybridge-holes +2 deleteBinItem / openSettings → 250.
        const keys = internalTools().map((t) => t.name);
        expect(keys).toHaveLength(338); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2b +1 2026-11-30 (setShotCameraInRoom); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); previs-1b +1 2026-11-30 (setPersonBody); previs-1 +1 2026-11-30 (setPersonAction); blocking-3d +1 2026-11-29 (seeShotInRoom); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); rehearsal-5 +1 2026-11-28 (setClipOn); cutout-as-take +1 2026-11-27 (lookAtTimelineFrame); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); muybridge-page +2 2026-11-26 (addDraftShot, addCardToTimeline); write-page +4 2026-11-26 (setWriteFormat, setBeatAct, moveTreatmentSection, deleteTreatmentSection); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk) 2026-11-25; storyboard-doors-3 +5 Storyboard doors 2026-11-25; F-9 +switchTimeline 2026-11-24; Finish the film +finishFilm 2026-11-23; Long trainings +continueTraining 2026-11-19; Project LoRAs +3 (newProjectLora, setProjectLora, openTraining) 2026-11-19; Training captions +captionTrainingClips 2026-11-19; VIDEO-J2 +setStartFrom 2026-11-17; // AD-FIX F2 +listLineReads +setApproval 2026-11-17; S24 +5 voice / line-read tools 2026-11-16; Step 3 +11 technical-script tools 2026-11-16; Step 2 +readScriptAgain 2026-11-16; gpu-smoke-fixes-2 +saveProjectToCloud; gpu-activity +cancelGpuJob 2026-11-15 (area cloudgpu: timeline + training); gpu-test-holes +1 lookAtPicture 2026-11-15; ad-takes-drawer +1 showTakesDrawer 2026-11-15; maker transparency +3 (readRecipeSettings, setRecipeSetting, readTakeWords) 2026-11-14; + setShotInput 2026-11-14 (shot-mode); // Make box p2 +2 (fillMakeBox, readMakeBox) 2026-11-13; Training Studio +4 2026-11-12; // openSettings removed by owner 2026-11-11; LTX GPU tools +runGpuTool 2026-11-11; LTX citizens +listGpuTools +checkClipTakes 2026-11-12 // + Cloud GPU +4 (merge 2026-11-13)
        expect(keys).not.toContain(MORE_TOOLS_KEY);
    });
    it('buildADDirective keeps the fixed rules text first and byte-identical', () => {
        const rules = readFileSync(join(__dirname, 'fixtures', 'ad-directive-rules.main-2026-11-04.txt'), 'utf8');
        for (const page of [undefined, 'welcome', 'coverage'] as const) {
            const d = buildADDirective(page, page === 'coverage' ? ['sound'] : []);
            expect(d.startsWith(rules)).toBe(true);
            expect(d.slice(rules.length)).toBe(describeADToolsFor(page, page === 'coverage' ? ['sound'] : []) + '\n');
        }
    });
});

describe('listMoreTools', () => {
    beforeEach(() => { endADMove(); });

    it('unknown department → loud error naming the valid ones', () => {
        const r = parseMoreToolsAreas(['coverage', 'lighting']);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.message).toContain('"lighting"');
            for (const a of AD_AREAS) expect(r.message).toContain(a.id);
        }
        expect(parseMoreToolsAreas([]).ok).toBe(false);
    });

    it('opens the departments on the job and returns the tool names now available', async () => {
        const move = beginADMove();
        const out = await executeADTool({ tool: MORE_TOOLS_KEY, args: { areas: ['coverage'] } }, { onPage: { page: 'welcome' } });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.ok).toBe(true);
        const tools = (out.result.data as { tools: string[] }).tools;
        expect(tools).toEqual(AD_TOOLS.filter((t) => t.area === 'coverage').map((t) => t.key));
        expect(out.result.message).toContain('addCoverageLine');
        expect(loadedAreasOf(move)).toEqual(['coverage']);
    });

    it('AD-T3: a tool outside the set is NOT refused — its department opens for this request and it runs', async () => {
        const move = beginADMove();
        const out = await executeADTool({ tool: 'addCoverageLine', args: {} }, { onPage: { page: 'welcome' } });
        // it reached the tool's own gate (here: the real bad-input reason), never the old "open it first" note
        expect(out.status === 'needs-approval' ? undefined : out.result.errorKind).not.toBe('not-loaded');
        if (out.status !== 'needs-approval') expect(out.result.message).toContain('(opened the Coverage tools for this request)');
        expect(loadedAreasOf(move)).toEqual(['coverage']);
    });

    it('opened departments survive an ask card (a plan / approval in the same move) and clear on a new message', async () => {
        const move = beginADMove();
        await executeADTool({ tool: MORE_TOOLS_KEY, args: { areas: ['muybridge'] } }, { onPage: { page: 'develop' } });
        // the AD then makes a plan and stops at an ask card — the same move continues after the yes
        planJobFor(move, [{ tool: 'makeShotVideo', what: 'make the video' }]);
        expect(loadedAreasOf(move)).toEqual(['muybridge']);
        const muy = AD_TOOLS.find((t) => t.area === 'muybridge' && !t.reads)!.key;
        expect(describeADToolsFor('develop', loadedAreasOf(move))).toContain(`\n- ${muy}(`);
        // a second open adds, never duplicates
        await executeADTool({ tool: MORE_TOOLS_KEY, args: { areas: ['muybridge', 'sound'] } }, { onPage: { page: 'develop' } });
        expect(loadedAreasOf(move)).toEqual(['muybridge', 'sound']);
        // a new director message = a new job = nothing opened
        const next = beginADMove();
        expect(loadedAreasOf(next)).toEqual([]);
    });

    it('app-run calls (approved cards, drops, MCP) are never page-gated', () => {
        // no onPage → the gate does not apply (only the loop passes the page)
        const t = getADTool('addCoverageLine')!;
        expect(isToolShown(t, 'welcome')).toBe(false);
        expect(isToolShown(t, 'coverage')).toBe(true);
    });
});
