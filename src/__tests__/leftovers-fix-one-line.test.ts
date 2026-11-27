/* @vitest-environment jsdom */
/* leftovers-fix C (live 2026-11-26): one failed step under a reply → the app added BOTH "I didn't get that done…" AND
   "I didn't do what you asked…". At most ONE plain app line may follow a reply. Scripted brain, no paid call. */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/assistant-director/ad-executor', () => ({
    executeADTool: vi.fn(async () => ({ status: 'done', result: { ok: false, message: 'Shot 1A is already somewhere — refused.' } })),
}));
vi.mock('@/lib/assistant-director/ad-tools', () => ({ getADTool: (name: string) => ({ label: 'Send shots to the timeline', key: name, classification: 'reversible' }) }));
vi.mock('@/lib/assistant-director/ad-recorder', () => ({ recordAD: () => 'r1' }));
vi.mock('@/lib/bell-recheck', () => ({ recheckBell: async () => 0 }));

import { runADLoop, DIDNT_GET_IT_LINE, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { __resetADJobs } from '@/lib/assistant-director/ad-job';

const action = (tool: string, args: object) => '```ad-action\n' + JSON.stringify({ tool, args }) + '\n```';

describe('one failed step → at most one app line after the reply', () => {
    it('Put Storyboard shot 1A on the timeline, the step fails, the reply skips it twice → ONE line', async () => {
        __resetADJobs();
        const turns: ADLoopTurn[] = [{ role: 'user', content: 'Put Storyboard shot 1A on the Muybridge timeline. Go ahead.' }];
        const replies = [action('sendShotsToTimeline', { shotIds: '1A' }), 'Shot 1A is sitting on the timeline at 0–5 s, nothing more to place.'];
        let i = 0;
        await runADLoop({ askModel: async () => replies[Math.min(i++, replies.length - 1)], addTurn: (t) => { turns.push(t); }, onApproval: () => {}, getTurns: () => turns });
        const shown = turns.slice(1).filter((t) => !t.hidden && !t.step && t.role === 'assistant').map((t) => t.content);
        const appLines = shown.filter((s) => s === DIDNT_GET_IT_LINE || s.startsWith("I didn't do what you asked"));
        expect(appLines, shown.join('\n---\n')).toHaveLength(1);
    });
});
