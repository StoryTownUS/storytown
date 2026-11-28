/* ─── Story Town — WorldLabs Marble API ─────────────────────────────
   Generates a navigable 3D world from one or more location photos (each with a
   camera direction) or a text prompt, and returns the FULL result set.
   POST /api/worldlabs-generate
   Body: {
     locationId: string,
     prompt?: string,          // legacy text field (still honored)
     // NEW (t_0bab6b4b): a short room description sent NEXT TO the image prompt.
     // Optional; trimmed; max 2,000 chars (longer → 400). Never logged in full.
     textPrompt?: string,
     // NEW (t_90080b0e): 1–4 photos, each carrying the compass direction it faced.
     // 1 photo → Marble 'image' prompt; 2+ → 'multi-image' with azimuths.
     images?: { azimuth: number; dataUrl: string }[],
     imageUrl?: string,        // legacy single-photo field (StepInside / BibleStudio still send it)
     worldlabsKey: string,
     worldId?: string,         // resume a READY world (free — no re-bill)
     operationId?: string,     // resume a PENDING generation (free — same operation)
   }
   Returns (ready):
     { locationId, worldId, worldUrl, worldStatus:'ready',
       spzUrl?, spzUrls?{500k,100k,full_res}, colliderUrl?, panoUrl?,
       metricScaleFactor?, groundPlaneOffset?, caption?, model, thumbnailUrl?,
       creditsBefore?, creditsAfter?, creditsUsed? }

   This route is the LONG-RUN server leg behind the Studio Bridge `world-labs`
   manifest (src/lib/studio-bridge/manifests/world-labs.ts). It owns the slice
   Marble needs that a one-shot bridge call can't: submit → poll (~330 s) →
   resume-by-operationId/worldId WITHOUT re-billing. The wire BODY and RESPONSE
   FIELD rules live in the manifest's exported helpers — imported here so there
   is exactly ONE copy of them.

   Verified API facts (handoff §5, real runs 2026-10-31):
     POST /worlds:generate { display_name, model, world_prompt } → { operation_id }
     GET  /operations/{id}  → poll until done → response.world_id
     GET  /worlds/{world_id} → world_id + assets.{splat,mesh,imagery} (see manifest)
     GET  /credits → { remaining_credits:N }
──────────────────────────────────────────────────────────────────── */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import {
    WORLDLABS_BASE, WORLDLABS_MODEL, WORLDLABS_USD_PER_WORLD,
    buildWorldLabsPrompt, parseWorldLabsWorld, pickWorldLabsSpzUrl, worldLabsPageUrl,
    type WorldLabsImage,
} from '@/lib/studio-bridge';
import { resolveKeyBag, guestErrorResponse, meterGuestCostLater } from '@/lib/studio-bridge/guest-pass';
import { keyBagFromRequest, resolveKey, type KeyBag } from '@/lib/ai/key-bag';

const MAX_POLL_ATTEMPTS = 40;   // ~2 min at 3s intervals
const POLL_INTERVAL_MS  = 3000;

/** Max length of the optional room description (t_0bab6b4b). */
const MAX_TEXT_PROMPT_CHARS = 2000;

interface GenerateRequest {
    locationId: string;
    /** Legacy text field (still honored); use `textPrompt` for the room description. */
    prompt?: string;
    /** NEW (t_0bab6b4b): optional short room description sent NEXT TO the image prompt. */
    textPrompt?: string;
    /** NEW: 1–4 photos, each with the compass direction its camera faced. */
    images?: WorldLabsImage[];
    /** Legacy single-photo field (data: URI or https URL; blob: rejected loudly). */
    imageUrl?: string;
    worldlabsKey: string;
    /** Resume a READY world — fetch its assets, never re-bill. */
    worldId?: string;
    /** Resume a PENDING generation — poll the SAME operation, never re-bill. */
    operationId?: string;
    /** t_b58d8805: submit only — return the operationId right away (202, worldStatus 'pending') so the
     *  caller can SAVE it before polling; a reload then resumes the same build (no second charge). */
    submitOnly?: boolean;
}

interface WorldLabsOperation {
    operation_id: string;
    done: boolean;
    error?: { code?: string; message?: string } | null;
    response?: { world_id?: string };
    /** The operation's own spend (t_0bab6b4b): present on the finished operation,
     *  which is the only source of a credit figure on a RESUME call (where
     *  `creditsBefore` was never read). */
    cost?: { total_credits?: number };
}

function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** GET a Marble endpoint with the BYOK key. Loud on any non-OK response. */
async function wlGet<T>(path: string, apiKey: string): Promise<T> {
    const res = await fetch(`${WORLDLABS_BASE}${path}`, {
        headers: { 'WLT-Api-Key': apiKey },
    });
    if (!res.ok) throw new Error(`WorldLabs GET ${path} failed: ${res.status} — ${await res.text()}`);
    return res.json() as Promise<T>;
}

