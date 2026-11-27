import { describe, it, expect, beforeEach } from 'vitest';
import { runADLoop, type ADLoopTurn } from '@/lib/assistant-director/ad-loop';
import { beginADRun, endADRun, requestADStop, adStopRequested, stopMessage } from '@/lib/assistant-director/ad-stop';

describe('STOP halts the AD in code (honesty list #11)', () => {
    beforeEach(() => endADRun());
    it('Stop before the model answers: nothing runs, the director is told nothing changed', async () => {
        beginADRun();
        const turns: ADLoopTurn[] = [];
        let asked = 0;
        const stop = await runADLoop({
            askModel: async () => { asked++; requestADStop(); return '{"tool":"nope"}'; },
            addTurn: (t) => turns.push(t), onApproval: () => {}, shouldStop: adStopRequested,
        });
        expect(stop).toBe('stopped');
        expect(asked).toBe(1);
        expect(turns.some((t) => t.content === 'Stopped. Nothing in the project was changed.')).toBe(true);
        expect(turns.some((t) => t.hidden && t.content.startsWith('[studio:stop]'))).toBe(true);
    });
    it('an aborted model stream counts as Stop, not as an error', async () => {
        beginADRun();
        const turns: ADLoopTurn[] = [];
        const stop = await runADLoop({
            askModel: async () => { requestADStop(); throw new DOMException('aborted', 'AbortError'); },
            addTurn: (t) => turns.push(t), onApproval: () => {}, shouldStop: adStopRequested,
        });
        expect(stop).toBe('stopped');
    });
    it('a real error without Stop still throws (loud)', async () => {
        beginADRun();
        await expect(runADLoop({
            askModel: async () => { throw new Error('network down'); },
            addTurn: () => {}, onApproval: () => {}, shouldStop: adStopRequested,
        })).rejects.toThrow('network down');
    });
    it('Stop with nothing running is a no-op', () => { expect(requestADStop()).toBe(false); });
    it('the stop message lists what was already done and says money is not refunded', () => {
        const m = stopMessage([{ line: 'Read a scene — scene 1', kind: 'look' }, { line: 'Make a picture — Shot 2', kind: 'spend' }]);
        expect(m).toMatch(/This change was already made/); expect(m).toMatch(/can't be refunded/); expect(m).toMatch(/Shot 2/);
        expect(m).not.toMatch(/Read a scene/);
        expect(stopMessage([{ line: 'Read a scene — scene 1', kind: 'look' }])).toBe('Stopped. Nothing in the project was changed.');
        expect(stopMessage([{ line: 'Delete a storyboard shot — Shot 2', kind: 'change' }])).not.toMatch(/refund/);
    });
});
