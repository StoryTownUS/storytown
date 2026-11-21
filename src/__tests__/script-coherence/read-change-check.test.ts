/* LOCK (owner 2026-11-16, Step 3b): after the AD ran readScriptAgain, its change check told the owner the read made
   "46 things you didn't ask for" and dumped a raw change log (ids, scriptSpans, techLineId, dramaticQuestion) into
   the chat. The read's rebuilt shots / tech lines / Bible fills ARE the asked change; and NO tool's chat text carries
   an id or a field name — plain words only (the by-id detail goes to the record). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [], deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
vi.mock('@/lib/studio-bridge', async (orig) => ({
    ...(await orig<typeof import('@/lib/studio-bridge')>()),
    route: async () => {
        const { shelfRoute } = await import('./shelf');
        shelfRoute.calls++;
        if (shelfRoute.answer === null) throw new Error('no recorded answer for this script');
        return { provider: 'fal-llm', cost: 0, metadata: { text: shelfRoute.answer, model: 'recorded-fixture', inputTokens: 1, outputTokens: 1 } };
    },
}));
vi.mock('@/lib/usage-recorder', async (orig) => ({ ...(await orig<typeof import('@/lib/usage-recorder')>()), recordTextUsage: () => Promise.resolve() }));

import { importOnShelf, fixture, techFixtureOf, shelfRoute } from './shelf';
import { snapshotWorld, diffWorld } from '@/lib/assistant-director/ad-world';
import { withUnasked } from '@/lib/assistant-director/ad-executor';
import { confirmChange } from '@/lib/assistant-director/ad-change-check';
import { readScriptAgain } from '@/lib/assistant-director/ad-script-tools';

const SCRIPT = 'standin-quarter.fountain';
const RAW = /sr-|tl-|scriptSpans|techLineId|dramaticQuestion|auto-/;

describe('Step 3b — readScriptAgain: no "things you didn\'t ask for", no raw change log in the chat', () => {
    it('the read\'s rebuilt shots, tech lines and Bible fills are the asked change; the result is plain words', async () => {
        await importOnShelf(fixture(SCRIPT), SCRIPT, { techAnswer: null }); // the rules' shots stand (no key yet)
        shelfRoute.answer = techFixtureOf(SCRIPT);
        const before = (await snapshotWorld())!;
        const ran = await readScriptAgain.run({}, {} as never);
        expect(ran.ok).toBe(true);
        const checked = await confirmChange('readScriptAgain', {}, ran, { changes: diffWorld(before, (await snapshotWorld())!) });
        expect(checked.ok).toBe(true);
        expect(checked.message).toMatch(/Checked: rebuilt \d+ shots from \d+ lines/);
        const out = await withUnasked('readScriptAgain', {}, checked, before);
        expect(out.unasked).toBeUndefined();
        expect(out.message).not.toMatch(RAW);

        // the SAME changes under a tool that did not ask for them: reported — in plain words, never ids / field names
        const other = await withUnasked('renameProject', { name: 'X' }, { ok: true, message: 'Renamed.' }, before);
        expect(other.unasked).toMatch(/\d+ storyboard shots? (changed|added|removed)/);
        expect(other.unasked).not.toMatch(RAW);
        expect(other.message).not.toMatch(RAW);
    });
});
