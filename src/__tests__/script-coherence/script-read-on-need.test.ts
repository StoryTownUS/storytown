// @vitest-environment jsdom
/* LOCK (owner 2026-11-27, script-read-on-need): "It should not be running automatically every time I pause writing …
   there'll be thousands of calls. It only runs once the page is saved, or you're out of the page, or there was a change.
   If I write three words and stop, then what?" → the automatic script read runs ONLY on: the screenplay's save, leaving
   Write, the end of an AD job that changed lines (script-read-locks 2026-11-30: opening a page no longer reads).
   It sends ONLY the scenes whose words changed (one call per scene), on the MIDDLE tier ('technical-script-auto');
   the director's own reads keep the top tier. */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/develop' }));

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { parseScreenplayTextToLines, type ScreenplayLine } from '@/lib/screenplay-model';
import { readIfScriptChanged, readTechnicalScript, _setTechPostForTests, _setReadAskForTests, type TechPost } from '@/lib/technical-script/run';
import { useAutoScriptRead } from '@/hooks/use-auto-script-read';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import { TASK_DISPLAY_NAMES } from '@/lib/llm/llmPricing';
import { getModelTier } from '@/lib/llm/model-tiers';
import { techModelPick, techTaskOf, TECH_AUTO_TASK, TECH_TASK } from '@/lib/technical-script/server';

const SRC = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(SRC, p), 'utf8');

/** A fake model: one technical line per action line, real ids (what the route returns after its lock). */
const calls: Array<{ heading: string; auto?: true; lines: number }> = [];
const fakePost: TechPost = async ({ lines, auto }) => {
    const scenes: Array<{ sceneHeadingLineId: string; lines: Array<{ kind: 'action'; text: string; sourceLineIds: string[]; presence: Record<string, never> }> }> = [];
    for (const l of lines) {
        if (l.type === 'scene-heading') scenes.push({ sceneHeadingLineId: l.id, lines: [] });
        else if (l.type === 'action' && scenes.length) scenes[scenes.length - 1].lines.push({ kind: 'action', text: l.text, sourceLineIds: [l.id], presence: {} });
    }
    calls.push({ heading: lines.find((l) => l.type === 'scene-heading')?.text ?? '', auto, lines: lines.length });
    return { answer: { entities: [], scenes }, model: 'fake', provider: 'fake' };
};

const TEN = Array.from({ length: 10 }, (_, i) => `INT. ROOM ${i + 1} - DAY\n\nA lamp flickers in room ${i + 1}.\n`).join('\n');
const edit = (find: string, to: string) => useScreenplayStore.getState().updateLines(
    useScreenplayStore.getState().document!.lines.map((l: ScreenplayLine) => (l.text === find ? { ...l, text: to } : l)));

