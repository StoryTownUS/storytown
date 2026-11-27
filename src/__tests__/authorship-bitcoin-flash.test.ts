/* Authorship Phase 2 step 6: the ₿ moment (grey → orange → gone) and the Seals list in Settings → Authorship. */
import { describe, it, expect, beforeEach } from 'vitest';
import { FLASH_MS, _resetFlashForTests, clearFlash, flashSealed, flashSealing, getFlash, reasonWords, sealBlock, subscribeFlash, BITCOIN_EXPLAINED } from '@/lib/authorship/app/flash';
import { authorshipStatus } from '@/lib/authorship/app/status';
import type { Seal } from '@/lib/authorship';

const seal = (n: number, at: string, ots: Seal['ots'] = [], witnessed = false, reason: Seal['statement']['reason'] = 'export'): Seal => ({
    statement: { v: 'authorship/v1', chain: 'Hq3abcdefghijklmnopqrs', seal: n, seq: n, head: 'sha256:' + 'a'.repeat(64), reason, at, key: 'sha256:' + 'b'.repeat(64) },
    sig: 'x', witness: witnessed ? { key: 'storytown-witness-1', received: at, sig: 'y' } : null, ots,
} as Seal);
const pend = (cal: string) => ({ calendar: `https://${cal}.btc.calendar.opentimestamps.org`, file: 'ots/Hq3abcdefghijklmnopqrs-0.ots', state: 'pending' as const, block: null });
const anch = (cal: string, block: number) => ({ ...pend(cal), state: 'anchored' as const, block });

beforeEach(() => _resetFlashForTests());

describe('the ₿ moment', () => {
    it('grey when a seal sets off, orange when Bitcoin confirms, gone when cleared; listeners hear each change', () => {
        let heard = 0;
        subscribeFlash(() => { heard++; });
        flashSealing('p', seal(0, '2026-11-04T22:05:10.436Z', [pend('alice')]), 1, 1000);
        expect(getFlash()).toMatchObject({ projectId: 'p', phase: 'sealing', block: null, waiting: 1 });
        flashSealed('p', seal(0, '2026-11-04T22:05:10.436Z', [anch('finney', 974617), anch('alice', 974611)]), 0, 2000);
        expect(getFlash()).toMatchObject({ phase: 'sealed', block: 974611, since: 2000 });
        clearFlash();
        expect(getFlash()).toBeNull();
        expect(heard).toBe(3);
    });
    it('a fresh "sealed" is not overwritten by a new "sealing" until it has faded', () => {
        flashSealed('p', seal(0, '2026-11-04T22:05:10.436Z', [anch('alice', 974611)]), 0, 0);
        flashSealing('p', seal(1, '2026-11-05T10:00:00.000Z', [pend('alice')]), 1, FLASH_MS - 1);
        expect(getFlash()?.phase).toBe('sealed');
        flashSealing('p', seal(1, '2026-11-05T10:00:00.000Z', [pend('alice')]), 1, FLASH_MS + 1);
        expect(getFlash()?.phase).toBe('sealing');
    });
    it('honest words: fingerprint not the work, not money, nobody can change it', () => {
        const all = BITCOIN_EXPLAINED.join(' ');
        expect(all).toMatch(/fingerprint of this project, not the project itself/);
        expect(all).toMatch(/isn't money/);
        expect(all).toMatch(/Nobody can change it, not even us/);
        expect(all).not.toMatch(/saved in Bitcoin|backed by/i);
        expect(reasonWords('export')).toBe('Exported');
        expect(reasonWords('session_end')).toBe('Session ended');
        expect(sealBlock(seal(0, 'x', [pend('a')]))).toBeNull();
    });
});

describe('Settings → Authorship seals list', () => {
    it('newest first, with witness and Bitcoin state per seal, and the two totals', async () => {
        const list = [
            seal(0, '2026-11-04T20:53:10.080Z', [pend('alice'), pend('finney')], true),
            seal(1, '2026-11-04T22:05:10.436Z', [anch('alice', 974611), pend('bob'), anch('finney', 974617)], true),
            seal(2, '2026-11-05T00:10:02.583Z', [], false, 'session_end'),
        ];
        const keeper = {
            deviceInfo: async () => ({ keyId: 'sha256:' + 'b'.repeat(64), createdAt: null, sealsSigned: 3, projects: 1, waiting: 0 }),
            check: async () => ({ ok: true, errors: [], warnings: [], chains: [{}], bitcoin: [], totals: { decisions: 1, byYou: 1, byAd: 0, generations: 0, rejected: 0, imported: 0, seals: 3, unsealed: 0, chains: 1, first: null, last: null } }),
            files: async () => ({ 'seals.jsonl': list.map(s => JSON.stringify(s)).join('\n') + '\n' }),
        };
        const st = await authorshipStatus(keeper as never, 'p');
        expect(st.project?.sealList).toEqual([
            { at: '2026-11-05T00:10:02.583Z', reason: 'session_end', witnessed: false, block: null, stamped: false },
            { at: '2026-11-04T22:05:10.436Z', reason: 'export', witnessed: true, block: 974611, stamped: true },
            { at: '2026-11-04T20:53:10.080Z', reason: 'export', witnessed: true, block: null, stamped: true },
        ]);
        expect([st.project?.witnessed, st.project?.inBitcoin]).toEqual([2, 1]);
    });
});

describe('statusWords (what the AD says)', async () => {
    const { statusWords } = await import('@/lib/authorship/app/status');
    it('says the same numbers as Settings, honestly', () => {
        const base = { key: { short: 'BBBB·BBBB', made: null, sealsSigned: 2, projects: 1 }, waiting: 0 };
        const project = { intact: true, problem: null, decisions: 60, byYou: 38, byAd: 22, generations: 7, rejected: 0, imported: 8, seals: 2, unsealed: 11, devices: 1, first: null, last: null,
            sealList: [{ at: '2026-11-05T16:41:00.000Z', reason: 'export' as const, witnessed: true, block: null, stamped: true }, { at: '2026-11-04T22:05:10.436Z', reason: 'export' as const, witnessed: true, block: 974611, stamped: true }],
            witnessed: 2, inBitcoin: 1 };
        const w = statusWords({ ...base, project }, 'Maya Test').join(' ');
        expect(w).toContain('Witnessed by Story Town: 2 of 2. Sealed in Bitcoin: 1 of 2 (the rest are on their way');
        expect(w).toContain('block 974,611');
        expect(w).toContain('11 newer decisions are not sealed yet');
        expect(statusWords({ ...base, project: null }, 'X')).toEqual(['X: nothing recorded yet.']);
    });
});
