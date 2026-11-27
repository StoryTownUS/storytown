/* Job 3 step 0 — the Coverage page's "ask before replacing" steps are ONE shared module (components/coverage/replace-asks.ts),
   called by the Coverage page, the location's floor plan window and the Coverage & Blocking window. Behaviour = the old
   page code: try; RoomReplaceNeeded → askConfirm (danger); yes → again with { replace: true }; no → nothing; any other
   error → a loud toast. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock('@/hooks/use-app-toast', () => ({ appToast: toast }));
const confirm = vi.hoisted(() => ({ answer: true, fn: vi.fn() }));
vi.mock('@/components/ui/confirm-host', () => ({ askConfirm: (o: unknown) => { confirm.fn(o); return Promise.resolve(confirm.answer); } }));
const acts = vi.hoisted(() => ({ pickRoom: vi.fn(), readRoomFromSet: vi.fn(), reblockFromScript: vi.fn() }));
vi.mock('@/components/coverage/coverage-actions', () => {
    class RoomReplaceNeeded extends Error { constructor(public question: string) { super(question); } }
    return { ...acts, RoomReplaceNeeded };
});

import { askBeforeReplace, pickRoomAsking, readRoomAsking, reblockAsking } from '@/components/coverage/replace-asks';
import { RoomReplaceNeeded } from '@/components/coverage/coverage-actions';

const needs = () => new RoomReplaceNeeded('Picking the Diner replaces the jukebox you placed. Replace it?');

beforeEach(() => {
    Object.values(toast).forEach((f) => f.mockReset());
    Object.values(acts).forEach((f) => f.mockReset());
    confirm.fn.mockReset(); confirm.answer = true;
});

describe('pickRoomAsking', () => {
    it('no conflict → picked once, success toast, no ask', async () => {
        acts.pickRoom.mockReturnValue({ words: 'Diner: 6 × 4 m.' });
        await pickRoomAsking('s1', 'diner', 'Coverage');
        expect(acts.pickRoom).toHaveBeenCalledTimes(1);
        expect(acts.pickRoom.mock.calls[0][2]).toBeUndefined();
        expect(confirm.fn).not.toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith('Diner: 6 × 4 m.', undefined, 'Coverage');
    });
    it('conflict → asks (danger, "Replace") → yes → again with replace:true', async () => {
        acts.pickRoom.mockImplementationOnce(() => { throw needs(); }).mockReturnValueOnce({ words: 'Diner laid.' });
        await pickRoomAsking('s1', 'diner', 'muybridge');
        expect(confirm.fn).toHaveBeenCalledWith({ title: 'Replace what you placed?', message: needs().question, okLabel: 'Replace', danger: true });
        expect(acts.pickRoom.mock.calls[1]).toEqual(['s1', 'diner', { replace: true }]);
        expect(toast.success).toHaveBeenCalledWith('Diner laid.', undefined, 'muybridge');
    });
    it('conflict → no → nothing changes, nothing said as success', async () => {
        confirm.answer = false;
        acts.pickRoom.mockImplementation(() => { throw needs(); });
        await pickRoomAsking('s1', 'diner', 'Coverage');
        expect(acts.pickRoom).toHaveBeenCalledTimes(1);
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });
    it('any other error → loud toast, never asked', async () => {
        acts.pickRoom.mockImplementation(() => { throw new Error('There is no ready room "moon".'); });
        await pickRoomAsking('s1', 'moon', 'Coverage');
        expect(confirm.fn).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith('Could not pick the room', 'There is no ready room "moon".', 'Coverage');
    });
});

describe('readRoomAsking / reblockAsking', () => {
    it('Read the room: says it is reading (3D set on Coverage, world on Muybridge), then the same ask', async () => {
        acts.readRoomFromSet.mockImplementationOnce(async () => { throw needs(); }).mockResolvedValueOnce({ words: 'Read 2 doors.' });
        await readRoomAsking('s1', 'Coverage');
        expect(toast.success.mock.calls[0][0]).toMatch(/from the 3D set/);
        expect(acts.readRoomFromSet.mock.calls[1]).toEqual(['s1', { replace: true }]);
        expect(toast.success).toHaveBeenLastCalledWith('Read 2 doors.', undefined, 'Coverage');
        toast.success.mockReset();
        acts.readRoomFromSet.mockResolvedValue({ words: 'ok' });
        await readRoomAsking('s1', 'muybridge');
        expect(toast.success.mock.calls[0][0]).toMatch(/from the world/);
    });
    it('Re-block asks "Move what you placed?" with "Re-block"', async () => {
        acts.reblockFromScript.mockImplementationOnce(() => { throw needs(); }).mockReturnValueOnce({ words: 'Re-blocked.' });
        await reblockAsking('s1', 'Coverage');
        expect(confirm.fn).toHaveBeenCalledWith(expect.objectContaining({ title: 'Move what you placed?', okLabel: 'Re-block', danger: true }));
        expect(toast.success).toHaveBeenCalledWith('Re-blocked.', undefined, 'Coverage');
    });
    it('askBeforeReplace: the retry failing is loud too', async () => {
        const fail = vi.fn(), done = vi.fn();
        await askBeforeReplace(() => { throw needs(); }, { title: 't', okLabel: 'ok' }, done, fail);
        expect(done).not.toHaveBeenCalled();
        expect(fail).toHaveBeenCalledTimes(1);
    });
});

describe('ONE copy (no forks left in the doors)', () => {
    const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    it.each(['components/coverage/CoveragePage.tsx', 'components/vpb/LocationSteps.tsx', 'components/vpb/CoverageBlockingWindow.tsx'])('%s asks only through replace-asks', (p) => {
        const s = src(p);
        expect(s).toMatch(/from '(\.\/|@\/components\/coverage\/)replace-asks'/);
        expect(s).not.toMatch(/askConfirm\(\{ title: 'Replace what you placed\?'/);
        expect(s).not.toMatch(/instanceof (C\.)?RoomReplaceNeeded/);
    });
});
