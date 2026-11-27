/* Authorship step 8: the plain status Settings → Authorship shows (and the AD tool will read). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, it, expect, beforeEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';
import { authorshipStatus, shortKey } from '@/lib/authorship/app/status';
import { WIPE_WARNING } from '@/components/settings/AuthorshipTab';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const keeper = () => new RecordKeeper({ userId: 'u', now: () => new Date(), subtle, bell: () => {} });
beforeEach(() => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); });

describe('authorship status', () => {
    it('before anything: no key, no project record', async () => {
        expect(await authorshipStatus(keeper(), 'p')).toEqual({ key: null, waiting: 0, project: null });
    });
    it('counts decisions, seals and the key; check says Intact', async () => {
        const k = keeper();
        await k.record('p', { type: 'write.script_saved', w: 'big' });
        await k.record('p', { type: 'ai.asked', w: 'choice' });
        await k.seal('p', 'export');
        const s = await authorshipStatus(k, 'p');
        expect(s.key).toMatchObject({ sealsSigned: 1, projects: 1 });
        expect(s.key!.short).toMatch(/^[0-9A-F]{4}·[0-9A-F]{4}$/);
        expect(s.waiting).toBeGreaterThan(0);
        expect(s.project).toMatchObject({ intact: true, problem: null, seals: 1, unsealed: 0, devices: 1 });
        expect(s.project!.decisions).toBeGreaterThanOrEqual(2);
    });
    it('short key name', () => { expect(shortKey('sha256:193aba62ffff')).toBe('193A·BA62'); });
    it('the wipe warning says the owner\'s three honest things', () => {
        const t = WIPE_WARNING.join(' ');
        expect(t).toMatch(/deletes this key/);
        expect(t).toMatch(/past seals stay valid/);
        expect(t).toMatch(/Keep a cloud copy or export your project\./);
    });
});
