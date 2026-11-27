// @vitest-environment jsdom
/* AD-F6 (★3, v2.8 ship test) — "Make a new project called X, then bring this script in: <script>". The AD's
   createProject swapped the project, but the AD chat is per project and only switched later (a React effect),
   so the pasted script stayed in the OLD project's chat: step 2 found no document and the AD asked to paste
   again. Now the ONE New-project door (lib/project-open startNewProject) switches the chat at once, and the AD's
   createProject carries the director's request (with its document) into the new project's chat. The old
   project's chat is never touched. The Project menu (no carry) is unchanged. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(async () => []), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { startNewProject } from '@/lib/project-open';
import { carryForNewProject } from '@/lib/assistant-director/ad-project-tools';
import { clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { documentNote } from '@/lib/assistant-director/ad-loop';
import { jobOf, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';

const SCRIPT = [
    'INT. KITCHEN - NIGHT',
    '',
    'Mara pours coffee. The phone rings.',
    '',
    'MARA',
    'Not tonight.',
    '',
    'EXT. STREET - NIGHT',
    '',
    'Rain. A car idles under the lamp.',
    '',
    'INT. CAR - CONTINUOUS',
    '',
    'Joe waits, engine running.',
].join('\n');
const ASK = `Make a new empty project called Ship Test 4, then bring this script in:\n\n${SCRIPT}`;

const chat = () => useADConversationStore.getState();

beforeEach(() => {
    __resetADJobs(); __resetADSteps(); clearDroppedText();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Old Film');
    useADConversationStore.setState({ byProject: {}, turns: [], activeProjectId: null, pending: null });
    chat().syncProject(useProjectStore.getState().project!.id);
});

describe('AD-F6: the script follows the AD into the project it makes', () => {
    it('createProject + import plan → the new project chat has the request and the import step finds the document', async () => {
        const A = useProjectStore.getState().project!;
        chat().addTurn({ role: 'user', content: ASK });
        const aBefore = JSON.stringify(chat().byProject[A.id]);
        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: [
            { tool: 'createProject', what: 'make the project Ship Test 4' },
            { tool: 'ingestDocument', what: 'bring in the pasted screenplay' },
        ] } });
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Ship Test 4' } }, { approved: true });
        expect(o.status === 'done' && o.result.ok).toBe(true);
        const B = useProjectStore.getState().project!;
        expect(B.id).not.toBe(A.id);
        // the chat switched NOW (not later in a React effect)
        expect(chat().activeProjectId).toBe(B.id);
        const bTurns = chat().byProject[B.id] ?? [];
        expect(bTurns.some((t) => t.role === 'user' && !t.hidden && t.content.includes('INT. KITCHEN'))).toBe(true);
        expect(chat().turns).toEqual(bTurns);
        // the old project's chat is untouched (its turn is still there, same place)
        expect(JSON.stringify(chat().byProject[A.id])).toBe(aBefore);
        // the job carries on: the same director message, its plan, step 1 done, step 2 next
        expect(jobOf(move)!.steps.map((s) => s.state)).toEqual(['done', 'not-started']);
        // the import step finds the document (the same reader the paste door fills)
        const map = await executeADTool({ tool: 'scriptMap', args: { from: 'dropped' } });
        endADMove();
        expect(map.status === 'done' && map.result.ok).toBe(true);
        expect(map.status === 'done' && map.result.message).not.toMatch(/No document has been dropped/);
        expect(map.status === 'done' && JSON.stringify(map.result.data)).toMatch(/KITCHEN/);
        // the result tells the AD the script came along (so it goes on with the next step)
        expect(o.status === 'done' && o.result.message).toMatch(/^Made and opened Ship Test 4\..*script.*came along/i);
    });

    it('a dropped document (its hidden note) comes along too', async () => {
        chat().addTurn({ role: 'user', content: '📄 Ship.fountain' });
        chat().addTurn({ role: 'assistant', content: '', step: 'Read “Ship.fountain”' });
        chat().addTurn({ role: 'user', hidden: true, content: documentNote('Ship.fountain', SCRIPT) });
        chat().addTurn({ role: 'user', content: 'make a new project for this' });
        const carry = carryForNewProject(chat().turns);
        expect(carry.some((t) => t.hidden && t.content.includes('INT. KITCHEN'))).toBe(true);
        expect(carry.some((t) => t.content === 'make a new project for this')).toBe(true);
        expect(carry[0].content).toBe('📄 Ship.fountain');
    });

    it('a plain "make a new project" carries nothing: the new project opens empty (welcome as before)', async () => {
        chat().addTurn({ role: 'user', content: 'make a new project called Notes' });
        expect(carryForNewProject(chat().turns)).toEqual([]);
        await executeADTool({ tool: 'createProject', args: { name: 'Notes' } }, { approved: true });
        const B = useProjectStore.getState().project!;
        expect(chat().activeProjectId).toBe(B.id);
        expect(chat().byProject[B.id] ?? []).toEqual([]);
    });

    it('the Project menu door (no carry) switches the chat to an empty new project', async () => {
        const A = useProjectStore.getState().project!;
        chat().addTurn({ role: 'user', content: ASK });
        const made = await startNewProject('C');
        expect(chat().activeProjectId).toBe(made.id);
        expect(chat().turns).toEqual([]);
        expect(chat().byProject[A.id]).toHaveLength(1);
    });
});
