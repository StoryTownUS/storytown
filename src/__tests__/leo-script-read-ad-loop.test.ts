/* @vitest-environment jsdom */
/* LOCK (owner 2026-11-23, leo-script-read) — the scripted brain of the live miss: "read the screenplay again… the red
   button in Coverage" → readScene + rebuildShotList, then "Done". The turn is sent back once ([studio:named]); a second
   miss ends with the app's "I didn't run …" line. Calling readScriptAgain → its own Go-ahead card. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
const approvals: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        if (call.tool === 'readScriptAgain') {
            return { status: 'needs-approval', call, prompt: `Make it? (${call.tool})`, result: { ok: false, message: 'waiting' } };
        }
        const msg: Record<string, string> = {
            pickLineRead: 'Take 2 is now the selected read of Voice Over\'s line "This is KLOTHO" (scene 1, line 23).',
            listVideoEngines: '29 of 39 engines are ready for an image to video of 5.0 s.',
            readTechScript: 'INT. LARGE GLORIOUS SYMPHONY HALL - NIGHT: 24 lines, 3 shots.',
            readProject: 'Looked at "Klotho Rerun 4": has a screenplay, 1 scene(s), 5 Bible entries.',
        };
        return { status: 'done', result: { ok: true, message: msg[call.tool] ?? `${call.tool} worked.` } };
    }),
}));
const COSTLY = new Set(['readScriptAgain']);
const READS = new Set(['readScene']);
vi.mock('@/lib/assistant-director/ad-tools', () => ({
    getADTool: (name: string) => ({ label: name, classification: COSTLY.has(name) ? 'costly' : 'reversible', ...(READS.has(name) ? { reads: true } : {}) }),
}));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));
vi.mock('@/lib/menu-models', async (orig) => ({
    ...(await orig<object>()),
    MENU_MODELS: [{ name: 'Kling 4.0' }, { name: 'Kling 4.0 Flash' }, { name: 'Kling 3.0 Pro' }, { name: 'MiniMax H3 Max' }, { name: 'MiniMax H3 Max Turbo' }],
}));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { __resetManners } from '@/lib/assistant-director/ad-manners';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore } from '@/stores/error-log-store';
import { useProjectStore } from '@/stores/project-store';
import { createProject } from '@/lib/schema';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[], before: ADLoopTurn[] = []) {
    ran.length = 0; approvals.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [...before, { role: 'user', content: director }];
    let i = 0;
    beginADMove();
    const stop = await runADLoop({
        askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); },
        onApproval: (o) => { approvals.push(o.call.tool); }, getTurns: () => turns,
    });
    endADMove();
    const mine = turns.slice(before.length + 1);
    const shown = mine.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
    const notes = mine.filter((t) => t.hidden && t.role === 'user').map((t) => t.content);
    return { stop, shown, notes, asks: i, steps: mine.filter((t) => t.step).map((t) => t.step!) };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    __resetManners();
    useProjectStore.setState({ project: createProject('Leo a witch') } as never);
});

const ASK = 'Read the screenplay again, use the red button in Coverage.';
describe('leo-script-read — the named action ran, or the app says it did not', () => {
    it('the live miss: readScene + rebuildShotList, "Done" twice → sent back once, then "I didn\'t run …"', async () => {
        const r = await run(ASK, [action('readScene', { scene: 1 }), action('rebuildShotList', { scene: 1 }), 'Done — the scene is refreshed.', 'Done — the scene is refreshed.']);
        expect(r.notes.filter((n) => n.startsWith('[studio:named]'))).toHaveLength(1);
        expect(r.notes.find((n) => n.startsWith('[studio:named]'))).toMatch(/readScene, rebuildShotList — not readScriptAgain/);
        expect(r.shown.at(-1)).toMatch(/^I didn't run "/); // the real label in the app (the mock's label is the key → plain-words filter)
    });
    it('sent back → the AD calls readScriptAgain → its Go-ahead card, no "didn\'t run" line', async () => {
        const r = await run(ASK, [action('readScene', { scene: 1 }), 'Done.', action('readScriptAgain', {})]);
        expect(approvals).toEqual(['readScriptAgain']);
        expect(r.shown.some((s) => /didn't run/.test(s))).toBe(false);
    });
});
