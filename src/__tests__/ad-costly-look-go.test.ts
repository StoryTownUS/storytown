/**
 * AD-A1 (live 2026-11-04, Maya Test on Muybridge): "Add this action line to the end of scene 1 … Then run the
 * Film Check again and tell me what it finds." The AD planned the job (the Film Check was LEFT OUT as a look step),
 * wrote the line, then runFilmCheck came back as a SECOND "Run Film Check?" button. The director had already said
 * "run the Film Check". A look that SPENDS (costly) and that the plan listed is covered by his go, like a planned
 * change step. Unplanned spends, a cap that is over, manual mode and a question still ask.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pid: string | null = 'p1';
vi.mock('@/stores/ad-budget-store', async (orig) => ({
    ...(await orig<typeof import('@/stores/ad-budget-store')>()),
    currentProjectId: () => pid,
}));

import { runADLoop, directorAskedFor, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { jobOf, __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove, currentADMove } from '@/lib/undo/ad-step-undo';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useADBudgetStore } from '@/stores/ad-budget-store';

const action = (tool: string, args: Record<string, unknown> = {}) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
const PLAN = action('planJob', {
    steps: [
        { tool: 'writeSceneLines', what: 'append the line to the end of scene 1' },
        { tool: 'runFilmCheck', what: 'check the updated screenplay for problems' },
    ],
});
const GO = "Add this action line to the end of scene 1: 'Maya stares at the door.' Then run the Film Check again and tell me what it finds.";
const NO_FILM_CHECK = "Add this action line to the end of scene 1: 'Maya stares at the door.'";

async function live(words: string, replies: string[]) {
    const move = beginADMove();
    const turns: ADLoopTurn[] = [{ role: 'user', content: words }];
    const approvals: string[] = [];
    let i = 0;
    try {
        await runADLoop({
            askModel: async () => replies[Math.min(i++, replies.length - 1)],
            addTurn: (t) => { turns.push(t); },
            onApproval: (o) => { approvals.push(o.tool); },
            getTurns: () => turns,
        });
    } finally { endADMove(); }
    return { approvals, move };
}

const filmCheck = getADTool('runFilmCheck')!;
let runs = 0;
beforeEach(() => {
    __resetADJobs(); runs = 0; pid = 'p1';
    vi.spyOn(filmCheck, 'run').mockImplementation(async () => { runs += 1; return { ok: true, message: 'Film Check found 2 things.' }; });
});
afterEach(() => {
    vi.restoreAllMocks();
    useADSettingsStore.setState({ approvalByProject: {} });
    useADBudgetStore.getState().setCap('p1', null);
});

describe('AD-A1 · a planned costly look is covered by the director\'s go', () => {
    it('the costly look-only tools are known (the fix covers each one)', () => {
        const costlyLooks = AD_TOOLS.filter((t) => LOOK_ONLY_TOOLS.has(t.key) && t.classification === 'costly').map((t) => t.key);
        expect(costlyLooks).toEqual(['runFilmCheck']); // a new one joins the same rule; update this list on purpose
    });

    it('the plan keeps the dropped look steps on the job', async () => {
        const move = beginADMove();
        const r = await getADTool('planJob')!.run({ steps: [{ tool: 'writeSceneLines', what: 'append' }, { tool: 'runFilmCheck', what: 'check' }] });
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/Left out 1 look step/); // the plan's own words are unchanged
        expect(jobOf(currentADMove())?.steps.map((s) => s.tool)).toEqual(['writeSceneLines']);
        expect(jobOf(move)?.looks?.map((s) => s.tool)).toEqual(['runFilmCheck']);
        endADMove();
    });

    // H-RUN-80 (owner 2026-11-11) replaced AD-A1's rule: a paid run never starts without the director's click on
    // its card — the go word in the chat no longer covers a costly step (only approval Off, or a cap in Smart).
    it('H-RUN-80: plan + "run the Film Check" → the Film Check still shows its card (a go word is not a click)', async () => {
        const r = await live(GO, [PLAN, action('runFilmCheck'), 'It found 2 things.']);
        expect(r.approvals).toEqual(['runFilmCheck']);
        expect(runs).toBe(0);
    });

    it('H-RUN-80: approval Off runs the planned Film Check without a card', async () => {
        useADSettingsStore.setState({ approvalByProject: { p1: 'off' } });
        const r = await live(GO, [PLAN, action('runFilmCheck'), 'It found 2 things.']);
        expect(r.approvals).toEqual([]);
        expect(runs).toBe(1);
    });

    it('same job, the director did not ask for the Film Check (plan without it) → still asks', async () => {
        const plan = action('planJob', { steps: [{ tool: 'writeSceneLines', what: 'append the line' }, { tool: 'addScene', what: 'add a scene' }] });
        const r = await live(NO_FILM_CHECK, [plan, action('runFilmCheck'), 'Done.']);
        expect(r.approvals).toEqual(['runFilmCheck']);
        expect(runs).toBe(0);
    });

    it('a project cap that is over still wins → asks', async () => {
        useADBudgetStore.getState().setCap('p1', 1); // the Film Check has no published price → over → ask
        const r = await live(GO, [PLAN, action('runFilmCheck'), 'Done.']);
        expect(r.approvals).toEqual(['runFilmCheck']);
        expect(runs).toBe(0);
    });

    it('approval mode Manual still always asks', async () => {
        useADSettingsStore.getState().setApprovalMode('p1', 'manual');
        const r = await live(GO, [PLAN, action('runFilmCheck'), 'Done.']);
        expect(r.approvals).toEqual(['runFilmCheck']);
        expect(runs).toBe(0);
    });

    it('a question about the Film Check is not a go', () => {
        const move = beginADMove();
        void getADTool('planJob')!.run({ steps: [{ tool: 'writeSceneLines', what: 'append' }, { tool: 'runFilmCheck', what: 'check' }] });
        expect(jobOf(move)?.looks?.length).toBe(1);
        expect(directorAskedFor([{ role: 'user', content: 'Would the Film Check find anything if we run it?' }], 'runFilmCheck')).toBe(false);
        expect(directorAskedFor([{ role: 'user', content: GO }], 'runFilmCheck')).toBe(true);
        endADMove();
    });
});
