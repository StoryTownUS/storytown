// @vitest-environment jsdom
/* AD-F12 (Axon live, Ship Test 6) — "Make a new empty project called Ship Test 6 for this script" + a pasted
   3-scene script → createProject OK → "Bring it in" → importScreenplay said "I don't have "Pasted text" anymore":
   the paste door held only the reader words, never a File. Then the AD fell back to a word-for-word import and
   got 1 scene instead of 3. Now a paste is held exactly like a dropped file (a text File under its name), through
   the REAL importer (no mock): 3 scenes with their headings, still found after createProject, and two pastes
   are "Pasted text" and "Pasted text 2" (never one silently over the other). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(async () => []), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { documentTurns } from '@/lib/assistant-director/ad-paste-door';
import { importScreenplay, clearDroppedFiles, droppedFileNames } from '@/lib/assistant-director/ad-script-tools';
import { clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';

const SCRIPT = `INT. ROOFTOP - NIGHT

MAYA (30s) stands at the edge, city lights below.

MAYA
You think they saw us?

EXT. STREET - DAWN

Maya walks past a closed bakery.

INT. BAKERY - DAY

The baker unlocks the door. Maya steps in.`;
const OTHER = `INT. CAR - NIGHT

Joe waits, engine running.

EXT. PIER - DAWN

Gulls.`;
const HEADINGS = ['INT. ROOFTOP - NIGHT', 'EXT. STREET - DAWN', 'INT. BAKERY - DAY'];

const chat = () => useADConversationStore.getState();
const headings = () => (useScreenplayStore.getState().document?.lines ?? [])
    .filter((l) => l.type === 'scene-heading').map((l) => l.text.trim());

beforeEach(() => {
    __resetADJobs(); __resetADSteps(); clearDroppedText(); clearDroppedFiles();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Old Film');
    useScreenplayStore.getState().reset?.();
    useADConversationStore.setState({ byProject: {}, turns: [], activeProjectId: null, pending: null });
    chat().syncProject(useProjectStore.getState().project!.id);
});

describe('AD-F12 · a pasted script is held like a dropped file', () => {
    it('paste → importScreenplay("Pasted text") lands 3 scenes with their headings (real importer)', async () => {
        const turns = documentTurns('Pasted text', SCRIPT);
        expect(turns[0].content).toBe('📄 Pasted text');
        const res = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(res.message).not.toMatch(/anymore/);
        expect(res.ok).toBe(true);
        expect(headings()).toEqual(HEADINGS);
        expect(useProjectStore.getState().project!.scenes.map((s) => s.heading)).toEqual(HEADINGS);
        expect((res.data as { sceneHeadings: string[] }).sceneHeadings).toEqual(HEADINGS);
    });

    it('after createProject the pasted script is still found and lands in the NEW project', async () => {
        for (const t of documentTurns('Pasted text', SCRIPT)) chat().addTurn(t);
        chat().addTurn({ role: 'user', content: 'Make a new empty project called Ship Test 6 for this script' });
        const old = useProjectStore.getState().project!.id;
        const move = beginADMove();
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Ship Test 6' } }, { approved: true });
        endADMove(move);
        expect(o.status === 'done' && o.result.ok).toBe(true);
        expect(o.status === 'done' && o.result.message).toContain('"Pasted text"');
        const now = useProjectStore.getState().project!;
        expect(now.id).not.toBe(old);
        const res = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(res.ok).toBe(true);
        expect(useProjectStore.getState().project!.id).toBe(now.id);
        expect(headings()).toEqual(HEADINGS);
    });

    it('a script pasted IN the new-project message is held too (the carry), under the name the AD is told', async () => {
        chat().addTurn({ role: 'user', content: `Make a new empty project called Ship Test 7 for this script:\n\n${SCRIPT}` });
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Ship Test 7' } }, { approved: true });
        expect(o.status === 'done' && o.result.ok).toBe(true);
        expect(o.status === 'done' && o.result.message).toContain('"Pasted text"');
        const res = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(res.ok).toBe(true);
        expect(headings()).toEqual(HEADINGS);
    });

    it('two pastes in one session are "Pasted text" and "Pasted text 2" — never one over the other', async () => {
        const a = documentTurns('Pasted text', SCRIPT);
        const b = documentTurns('Pasted text', OTHER);
        expect(a[0].content).toBe('📄 Pasted text');
        expect(b[0].content).toBe('📄 Pasted text 2');
        expect(b[2].content).toContain('Pasted text 2');
        expect(droppedFileNames()).toEqual(['Pasted text', 'Pasted text 2']);
        const first = await importScreenplay.run({ fileName: 'Pasted text' });
        expect(first.ok).toBe(true);
        expect(headings()).toEqual(HEADINGS);
        const second = await importScreenplay.run({ fileName: 'Pasted text 2' });
        expect(second.ok).toBe(true);
        expect(headings()).toEqual(['INT. CAR - NIGHT', 'EXT. PIER - DAWN']);
    });

    it('the same script pasted again keeps its one name (no copy)', () => {
        documentTurns('Pasted text', SCRIPT);
        const again = documentTurns('Pasted text', SCRIPT);
        expect(again[0].content).toBe('📄 Pasted text');
        expect(droppedFileNames()).toEqual(['Pasted text']);
    });

    it('a real dropped file keeps its own name and stays the original file', async () => {
        const f = new File([SCRIPT], 'Ship.fountain', { type: 'text/plain' });
        const turns = documentTurns('Ship.fountain', SCRIPT, undefined, f);
        expect(turns[0].content).toBe('📄 Ship.fountain');
        expect(droppedFileNames()).toEqual(['Ship.fountain']);
    });
});
