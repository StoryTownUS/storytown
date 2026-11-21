// @vitest-environment jsdom
/* AD-F7 — a pasted script was squashed onto one line unless the project was empty. The AD box is a one-line
   <input>: only the WELCOME sent a pasted script down the paste door (routeDocumentText); mid-conversation the
   script landed in the box, every line break gone, so the import mangled it and AD-F6's carry never saw a
   document. Now a pasted document goes through the SAME paste door on ANY screen, with its line breaks; what the
   director already typed in the box goes along with it (like a drop + a message); a short paste stays in the box. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(async () => []), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { takePaste } from '@/components/assistant-director/ad-paste';
import { documentTurns } from '@/lib/assistant-director/ad-paste-door';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { carryForNewProject } from '@/lib/assistant-director/ad-project-tools';
import { clearDroppedText } from '@/lib/assistant-director/ad-reading-tools';
import { jobOf, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove, __resetADSteps } from '@/lib/undo/ad-step-undo';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';

const ROOT = join(__dirname, '..', '..');
const overlaySrc = readFileSync(join(ROOT, 'src/components/assistant-director/AssistantDirectorOverlay.tsx'), 'utf8');
const hookSrc = readFileSync(join(ROOT, 'src/lib/assistant-director/use-assistant-director.ts'), 'utf8');

const SCRIPT = [
    'INT. KITCHEN - NIGHT',
    '',
    'Mara pours coffee. The phone rings. She lets it ring, watching the rain run down the window.',
    '',
    'MARA',
    'Not tonight.',
    '',
    'EXT. STREET - NIGHT',
    '',
    'Rain. A car idles under the lamp, wipers going, nobody getting out.',
    '',
    'INT. CAR - CONTINUOUS',
    '',
    'Joe waits, engine running.',
].join('\n');
const ASK = 'Make a new empty project called Ship Test 6 for this';

function doors() {
    return { files: vi.fn(), document: vi.fn() };
}
const clip = (text: string, files: File[] = []) => ({ files, text });

describe('AD-F7: the paste door works on every screen', () => {
    it('a 3-scene script pasted mid-conversation goes to the paste door with its exact text, line breaks and all', () => {
        const d = doors();
        expect(takePaste(clip(SCRIPT), '', d)).toBe('document');
        expect(d.document).toHaveBeenCalledWith(SCRIPT, '');
        expect((d.document.mock.calls[0][0] as string).split('\n')).toHaveLength(14);
    });

    it('what the director typed first goes along with the pasted script', () => {
        const d = doors();
        expect(takePaste(clip(SCRIPT), `  ${ASK} `, d)).toBe('document');
        expect(d.document).toHaveBeenCalledWith(SCRIPT, ASK);
    });

    it('a one-line paste stays in the box (the browser pastes it as today)', () => {
        const d = doors();
        expect(takePaste(clip('Ship Test 6'), ASK, d)).toBe('box');
        expect(d.document).not.toHaveBeenCalled();
        expect(d.files).not.toHaveBeenCalled();
    });

    it('a pasted file is still an import', () => {
        const d = doors();
        const f = new File(['x'], 'shot.png', { type: 'image/png' });
        expect(takePaste(clip('', [f]), '', d)).toBe('files');
        expect(d.files).toHaveBeenCalledWith([f]);
    });

    it('the overlay uses it with no welcome-only guard, and the paste door is the welcome\'s own routeDocumentText', () => {
        const paste = overlaySrc.slice(overlaySrc.indexOf('onPaste='), overlaySrc.indexOf('onKeyDown=', overlaySrc.indexOf('onPaste=')));
        expect(paste).toMatch(/takePaste\(/);
        expect(paste).not.toMatch(/if \(!welcome\) return/);
        expect(overlaySrc).toMatch(/routeDocumentText\('Pasted text', text, undefined, undefined, said\)/);
        // the director's words go through the hook's own send (one move, one job), after the document
        expect(hookSrc).toMatch(/await send\(request\)/);
    });
});

const chat = () => useADConversationStore.getState();

beforeEach(() => {
    __resetADJobs(); __resetADSteps(); clearDroppedText();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Old Film');
    useADConversationStore.setState({ byProject: {}, turns: [], activeProjectId: null, pending: null });
    chat().syncProject(useProjectStore.getState().project!.id);
});

describe('AD-F7: instruction + pasted script → a new project with the script, 3 real scenes', () => {
    it('both reach the AD, the carry finds them, and the next step reads 3 scenes', async () => {
        const A = useProjectStore.getState().project!;
        // what the hook's readDocument writes for "📄 Pasted text", then the director's own message (send)
        for (const t of documentTurns('Pasted text', SCRIPT)) chat().addTurn(t);
        chat().addTurn({ role: 'user', content: ASK });
        const seen = chat().turns;
        expect(seen.some((t) => !t.hidden && t.content === '📄 Pasted text')).toBe(true);
        expect(seen.some((t) => t.hidden && t.content.includes('INT. KITCHEN - NIGHT\n\nMara pours'))).toBe(true);
        expect(seen[seen.length - 1].content).toBe(ASK);

        const carry = carryForNewProject(seen);
        expect(carry[0].content).toBe('📄 Pasted text');
        expect(carry.some((t) => t.content === ASK)).toBe(true);
        expect(carry.some((t) => t.hidden && t.content.includes('EXT. STREET - NIGHT'))).toBe(true);

        const move = beginADMove();
        await executeADTool({ tool: 'planJob', args: { steps: [
            { tool: 'createProject', what: 'make the project Ship Test 6' },
            { tool: 'ingestDocument', what: 'bring in the pasted screenplay' },
        ] } });
        const o = await executeADTool({ tool: 'createProject', args: { name: 'Ship Test 6' } }, { approved: true });
        expect(o.status === 'done' && o.result.ok).toBe(true);
        const B = useProjectStore.getState().project!;
        expect(B.id).not.toBe(A.id);
        expect(chat().activeProjectId).toBe(B.id);
        expect((chat().byProject[B.id] ?? []).some((t) => t.content === ASK)).toBe(true);
        expect(jobOf(move)!.steps.map((s) => s.state)).toEqual(['done', 'not-started']);
        const map = await executeADTool({ tool: 'scriptMap', args: { from: 'dropped' } });
        endADMove();
        expect(map.status === 'done' && map.result.ok).toBe(true);
        const data = map.status === 'done' ? JSON.stringify(map.result.data) : '';
        expect(data).toMatch(/KITCHEN/);
        expect(data).toMatch(/EXT\. STREET/);
        expect(data).toMatch(/INT\. CAR/);
    });
});
