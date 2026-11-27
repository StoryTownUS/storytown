/* ─── Story Town — API Route: /api/generate-image ─── */

import { aiErrorKind } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { ImageGenConfig, VisualStyle } from '@/lib/imageTypes';
import { pipelineStart, pipelineDone, pipelineError, pipelineWire } from '@/lib/pipeline-bus';
import { routePrompt } from '@/engine/prompt-router';
import { routeImage, ImageRequest, ImageCapability, ImageResult } from '@/lib/ai/image-router';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { migrateModel, isValidModel, getValidModels } from '@/lib/ai/model-registry';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { estimateImageCost } from '@/lib/llm/llmPricing';
import { urlToBase64 } from '@/lib/ai/provider-utils';
import { missingKeyMessage } from '@/lib/studio-bridge/key-access';
import type { Capability } from '@/lib/studio-bridge/types';
import { keyBagFromRequest, resolveKey, KeyBag, CLIENT_KEY_TO_ENV } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { redactString } from '@/lib/redact-keys';
import { rateLimit } from '@/lib/rate-limit';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

// ── Next.js Route Segment Config ──
// Default body size is 1MB. Reference images as base64 can be 5-15MB each.
// Without this, the request gets dropped (ECONNRESET) before our compression runs.
export const maxDuration = 120; // seconds — FLUX.2 can take 60-90s
export const dynamic = 'force-dynamic';

interface GenerateImageRequest {
    shotPrompt: string;
    visualStyle: VisualStyle;
    config: ImageGenConfig;
    userApiKey?: string;
    referenceImages?: Array<{ type: string; label: string; dataUrl: string }>;
    mockMode?: boolean;
    /** Pipeline stage hint — drives workflow selection in the router */
    stage?: 'bible-hero' | 'bible-angle' | 'storyboard-shot' | 'storyboard-edit' | 'establishing';
    /** For inpaint/composite: existing image to edit */
    existingImage?: string;
    /** For inpaint: user-drawn mask (white = edit region) */
    mask?: string;
    /** Resolved character placements for composite auto-mask */
    characterPlacements?: Array<{
        characterId: string;
        characterName: string;
        zoneId?: string;
        framePosition: { x: number; y: number };
        frameBounds: { x: number; y: number; width: number; height: number };
        scale: string;
        facing: string;
        source: string;
    }>;
    angleName?: string;
    /** BFL/Flux Kontext API key — sent separately so composite can use it even when active provider is nano-banana */
    bflKey?: string;
    /** FAL API key — sent separately so fal-nano-banana composite can use it */
    falKey?: string;
    /** BYOK: individual provider keys (body-first, env fallback) */
    openaiKey?: string;
    replicateKey?: string;
    stabilityKey?: string;
    siliconflowKey?: string;
    klingKey?: string;
    /** BYOK standard: structured provider keys object */
    providerKeys?: Record<string, string | undefined>;
}

