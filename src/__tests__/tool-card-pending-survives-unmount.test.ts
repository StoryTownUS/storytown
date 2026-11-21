/* ═══════════════════════════════════════════════════════════════
   TOOLS-H12 — a paid tool-card job forgotten when the page changes.

   Root cause (see MAP.md "TOOLS-H12" and run-bridge-job.ts): a submitted,
   already-billed fal job's internal poll loop (`runBridgeJob`) threw
   straight through `runFinishingTool`/`runFinishingCard`'s catch on a
   transient network blip (aborted fetch on a page nav, ECONNRESET, a
   laptop sleep) — `pending` was never written to the card because it is
   only ever set from a SUCCESSFUL `{pending:true}` return, never from a
   caught throw. Fix: `runBridgeJob`'s poll loop now degrades any non
   `BridgeJobFailedError` throw to the same `{pending}` shape the
   deadline-exceeded branch already returns.

   This test drives the REAL `runFinishingCard`/`resumeFinishingCard`
   (finishing-card-run.ts) through the REAL `finishing-tool.ts` and the
   REAL (fixed) `run-bridge-job.ts` — only the network edge (`fetch`) and
   a few framework-boundary modules (grid/registry/key-access/browser-
   truth/media-store/providerStore/bin-media) are mocked, so the actual
   fix under test really runs.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));
vi.mock('@/lib/ai/key-bag', () => ({ buildKeyBag: () => ({}) }));
vi.mock('@/lib/studio-bridge/registry', () => ({
    getVerifiedProvidersForCapability: () => [
        { id: 'fal-seedvr', name: 'SeedVR2', asyncLifecycle: true, models: [{ id: 'seedvr2' }] },
    ],
    getProvidersForCapability: () => [
        { id: 'fal-seedvr', name: 'SeedVR2', asyncLifecycle: true, models: [{ id: 'seedvr2' }] },
    ],
    getProviderById: () => ({ capabilities: ['video-to-video'] }),
}));
vi.mock('@/lib/studio-bridge/key-access', () => ({ runGate: () => ({ allowed: true }) }));
vi.mock('@/lib/studio-bridge/browser-truth', () => ({ browserTruthContextNow: async () => ({}) }));
vi.mock('@/lib/media-store', () => ({ getMedia: async () => new Blob(['x'], { type: 'video/mp4' }) }));
vi.mock('@/lib/providerStore', () => ({ getProviderConfig: () => ({ falKey: 'fake' }) }));
const putMediaToBinMock = vi.fn(async () => {});
vi.mock('@/lib/bin-media', () => ({ putMediaToBin: (...args: unknown[]) => putMediaToBinMock(...args) }));
vi.mock('@/lib/studio-bridge/grid', () => ({
    gridCellByMenuId: (menuId: string) => {
        if (menuId !== 'fal-seedvr|seedvr2') return undefined;
        return {
            door: { manifestId: 'fal-seedvr', doorName: 'SeedVR2', doorModelId: 'seedvr2' },
            doorModelId: 'seedvr2',
            jobs: ['refine'],
            abilities: ['refine'],
            price: 0.25,
        };
    },
}));
import { FINISH_HANDLES } from '@/components/vpb/muybridge-connect';
import {
    runFinishingCard, resumeFinishingCard, isCardRunning, clearCardRunning,
    type FinishingRunNode, type FinishingRunEdge, type FinishingCardRunDeps, type FinishingRunSpec,
} from '@/components/vpb/ltx/finishing-card-run';

const spec: FinishingRunSpec = { name: 'Refine Details', job: 'refine' as never };

function harness(nodes: FinishingRunNode[], edges: FinishingRunEdge[]): { deps: FinishingCardRunDeps; patches: Array<[string, Record<string, unknown>]> } {
    const patches: Array<[string, Record<string, unknown>]> = [];
    return {
        patches,
        deps: {
            getNodes: () => nodes,
            getEdges: () => edges,
            updateCardData: (id: string, p: Record<string, unknown>) => {
                patches.push([id, p]);
                const n = nodes.find(x => x.id === id);
                if (n) n.data = { ...(n.data ?? {}), ...p };
            },
        },
    };
}

function makeNodes(cardId = 'refine-1'): FinishingRunNode[] {
    return [
        { id: 'clip', data: { mediaKey: 'vault:in' } },
        { id: cardId, type: 'refineNode', data: { engine: { manifestId: 'fal-seedvr', modelId: 'seedvr2' } } },
    ];
}
function makeEdges(cardId = 'refine-1'): FinishingRunEdge[] {
    return [{ source: 'clip', target: cardId, targetHandle: FINISH_HANDLES.clipIn }];
}
const edges: FinishingRunEdge[] = makeEdges();

/** Stateful fetch stub: the `/api/studio-bridge` submit leg always succeeds once with
 *  pollToken TOK1/jobId J1; each `mode:'poll'` call pops one behaviour off `pollBehaviors`
 *  (throwing or resolving, in order); a GET to the fake CDN url downloads the finished blob. */
