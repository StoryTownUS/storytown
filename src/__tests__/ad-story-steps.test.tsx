// @vitest-environment jsdom
/* t_e2b1bdad — AD story steps (logline → summary → beats → treatment → scenes).
   ONE ACTION, TWO DOORS: every AD story tool calls the SAME function the Story-tab control calls.
   The store actions are swapped for spies that also run the real action, so "same action" is proven.
   Runs through executeADTool (approval + change check), the same path the AD chat uses. */
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { AD_STORY_TOOLS } from '@/lib/assistant-director/ad-story-tools';
import { AD_VOICE } from '@/lib/assistant-director/ad-persona';
import { everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import * as storySteps from '@/lib/story-steps';
import { useProjectStore } from '@/stores/project-store';
import { useStoryStore, type StoryDocument } from '@/stores/story-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import BeatSheetEditor from '@/components/screenplay/BeatSheetEditor';
import TreatmentEditor from '@/components/screenplay/TreatmentEditor';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SEEDED: StoryDocument = {
    conceptId: 0,
    title: 'Klotho',
    beats: [
        { id: 'b1', text: 'Mara finds the thread.', linkedTreatmentIds: ['t1'] } as never,
        { id: 'b2', text: 'She pulls it and the town unravels.', linkedTreatmentIds: [] } as never,
        { id: 'b3', text: 'She sews it back at dawn.', linkedTreatmentIds: [] } as never,
    ],
    treatment: [
        { id: 't1', text: 'At dawn Mara walks the empty mill and sees a red thread.', linkedBeatIds: ['b1'] } as never,
    ],
    lastModifiedAt: 1,
};

const ACTIONS = ['addBeat', 'updateBeat', 'reorderBeats', 'deleteBeat', 'expandBeatsToTreatment',
    'addTreatmentSection', 'updateTreatmentSection', 'convertTreatmentToScene', 'convertBeatToScene'] as const;
const REAL = Object.fromEntries(ACTIONS.map((n) => [n, useStoryStore.getState()[n]])) as Record<string, (...a: unknown[]) => unknown>;
let calls: Record<string, unknown[][]>;

const run = (tool: string, args: Record<string, unknown> = {}, approved = false) =>
    executeADTool({ tool, args }, { approved });
async function done(tool: string, args: Record<string, unknown> = {}) {
    const o = await run(tool, args, true);
    if (o.status === 'needs-approval') throw new Error(`${tool}: ${o.status}`);
    return o.result;
}
const beats = () => useStoryStore.getState().document!.beats;
const lines = () => useScreenplayStore.getState().document?.lines ?? [];

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    const pid = useProjectStore.getState().project!.id;
    useStoryStore.setState({ document: { ...structuredClone(SEEDED), projectId: pid }, isHydrated: true });
    useScreenplayStore.getState().loadForProject(pid);
    calls = {};
    for (const n of ACTIONS) {
        calls[n] = [];
        useStoryStore.setState({ [n]: (...a: unknown[]) => { calls[n].push(a); return REAL[n](...a); } } as never);
    }
});

describe('AD story tools are registered', () => {
    it('all twelve are on the AD menu, the existing ones stay', () => {
        for (const k of ['setLogline', 'setSummary', 'setStoryWorld', 'addBeat', 'editBeat', 'moveBeat', 'deleteBeat',
            'beatsToTreatment', 'addTreatmentSection', 'editTreatmentSection', 'treatmentToScene', 'beatToScene',
            'ingestBeatsheet', 'landTreatment', 'addScene', 'readProject']) {
            expect(getADTool(k), k).toBeTruthy();
        }
        expect(AD_STORY_TOOLS).toHaveLength(12);
    });
});

