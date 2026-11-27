/* ═══════════════════════════════════════════════════════════════
   TOOLS-H9 Job 1 — "finished Upscale job never lands" regression guard.

   Full real path, end to end, with ONLY @fal-ai/client mocked: the real
   /api/studio-bridge route.ts POST handler (mode:'submit' then mode:'poll')
   → the real fal-seedvr manifest's asyncLifecycle.poll() → the real
   fal-queue.ts result() unwrap → the real pollAsyncJob()/responseTransformer
   → the real respondWithUsage() response shape. Feeds the EXACT completed-job
   JSON from the live evidence (Axon, 2026-11-08):
     {"video":{"url":"https://v3b.fal.media/files/…mp4", ...},"seed":715226318}

   FINDING (see MAP.md Traps): this does NOT reproduce a lost URL today —
   fal-queue.ts's result() already unwraps @fal-ai/client's `{data,requestId}`
   queue-result wrapper (fixed 2026-10-22, well before this evidence). This
   test is therefore a REGRESSION GUARD for that exact wrapper bug class,
   not a fail→fix test — if it ever starts failing, the wrapper-unwrap
   regressed. The real TOOLS-H9 bug was Job 2 (see finishing-tool-pending-
   on-filing-error.test.ts): runFinishingTool's fileFinishingResult() throw
   was never caught, so a job that WAS landing fine here still got dropped
   entirely downstream, with no pending state left for "Check again".
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi } from 'vitest';

vi.mock('next/server', async (importOriginal) => {
    const actual = await importOriginal<typeof import('next/server')>();
    return { ...actual, after: (_fn: () => unknown) => {} };
});

vi.mock('@fal-ai/client', () => ({
    createFalClient: () => ({
        queue: {
            submit: async () => ({
                request_id: '01a1bcb6-live-evidence',
                status_url: 'https://queue.fal.run/fal-ai/seedvr/upscale/video/requests/01a1bcb6-live-evidence/status',
                response_url: 'https://queue.fal.run/fal-ai/seedvr/upscale/video/requests/01a1bcb6-live-evidence',
            }),
            status: async () => ({
                status: 'COMPLETED',
                response_url: 'https://queue.fal.run/fal-ai/seedvr/upscale/video/requests/01a1bcb6-live-evidence',
            }),
            // @fal-ai/client's REAL shape: Result<T> = { data: <payload>, requestId }.
            result: async () => ({
                data: {
                    video: {
                        url: 'https://v3b.fal.media/files/abc.mp4',
                        content_type: 'video/mp4',
                        file_name: 'abc.mp4',
                        file_size: 28053988,
                    },
                    seed: 715226318,
                },
                requestId: '01a1bcb6-live-evidence',
            }),
            cancel: async () => {},
        },
    }),
}));

import { POST } from '@/app/api/studio-bridge/route';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

function postReq(body: unknown): Request {
    return new Request('http://localhost/api/studio-bridge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
}

describe('TOOLS-H9 Job 1 — fal-seedvr completed job lands cdnUrl through the real route', () => {
    it('submit → poll round-trips the live-evidence video URL, never losing it to the SDK wrapper', async () => {
        const request: VideoGenerationRequest = {
            type: 'video',
            capability: 'video-to-video',
            prompt: '',
            sourceVideo: 'https://example.com/source-1s-clip.mp4',
        };

        // ── mode: 'submit' ──
        const submitRes = await POST(postReq({
            request,
            providerKeys: { falKey: 'fake-fal-key' },
            preferredProvider: 'fal-seedvr',
            mode: 'submit',
        }) as never);
        const submitBody = await submitRes.json();
        expect(submitRes.status).toBe(200);
        expect(submitBody.pollToken).toBeTruthy();

        // ── mode: 'poll' — fal reports COMPLETED on the very first check ──
        const pollRes = await POST(postReq({
            providerKeys: { falKey: 'fake-fal-key' },
            mode: 'poll',
            pollToken: submitBody.pollToken,
        }) as never);
        const pollBody = await pollRes.json();

        expect(pollRes.status).toBe(200);
        expect(pollBody.done).toBe(true);
        expect(pollBody.cdnUrl).toBe('https://v3b.fal.media/files/abc.mp4');
        expect(pollBody.outputUrl).toBe('https://v3b.fal.media/files/abc.mp4');
    });
});
