/* Authorship Phase 2 step 1: a seal may gain receipts (witness, Bitcoin), never change. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { sealUpgradeProblem, newerSeal, verifyRecord } from '@/lib/authorship';
import type { Seal } from '@/lib/authorship';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
let bells: string[] = [];
const keeper = () => new RecordKeeper({ userId: 'u', now: () => new Date(), subtle, bell: (_k, m, d) => { bells.push(`${m} ${d ?? ''}`); } });
const fresh = () => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); };
beforeEach(() => { fresh(); bells = []; });

const W = { key: 'storytown-witness-1', received: '2026-11-04T23:10:01.000Z', sig: 'AAAA' };
const pend = (cal: string) => ({ calendar: cal, file: `ots/c-0-${cal.length}.ots`, state: 'pending' as const, block: null });
const base: Seal = {
    statement: { v: 'authorship/v1', chain: 'c', seal: 0, seq: 3, head: 'sha256:' + 'a'.repeat(64), reason: 'export', at: '2026-11-04T23:10:00.000Z', key: 'sha256:' + 'b'.repeat(64) },
    sig: 'SIG', witness: null, ots: [],
};
const A = 'https://a.pool.opentimestamps.org', B = 'https://b.pool.opentimestamps.org';

describe('the upgrade rule', () => {
    it('allows: witness added, receipts added, pending → anchored', () => {
        const w = { ...base, witness: W };
        const p = { ...w, ots: [pend(A), pend(B)] };
        const anchored = { ...p, ots: [{ ...pend(A), state: 'anchored' as const, block: 921000 }, pend(B)] };
        expect(sealUpgradeProblem(base, w)).toBeNull();
        expect(sealUpgradeProblem(w, p)).toBeNull();
        expect(sealUpgradeProblem(p, anchored)).toBeNull();
        expect(sealUpgradeProblem(base, anchored)).toBeNull();
        expect(newerSeal(p, anchored)).toBe('next');
        expect(newerSeal(anchored, p)).toBe('old');
        expect(newerSeal(p, { ...p, ots: [...p.ots].reverse() })).toBe('same');
    });
    it('refuses: anything signed changes, a witness changes, a receipt disappears or goes back', () => {
        const p = { ...base, witness: W, ots: [pend(A)] };
        const anchored = { ...p, ots: [{ ...pend(A), state: 'anchored' as const, block: 921000 }] };
        expect(sealUpgradeProblem(base, { ...base, statement: { ...base.statement, seq: 4 } })).toMatch(/signed statement/);
        expect(sealUpgradeProblem(base, { ...base, statement: { ...base.statement, at: '2025-01-01T00:00:00.000Z' } })).toMatch(/signed statement/);
        expect(sealUpgradeProblem(base, { ...base, sig: 'OTHER' })).toMatch(/signature/);
        expect(sealUpgradeProblem(p, { ...p, witness: { ...W, received: '2027-01-01T00:00:00.000Z' } })).toMatch(/witness/);
        expect(sealUpgradeProblem(p, { ...p, witness: null })).toMatch(/witness/);
        expect(sealUpgradeProblem(p, { ...p, ots: [] })).toMatch(/removed/);
        expect(sealUpgradeProblem(anchored, p)).toMatch(/after it was anchored/);
        expect(sealUpgradeProblem(anchored, { ...anchored, ots: [{ ...anchored.ots[0], block: 1 }] })).toMatch(/after it was anchored/);
        expect(newerSeal(p, { ...p, sig: 'X' })).toBe('conflict');
    });
});

describe('in the browser record', () => {
    async function sealed() {
        const k = keeper();
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        const s = await k.seal('p', 'export');
        return { k, s: s! };
    }
    it('lists seals still missing receipts; Bitcoin receipts with no proof behind them are refused', async () => {
        const { k, s } = await sealed();
        expect((await k.sealsToUpgrade('p')).length).toBe(1);
        expect((await k.sealsNeedingBitcoin('p')).length).toBe(1);
        await expect(k.upgradeSeal({ ...s, ots: [pend(A), pend(B)] })).rejects.toThrow(/missing/);
        expect(bells[0]).toMatch(/receipts couldn't be added/);
        const files = await k.files('p');
        expect(files['seals.jsonl']).not.toContain('pending');
        expect(verifyRecord(files).errors).toEqual([]);
        // (real stamping, export, import and cloud: authorship-bitcoin.test.ts)
    });
    it('refuses (loudly) an "upgrade" that changes what the creator signed', async () => {
        const { k, s } = await sealed();
        await expect(k.upgradeSeal({ ...s, statement: { ...s.statement, reason: 'session_end' } })).rejects.toThrow(/signed statement/);
        expect(bells[0]).toMatch(/receipts couldn't be added/);
        expect(verifyRecord(await k.files('p')).errors).toEqual([]);
    });

});