describe('Logline / Summary / Story world — the fields\' own writers', () => {
    it('setLogline → writeStoryLogline → project-store updateConcept (what the LOGLINE field writes); the field reads it back', async () => {
        const real = useProjectStore.getState().updateConcept;
        const seen: unknown[][] = [];
        useProjectStore.setState({ updateConcept: (...a: Parameters<typeof real>) => { seen.push(a); return real(...a); } } as never);
        const r = await done('setLogline', { text: 'A seamstress must unpick her town to save it.' });
        useProjectStore.setState({ updateConcept: real } as never);
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Story → Logline/);
        expect(seen).toHaveLength(1);
        expect(seen[0][1]).toEqual({ script: 'A seamstress must unpick her town to save it.' });
        expect(storySteps.readStoryLogline()).toBe('A seamstress must unpick her town to save it.');
    });
    it('replacing a written logline asks first and says what it replaces (ADD never override)', async () => {
        await done('setLogline', { text: 'Old line.' });
        const ask = await run('setLogline', { text: 'New line.' });
        expect(ask.status).toBe('needs-approval');
        expect(ask.status === 'needs-approval' && ask.prompt).toMatch(/Old line\./);
        expect(storySteps.readStoryLogline()).toBe('Old line.');
        await done('setLogline', { text: 'New line.' });
        expect(storySteps.readStoryLogline()).toBe('New line.');
    });
    it('setSummary / setStoryWorld land in their fields', async () => {
        const s = await done('setSummary', { text: 'Mara pulls a thread.' });
        expect(s.message).toMatch(/Story → Narrative Summary/);
        expect(storySteps.readStoryNarrative()).toBe('Mara pulls a thread.');
        const w = await done('setStoryWorld', { text: 'A mill town, 1912.' });
        expect(w.message).toMatch(/Story → Story World/);
        expect(useProjectStore.getState().project!.storyWorld).toBe('A mill town, 1912.');
        const ask = await run('setSummary', { text: 'Something else.' });
        expect(ask.status === 'needs-approval' && ask.prompt).toMatch(/Mara pulls a thread/);
    });
    it('the hook\'s fields call the SAME writers (source check: one door)', async () => {
        const fs = await import('node:fs');
        const src = fs.readFileSync('src/hooks/screenplay/use-story-identity.ts', 'utf8');
        expect(src).toMatch(/writeStoryLogline\(val\)/);
        expect(src).toMatch(/writeStoryNarrative\(val\)/);
        expect(src).toMatch(/writeStoryWorld\(val\)/);
        expect(src).not.toMatch(/updateConcept\(/);
    });
    it('no project → ok:false', async () => {
        useProjectStore.setState({ project: null } as never);
        const r = await done('setLogline', { text: 'x' });
        expect(r.ok).toBe(false);
    });
});

describe('Beats — by id, the beat rows\' store actions', () => {
    it('addBeat after a beat id → story-store addBeat', async () => {
        const r = await done('addBeat', { text: 'The mayor notices.', afterBeat: 'b1' });
        expect(r.ok).toBe(true);
        expect(calls.addBeat).toEqual([['The mayor notices.', 0]]);
        expect(beats()[1].text).toBe('The mayor notices.');
        expect(r.message).toMatch(/Story → Beats/);
    });
    it('editBeat → updateBeat; moveBeat → reorderBeats; deleteBeat asks then → deleteBeat', async () => {
        expect((await done('editBeat', { beat: 'b2', text: 'She pulls hard.' })).message).toMatch(/Story → Beats/);
        expect(calls.updateBeat).toEqual([['b2', 'She pulls hard.']]);
        expect(beats().find((b) => b.id === 'b2')!.text).toBe('She pulls hard.');

        expect((await done('moveBeat', { beat: 'b3', toPosition: 1 })).ok).toBe(true);
        expect(calls.reorderBeats).toEqual([[2, 0]]);
        expect(beats().map((b) => b.id)).toEqual(['b3', 'b1', 'b2']);

        const ask = await run('deleteBeat', { beat: 'b2' });
        expect(ask.status).toBe('needs-approval');
        expect(calls.deleteBeat).toEqual([]);
        expect((await done('deleteBeat', { beat: 'b2' })).message).toMatch(/Story → Beats/);
        expect(calls.deleteBeat).toEqual([['b2']]);
        expect(beats().map((b) => b.id)).toEqual(['b3', 'b1']);
    });
    it('a beat id that is not there → ok:false, nothing changes', async () => {
        for (const [t, a] of [['editBeat', { beat: 'zz', text: 'x' }], ['moveBeat', { beat: 'zz', toPosition: 1 }],
            ['addBeat', { text: 'x', afterBeat: 'zz' }], ['beatToScene', { beat: 'zz' }]] as const) {
            const r = await done(t, a);
            expect(r.ok, t).toBe(false);
        }
        expect(beats()).toHaveLength(3);
        expect((await done('moveBeat', { beat: 'b1', toPosition: 9 })).ok).toBe(false);
    });
});