/** `GET /credits` → remaining credits, or undefined on any failure (never throws). */
async function fetchCredits(apiKey: string): Promise<number | undefined> {
    try {
        const res = await fetch(`${WORLDLABS_BASE}/credits`, { headers: { 'WLT-Api-Key': apiKey } });
        if (!res.ok) return undefined;
        const data = await res.json() as { remaining_credits?: number };
        return data.remaining_credits;
    } catch {
        return undefined;
    }
}

/**
 * The FULL ready payload — everything the app needs to load the set and show the
 * cost. Built from the shared manifest parser so field names can never drift.
 * `credits.before`/`credits.after` are passed explicitly (no module state — this
 * is a shared server process, never stash per-request data at module scope).
 */
function readyPayload(
    locationId: string,
    raw: unknown,
    credits: { before?: number; after?: number } = {},
    /** The operation's own spend from `cost.total_credits` (t_0bab6b4b). Used on a
     *  RESUME call, where we never read `creditsBefore` — so a before/after delta
     *  is unavailable and this is the ONLY honest credit figure. */
    totalCredits?: number,
) {
    const world = parseWorldLabsWorld(raw);
    const creditsUsed =
        credits.before !== undefined && credits.after !== undefined
            ? credits.before - credits.after
            : totalCredits;
    return {
        locationId,
        worldId: world.world_id,
        // API truth: the page URL is /world/<id> (singular) — not /worlds/.
        worldUrl: world.world_marble_url || worldLabsPageUrl(world.world_id),
        worldStatus: 'ready' as const,
        // All three splat resolutions, plus the viewer-speed pick.
        spzUrls: world.spz_urls,
        spzUrl: pickWorldLabsSpzUrl(world.spz_urls),
        colliderUrl: world.collider_mesh_url,
        panoUrl: world.pano_url,
        metricScaleFactor: world.metric_scale_factor,
        groundPlaneOffset: world.ground_plane_offset,
        caption: world.caption,
        thumbnailUrl: world.thumbnail_url,
        model: WORLDLABS_MODEL,
        // Credits spent building this world so Settings→Usage can show the cost.
        creditsBefore: credits.before,
        creditsAfter: credits.after,
        creditsUsed,
    };
}