describe('script-read-on-need — only the changed scenes, on the middle tier', () => {
    it('first read = whole; 2 of 10 changed → 2 calls with those scenes; same words → 0 calls', async () => {
        _setTechPostForTests(fakePost);
        _setReadAskForTests(async () => true); // script-read-locks lock 4: the director says Go ahead (script-read-locks.test.ts tests Not now)
        useProjectStore.getState().newProject('Ten rooms');
        useScreenplayStore.getState().reset?.();
        useScreenplayStore.getState().updateLines(parseScreenplayTextToLines(TEN));

        calls.length = 0;
        const first = await readIfScriptChanged();
        expect(first?.ok, first?.message).toBe(true);
        expect(calls).toHaveLength(1); // the first read of a script = the whole read
        expect(calls[0].auto).toBe(true);
        expect(useProjectStore.getState().project!.scriptReadScenes).toHaveLength(10);

        edit('A lamp flickers in room 3.', 'A lamp dies in room 3.');
        edit('A lamp flickers in room 7.', 'A lamp dies in room 7.');
        calls.length = 0;
        const second = await readIfScriptChanged();
        expect(second?.ok, second?.message).toBe(true);
        expect(calls.map((c) => c.heading)).toEqual(['INT. ROOM 3 - DAY', 'INT. ROOM 7 - DAY']);
        expect(calls.every((c) => c.auto === true)).toBe(true);
        const p = useProjectStore.getState().project!;
        const room3 = [...p.scenes].sort((a, b) => a.order - b.order)[2];
        expect(room3.techLines?.some((t) => /dies in room 3/.test(t.text ?? ''))).toBe(true);

        calls.length = 0;
        expect(await readIfScriptChanged()).toBeNull();
        expect(calls).toHaveLength(0);

        // a NEW scene = the whole read again
        useScreenplayStore.getState().updateLines(parseScreenplayTextToLines(`${TEN}\nINT. ROOM 11 - DAY\n\nA new lamp.\n`));
        calls.length = 0;
        await readIfScriptChanged();
        expect(calls).toHaveLength(1);
        expect(calls[0].lines).toBeGreaterThan(20);
    });

    it('a read the director starts = no auto flag (top tier)', async () => {
        _setTechPostForTests(fakePost);
        calls.length = 0;
        const scene = useProjectStore.getState().project!.scenes[0];
        await readTechnicalScript({ sceneId: scene.id });
        await readTechnicalScript();
        expect(calls).toHaveLength(2);
        expect(calls.every((c) => c.auto === undefined)).toBe(true);
    });

    it('auto = standard tier, director = flagship; Usage names the automatic read apart', () => {
        expect(TASK_TIERS[TECH_AUTO_TASK]).toBe('standard');
        expect(TASK_TIERS[TECH_TASK]).toBe('flagship');
        expect(TASK_DISPLAY_NAMES[TECH_AUTO_TASK]).toBe('Script read (automatic)');
        expect(techTaskOf({ auto: true })).toBe(TECH_AUTO_TASK);
        expect(techTaskOf({})).toBe(TECH_TASK);
        const keys = { openaiKey: 'sk-test', anthropicKey: 'sk-ant-test' };
        expect(getModelTier(techModelPick(keys, undefined, TECH_AUTO_TASK)!.model)).toBe('standard');
        expect(getModelTier(techModelPick(keys, undefined)!.model)).toBe('flagship');
    });

    it('three words + a pause = 0 calls (the hook mounted, a minute passes)', async () => {
        vi.useFakeTimers();
        try {
            _setTechPostForTests(fakePost);
            const host = document.createElement('div');
            const root = createRoot(host);
            function Shell() { useAutoScriptRead(true); return null; }
            await act(async () => { root.render(createElement(Shell)); });
            calls.length = 0;
            edit('A lamp flickers in room 1.', 'A lamp flickers in room 1. She sits down.');
            await act(async () => { vi.advanceTimersByTime(120_000); });
            expect(calls).toHaveLength(0);
            await act(async () => { root.unmount(); });
        } finally { vi.useRealTimers(); _setTechPostForTests(null); }
    });
});

describe('script-read-on-need — the triggers (grep lock)', () => {
    const hook = read('hooks/use-auto-script-read.ts');
    it('no typing-idle timer in the auto-read hook or the run', () => {
        expect(hook).not.toMatch(/setTimeout|setInterval|\.subscribe\(/);
        expect(read('lib/technical-script/run.ts')).not.toMatch(/AUTO_READ_IDLE_MS|setTimeout/);
    });
    it('triggers = exactly save / leave Write / AD job end (script-read-locks lock 3: opening a page is never one)', () => {
        expect(hook).toMatch(/export type AutoReadTrigger = 'save' \| 'leave-write' \| 'ad-job-end';/);
        expect(read('components/ScreenplayEditor.tsx')).toMatch(/readScriptNow\('save'\)/);
        expect(read('lib/assistant-director/use-assistant-director.ts')).toMatch(/readScriptNow\('ad-job-end'\)/);
        expect(read('app/(pipeline)/layout.tsx')).not.toMatch(/useAutoScriptRead\([^;]*pathname === '\/storyboard'/);
        // the one caller of the automatic read is the hook file
        expect(hook).toMatch(/readIfScriptChanged\(\)/);
    });
});