describe('Treatment — the treatment rows\' store actions', () => {
    it('beatsToTreatment → expandBeatsToTreatment (default: beats not yet expanded)', async () => {
        const r = await done('beatsToTreatment');
        expect(r.ok).toBe(true);
        expect(calls.expandBeatsToTreatment).toEqual([[['b2', 'b3']]]);
        expect(useStoryStore.getState().document!.treatment).toHaveLength(2);
        expect(r.message).toMatch(/Story → Treatment/);
    });
    it('addTreatmentSection / editTreatmentSection', async () => {
        const a = await done('addTreatmentSection', { text: 'Night falls on the mill.' });
        expect(a.message).toMatch(/Story → Treatment/);
        expect(calls.addTreatmentSection).toEqual([['Night falls on the mill.']]);
        const e = await done('editTreatmentSection', { section: 't1', text: 'Dawn. The mill.' });
        expect(e.ok).toBe(true);
        expect(calls.updateTreatmentSection).toEqual([['t1', 'Dawn. The mill.']]);
        expect((await done('editTreatmentSection', { section: 'nope', text: 'x' })).ok).toBe(false);
    });
});

describe('Scenes — beat / treatment → a scene at the end of the script (one shared insert)', () => {
    it('treatmentToScene: section marked, scene heading + action at the end of the script, project scene made', async () => {
        useScreenplayStore.getState().updateLines([
            { id: 'L1', type: 'scene-heading', text: 'EXT. MILL - NIGHT' }, { id: 'L2', type: 'action', text: 'Wind.' },
        ], 'editor');
        // H-RUN-16: no known place in the words → the AD asks (nothing changed), never a "[LOCATION]" heading
        const asked = await done('treatmentToScene', { section: 't1' });
        expect(asked.ok).toBe(false);
        expect(asked.message).toMatch(/Where does this scene happen/);
        expect(calls.convertTreatmentToScene).toEqual([]);
        const r = await done('treatmentToScene', { section: 't1', place: 'the mill' });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/end of the script/);
        const HEAD = 'INT. THE MILL - DAY';
        expect(calls.convertTreatmentToScene).toEqual([['t1', HEAD]]);
        expect(useStoryStore.getState().document!.treatment[0].linkedSceneHeading).toBe(HEAD);
        const ls = lines();
        expect(ls.slice(0, 2).map((l) => l.id)).toEqual(['L1', 'L2']); // nothing already written changed
        expect(ls[2]).toMatchObject({ type: 'scene-heading', text: HEAD });
        expect(ls[3]).toMatchObject({ type: 'action', text: 'At dawn Mara walks the empty mill and sees a red thread.' });
        expect(useProjectStore.getState().project!.scenes.some((s) => s.heading === HEAD)).toBe(true);
    });
    it('beatToScene: the beat is the scene\'s action line and the beat is linked to it', async () => {
        const r = await done('beatToScene', { beat: 'b2', place: 'the town square' });
        expect(r.ok).toBe(true);
        expect(calls.convertBeatToScene.length).toBe(1);
        expect(calls.convertBeatToScene[0][0]).toBe('b2');
        const ls = lines();
        const h = ls.find((l) => l.type === 'scene-heading')!;
        expect(ls[ls.indexOf(h) + 1]).toMatchObject({ type: 'action', text: 'She pulls it and the town unravels.' });
        expect(beats().find((b) => b.id === 'b2')!.linkedSceneIds).toEqual([h.id]);
    });
    it('both go through ONE insert function, and the rows\' buttons call the SAME functions', async () => {
        const fs = await import('node:fs');
        const lib = fs.readFileSync('src/lib/story-steps.ts', 'utf8');
        expect(lib.match(/return insertSceneIntoScript\(/g)).toHaveLength(2);
        const tools = fs.readFileSync('src/lib/assistant-director/ad-story-tools.ts', 'utf8');
        expect(tools).toMatch(/await convertTreatmentSectionToScene\(id, placeArg\(args\.place\)\)/);
        expect(tools).toMatch(/await convertBeatToSceneInScript\(id, placeArg\(args\.place\)\)/);
        expect(fs.readFileSync('src/components/screenplay/TreatmentEditor.tsx', 'utf8')).toMatch(/await convertTreatmentSectionToScene\(sectionId\)/);
        expect(fs.readFileSync('src/components/screenplay/BeatSheetEditor.tsx', 'utf8')).toMatch(/await convertBeatToSceneInScript\(beatId\)/);
    });
});