export async function POST(req: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(req, 'worldlabs', requestUserKey(req))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    let body: GenerateRequest;
    try {
        body = await req.json();
    } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const { locationId, prompt, textPrompt } = body;

    // KEY-G1d Part B: resolve the guest-pass StoryTown key bag BEFORE any provider
    // call — a guest's bag wins over `body.worldlabsKey` (BYOK pass-through for
    // everyone else). Only the worldId resume (fetching an ALREADY-FINISHED world's
    // assets — no new World Labs charge) is flagged `inFlightJob` to skip the
    // active/budget gate; an operationId resume still polls toward a real charge,
    // so it goes through the normal gate and gets metered at poll success below.
    const isFinishedWorldFetch = Boolean(body.worldId);
    let worldlabsKey: string | undefined;
    let keyBag: KeyBag;
    try {
        // Bridge S6: one key bag (providerKeys), the legacy top-level `worldlabsKey` still honoured.
        const bodyBag = keyBagFromRequest(body as unknown as Record<string, unknown>);
        if (body.worldlabsKey) bodyBag.WORLDLABS_API_KEY = body.worldlabsKey;
        keyBag = await resolveKeyBag(req, bodyBag, { inFlightJob: isFinishedWorldFetch });
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
    }
    worldlabsKey = resolveKey(keyBag, 'WORLDLABS_API_KEY');

    // BYOK: the key is the user's, passed in the body (or the guest bag above).
    if (!worldlabsKey) {
        return NextResponse.json({ error: 'World Labs API key is required. Add it in Settings → World Labs.' }, { status: 401 });
    }

    // ── Optional room description (t_0bab6b4b) ──
    // `textPrompt` is the room description sent NEXT TO the image prompt; `prompt`
    // is the legacy text field. Trim; reject too-long LOUDLY; it rides in the body
    // only — we log its LENGTH, never its text.
    const description = (textPrompt ?? prompt)?.trim() || undefined;
    if (description && description.length > MAX_TEXT_PROMPT_CHARS) {
        return NextResponse.json({
            error: `The room description is too long (${description.length} characters). Keep it to ${MAX_TEXT_PROMPT_CHARS} characters or fewer.`,
        }, { status: 400 });
    }
    if (description) console.info(`[WorldLabs] room description: ${description.length} chars`);

    // ── Resume path A: world already generated — just fetch its assets ──
    if (body.worldId) {
        try {
            const world = await wlGet<unknown>(`/worlds/${body.worldId}`, worldlabsKey);
            return NextResponse.json(readyPayload(locationId, world));
        } catch (err) {
            return NextResponse.json({ error: `WorldLabs world fetch failed: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
        }
    }

    // ── Build the photo list (NEW `images[]`, or the legacy single `imageUrl`) ──
    // Legacy callers (StepInside, BibleStudio) still send only `imageUrl`; fold it
    // into a one-photo list at azimuth 0 so both doors reach the same code.
    const images: WorldLabsImage[] = Array.isArray(body.images) && body.images.length > 0
        ? body.images
        : body.imageUrl
            ? [{ azimuth: 0, dataUrl: body.imageUrl }]
            : [];

    // ── Resume path B or fresh generation → we need an operation to poll ──
    let operationId = body.operationId;
    let creditsBefore: number | undefined;

    if (!operationId) {
        if (images.length === 0 && !description) {
            return NextResponse.json({ error: 'At least one photo (images[] or imageUrl) or a room description is required' }, { status: 400 });
        }

        // Build the world_prompt via the SHARED helper. It rejects blob: URLs
        // loudly (a blob: lives only inside the tab that minted it) and enforces
        // the ≤4-photo limit. `description` rides NEXT TO the image prompt as
        // `text_prompt` (t_0bab6b4b).
        let worldPrompt: Record<string, unknown>;
        try {
            worldPrompt = buildWorldLabsPrompt(images, description);
        } catch (err) {
            return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
        }

        // Read the credits BEFORE the build so we can report the real spend.
        creditsBefore = await fetchCredits(worldlabsKey);

        try {
            const createRes = await fetch(`${WORLDLABS_BASE}/worlds:generate`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'WLT-Api-Key': worldlabsKey,
                },
                body: JSON.stringify({
                    model: WORLDLABS_MODEL,
                    display_name: `Story Town — ${locationId}`.slice(0, 64),
                    world_prompt: worldPrompt,
                }),
            });

            if (!createRes.ok) {
                const err = await createRes.text();
                return NextResponse.json({ error: `WorldLabs rejected request: ${createRes.status} — ${err}` }, { status: createRes.status });
            }

            const op = await createRes.json() as WorldLabsOperation;
            operationId = op.operation_id;
            if (!operationId) throw new Error('No operation_id in response');
        } catch (err) {
            return NextResponse.json({ error: `WorldLabs request failed: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
        }

        // t_b58d8805: submit-only — hand the job number back at once so it is saved before any polling.
        if (body.submitOnly) {
            return NextResponse.json({ locationId, operationId, worldStatus: 'pending', creditsBefore }, { status: 202 });
        }
    }

    // ── Poll the operation until done, then fetch the world ──
    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
        // Resume path checks immediately (the operation may already be done)
        if (!(body.operationId && i === 0)) await sleep(POLL_INTERVAL_MS);
        try {
            const op = await wlGet<WorldLabsOperation>(`/operations/${operationId}`, worldlabsKey);
            if (op.done) {
                if (op.error) {
                    return NextResponse.json({
                        locationId, operationId,
                        worldStatus: 'failed',
                        error: op.error.message || 'World generation failed',
                    }, { status: 500 });
                }
                const worldId = op.response?.world_id;
                if (!worldId) {
                    return NextResponse.json({
                        locationId, operationId,
                        worldStatus: 'failed',
                        error: 'Generation completed but no world_id in the operation response.',
                    }, { status: 500 });
                }
                const world = await wlGet<unknown>(`/worlds/${worldId}`, worldlabsKey);
                // Read the credits AFTER the build so the payload can show the spend.
                const creditsAfter = await fetchCredits(worldlabsKey);
                // t_0bab6b4b: on a RESUME call `creditsBefore` was never read (the
                // build was started by an earlier request), so the before/after delta
                // is unavailable. The finished operation carries its own spend in
                // `cost.total_credits` — the honest figure for that Usage event.
                // KEY-G1d Part A3: meter the guest for a NEWLY-completed world (fresh
                // generation or an operationId resume that just finished) — never for
                // the worldId path above (that one only re-fetches an already-billed
                // world, gated via inFlightJob, no provider charge occurred here).
                // WORLDLABS_USD_PER_WORLD ($1.28 = 1,600 credits @ $1/1,250 — the
                // worst-case multi-image total; see manifests/world-labs.ts) is the
                // published rate, not a guess.
                meterGuestCostLater(keyBag, WORLDLABS_USD_PER_WORLD);
                return NextResponse.json(readyPayload(
                    locationId, world,
                    { before: creditsBefore, after: creditsAfter },
                    op.cost?.total_credits,
                ));
            }
            // Still cooking — continue polling
        } catch (pollErr) {
            console.warn('[WorldLabs] Poll error:', pollErr);
            // Transient network errors shouldn't kill the poll
        }
    }

    // Polling timed out — hand back the operationId so the client can resume for free
    return NextResponse.json({
        locationId,
        operationId,
        worldStatus: 'pending',
        error: 'World generation is taking longer than expected. Use "Check again" — the same generation resumes, no re-billing.',
    }, { status: 202 });
}
