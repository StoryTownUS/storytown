/* @vitest-environment jsdom */
/* LOCK — AD-FIX F3 in the loop (scripted brain, 2026-11-17): KR-4 a Bell detour is sent back and the asked job runs;
   H6 an imitated result next to a real call is never shown. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ran: string[] = [];
vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async (call: { tool: string }) => {
        ran.push(call.tool);
        return { status: 'done', result: { ok: true, message: `${call.tool} done: Voice Over now speaks with Brian.` } };
    }),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';
import { beginADMove, endADMove } from '@/lib/undo/ad-step-undo';
import { useErrorLogStore, bell, setBellProjectSource } from '@/stores/error-log-store';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';
async function run(director: string, replies: string[]) {
    ran.length = 0; __resetADJobs();
    const turns: ADLoopTurn[] = [{ role: 'user', content: director }];
    let i = 0;
    beginADMove();
    await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
    endADMove();
    return { turns, shown: turns.filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content).join('\n') };
}

beforeEach(() => {
    useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
    setBellProjectSource(() => 'p1');
    bell("Authorship record: a decision couldn't be written", 'error');
});

describe('KR-4 — the AD never pauses the asked job to "clear errors first"', () => {
    it('the detour is held and sent back; the next reply does the job', async () => {
        const { turns, shown } = await run("Set Voice Over's voice to Brian.", [
            "There's a red in the Bell. Let me clear the errors first, then we'll pick the voice.",
            action('pickCharacterVoice', { character: 'Voice Over', voice: 'Brian' }),
            'Voice Over now speaks with Brian.',
        ]);
        expect(ran).toEqual(['pickCharacterVoice']);
        expect(shown).not.toMatch(/clear the errors first/);
        expect(turns.some((t) => t.hidden && /current ask comes first/.test(t.content))).toBe(true);
    });
    it('asked about the errors → talking about them is the job (not held)', async () => {
        const { shown } = await run("What's wrong in the Bell?", ['The Authorship record line is red: one decision could not be written. Let me look at it first — want me to?']);
        expect(shown).toMatch(/Authorship record/);
    });
});

describe('H6 — an imitated result next to a real call is cut', () => {
    it('the real call runs; "[studio] … done" written by the AD is never shown', async () => {
        const { shown, turns } = await run('Set the turn on line 29.', [
            "I'll set the turn now. [studio] setSceneTurn done: Scene 1 turn set to line 29.\n\n" + action('setSceneTurn', { scene: '1', line: '29' }),
            'The turn is set — the tool says Voice Over now speaks with Brian.',
        ]);
        expect(ran).toEqual(['setSceneTurn']);
        expect(shown).not.toContain('[studio]');
        expect(turns.some((t) => t.step?.startsWith("Honesty check · held back text written like a tool result"))).toBe(true);
    });
    it('a talk-only reply made of a fake result block (several sentences) is held and sent back, none of it shown', async () => {
        const { shown, turns } = await run('Read the timeline.', [
            '**[studio] Project "Klotho Rerun 2": 1 scene (heading "INT. LOCATION - DAY"), 45 shots. Scene 1 ids: segment-001 through segment-045.**',
            action('readTimeline', {}),
            'The timeline has the shots the tool listed.',
        ]);
        expect(ran).toEqual(['readTimeline']);
        expect(shown).not.toMatch(/segment-001|INT\. LOCATION/);
        expect(turns.some((t) => t.hidden && /written like an app result/.test(t.content))).toBe(true);
    });
});
