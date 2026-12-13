// @vitest-environment jsdom
/* CHANGE-CARD-FAIL-REASON (owner's AD log 2026-12-08/09: "Restyle failed" / "Replace Character failed" with no reason).
   The cause: the card rang the Bell with the title "Restyle failed" and the reason only in `detail`, and the AD's Bell
   view (ad-state-report) printed only the title; a host page that is not JSON (timeout / size limit) became a bare
   "failed (504)". Locks (no paid calls — fetch + the decider are mocked): the engine's OWN error words reach the card's
   error line, the Bell line, and the AD's view. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const CELL = { pick: 'runway|aleph2', bridgeId: 'runway', modelId: 'aleph2', run: { manifestId: 'runway', modelId: 'aleph2' },
    words: 'Aleph 2.0 · Runway', named: true, local: false, send: { seconds: 5, aspect: '16:9' } };
vi.mock('@/components/vpb/ltx/video-cell', () => ({ videoCell: async () => CELL, ranAnotherCell: () => '' }));
vi.mock('@/components/vpb/ltx/clip-ai', () => ({ probeMedia: async () => ({ duration: 5 }) }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({}) }));
vi.mock('@/lib/fetchAI', () => ({ recordUsageFromResponse: () => {} }));
vi.mock('@/stores/error-log-store', async (orig) => ({ ...(await orig<typeof import('@/stores/error-log-store')>()), bell: () => {} }));

const ENGINE_SAID = 'Runway refused the job: Content moderation flagged the input video';
let answer: () => Response;
beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => answer()));
});

async function run(key: string) {
    const { runModifier } = await import('@/components/vpb/run-modifier');
    return runModifier({ key, runState: 'byok' } as never, { imageUrl: 'https://cdn.example/take.mp4' } as never,
        { prompt: 'make it night', cell: CELL.pick, characterImageUrl: 'https://cdn.example/face.png' });
}

describe('a failed Change it run says WHY in the engine\'s own words', () => {
    it('Restyle: the server\'s error (the engine\'s words) reaches the thrown message, naming the engine', async () => {
        answer = () => Response.json({ error: `Video routing failed: ${ENGINE_SAID}` }, { status: 500 });
        await expect(run('restyle')).rejects.toThrow(`Aleph 2.0 · Runway failed: Video routing failed: ${ENGINE_SAID}`);
    });
    it('Replace Character: the perf door\'s error words come through', async () => {
        answer = () => Response.json({ error: ENGINE_SAID }, { status: 502 });
        await expect(run('replace-char')).rejects.toThrow(ENGINE_SAID);
    });
    it('a host page that is not JSON (timeout) is said in plain words, never a bare status number', async () => {
        answer = () => new Response('An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT', { status: 504 });
        await expect(run('restyle')).rejects.toThrow(/stopped waiting for the engine.*FUNCTION_INVOCATION_TIMEOUT/);
        await expect(run('replace-char')).rejects.toThrow(/stopped waiting for the engine.*FUNCTION_INVOCATION_TIMEOUT/);
    });
    it('the card\'s line carries the reason in the line itself (the Bell + the AD read the line)', async () => {
        const { failLine } = await import('@/components/vpb/MuybridgeModifierNode');
        expect(failLine('Restyle', ENGINE_SAID)).toBe(`Restyle failed: ${ENGINE_SAID}`);
        expect(failLine('Replace Character', '  ')).toBe('Replace Character failed: the run failed and gave no reason.');
    }, 30_000); // cold import of the whole card module — over 5 s under the full suite's load
    it('the AD\'s Bell view shows a line\'s detail (its reason), not just the title', async () => {
        const { happeningNowLines } = await import('@/lib/assistant-director/ad-state-report');
        const lines = happeningNowLines([{ id: 'e1', timestamp: 2, message: 'Restyle failed', detail: ENGINE_SAID, kind: 'error', read: false } as never], 0, []);
        expect(lines.join('\n')).toContain(`Restyle failed — ${ENGINE_SAID}`);
    });
});
