/* ═══════════════════════════════════════════════════════════════
   Hole 16 proof — surpriseMe (2026-10-23)

   The retired old centre chat's "Surprise me" is now an AD tool, backed
   by the SAME fetch+parse the old handleSurpriseMe ran (moved to
   `@/lib/story-spark` `fetchSpark`). Proves:

     - the tool returns the spark's title/text/source as structured data,
     - the route is treated as FREE — reversible, so the executor never
       demands approval (no gate for a public read-only API),
     - it registers in the AD registry AND the headless MCP listing,
     - loud failures: a bad response is `ok:false`, never a silent empty idea.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { surpriseMe } from '@/lib/assistant-director/ad-spark-tool';
import { fetchSpark } from '@/lib/story-spark';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { internalTools } from '@/lib/assistant-director/ad-outside';

/** Stand-in for the route so no network is touched. */
const net = vi.hoisted(() => ({ status: 200, body: '' as string, boom: false, url: '' }));

vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    net.url = String(url);
    if (net.boom) throw new Error('network down');
    return {
        ok: net.status >= 200 && net.status < 300,
        status: net.status,
        json: async () => JSON.parse(net.body),
    } as unknown as Response;
}));

/** getAuthHeaders hits Supabase — not our concern here. */
vi.mock('@/lib/getAuthHeaders', () => ({
    getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
}));

beforeEach(() => {
    net.status = 200;
    net.boom = false;
    net.body = JSON.stringify({
        title: 'How Venice was built',
        vision: 'Millions of wooden stakes driven into a lagoon floor.',
    });
});
afterEach(() => {
    (globalThis.fetch as unknown as { mockClear: () => void }).mockClear();
});

describe('surpriseMe (Hole 16)', () => {
    it('fetches a spark and returns title + text + source — no approval needed (free, reversible)', async () => {
        // Reversible → the executor must NOT demand approval.
        const out = await executeADTool({ tool: 'surpriseMe', args: { source: 'wikipedia' } });
        expect(out.status).toBe('done');
        expect(out.result).toMatchObject({ ok: true });
        expect(out.result.data).toMatchObject({
            title: 'How Venice was built',
            text: 'Millions of wooden stakes driven into a lagoon floor.',
            source: 'wikipedia',
        });
        expect(String(out.result.message)).toContain('How Venice was built');
        // It really called the app's own route with the source.
        expect(net.url).toContain('/api/spark-random?source=wikipedia');
    });

    it('source=met picks the Met lane; a missing source defaults to wikipedia', async () => {
        await surpriseMe.run({ source: 'met' });
        expect(net.url).toContain('source=met');
        await surpriseMe.run({});
        expect(net.url).toContain('source=wikipedia');
    });

    it('is registered in the AD registry AND the MCP listing, ungated', () => {
        expect(getADTool('surpriseMe')).toBe(surpriseMe);
        expect(AD_TOOLS).toContain(surpriseMe);
        const row = internalTools().find((t) => t.name === 'surpriseMe');
        expect(row).toBeTruthy();
        expect(row!.asksFirst).toBe(false); // reversible levers never ask-first
    });

    it('loud failures: a bad response is a refusal, never a silent empty spark', async () => {
        net.status = 500;
        net.body = JSON.stringify({ error: 'Failed to fetch random spark. Try again.' });
        const res = await surpriseMe.run({ source: 'wikipedia' });
        expect(res.ok).toBe(false);
        expect(String(res.message).length).toBeGreaterThan(0);

        net.status = 200;
        net.body = JSON.stringify({ title: '', vision: '' });
        expect((await surpriseMe.run({ source: 'wikipedia' })).ok).toBe(false);

        net.boom = true;
        expect((await surpriseMe.run({ source: 'wikipedia' })).ok).toBe(false);
        // fetchSpark itself throws — the one door, also loud.
        await expect(fetchSpark('wikipedia')).rejects.toThrow();
    });

    it('accepts the route\'s older `text` field as the spark prose', async () => {
        net.body = JSON.stringify({ title: 'Old shape', text: 'Prose from the legacy field.' });
        const res = await surpriseMe.run({});
        expect(res.ok).toBe(true);
        expect(res.data).toMatchObject({ text: 'Prose from the legacy field.' });
    });
});
