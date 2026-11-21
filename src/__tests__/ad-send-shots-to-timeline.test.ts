import { describe, it, expect, beforeEach } from 'vitest';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { registerShotTimelineSender, registerClipKeyReader, registerMuybridgeReader } from '@/components/vpb/ltx/muybridge-handle';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';

/* sendShotsToTimeline = the SAME door as the shot card menu + canvas button (getShotTimelineSender).
   Locks in: the tool calls the door (no copy), passes ids + mode through, reports the door's refusal
   loudly, never calls an empty send a success, and the change check reads the clips back. */
const tool = AD_TOOLS.find((t) => t.key === 'sendShotsToTimeline')!;

describe('AD sendShotsToTimeline — one door with the button', () => {
    beforeEach(() => { registerShotTimelineSender(null); registerClipKeyReader(null); registerMuybridgeReader(null); });

    it('is registered, reversible, and has no guessed question of its own (the door asks for overwrite)', () => {
        expect(tool).toBeTruthy();
        expect(tool.classification).toBe('reversible');
        expect(tool.destroys).toBeUndefined();
    });

    it('says loudly when Muybridge is closed', async () => {
        const r = await tool.run({ shotIds: ['a'] });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(/Muybridge is not open/);
    });

    it('passes ids + mode to the door and reports what landed', async () => {
        const calls: unknown[] = [];
        registerShotTimelineSender(async (ids, mode) => {
            calls.push([ids, mode]);
            return { ok: true, placed: [{ shotId: 'a', clipId: 'c1', kind: 'video', start: 0, end: 5, label: 'Shot 1' }], covered: [{ clipId: 'old', seconds: 2.5, trackIndex: 0 }] };
        });
        const r = await tool.run({ shotIds: ['a'], mode: 'overwrite' });
        expect(calls).toEqual([[['a'], 'overwrite']]);
        expect(r.ok).toBe(true);
        expect(r.message).toMatch(/1 clip on the timeline \(overwrite\), covering 1 clip \(2.5 s\)/);
        expect(r.message).toMatch(/Shot 1 \(shot id a\) at 0–5 s/);   // the REAL times, never the model's guess
    });

    it('defaults to end and passes a refusal through word for word', async () => {
        let seen = '';
        registerShotTimelineSender(async (_ids, mode) => { seen = mode; return { ok: false, reason: 'Nothing was sent — you cancelled.' }; });
        const r = await tool.run({ shotIds: 'a, b', mode: 'sideways' });
        expect(seen).toBe('end');
        expect(r).toMatchObject({ ok: false, message: 'Nothing was sent — you cancelled.' });
    });

    it('an ok with nothing placed is NOT a success (attempt ≠ success)', async () => {
        registerShotTimelineSender(async () => ({ ok: true, placed: [], covered: [] }));
        const r = await tool.run({ shotIds: ['a'] });
        expect(r.ok).toBe(false);
    });

    it('the change check reads every placed clip back from the timeline (which shot, where)', async () => {
        const result = { ok: true, message: 'x', data: { placed: [{ shotId: 's1', clipId: 'c1', kind: 'video', start: 0 }, { shotId: 's2', clipId: 'c2', kind: 'video', start: 5 }] } };
        const c = (id: string, shot: string, start: number) => ({ id, trackId: 't', trackName: 'V1', kind: 'video', start, end: start + 5, duration: 5, name: shot, assetId: `send-video-${shot}-1-x` });
        registerMuybridgeReader(() => ({ clips: [c('c1', 's1', 0)] }) as never);
        const bad = await confirmChange('sendShotsToTimeline', {}, result);
        expect(bad.ok).toBe(false);
        registerMuybridgeReader(() => ({ clips: [c('c1', 's1', 0), c('c2', 's2', 5)] }) as never);
        const good = await confirmChange('sendShotsToTimeline', {}, result);
        expect(good.ok).toBe(true);
    });
});