function installFetchStub(pollBehaviors: Array<() => { ok: boolean; status?: number; json?: () => Promise<unknown>; blob?: () => Promise<Blob> }>) {
    let submitCalls = 0;
    let pollIndex = 0;
    const fetchMock = vi.fn(async (url: unknown, init?: { body?: string }) => {
        const u = String(url);
        if (u.includes('/api/studio-bridge')) {
            const body = JSON.parse(init?.body ?? '{}');
            if (body.mode === 'submit') {
                submitCalls++;
                return { ok: true, json: async () => ({ pollToken: 'TOK1', jobId: 'J1' }) };
            }
            if (body.mode === 'poll') {
                const behavior = pollBehaviors[pollIndex++];
                if (!behavior) throw new Error('test setup: ran out of poll behaviours');
                return behavior();
            }
        }
        if (u.includes('result.mp4')) {
            return { ok: true, blob: async () => new Blob(['done'], { type: 'video/mp4' }) };
        }
        throw new Error(`unexpected fetch: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return { fetchMock, submitCallsGetter: () => submitCalls, pollCallsGetter: () => pollIndex };
}

describe('TOOLS-H12 — a paid tool-card job survives a page change (fal finished, the card still gets it)', () => {
    beforeEach(() => {
        putMediaToBinMock.mockClear();
        vi.unstubAllGlobals();
        vi.stubGlobal('FileReader', class {
            onload: (() => void) | null = null;
            result: string | null = null;
            readAsDataURL() { this.result = 'data:video/mp4;base64,AAAA'; this.onload?.(); }
        });
    });

    it('submit→pending survives, a resume-time abort/network blip keeps it, unmount/reload never loses it, and it lands exactly once with exactly one submit', async () => {
        const { fetchMock, submitCallsGetter } = installFetchStub([
            // The submit call's OWN internal poll loop (inside runBridgeJob) hits a transient
            // network blip FIRST — this is the exact TOOLS-H12 bug: a page nav aborts the
            // in-flight poll fetch right after a real submit. The fix must turn this into a
            // clean {pending} instead of letting it blow up through the whole call chain.
            () => { throw new DOMException('aborted', 'AbortError'); },
        ]);

        const nodes = makeNodes();
        const { deps } = harness(nodes, edges);

        const r1 = await runFinishingCard(spec, 'refine-1', deps);
        expect(r1).toEqual({ ok: 'pending' });
        // Node data holds the pending job id right after submit — nothing was lost even though
        // the ONE poll made during this very call threw.
        const pending1 = nodes[1].data!.pending as { jobId: string; resumeToken: unknown };
        expect(pending1.jobId).toBe('J1');
        expect(submitCallsGetter()).toBe(1);

        // "Check again" while the card is still mounted — the resume leg (pollBridgeJobOnce,
        // a single mode:'poll' POST, NOT inside runBridgeJob's loop) now hits ANOTHER kind of
        // transient error. The existing resumeFinishingCard catch must ALSO keep it.
        fetchMock.mockImplementationOnce(async () => { throw new TypeError('Failed to fetch'); });
        const r2 = await resumeFinishingCard(spec, 'refine-1', deps);
        expect(r2.ok).toBe(false);
        const pending2 = nodes[1].data!.pending as { jobId: string; resumeToken: unknown };
        expect(pending2.jobId).toBe('J1');
        expect(submitCallsGetter()).toBe(1); // still only ONE submit, no second paid job

        // Simulate the page changing away and back: nothing in this module tears pending down
        // on unmount/reload — dropping the old deps/closure and building fresh ones (as a real
        // remount does) must not touch the card's saved data at all.
        const nodesAfterReload = nodes.map(n => ({ ...n, data: { ...n.data } }));
        const { deps: depsAfterReload } = harness(nodesAfterReload, edges);
        expect((nodesAfterReload[1].data!.pending as { jobId: string }).jobId).toBe('J1');

        // The NEW mount's resume effect (MuybridgeFinishingNode's mount useEffect) calls
        // resumeFinishingCard again with the fresh deps — this time fal's job is actually done.
        fetchMock.mockImplementationOnce(async () => ({
            ok: true,
            json: async () => ({ done: true, cdnUrl: 'https://cdn.example.com/result.mp4', generationId: 'J1', cost: 0.25 }),
        }));
        const r3 = await resumeFinishingCard(spec, 'refine-1', depsAfterReload);
        expect(r3.ok).toBe(true);
        expect(putMediaToBinMock).toHaveBeenCalledTimes(1);
        expect(nodesAfterReload[1].data!.pending).toBeUndefined();
        expect((nodesAfterReload[1].data!.versions as unknown[]).length).toBe(1);
        expect(submitCallsGetter()).toBe(1); // exactly ONE submit across the WHOLE lifecycle
    });

    it('a BridgeJobFailedError (the maker itself says the job failed) clears pending and leaves a loud error — never "still being made"', async () => {
        installFetchStub([
            () => ({ ok: true, json: async () => ({ pending: true, jobId: 'J2', message: 'queued' }) }),
        ]);
        const nodes = makeNodes();
        const { deps } = harness(nodes, edges);

        const r1 = await runFinishingCard(spec, 'refine-1', deps);
        expect(r1).toEqual({ ok: 'pending' });
        expect((nodes[1].data!.pending as { jobId: string }).jobId).toBe('J2');

        vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: { body?: string }) => {
            const u = String(url);
            if (u.includes('/api/studio-bridge')) {
                const body = JSON.parse(init?.body ?? '{}');
                if (body.mode === 'poll') {
                    return { ok: false, status: 422, json: async () => ({ jobFailed: true, error: 'model crashed' }) };
                }
            }
            throw new Error(`unexpected fetch: ${u}`);
        }));
        const r2 = await resumeFinishingCard(spec, 'refine-1', deps);
        expect(r2.ok).toBe(false);
        expect(nodes[1].data!.pending).toBeUndefined();
        expect((nodes[1].data!.error as string)).toMatch(/model crashed/);
        expect((nodes[1].data!.error as string)).toMatch(/Make it again/);
    });

    it('TOOLS-H12b: a job whose poll NEVER returns still saves pending the instant it is submitted, and a reload lands it once', async () => {
        const cardId = 'refine-hang';
        const nodes = makeNodes(cardId);
        const edgesFor = makeEdges(cardId);
        const { deps } = harness(nodes, edgesFor);

        // Submit succeeds; every poll call hangs forever (the fetch that outlives the page —
        // exactly what fal job 01a1bcf9 looked like: submitted, then nothing ever came back on
        // this tab because the user left before the poll settled).
        const fetchMock = vi.fn(async (url: unknown, init?: { body?: string }) => {
            const u = String(url);
            if (u.includes('/api/studio-bridge')) {
                const body = JSON.parse(init?.body ?? '{}');
                if (body.mode === 'submit') return { ok: true, json: async () => ({ pollToken: 'TOK-HANG', jobId: 'J-HANG' }) };
                if (body.mode === 'poll') return new Promise(() => { /* never resolves */ });
            }
            throw new Error(`unexpected fetch: ${u}`);
        });
        vi.stubGlobal('fetch', fetchMock);

        // Fake timers: runBridgeJob's poll loop sleeps on a real setTimeout between polls. We
        // never advance the clock past 0, so the loop never even reaches the hung poll fetch —
        // it just parks on that sleep, and the call below is deliberately left in flight.
        vi.useFakeTimers();
        try {
            const stillRunning = runFinishingCard(spec, cardId, deps);
            void stillRunning; // intentionally never awaited — this IS "still polling in the tab"

            // Flush the submit leg's own promise chain (fetch -> json -> onSubmitted), which is
            // all plain microtasks firing BEFORE the loop's first timer — no real/fake sleep
            // needed to observe it.
            await vi.advanceTimersByTimeAsync(0);

            const pendingNow = nodes.find(n => n.id === cardId)!.data!.pending as { jobId: string; resumeToken: unknown } | undefined;
            expect(pendingNow?.jobId).toBe('J-HANG');
            expect(isCardRunning(cardId)).toBe(true);
            expect(fetchMock.mock.calls.filter(c => { try { return JSON.parse((c[1] as { body?: string } | undefined)?.body ?? '{}').mode === 'submit'; } catch { return false; } }).length).toBe(1);

            // Simulate an actual page reload: fresh nodes/deps built from what was saved, AND the
            // in-memory in-flight lock cleared — a real reload wipes ALL JS memory, including the
            // TOOLS-H11 registry; the old hung call's promise is gone with the old page.
            clearCardRunning(cardId);
            const nodesAfterReload = nodes.map(n => ({ ...n, data: { ...n.data } }));
            const { deps: depsAfterReload } = harness(nodesAfterReload, edgesFor);

            const fetchMockAfterReload = vi.fn(async (url: unknown, init?: { body?: string }) => {
                const u = String(url);
                if (u.includes('/api/studio-bridge')) {
                    const body = JSON.parse(init?.body ?? '{}');
                    if (body.mode === 'poll') return { ok: true, json: async () => ({ done: true, cdnUrl: 'https://cdn.example.com/result.mp4', generationId: 'J-HANG', cost: 0.25 }) };
                }
                if (u.includes('result.mp4')) return { ok: true, blob: async () => new Blob(['done'], { type: 'video/mp4' }) };
                throw new Error(`unexpected fetch: ${u}`);
            });
            vi.stubGlobal('fetch', fetchMockAfterReload);

            const resumed = await resumeFinishingCard(spec, cardId, depsAfterReload);
            expect(resumed.ok).toBe(true);
            expect(putMediaToBinMock).toHaveBeenCalledTimes(1);
            expect(nodesAfterReload.find(n => n.id === cardId)!.data!.pending).toBeUndefined();
            expect((nodesAfterReload.find(n => n.id === cardId)!.data!.versions as unknown[]).length).toBe(1);
            // Exactly ONE submit across the whole lifecycle — resume never resubmits a paid job.
            const resubmitted = fetchMockAfterReload.mock.calls.some(c => { try { return JSON.parse((c[1] as { body?: string } | undefined)?.body ?? '{}').mode === 'submit'; } catch { return false; } });
            expect(resubmitted).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('TOOLS-H12b: while the original run is still in flight, the resume entry point refuses — no poll, no second version', async () => {
        const cardId = 'refine-inflight';
        const nodes = makeNodes(cardId);
        const edgesFor = makeEdges(cardId);
        const { deps } = harness(nodes, edgesFor);

        // Every fetch hangs forever — the original call never even gets past its own submit, let
        // alone finishes. We only care that the SECOND entry point (resume) is refused outright.
        const fetchMock = vi.fn(async () => new Promise<never>(() => { /* never resolves */ }));
        vi.stubGlobal('fetch', fetchMock);

        const originalRun = runFinishingCard(spec, cardId, deps); // not awaited — still in flight
        // markCardRunning happens synchronously before runFinishingCard's first await, so the
        // lock is already held the instant this line returns — no tick needed to observe it.
        expect(isCardRunning(cardId)).toBe(true);

        const fetchCallsBeforeResume = fetchMock.mock.calls.length;
        const resumeResult = await resumeFinishingCard(spec, cardId, deps);
        expect(resumeResult).toEqual({ ok: false, error: 'Refine Details: already being made — wait for it (no second charge).' });
        // Resume made ZERO extra network calls — it refused before touching the network at all.
        expect(fetchMock.mock.calls.length).toBe(fetchCallsBeforeResume);
        expect(nodes.find(n => n.id === cardId)!.data!.versions).toBeUndefined();

        clearCardRunning(cardId); // simulate the original call eventually erroring/timing out
        void originalRun;
    });
});
