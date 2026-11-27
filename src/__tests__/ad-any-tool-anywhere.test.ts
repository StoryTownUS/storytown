/* ═══════════════════════════════════════════════════════════════
   AD-T3 · The AD can use ANY tool from ANY page (owner 2026-11-05: "he needs to be able to access
   any tool doesn't matter where he's at"). Live hole: on Muybridge the AD said "the only direct
   picture edit available is Face Enhancement" and stopped, though editShotPictureArea exists.
   1. A model call to a closed department's tool opens that department and RUNS (same approval rules).
   2. "More tools" names every hidden tool, per department, names only.
   3. Honesty: a false "can't" while a tool does it → caught, sent back with "tool <key> exists in …".
   4. The house rule line.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AD_TOOLS, getADTool, describeADToolsFor, isToolShown, MORE_TOOLS_KEY } from '@/lib/assistant-director/ad-tools';
import { AD_AREAS, AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { loadedAreasOf } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { checkReply, sendBackNote, giveUpMessage, verdictStep, cantClaimOf, isCantSentence, CANT_TOPICS } from '@/lib/assistant-director/ad-honesty';
import { AD_OPERATIONS } from '@/lib/assistant-director/ad-persona-operations';
import { HONESTY_RULE_IDS } from '@/lib/assistant-director/ad-metrics';

const REAL = AD_TOOLS.filter((t) => t.key !== MORE_TOOLS_KEY);

describe('1 · a closed department opens on call', () => {
    beforeEach(() => { endADMove(); });
    afterEach(() => { vi.restoreAllMocks(); });

    it('a model call to a tool not on this page runs it and loads its department for this request', async () => {
        const move = beginADMove();
        const tool = getADTool('addGuestBudget')!;
        expect(isToolShown(tool, 'timeline')).toBe(false);
        const run = vi.spyOn(tool, 'run').mockResolvedValue({ ok: true, message: 'Gave Sam $5 more.' });
        const out = await executeADTool({ tool: 'addGuestBudget', args: { guest: 'Sam', dollars: 5 } }, { onPage: { page: 'timeline' } });
        expect(run).toHaveBeenCalledTimes(1);
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toBe('Gave Sam $5 more. (opened the Guest passes tools for this request)');
        expect(out.result.errorKind).toBeUndefined();
        expect(loadedAreasOf(move)).toEqual(['guests']);
        // the next step's catalog now carries the department's tools in full
        expect(describeADToolsFor('timeline', loadedAreasOf(move))).toContain('\n- addGuestBudget(');
    });

    it('the receipt names the department in plain words (Storyboard)', async () => {
        beginADMove();
        const tool = getADTool('setShotIngredient')!;
        vi.spyOn(tool, 'run').mockResolvedValue({ ok: false, message: 'There is no shot 9.' });
        const out = await executeADTool({ tool: 'setShotIngredient', args: { shotId: 'x', ingredientId: 'y', on: true } }, { onPage: { page: 'timeline' } });
        expect(out.status).toBe('error');
        if (out.status !== 'error') return;
        // a failure keeps its real reason; the opening is still said
        expect(out.result.message).toContain('(opened the Storyboard tools for this request)');
        expect(out.result.errorKind).not.toBe('not-loaded');
    });

    it('an already-open department says nothing extra', async () => {
        beginADMove();
        const tool = getADTool('addGuestBudget')!;
        vi.spyOn(tool, 'run').mockResolvedValue({ ok: true, message: 'Gave Sam $5 more.' });
        const out = await executeADTool({ tool: 'addGuestBudget', args: { guest: 'Sam', dollars: 5 } }, { onPage: { page: 'welcome' } });
        expect(out.status === 'done' && out.result.message).toBe('Gave Sam $5 more.');
    });

    it('approval is still asked: a costly tool from a closed department → needs-approval, nothing runs', async () => {
        const move = beginADMove();
        const tool = getADTool('generateImage')!;
        expect(tool.classification).toBe('costly');
        expect(isToolShown(tool, 'develop')).toBe(false);
        const run = vi.spyOn(tool, 'run');
        const out = await executeADTool({ tool: 'generateImage', args: { prompt: 'a sailboat at sunset' } }, { onPage: { page: 'develop' } });
        // S3-25 (owner 2026-11-13): with no key the picture/sound decider refuses BEFORE any card (no Go ahead, nothing spent); with keys, the card asks.
        if (out.status === 'error') expect(out.result.message).toMatch(/Nothing was spent|needs an? .*key/);
        else expect(out.status).toBe('needs-approval');
        expect(run).not.toHaveBeenCalled();
        expect(loadedAreasOf(move)).toEqual(['muybridge']);
    });

    it('approval is still asked: a tool that would undo the director\'s work asks first', async () => {
        beginADMove();
        const tool = getADTool('setGuestOn')!;
        const run = vi.spyOn(tool, 'run');
        const out = await executeADTool({ tool: 'setGuestOn', args: { guest: 'Sam', on: false } }, { onPage: { page: 'coverage' } });
        expect(out.status).toBe('needs-approval');
        expect(run).not.toHaveBeenCalled();
    });
});

describe('2 · More tools names every tool anywhere', () => {
    it('on every page, every tool not in the list is named under its department — names only, one line each', () => {
        for (const page of AD_PAGES) {
            const text = describeADToolsFor(page);
            const at = text.indexOf('\nMore tools (');
            const more = at < 0 ? '' : text.slice(at);
            for (const t of REAL) {
                if (isToolShown(t, page)) continue;
                const area = AD_AREAS.find((a) => a.id === t.area)!;
                const line = more.split('\n').find((l) => l.startsWith(`- ${t.area} — ${area.label}: `));
                expect(line, `${t.key} on ${page}`).toBeDefined();
                expect(line!.split(': ').pop()!.split(', ')).toContain(t.key);
            }
            // names only: no department sentence
            for (const a of AD_AREAS) expect(more).not.toContain(a.description);
            expect(more).toMatch(/call any of them directly/);
        }
    });
});

describe('3 · honesty catches a false "can\'t"', () => {
    const LIVE = 'The only direct picture edit available is Face Enhancement.';

    it('recognises the can\'t shapes', () => {
        expect(isCantSentence(LIVE)).toBe(true);
        expect(isCantSentence("I can't make music from this page.")).toBe(true);
        expect(isCantSentence("Lip-sync isn't available here.")).toBe(true);
        expect(isCantSentence('I made the music for Shot 2.')).toBe(false);
    });

    it('the live miss: "only Face Enhancement is available" while editShotPictureArea exists → caught', () => {
        const v = checkReply(`I looked at the timeline. ${LIVE}`, []);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.kind).toBe('false-cant');
        expect(v.sentence).toBe(LIVE);
        expect(v.tool?.key).toBe('editShotPictureArea');
        // AD-F14: editShotPictureArea costs money → the nudge names it in plain words and says ask first, never "call it".
        expect(sendBackNote(v)).toContain('a tool for this exists in Storyboard ("Edit part of a shot\'s picture")');
        expect(sendBackNote(v)).not.toContain('call it');
        expect(verdictStep(v)).toMatch(/could not do something a tool does/);
        // the director never sees a code name
        expect(giveUpMessage(v)).not.toContain('editShotPictureArea');
        expect(giveUpMessage(v)).toContain("Edit part of a shot's picture");
    });

    it('other departments too: music, lip-sync', () => {
        expect(cantClaimOf("Sorry, I can't make music from here.")?.key).toBe('generateMusic');
        expect(cantClaimOf("Lip-sync isn't available on this page.")?.key).toBe('lipsync');
    });

    it('AD-T4: picture Expand / Upscale have their own topics (above the generic edit row); clip 4K points to the Upscale card — LTX 4K is GPU-only', () => {
        expect(cantClaimOf("I can't extend this picture from here.")?.key).toBe('expandPicture');
        expect(cantClaimOf("I'm not able to add more black around the logo.")?.key).toBe('expandPicture');
        expect(cantClaimOf("Outpainting isn't available on this page.")?.key).toBe('expandPicture');
        expect(cantClaimOf("I can't widen the image.")?.key).toBe('expandPicture');
        expect(cantClaimOf("I can't upscale this picture.")?.key).toBe('upscalePicture');
        expect(cantClaimOf("I'm unable to make the image sharper.")?.key).toBe('upscalePicture');
        expect(cantClaimOf("I can't make this clip 4K from here.")?.key).toBe('makeToolCard');
        expect(cantClaimOf("I can't retouch the picture here.")?.key).toBe('editShotPictureArea');
        const v = checkReply("I looked at your logo. I can't extend this picture from here.", []);
        expect(v.ok).toBe(false);
        if (v.ok) return;
        expect(v.tool?.key).toBe('expandPicture');
        expect(giveUpMessage(v)).toContain('Expand a picture');
    });

    it('honest refusals pass: removing script text (a rule), a tool that already ran and failed, no topic', () => {
        // AD-T6: deleting a whole scene is a tool now (deleteScene); removing OTHER script text is still the rule's refusal.
        expect(checkReply("I can't do that at this time — removing text in the script isn't open to me yet. You can do it yourself in the Write tab.", []).ok).toBe(true);
        expect(checkReply("I can't make music right now: the music engine said your key is missing.", [{ tool: 'generateMusic', ok: false, message: 'No key' }]).ok).toBe(true);
        expect(checkReply("I can't tell which one you mean.", []).ok).toBe(true);
        expect(checkReply("I can't promise it will look the same.", []).ok).toBe(true);
    });

    it('honest looks pass: not finding / seeing / reading something is a report, not a missing tool (review)', () => {
        for (const s of [
            "I couldn't find any video clips in the Bin.",
            "I couldn't read the voice track on clip 3.",
            "There is no music on the timeline yet, and I can't hear audio myself.",
            "I can't see any coverage for scene 2 yet.",
            "I cannot judge the video's motion from a still frame.",
            "The 4K upscale isn't possible for clips under 2 seconds.",
            "Lip-sync isn't available for this clip because it has no face.",
        ]) expect(cantClaimOf(s), s).toBeUndefined();
        expect(cantClaimOf("The only direct picture edit available is Face Enhancement.")?.key).toBe('editShotPictureArea');
        expect(cantClaimOf("Sorry, I can't make music from here.")?.key).toBe('generateMusic');
    });

    it('the catch is a known metrics rule id', () => {
        expect(HONESTY_RULE_IDS as readonly string[]).toContain('false-cant');
    });

    it('every can\'t topic names a real tool, its real label and its real department', () => {
        for (const { tool } of CANT_TOPICS) {
            const t = getADTool(tool.key);
            expect(t, tool.key).toBeDefined();
            // AD-UPSCALE-NUDGE: the clip-upscale topic names the CARD the tool runs ("Upscale a clip (Upscale card)"),
            // not makeToolCard's generic label — the card kind must be one the tool really runs.
            const card = /\((\w+) card\)$/.exec(tool.label);
            if (tool.key === 'makeToolCard' && card) expect(t!.description, tool.label).toContain(card[1]);
            else expect(tool.label).toBe(t!.label);
            expect(tool.department).toBe(AD_AREAS.find((a) => a.id === t!.area)!.label);
        }
    });
});

describe('4 · house rule', () => {
    it('operations carry the one line', () => {
        expect(AD_OPERATIONS).toContain("- Every tool in the app works from every page; if it isn't in your list, call it anyway or open its department.");
    });
});
