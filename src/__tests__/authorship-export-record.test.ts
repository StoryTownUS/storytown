/* One record step 1: a single-file export (the web film export, a clip, a picture) writes finish.exported
   (fingerprint of the file's SHA-256) BEFORE the export seal — before this, only .storytown exports did. */
import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';

const calls = vi.hoisted(() => [] as { pid: string; input: { type: string; w: string; by?: string; refs?: { role: string; content?: { kind: string; value: string } }[] } }[]);
vi.mock('@/lib/authorship/c2pa/browser-signer.ts', () => ({ credentialSigner: () => async () => null }));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));
vi.mock('@/lib/user-storage', () => ({ getUserId: () => 'user-a' }));
vi.mock('@/lib/authorship/app/keeper.ts', () => ({ getKeeper: () => ({ record: async (pid: string, input: never) => { calls.push({ pid, input }); return { seq: 3 }; } }) }));

import { recordExport } from '@/lib/authorship/app/export-door';
import { beginADWork, endADWork } from '@/lib/assistant-director/ad-recorder';

describe('finish.exported for a saved file', () => {
    it('records the file hash (fingerprinted by the keeper), by you or the AD; no project → nothing', async () => {
        const bytes = new TextEncoder().encode('a film');
        await recordExport('p1', new Blob([bytes]));
        beginADWork();
        await recordExport('p1', new Blob([bytes]));
        endADWork();
        await recordExport(null, new Blob([bytes]));
        const hex = createHash('sha256').update(bytes).digest('hex');
        expect(calls.map(c => [c.pid, c.input.type, c.input.w, c.input.by])).toEqual([['p1', 'finish.exported', 'big', 'you'], ['p1', 'finish.exported', 'big', 'ad']]);
        expect(calls[0].input.refs).toEqual([{ role: 'file', content: { kind: 'hash', value: `sha256:${hex}` } }]);
    });
});
