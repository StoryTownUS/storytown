/* ═══════════════════════════════════════════════════════════════
   #36 v3 — Bridge Keyframed Test Endpoint

   POST /api/bridge-test
   Tests keyframed-start-end × {google-omni, ltx-direct, fal-ltx}
   × {1080p, 4K} via direct executeManifest(), with:
   - URL-host proof (request host + output host, not self-reported provider)
   - Shared prepareFramesForBridge() (production code path)
   - recordAICall spend tracking
   - Video byte fetch + MP4 dimension parsing

   Body: {
     manifestId?: string,       // specific manifest to test
     resolution?: '1080p'|'4k', // per-row resolution
     firstFrame?: string,       // data URI — caller-supplied or fixture default
     lastFrame?: string,        // data URI — caller-supplied or fixture default
     providerKeys: Record<string, string>,
     matrix?: boolean,          // true = run the full 6-row matrix
   }

   Gate: a row passes ONLY IF:
   1. Request URL host matches expected API domain for the manifest
   2. Output URL host matches expected output domain
   3. Video bytes fetched with proper download auth
   4. Spend recorded via recordAICall

   Directive: DIRECTIVE_36_BRIDGE_TEST_KEYFRAMED_MATRIX.md
   ═══════════════════════════════════════════════════════════════ */

import { NextResponse } from 'next/server';
import { buildKeyBag, resolveKey } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { executeManifest } from '@/lib/studio-bridge/routing';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { prepareFramesForBridge } from '@/lib/ai/prepare-frames';
import { parseMp4Dimensions } from '@/lib/ai/parse-mp4-dimensions';
import { recordAICall } from '@/lib/llm/llmLogger';
import type { GenerationResult, GenerationRequest, VideoGenerationRequest } from '@/lib/studio-bridge/types';
import { apiError } from '@/lib/apiResponse';
import { getTestFirstFrame, getTestLastFrame } from './test-frames';
import { isOwnerRequest, notFoundResponse } from '@/lib/observability/owner';

// ═══════════════════════════════════════════════════════════════
// Test fixture: expected URL hosts per manifest (Amendment 2)
// These are TEST ASSERTIONS, NOT part of the manifest itself.
// ═══════════════════════════════════════════════════════════════

/** Expected REQUEST URL hosts — the API domain the manifest hits */
const EXPECTED_REQUEST_HOSTS: Record<string, string[]> = {
    // t_22926c81: Google video's live manifest is google-omni (Gemini Omni Flash),
    // which POSTs to the Interactions API on generativelanguage.googleapis.com.
    'google-omni': ['generativelanguage.googleapis.com'],
    'ltx-direct': ['api.ltx.video'],
    'fal-ltx': ['queue.fal.run'],
};

/** Expected OUTPUT URL hosts — where the generated video lives */
const EXPECTED_OUTPUT_HOSTS: Record<string, string[]> = {
    // Google video returns inline base64 → routeVideo decodes + hostVideo → Supabase.
    'google-omni': ['supabase.co'],
    // ltx-direct binary MP4 → hostVideo → Supabase signed URL
    // ltx-direct JSON/async → api.ltx.video video_url
    'ltx-direct': ['supabase.co', 'api.ltx.video'],
    'fal-ltx': ['fal.media', 'v3.fal.media', 'v3b.fal.media'],
};

// ═══════════════════════════════════════════════════════════════
// Matrix definition — exactly 6 rows
// ═══════════════════════════════════════════════════════════════

interface MatrixRow {
    manifestId: string;
    resolution: '1080p' | '4k';
}

const KEYFRAMED_MATRIX: MatrixRow[] = [
    { manifestId: 'google-omni', resolution: '1080p' },
    { manifestId: 'google-omni', resolution: '4k' },
    { manifestId: 'ltx-direct', resolution: '1080p' },
    { manifestId: 'ltx-direct', resolution: '4k' },
    { manifestId: 'fal-ltx', resolution: '1080p' },
    { manifestId: 'fal-ltx', resolution: '4k' },
];