function makeMockImageUrl(prompt: string): string {
    const colors = ['#1a1a2e', '#16213e', '#0f3460', '#2d1b69', '#1a2744', '#0d2137'];
    const bg = colors[Math.abs(prompt.split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % colors.length];
    const label = prompt.slice(0, 48).replace(/[<>&"]/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="288"><rect width="512" height="288" fill="${bg}"/><text x="256" y="130" font-family="sans-serif" font-size="13" fill="rgba(255,255,255,0.5)" text-anchor="middle">🧪 MOCK IMAGE</text><text x="256" y="160" font-family="sans-serif" font-size="10" fill="rgba(255,255,255,0.35)" text-anchor="middle">${label}</text></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export async function POST(request: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated route) ──
        const rl = await rateLimit(request, 'generate-image');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body: GenerateImageRequest = await request.json();

        const isMock = body.mockMode === true || process.env.NEXT_PUBLIC_MOCK_IMAGES === 'true';
        if (isMock) {
            await new Promise((r) => setTimeout(r, 300));
            return NextResponse.json({ url: makeMockImageUrl(body.shotPrompt || 'mock') });
        }

        if (!body.shotPrompt || !body.config?.provider || !body.config?.model) {
            return NextResponse.json(
                { error: 'Missing required fields: shotPrompt, config.provider, config.model' },
                { status: 400 },
            );
        }

        // ── BYOK: Build key bag from request ──
        // BRIDGE-S3 (2026-11-06): no more hand-rolled per-field merge table — keyBagFromRequest
        // already maps EVERY CLIENT_KEY_TO_ENV field out of body.providerKeys (bflKey, falKey,
        // openaiKey, replicateKey, stabilityKey, siliconflowKey, klingKey, …). The only two
        // things that still need a line of their own: `userApiKey` (the legacy "active provider
        // key" field some old callers send flat, mapped to googleKey) and local ComfyUI (its
        // URL/token travel on body.config, not body.providerKeys).
        // Old callers still send some keys flat on the body (e.g. falKey) — take every known
        // key field from there too (CLIENT_KEY_TO_ENV, never a hand list), flat wins as before.
        const flatKeys = Object.fromEntries(
            Object.keys(CLIENT_KEY_TO_ENV)
                .filter((k) => typeof (body as unknown as Record<string, unknown>)[k] === 'string' && (body as unknown as Record<string, unknown>)[k])
                .map((k) => [k, (body as unknown as Record<string, unknown>)[k] as string]),
        );
        const legacyProviderKeys: Record<string, string | undefined> = {
            ...body.providerKeys,
            ...flatKeys,
            // userApiKey is the legacy "active provider key" field — map to googleKey
            ...(body.userApiKey && { googleKey: body.userApiKey }),
            // Directive #68: local ComfyUI — the hook sends config.comfyUrl; ride it
            // into the key bag (comfyUrl → COMFYUI_URL) so the bridge manifest is
            // "available" and targets the user's own server.
            ...(body.config?.comfyUrl && { comfyUrl: body.config.comfyUrl }),
            ...(body.config?.comfyToken && { comfyToken: body.config.comfyToken }),
            ...(body.config?.provider === 'comfyui' && { comfyEnabled: 'true' }),
        };
        const keyBag: KeyBag = await resolveKeyBag(request, keyBagFromRequest({ providerKeys: legacyProviderKeys })); // KEY-G1 guest pass

        // Route through the Prompt Router — decide workflow
        const incomingRefs = body.referenceImages || [];
        console.log(`[ROUTE] ═══ INCOMING REFS ═══`);
        console.log(`[ROUTE]   Total refs: ${incomingRefs.length}`);
        incomingRefs.forEach((r: any, i: number) => {
            const sizeKB = r.dataUrl ? Math.round(r.dataUrl.length / 1024) : 0;
            console.log(`[ROUTE]   [${i}] type=${r.type} label="${r.label || '?'}" dataUrl=${sizeKB}KB`);
        });
        console.log(`[ROUTE] ══════════════════════`);
        // Layer 5 choke point — provider-capability workflow routing
        pipelineStart('prompt-router', 'Prompt Router', {
            provider: body.config.provider,
            promptLength: (body.shotPrompt || '').length,
            refCount: (body.referenceImages || []).length,
        }, undefined, body.shotPrompt);
        const routed = routePrompt({
            prompt: body.shotPrompt,
            provider: body.config.provider,
            availableRefs: (body.referenceImages || []).map(r => ({
                type: r.type as 'character' | 'location' | 'object' | 'scene',
                label: r.label,
                dataUrl: r.dataUrl,
            })),
            hasNamedCharacter: (body.referenceImages || []).some(r => r.type === 'character'),
            hasNamedLocation: (body.referenceImages || []).some(r => r.type === 'location'),
            stage: body.stage,
            existingImage: body.existingImage,
            mask: body.mask,
            characterPlacements: body.characterPlacements as any,
        });

        const workflowToNodeMap: Record<string, string> = {
            'generate': 'gen-text-to-image',
            'fusion': 'gen-fusion',
            'img2img': 'gen-img2img',
            'inpaint': 'gen-img2img',
            'composite': 'gen-composite',
            'subject-ref': 'gen-composite',
            'outpaint': 'gen-img2img',
        };
        const nodeId = workflowToNodeMap[routed.workflow] || 'gen-text-to-image';
        const nodeName = 'Image Generator';

        pipelineDone('prompt-router', 'Prompt Router', {
            output: {
                workflow: routed.workflow,
                target: nodeId,
                refsSent: routed.referenceImages.length,
                reasoning: routed.reasoning,
            },
        });

        pipelineStart(nodeId, nodeName, {
            provider: body.config.provider,
            model: body.config.model,
            promptLength: body.shotPrompt.length,
            hasReferences: !!(body.referenceImages?.length),
            workflow: routed.workflow,
        }, undefined, body.shotPrompt);

        const workflowToCapability: Record<string, ImageCapability> = {
            'generate': 'text-to-image',
            'fusion': 'text-to-image',
            // A reference picture + words = the same person in a new picture (composite), on any
            // key. 'character-angle' is the camera-orbit tool (Qwen 96 poses) — Bridge S3 review.
            'img2img': 'character-composite',
            'inpaint': 'inpaint',
            'composite': 'character-composite',
            'subject-ref': 'character-composite',
            'outpaint': 'inpaint',
        };

        let capability = workflowToCapability[routed.workflow] || 'text-to-image';

        // ── EXPLICIT INPAINT DETECTION ──
        // The lightbox sends existingImage + mask for inpaint edits.
        // The prompt router doesn't see these fields, so it wrongly picks 'generate'.
        // Force inpaint when we have both an existing image and a mask.
        if (body.existingImage && body.mask) {
            routed.workflow = 'inpaint';
            capability = 'inpaint';
            console.log(`[ROUTE] Forced inpaint workflow — existingImage + mask detected (provider: ${body.config.provider})`);
        } else if (body.existingImage && !body.mask && body.stage === 'storyboard-edit') {
            // Edit without mask — still inpaint (full-image edit)
            routed.workflow = 'inpaint';
            capability = 'inpaint';
            console.log(`[ROUTE] Forced inpaint workflow — existingImage + storyboard-edit stage (provider: ${body.config.provider})`);
        }

        // ── Storyboard shots: prefer composite when refs are present ──
        // SAFETY GATE: storyboard shots MUST have Bible refs to produce consistent composites.
        // If the shot mentions @characters or locations, those images must be attached.
        // This prevents wasting credits on text-to-image shots that won't match the Bible.
        const hasAnyRefs = (body.referenceImages || []).length > 0;
        if (body.stage === 'storyboard-shot' && capability !== 'character-composite') {
            if (hasAnyRefs) {
                // Force composite — Bible refs are attached
                routed.workflow = 'composite';
                capability = 'character-composite';
                // SAFETY: If the router returned empty refs (e.g. unknown provider fallback),
                // inject the raw body refs so downstream composite path can find them.
                if (routed.referenceImages.length === 0) {
                    routed.referenceImages = (body.referenceImages || []).map((r: any) => ({
                        type: r.type as 'character' | 'location' | 'object' | 'scene',
                        label: r.label || '',
                        dataUrl: r.dataUrl || '',
                    }));
                    console.log(`[ROUTE] Injected ${routed.referenceImages.length} refs from body (router returned 0)`);
                }
                const errorMsg = 'Storyboard shots require reference images. ' +
                            'Attach a character (@ mention), location, or pinned shot reference before generating. ' +
                            `(routed workflow: ${routed.workflow})`;
                console.log('\n[generate-image] 422 REJECTION DIAGNOSTIC:');
                console.log('  Request stage:', body.stage);
                console.log('  Validation error:', errorMsg);
                console.log('  Routed workflow:', routed.workflow);
                console.log('  Request payload:', JSON.stringify({
                    stage: body.stage,
                    shotPrompt: body.shotPrompt,
                    hasRefs: hasAnyRefs,
                    routedRefsCount: routed.referenceImages.length
                }, null, 2));

                return NextResponse.json(
                    { error: errorMsg },
                    { status: 422 },
                );
            }
        }

        const req: ImageRequest = {
            capability,
            prompt: routed.prompt,
            aspectRatio: body.config.size as any,
            resolution: (body.config.resolution as any) || undefined,
            // Use the user's active provider for all workflows (including composite).
            // Flux Kontext can be opted into later — only fall back if the active provider
            // can't handle the capability and a BFL key is present.
            preferredProvider: body.config.provider,
            visualStyle: body.visualStyle,
            config: body.config,
        };

        // ── PROVIDER REMAPPING ──
        // Legacy providers (fal-nano-banana, openai, etc.) exist in the providers/ index
        // but NOT in the image-router. When the route forces composite workflow,
        // remap to a router-compatible provider that supports the capability.
        // 'comfyui' must survive the remap — the Studio Bridge dispatches it for
        // text-to-image (Directive #68); the manifest lives in studio-bridge/manifests/comfyui.
        const ROUTER_PROVIDERS = ['nano-banana', 'gemini-angles', 'fal-perspective', 'flux-kontext', 'flux-inpaint', 'fal-nano-banana', 'comfyui'];
        if (req.preferredProvider === 'google') req.preferredProvider = 'nano-banana';
        if (req.preferredProvider && !ROUTER_PROVIDERS.includes(req.preferredProvider)) {
            const original = req.preferredProvider;
            // Exact-model rule (step 7, Axon): any engine registered in the Studio Bridge is
            // KEPT — this list used to clear every other pick to "best available", so picking
            // Nano Banana 2.1 or GPT Image 2 quietly ran regular Nano Banana / the default model.
            const picked = getProviderById(original);
            if (picked && picked.capabilities.includes(capability as Capability)) {
                // keep it — the Bridge runs exactly this engine (or the same model on another door)
            } else if (picked) {
                return NextResponse.json({
                    error: `${picked.name} can't do this kind of picture (${capability}). Pick an engine that can — StoryTown won't swap in a different model.`,
                    code: 'ENGINE_CANT_DO_THIS',
                }, { status: 422 });
            } else {
                // Not an engine at all (an old saved value) → the Bridge picks from the user's own keys.
                req.preferredProvider = undefined;
                console.warn(`[ROUTE] Unknown picture engine "${original}" → best available for "${capability}"`);
            }
        }

        if (capability === 'character-composite') {
            req.image = routed.referenceImages.find(r => r.type === 'character')?.dataUrl
                ?? (routed.workflow === 'img2img' || routed.workflow === 'subject-ref'
                    ? (routed.referenceImages[0]?.dataUrl || body.existingImage)
                    : undefined);
            req.locationImage = routed.referenceImages.find(r => r.type === 'location')?.dataUrl;
            req.characterDescription = routed.referenceImages.find(r => r.type === 'character')?.label;
            // Strip blob: URLs — client-only, useless server-side
            if (req.image?.startsWith('blob:')) { console.warn('[ROUTE] Stripping dead blob: character ref'); req.image = undefined; }
            if (req.locationImage?.startsWith('blob:')) { console.warn('[ROUTE] Stripping dead blob: location ref'); req.locationImage = undefined; }
            // ── DIAGNOSTIC ──
            console.log(`[ROUTE DIAG] composite refs received: ${routed.referenceImages.length}`);
            for (const r of routed.referenceImages) {
                console.log(`[ROUTE DIAG]   type=${r.type} label=${r.label} dataUrl prefix: "${r.dataUrl?.slice(0, 50) || '(none)'}..." len=${r.dataUrl?.length || 0}`);
            }
            console.log(`[ROUTE DIAG] req.image: ${req.image ? `${req.image.slice(0, 40)}... (${req.image.length} chars)` : '(undefined)'}`);
            console.log(`[ROUTE DIAG] req.locationImage: ${req.locationImage ? `${req.locationImage.slice(0, 40)}... (${req.locationImage.length} chars)` : '(undefined)'}`);

        } else if (capability === 'character-angle' || capability === 'inpaint') {
            let existingImg = routed.referenceImages.find(r => r.type === 'character')?.dataUrl || body.existingImage;
            // Ensure data URI prefix — lightbox sends raw base64 without it
            if (existingImg && !existingImg.startsWith('data:') && !existingImg.startsWith('http')) {
                existingImg = `data:image/jpeg;base64,${existingImg}`;
            }
            req.image = existingImg;
            req.angleName = body.angleName;
            req.maskImage = body.mask;
        }

        // Always attach all available refs so providers can use them regardless of capability
        if (routed.referenceImages.length > 0) {
            req.allReferenceImages = routed.referenceImages;
        }

        // ── MIME AUTO-REPAIR ──
        // Blob URL → data URI conversion can lose the MIME type (becomes text/plain).
        // Detect actual format from base64 magic bytes and fix the header.
        function repairMime(dataUri: string | undefined): string | undefined {
            if (!dataUri || dataUri.startsWith('data:image/')) return dataUri;
            if (!dataUri.startsWith('data:')) return dataUri;
            const commaIdx = dataUri.indexOf(',');
            if (commaIdx < 0) return dataUri;
            const b64 = dataUri.slice(commaIdx + 1, commaIdx + 9);
            let mime = 'image/png';
            if (b64.startsWith('/9j/'))  mime = 'image/jpeg';
            else if (b64.startsWith('iVBOR')) mime = 'image/png';
            else if (b64.startsWith('UklGR')) mime = 'image/webp';
            else if (b64.startsWith('R0lGO')) mime = 'image/gif';
            console.log(`[MIME-REPAIR] Fixed data URI: ${dataUri.slice(0, 30)}... → ${mime}`);
            return `data:${mime};base64,${dataUri.slice(commaIdx + 1)}`;
        }
        // Bridge S3: a stored picture can arrive as a web address (fal / cloud bin) — fetch it
        // into a picture here so every check and every engine sees the real image (it used to be
        // refused as "not a valid image"). https only; a fetch failure is a loud error.
        const toPicture = async (v?: string) =>
            v && v.startsWith('https://') ? await urlToBase64(v) : v;
        req.image = await toPicture(req.image);
        req.locationImage = await toPicture(req.locationImage);
        req.maskImage = await toPicture(req.maskImage);
        req.image = repairMime(req.image);
        req.locationImage = repairMime(req.locationImage);
        // Also repair allReferenceImages for downstream providers
        if (req.allReferenceImages) {
            req.allReferenceImages = req.allReferenceImages.map(r => ({
                ...r,
                dataUrl: repairMime(r.dataUrl) || r.dataUrl,
            }));
        }

        // ── PRE-FLIGHT VALIDATION GATE ──
        // Provider-aware checks: each provider path validates its own requirements
        // BEFORE burning 20+ seconds on a doomed API call.
        const isFluxKontext = body.config.provider === 'flux-kontext';
        const isGeminiProvider = body.config.provider === 'nano-banana' || body.config.provider === 'google';

        const preflightErrors: Array<{ code: string; message: string }> = [];

        // ── KEYS: ask the Bridge (key-access) — the ONE question "what can my keys run?" ──
        // Bridge S3 (Axon): this used to be a hand gate keyed on the panel's pick (Nano Banana →
        // "needs a Google key"), so a fal-only user was blocked before the Bridge could run the
        // same model on fal. The Bridge picks the engine from the user's own keys.
        if (body.config.provider !== 'comfyui') {
            const keyGap = missingKeyMessage(capability as Capability, keyBag);
            if (keyGap) preflightErrors.push({ code: 'API_KEY_MISSING', message: keyGap });
        }
        if (isGeminiProvider) {
            const migrated = migrateModel(body.config.model);
            if (migrated !== body.config.model) {
                console.log(`[PREFLIGHT] Auto-migrated model: "${body.config.model}" → "${migrated}"`);
                body.config.model = migrated;
            }
        }

        // ── SHARED: PROMPT ──
        if (!routed.prompt || routed.prompt.trim().length < 10) {
            preflightErrors.push({
                code: 'PROMPT_TOO_SHORT',
                message: 'The prompt is empty or too short. Type a description of the scene you want to generate.',
            });
        }

        // ── COMPOSITE-SPECIFIC checks (shared across Gemini + FLUX Kontext) ──
        if (capability === 'character-composite') {
            // FLUX Kontext REQUIRES both character AND location images (dual-image endpoint)
            if (isFluxKontext) {
                if (!req.image || !req.image.startsWith('data:image/')) {
                    preflightErrors.push({
                        code: 'CHARACTER_REF_MISSING',
                        message: 'FLUX Kontext requires a character reference image. Use @ to mention a character from your Visual Bible.',
                    });
                }
                if (!req.locationImage || !req.locationImage.startsWith('data:image/')) {
                    preflightErrors.push({
                        code: 'LOCATION_REF_MISSING',
                        message: 'FLUX Kontext requires a location reference image. Use @ to mention a location from your Visual Bible.',
                    });
                }
            } else {
                // Nano Banana (Google direct or fal.ai): refs are required for composite
                if (!req.image) {
                    if (!hasAnyRefs) {
                        preflightErrors.push({
                            code: 'CHARACTER_REF_MISSING',
                            message: 'No character reference image attached. Use @ to mention a character from your Visual Bible.',
                        });
                    }
                } else if (!req.image.startsWith('data:image/')) {
                    preflightErrors.push({
                        code: 'CHARACTER_REF_INVALID',
                        message: `Character reference is not a valid image (starts with "${req.image.slice(0, 30)}..."). The Visual Bible entry may need a hero image.`,
                    });
                } else if (req.image.length < 500) {
                    preflightErrors.push({
                        code: 'CHARACTER_REF_CORRUPT',
                        message: 'Character reference image appears corrupt or truncated (too small). Re-upload the hero image in the Visual Bible.',
                    });
                }

                if (!req.locationImage) {
                    if (!hasAnyRefs) {
                        preflightErrors.push({
                            code: 'LOCATION_REF_MISSING',
                            message: 'No location reference image attached. Use @ to mention a location from your Visual Bible.',
                        });
                    }
                } else if (!req.locationImage.startsWith('data:image/')) {
                    preflightErrors.push({
                        code: 'LOCATION_REF_INVALID',
                        message: `Location reference is not a valid image (starts with "${req.locationImage.slice(0, 30)}..."). The Visual Bible entry may need a hero image.`,
                    });
                } else if (req.locationImage.length < 500) {
                    preflightErrors.push({
                        code: 'LOCATION_REF_CORRUPT',
                        message: 'Location reference image appears corrupt or truncated (too small). Re-upload the hero image in the Visual Bible.',
                    });
                }
            }
        }

        // If ANY checks failed → abort early with structured error
        if (preflightErrors.length > 0) {
            const summary = preflightErrors.map(e => `[${e.code}] ${e.message}`).join('\n');
            console.error('[PREFLIGHT] Validation failed:\n' + summary);
            
            console.log('\n[generate-image] 422 REJECTION DIAGNOSTIC:');
            console.log('  Request stage:', body.stage);
            console.log('  Validation error (Preflight):', summary);
            console.log('  Routed workflow:', routed.workflow);
            console.log('  Request payload:', JSON.stringify({
                stage: body.stage,
                provider: body.config?.provider,
                model: body.config?.model,
                capability: capability,
                hasImage: !!req.image,
                hasLocationImage: !!req.locationImage,
                refsSent: routed.referenceImages.length
            }, null, 2));

            pipelineError(nodeId, nodeName, `Pre-flight failed: ${preflightErrors.map(e => e.code).join(', ')}`);
            return NextResponse.json(
                {
                    error: `Pre-flight check failed (${preflightErrors.length} issue${preflightErrors.length > 1 ? 's' : ''}):\n${preflightErrors.map(e => `• ${e.message}`).join('\n')}`,
                    preflightErrors,
                },
                { status: 422 },
            );
        }

        const t0 = performance.now();
        // keyBag was built at the top from providerKeys + legacy body fields
        console.log('[KEYBAG] BFL_API_KEY present:', !!resolveKey(keyBag, 'BFL_API_KEY'), '| GOOGLE_AI_API_KEY present:', !!resolveKey(keyBag, 'GOOGLE_AI_API_KEY'), '| preferredProvider:', req.preferredProvider);
        const image: ImageResult = await routeImage(req, keyBag);

        pipelineDone(nodeId, nodeName, {
            output: {
                hasUrl: !!image.imageUrl,
                provider: image.provider,
                workflow: routed.workflow,
                refsSent: routed.referenceImages.length,
                routing: routed.reasoning,
            },
            durationMs: Math.round(performance.now() - t0),
            promptSnapshot: routed.prompt,
        });

        // Wire: prompt-router → generator with the actual prompt sent
        pipelineWire('prompt-router', nodeId, {
            workflow: routed.workflow,
            prompt: routed.prompt,
            refsSent: routed.referenceImages.length,
            reasoning: routed.reasoning,
        }, routed.prompt);

        const latencyMs = Math.round(performance.now() - t0);

        return respondWithUsage(
            {
                url: image.imageUrl,
                base64: image.imageBase64,
                provider: image.provider,
                model: image.provider,
                promptUsed: routed.prompt,
                timestamp: Date.now(),
                // Public CDN URL for downstream consumers (Muybridge, LTX-direct)
                // that need HTTP URLs instead of data: URIs or blob: URLs
                cdnUrl: image.cdnUrl,
            },
            {
                channel: 'image',
                task: body.stage === 'bible-hero' || body.stage === 'bible-angle' ? 'hero-image' : 'storyboard-image',
                provider: image.provider || body.config.provider,
                model: body.config.model,
                latencyMs,
                estimatedCost: estimateImageCost(body.config.model),
            },
            request,
        );
    } catch (error) {
        // ── Guest pass: a 402 (budget/off/not-set-up) must reach the browser verbatim ──
        const g = guestErrorResponse(error);
        if (g) return g;

        // ── Studio Bridge structured errors (Sprint 3) ──
        // Import lazily to avoid circular deps and keep this backward-compatible
        try {
            const { MissingKeyError, AllProvidersFailedError } = await import('@/lib/studio-bridge/routing');

            if (error instanceof MissingKeyError) {
                pipelineError('gen-text-to-image', 'Image Generator', `Missing API key: ${error.message}`);
                return NextResponse.json(
                    {
                        error: error.message,
                        errorType: 'missing_key',
                        requiredEnvVars: error.requiredEnvVars,
                    },
                    { status: 422 },
                );
            }

            if (error instanceof AllProvidersFailedError) {
                const summary = error.errors.join('\n');
                console.error(`[generate-image] All Studio Bridge providers failed:\n${summary}`);
                pipelineError('gen-text-to-image', 'Image Generator', `All providers failed: ${summary}`);
                return NextResponse.json(
                    {
                        error: error.message,
                        errorType: 'all_providers_failed',
                        providerErrors: error.errors,
                        ...aiErrorKind(error),
                    },
                    { status: 500 },
                );
            }
        } catch {
            // Studio Bridge import failed — fall through to generic handler
        }

        // ── Generic error handler ──
        const requestId = crypto.randomUUID();
        const cause = (error as any)?.cause;
        const causeDetail = cause ? (cause instanceof Error ? `${cause.message} (code=${(cause as any).code || 'none'})` : String(cause)) : '';
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        const upstreamBody = (error as any)?.response?.body || (error as any)?.responseText;
        const fullMsg = causeDetail ? `${message} [cause: ${causeDetail}]` : message;
        console.error(`Image generation error (requestId=${requestId}):`, fullMsg);
        if (upstreamBody) console.error(`[generate-image] Upstream body:`, redactString(String(upstreamBody).slice(0, 500)));
        console.error('Full error object:', error instanceof Error ? error.message : '[redacted]');
        pipelineError('gen-text-to-image', 'Image Generator', fullMsg);
        return NextResponse.json(
            { error: fullMsg, requestId, ...aiErrorKind(error) },
            { status: 500 },  // never 502: Cloudflare swaps a 502 body for its own HTML page
        );
    }
}