describe('Story-tab buttons run the same functions (mounted)', () => {
    let root: Root | null = null;
    afterEach(() => { act(() => { root?.unmount(); }); root = null; document.body.innerHTML = ''; });
    const mount = (el: React.ReactElement) => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root!.render(el); });
        return host;
    };
    const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); });
    it('beat row "Convert to Scene" → convertBeatToScene + scene in the script', async () => {
        const host = mount(<BeatSheetEditor conceptId={0} />);
        const btn = [...host.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Convert to Scene');
        expect(btn.length).toBeGreaterThan(0);
        // full-page view shows actions for the selected beat: select beat b2 first
        act(() => { host.querySelectorAll<HTMLElement>('.ws-beat-card')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        const b = [...host.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Convert to Scene')!;
        act(() => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await flush();
        expect(calls.convertBeatToScene.length).toBe(1);
        expect(lines().some((l) => l.type === 'action' && l.text === useStoryStore.getState().document!.beats.find((x) => x.id === calls.convertBeatToScene[0][0])!.text)).toBe(true);
    });
    it('treatment "Convert to Scene" → scene lands in the script (not just a mark)', async () => {
        const host = mount(<TreatmentEditor conceptId={0} />);
        const b = [...host.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Convert to Scene');
        expect(b).toBeTruthy();
        act(() => { b!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
        await flush();
        // the button with no known place keeps the placeholder for the writer to fill (H-RUN-16: the AD asks instead)
        expect(calls.convertTreatmentToScene).toEqual([['t1', storySteps.CONVERTED_SCENE_HEADING]]);
        expect(lines().some((l) => l.text === 'At dawn Mara walks the empty mill and sees a red thread.')).toBe(true);
    });
});

describe('readProject lists the story by id', () => {
    it('logline, summary, beats (id, text, linked), treatment (id, text, linked)', async () => {
        await done('setLogline', { text: 'Thread.' });
        const r = await done('readProject');
        const story = (r.data as { project: { story: { logline: string; beats: { id: string; text: string; inTreatment: boolean }[]; treatment: { id: string }[] } } }).project.story;
        expect(story.logline).toBe('Thread.');
        expect(story.beats.map((b) => [b.id, b.inTreatment])).toEqual([['b1', true], ['b2', false], ['b3', false]]);
        expect(story.treatment.map((s) => s.id)).toEqual(['t1']);
    });
});

describe('Persona: guided order, never refuse', () => {
    it('has the order and "never refuse"', () => {
        expect(AD_PERSONA_BASE).toMatch(/1 Logline · 2 Summary · 3 Beats · 4 Treatment.*5 Scenes · 6 Script/);
        expect(AD_PERSONA_BASE).toMatch(/never refuse/);
        expect(AD_PERSONA_BASE).toMatch(/ONE sentence/);
        expect(AD_PERSONA_BASE).toMatch(/Story → Logline/);
    });
});