// ═══════════════════════════════════════════════════════════════
// Result type
// ═══════════════════════════════════════════════════════════════

interface TestResult {
    manifestId: string;
    manifestName: string;
    capability: string;
    resolution: string;
    wireVerified: boolean;
    status: 'pass' | 'fail' | 'skip' | 'no-key' | 'request-host-mismatch' | 'output-host-mismatch' | 'download-failed';
    latencyMs?: number;
    /** Host from the manifest's requestTransformer URL */
    requestHost?: string;
    /** Host from the output URL */
    outputHost?: string;
    /** Self-reported provider (display only — NOT the gate) */
    actualProvider?: string;
    outputUrl?: string;
    /** Video download results (Amendment 3) */
    bytes?: number;
    contentType?: string;
    dimensions?: { width: number; height: number } | 'unparsed';
    cost?: number | null;
    error?: string;
}

// ═══════════════════════════════════════════════════════════════
// POST handler
// ═══════════════════════════════════════════════════════════════

export async function POST(request: Request) {
    // Security hardening 2026-11-27: a diagnostic harness, not a user door — on the live site only a verified admin
    // gets past (everyone else: the same plain 404 /observability gives). Signed-in check = middleware (no longer exempt).
    if (process.env.VERCEL_ENV === 'production' && !(await isOwnerRequest(request))) return notFoundResponse(request);
    try {
        const body = await request.json();
        const keyBag = await resolveKeyBag(request, buildKeyBag(body.providerKeys));
        const {
            manifestId,
            resolution,
            firstFrame: callerFirstFrame,
            lastFrame: callerLastFrame,
            matrix,
        } = body as {
            manifestId?: string;
            resolution?: '1080p' | '4k';
            firstFrame?: string;
            lastFrame?: string;
            matrix?: boolean;
        };

        // Use caller-supplied frames or fall back to fixture defaults
        const firstFrame = callerFirstFrame || getTestFirstFrame();
        const lastFrame = callerLastFrame || getTestLastFrame();

        const results: TestResult[] = [];

        if (matrix) {
            // ── Full keyframed matrix (6 rows) ──
            for (const row of KEYFRAMED_MATRIX) {
                const result = await runKeyframedTest(
                    row.manifestId,
                    row.resolution,
                    firstFrame,
                    lastFrame,
                    keyBag,
                );
                results.push(result);
            }
        } else if (manifestId) {
            // ── Single manifest test ──
            const res = resolution || '1080p';
            const result = await runKeyframedTest(
                manifestId,
                res,
                firstFrame,
                lastFrame,
                keyBag,
            );
            results.push(result);
        } else {
            return NextResponse.json(
                { error: 'Specify { matrix: true } for the full 6-row keyframed matrix, or { manifestId, resolution } for a single test.' },
                { status: 400 },
            );
        }

        const passed = results.filter(r => r.status === 'pass').length;
        const failed = results.filter(r =>
            r.status === 'fail' ||
            r.status === 'request-host-mismatch' ||
            r.status === 'output-host-mismatch' ||
            r.status === 'download-failed',
        ).length;
        const skipped = results.filter(r => r.status === 'skip' || r.status === 'no-key').length;

        return NextResponse.json({
            summary: { total: results.length, passed, failed, skipped },
            results,
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        return apiError(error, 'Bridge test failed');
    }
}

// ═══════════════════════════════════════════════════════════════
// Core test runner — one manifest × one resolution
// ═══════════════════════════════════════════════════════════════

async function runKeyframedTest(
    manifestId: string,
    resolution: '1080p' | '4k',
    firstFrameDataUri: string,
    lastFrameDataUri: string,
    keyBag: Record<string, string | undefined>,
): Promise<TestResult> {
    const manifest = getProviderById(manifestId);
    if (!manifest) {
        return {
            manifestId, manifestName: '?', capability: 'keyframed-start-end',
            resolution, wireVerified: false,
            status: 'fail', error: `Manifest "${manifestId}" not found`,
        };
    }

    // Check key availability
    const key = resolveKey(keyBag, manifest.auth.envVar);
    if (!key) {
        return {
            manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
            resolution, wireVerified: manifest.wireVerified,
            status: 'no-key', error: `No key for ${manifest.auth.envVar}`,
        };
    }

    const t0 = performance.now();

    try {
        console.log(`[BRIDGE-TEST] Testing ${manifestId} / keyframed-start-end @ ${resolution} (DIRECT executeManifest)...`);

        // ── 36.3: Prepare frames through the production path ──
        const prepared = await prepareFramesForBridge({
            capability: 'keyframed-start-end',
            image: firstFrameDataUri,
            endFrameImage: lastFrameDataUri,
        });

        // ── Build the keyframed test request ──
        const testReq: VideoGenerationRequest = {
            type: 'video',
            capability: 'keyframed-start-end',
            prompt: 'Slow dissolve from the first frame to the last frame, cinematic transition',
            duration: 5,
            aspectRatio: '16:9',
            resolution,
            firstFrame: prepared.firstFrame,
            lastFrame: prepared.lastFrame,
        };

        // ── 36.2 (Amendment 2): Assert request host ──
        const transformed = manifest.requestTransformer(testReq as GenerationRequest);
        let requestHost: string;
        try {
            requestHost = new URL(transformed.url).host;
        } catch {
            requestHost = transformed.url; // If URL parsing fails, show raw
        }

        const expectedReqHosts = EXPECTED_REQUEST_HOSTS[manifestId];
        if (expectedReqHosts && !expectedReqHosts.some(h => requestHost.includes(h))) {
            const latencyMs = Math.round(performance.now() - t0);
            console.warn(`[BRIDGE-TEST] ⚠️ REQUEST HOST MISMATCH: ${manifestId} → ${requestHost}`);

            recordAICall({
                channel: 'video', task: 'general', source: 'bridge-test',
                provider: manifestId, model: manifest.models[0]?.id,
                latencyMs, estimatedCost: 0, success: false,
                error: `Request host mismatch: expected ${expectedReqHosts.join('|')}, got ${requestHost}`,
            });

            return {
                manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
                resolution, wireVerified: manifest.wireVerified,
                status: 'request-host-mismatch',
                latencyMs,
                requestHost,
                error: `Request host mismatch: expected ${expectedReqHosts.join('|')}, got ${requestHost}`,
            };
        }

        // Log the resolution field sent to provider
        console.log(`[BRIDGE-TEST] Request body resolution field: ${JSON.stringify(transformed.body?.resolution || transformed.body?.['resolution'])}`);

        // ── Execute the manifest directly ──
        const result: GenerationResult = await executeManifest(manifest, testReq as GenerationRequest, keyBag);

        const latencyMs = Math.round(performance.now() - t0);

        // ── 36.4: Record spend ──
        recordAICall({
            channel: 'video', task: 'general', source: 'bridge-test',
            provider: manifestId, model: manifest.models[0]?.id,
            latencyMs, estimatedCost: result.cost ?? 0, success: true,
            metadata: { videoResolution: resolution },
        });

        // ── 36.2: Assert output URL host ──
        let outputHost = '';
        if (result.outputUrl?.startsWith('http')) {
            try {
                outputHost = new URL(result.outputUrl).host;
            } catch {
                outputHost = 'unparseable';
            }
        } else if (result.outputUrl?.startsWith('data:')) {
            outputHost = 'data-uri';
        }

        const expectedOutHosts = EXPECTED_OUTPUT_HOSTS[manifestId];
        if (expectedOutHosts && !expectedOutHosts.some(h => outputHost.includes(h))) {
            console.warn(`[BRIDGE-TEST] ⚠️ OUTPUT HOST MISMATCH: ${manifestId} → ${outputHost}`);
            return {
                manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
                resolution, wireVerified: manifest.wireVerified,
                status: 'output-host-mismatch',
                latencyMs,
                requestHost,
                outputHost,
                actualProvider: result.provider,
                outputUrl: result.outputUrl?.slice(0, 200),
                cost: result.cost,
                error: `Output host mismatch: expected ${expectedOutHosts.join('|')}, got ${outputHost}`,
            };
        }

        // ── 36.5: Fetch video bytes + parse dimensions ──
        // Gate criterion 3: "bytes fetched with correct download auth"
        // Download-auth is precisely where the original black-video bug lived —
        // a row where the provider 200s but we can't fetch the output is a FAILURE.
        let bytes: number | undefined;
        let contentType: string | undefined;
        let dimensions: { width: number; height: number } | 'unparsed' | undefined;
        let downloadError: string | undefined;

        if (result.outputUrl?.startsWith('http')) {
            try {
                // Google video (google-omni) returns inline base64 that routeVideo
                // already decoded + re-hosted via hostVideo → a Supabase signed URL,
                // so no download key is needed (never append a key to a URL). Other
                // providers' plain https outputs are fetched as-is.
                const downloadUrl = result.outputUrl;

                const videoRes = await fetch(downloadUrl);
                if (videoRes.ok) {
                    // Amendment 3: Fetch full buffer, not just first 4KB
                    const videoBuffer = await videoRes.arrayBuffer();
                    bytes = videoBuffer.byteLength;
                    contentType = videoRes.headers.get('content-type') || undefined;

                    // Parse MP4 dimensions from full buffer
                    if (contentType?.includes('video/') || contentType?.includes('application/octet-stream')) {
                        const parsed = parseMp4Dimensions(videoBuffer);
                        dimensions = parsed || 'unparsed';
                    } else {
                        dimensions = 'unparsed';
                    }
                } else {
                    downloadError = `Video fetch HTTP ${videoRes.status}`;
                    console.warn(`[BRIDGE-TEST] Video fetch failed: ${downloadError}`);
                }
            } catch (fetchErr) {
                downloadError = `Video fetch error: ${(fetchErr as Error).message}`;
                console.warn(`[BRIDGE-TEST] ${downloadError}`);
            }
        } else if (result.outputUrl) {
            downloadError = `Non-HTTP output URL: ${result.outputUrl.slice(0, 50)}`;
        } else {
            downloadError = 'No output URL returned';
        }

        // Gate 3: download must succeed — a pass with blank bytes is a lie
        if (downloadError) {
            console.warn(`[BRIDGE-TEST] ❌ ${manifestId} @ ${resolution}: download-failed: ${downloadError}`);
            return {
                manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
                resolution, wireVerified: manifest.wireVerified,
                status: 'download-failed',
                latencyMs,
                requestHost,
                outputHost,
                actualProvider: result.provider,
                outputUrl: result.outputUrl?.slice(0, 200),
                cost: result.cost,
                error: downloadError,
            };
        }

        console.log(`[BRIDGE-TEST] ✅ ${manifestId} @ ${resolution}: ${latencyMs}ms, cost=${result.cost}, reqHost=${requestHost}, outHost=${outputHost}, bytes=${bytes}, dims=${JSON.stringify(dimensions)}`);

        return {
            manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
            resolution, wireVerified: manifest.wireVerified,
            status: 'pass',
            latencyMs,
            requestHost,
            outputHost,
            actualProvider: result.provider,
            outputUrl: result.outputUrl?.slice(0, 200),
            bytes,
            contentType,
            dimensions,
            cost: result.cost,
        };
    } catch (err) {
        const latencyMs = Math.round(performance.now() - t0);
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`[BRIDGE-TEST] ❌ ${manifestId} @ ${resolution}: ${msg.slice(0, 200)}`);

        // ── 36.4: Record failure spend ──
        recordAICall({
            channel: 'video', task: 'general', source: 'bridge-test',
            provider: manifestId, model: manifest.models[0]?.id,
            latencyMs, estimatedCost: 0, success: false,
            error: msg.slice(0, 200),
        });

        return {
            manifestId, manifestName: manifest.name, capability: 'keyframed-start-end',
            resolution, wireVerified: manifest.wireVerified,
            status: 'fail',
            latencyMs,
            error: msg.slice(0, 300),
        };
    }
}
