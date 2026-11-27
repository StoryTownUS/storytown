/* ─── Story Town — API Route: /api/bible-auto-roll ─── */
/* Takes a list of characters/locations/objects from the Bible and generates first-pass images */
/* Injects WorldContext into every prompt for spatial/temporal coherence */

import { aiErrorKind } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import type { CharacterBible, LocationBible, ObjectBible, WorldContext } from '@/lib/agents/types';
import { getProviderById, getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { missingKeyMessage } from '@/lib/studio-bridge/key-access';
// Studio Bridge — the ONE engine path (provider chosen by the user's key; metered).
import { route } from '@/lib/studio-bridge';
import type { GenerationRequest } from '@/lib/studio-bridge';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { biblePictureSend, topPictureTier, NO_SIZE_SETTING_WIRE, type PictureTier } from '@/lib/resolution-floor';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { buildVisualStylePrompt } from '@/lib/imageTypes';
import type { VisualStyle } from '@/lib/imageTypes';
import { pipelineStart, pipelineDone, pipelineError, pipelineWire } from '@/lib/pipeline-bus';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { contradictsCard } from '@/lib/bible-card-check';
import { estimateImageCost } from '@/lib/llm/llmPricing';
import { redactString } from '@/lib/redact-keys';
import { rateLimit } from '@/lib/rate-limit';

interface AutoRollRequest {
    characters?: CharacterBible[];
    locations?: LocationBible[];
    objects?: ObjectBible[];
    worldContext?: WorldContext;
    visualStyle?: VisualStyle;
    /** Optional — which provider to use. If not set, picks the first available. */
    providerId?: string;
    modelId?: string;
    userApiKey?: string;
    /** Optional user note — natural language tweak like 'make the handle longer' */
    userNote?: string;
    /** Mood board reference thumbnails (data URIs) — visual anchors */
    moodBoardRefs?: string[];
    /** Extracted style description from Gemini Vision analysis of ALL mood board images */
    visualDnaStyle?: string;
}

interface AutoRollResult {
    characters: Array<{ id: string; imageUrl: string | null; error?: string }>;
    locations: Array<{ id: string; imageUrl: string | null; error?: string }>;
    objects: Array<{ id: string; imageUrl: string | null; error?: string }>;
}

// ─── World Context → Prompt Prefix ───
// Generates a shared world description that goes into EVERY prompt
function buildWorldPrefix(wc?: WorldContext): string {
    if (!wc) return '';
    const parts: string[] = [];
    if (wc.era && wc.era !== 'unspecified') parts.push(wc.era);
    if (wc.region && wc.region !== 'unspecified') parts.push(wc.region);
    if (wc.architecturalStyle && wc.architecturalStyle !== 'unspecified') parts.push(wc.architecturalStyle);
    if (wc.colorPalette && wc.colorPalette !== 'unspecified') parts.push(`${wc.colorPalette} color palette`);
    if (wc.atmosphere && wc.atmosphere !== 'unspecified') parts.push(wc.atmosphere);
    if (wc.season && wc.season !== 'unspecified') parts.push(wc.season);
    return parts.length > 0 ? `[WORLD: ${parts.join(', ')}] ` : '';
}

// ─── Random Variation ───
// Injects randomized cinematic parameters so re-rolls are meaningfully different
// Character sheets use fixed multi-view layout — no angle randomization.
// Lighting kept mild/neutral so reference sheets stay consistent across re-rolls.
const SHEET_LIGHTING = ['soft even studio lighting', 'neutral daylight studio', 'warm studio fill light'];
const LOC_ANGLES = ['wide establishing shot', 'slightly elevated angle', 'ground-level perspective', 'corner composition', 'centered symmetrical view', 'off-center framing'];
const LOC_LIGHTING = ['warm ambient glow', 'blue hour twilight', 'harsh midday sun', 'overcast soft diffusion', 'golden hour warmth', 'dramatic side lighting'];
const OBJ_ANGLES = ['slightly elevated angle', 'eye-level close-up', 'top-down overhead', '45-degree hero angle', 'side profile view'];
const OBJ_LIGHTING = ['soft diffused studio light', 'dramatic single-source light', 'warm backlight with fill', 'cool neutral flat lighting', 'hard spotlight with shadows'];

function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

// Character KINDS (F15/F16): ensembles get group portraits; unseen voices get
// symbolic ones. Predicates live in src/lib/character-kind.ts — shared with the
// shot pipeline so a voice NEVER rides the image path anywhere.
import { isEnsembleName, isUnseenVoice } from '@/lib/character-kind';
import { defaultModelOn } from '@/lib/studio-bridge/default-picture-model';
import '@/lib/studio-bridge/manifests/comfyui-server-wiring'; // side effect: the GPU recipes (GPU-APP-FIXES #4 — without it a GPU run throws "needs server hooks")

function isEnsembleChar(char: CharacterBible): boolean {
    // Name only — personality text often MENTIONS a group without being one
    // (e.g. the Narrator "connects the orchestra's harmony…").
    return isEnsembleName(char.name);
}

function isUnseenVoiceChar(char: CharacterBible): boolean {
    // Name only, same reasoning as ensembles.
    return isUnseenVoice(char.name);
}

/** Build a single hero portrait prompt from character bible data.
 *  Single clean image — NOT a multi-view turnaround sheet.
 *  Downstream consistency models (Flux Kontext, etc.) need ONE clear
 *  reference to maintain identity across shots.
 */
function buildCharacterPrompt(char: CharacterBible, worldPrefix: string): string {
    const sections: string[] = [];
    const ensemble = isEnsembleChar(char);
    const unseenVoice = !ensemble && isUnseenVoiceChar(char);

    // 1. Asset type — single portrait for individuals, group portrait for ensembles
    if (ensemble) {
        sections.push('Cinematic group portrait of the entire ensemble, every member visible together in one frame');
    } else if (unseenVoice) {
        sections.push('Atmospheric symbolic portrait for an unseen narrator voice, no visible person required');
    } else {
        sections.push('Single full-body character portrait, one person only');
    }

    // 2. Subject identity — gender FIRST so model establishes sex before clothing/appearance
    const identity: string[] = [char.name];
    if (char.appearance?.gender && char.appearance.gender !== 'unspecified') identity.unshift(`${char.appearance.gender} person,`);
    if (char.appearance?.raceOrSpecies && char.appearance.raceOrSpecies !== 'Human') identity.push(char.appearance.raceOrSpecies);
    if (char.appearance?.age && char.appearance.age !== 'unspecified') identity.push(char.appearance.age);
    // One Story Bible: the entry's look paragraph (typed in the Story Bible or in Characters & Places) IS the
    // person's identity — it replaces the old hair / features / personality pieces it was built from.
    const lookParagraph = char.profileText?.trim();
    if (lookParagraph) identity.push(lookParagraph);
    if (!lookParagraph && char.appearance?.hair && char.appearance.hair !== 'unspecified') identity.push(char.appearance.hair);
    if (char.appearance?.clothing && char.appearance.clothing !== 'unspecified') identity.push(`wearing ${char.appearance.clothing}`);
    if (!lookParagraph && char.appearance?.distinguishing && char.appearance.distinguishing !== 'unspecified') identity.push(char.appearance.distinguishing);
    if (!lookParagraph && char.personality && char.personality !== 'unspecified') identity.push(`neutral expression suggesting ${char.personality}`);
    sections.push(identity.join(', '));

    // 3. Pose — front-facing 3/4 view (best for downstream consistency models)
    if (ensemble) {
        sections.push('the whole ensemble arranged naturally in one frame, each member clearly visible, group composition');
    } else if (unseenVoice) {
        sections.push('symbolic composition — no person, suggest the voice through atmosphere');
    } else {
        sections.push('standing naturally, slight three-quarter angle facing camera, relaxed pose, full body visible from head to feet');
    }

    // 4. World context (if available) — subtle influence only
    if (worldPrefix) sections.push(worldPrefix);

    // 5. Presentation style
    sections.push(`clean neutral studio background, ${pick(SHEET_LIGHTING)}, even lighting, no harsh shadows, production reference quality`);

    // 6. Exclusions
    sections.push(ensemble
        ? 'no text, no labels, no extra props, no split views, no multiple panels, no turnaround sheet, no collage'
        : 'no text, no labels, no extra props, no extra characters, no split views, no multiple panels, no turnaround sheet, no collage');

    return sections.join(', ');
}

/** Build a cinematic location prompt — STRICT NO HUMANS rule */
function buildLocationPrompt(loc: LocationBible, worldPrefix: string): string {
    const parts: string[] = [];

    // World context first for coherence
    if (worldPrefix) parts.push(worldPrefix);

    // Core setting
    parts.push(`Cinematic establishing shot of ${loc.name}`);
    parts.push(loc.environment);

    // Time and mood
    if (loc.timeOfDay && loc.timeOfDay !== 'unspecified') {
        parts.push(loc.timeOfDay);
    }
    if (loc.weather) {
        parts.push(loc.weather);
    }

    // Key visual features
    if (loc.keyFeatures.length > 0) {
        parts.push(loc.keyFeatures.join(', '));
    }

    // Style directives — randomized for variation on re-rolls
    parts.push(`${pick(LOC_ANGLES)}, ${pick(LOC_LIGHTING)}, 24mm lens, cinematic atmosphere`);
    parts.push('film color grading, volumetric lighting, production design quality');

    // CRITICAL: No humans — locations are empty architectural/environment shots
    parts.push('ABSOLUTELY NO PEOPLE, NO HUMANS, NO FIGURES, NO SILHOUETTES — empty space only');

    return parts.join(', ');
}

/** Build a product-style prompt for a key prop/object */
function buildObjectPrompt(obj: ObjectBible, worldPrefix: string): string {
    const parts: string[] = [];

    // World context for coherence
    if (worldPrefix) parts.push(worldPrefix);

    // Core identity
    parts.push(`Close-up product photograph of ${obj.name}`);

    // Description and visual details
    if (obj.description && obj.description !== 'unspecified') {
        parts.push(obj.description);
    }
    if (obj.visualDetails && obj.visualDetails !== 'unspecified') {
        parts.push(obj.visualDetails);
    }

    // Style directives — randomized for variation on re-rolls
    // Location first (the owner, 2026-10-15): a prop that lives in a place sits on THAT place's
    // surface — otherwise the model invents a table and every shot inherits the wrong set
    // (a croissant on wood in a marble-table café). Props the user brings sit on a neutral surface.
    if (obj.settingName) {
        parts.push(`resting on a surface in ${obj.settingName} — the SAME table/counter material, colour and light as the location reference image; a close-up of the object in that setting, the room softly out of focus behind`);
        parts.push(`centered composition, shallow depth of field, ${pick(OBJ_ANGLES)}`);
    } else {
        parts.push(`centered composition, ${pick(OBJ_LIGHTING)}, shallow depth of field`);
        parts.push(`${pick(OBJ_ANGLES)}, plain neutral seamless surface, studio product photography — no table or furniture that could belong to a set`);
    }
    parts.push('ABSOLUTELY NO PEOPLE, NO HUMANS, NO HANDS, NO FIGURES — the object alone');

    return parts.join(', ');
}

const DEFAULT_STYLE = DEFAULT_VISUAL_STYLE;

export async function POST(request: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — batched, expensive) ──
        const rl = await rateLimit(request, 'bible-auto-roll');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body: AutoRollRequest = await request.json();
        const { characters = [], locations = [], objects = [], worldContext, visualStyle, providerId, modelId, userNote, moodBoardRefs = [], visualDnaStyle = '' } = body;
        // Step 4b (owner 2026-11-16): the card wins — a note that contradicts a filled card field (age, gender, hair /
        // eye colour) is refused before any picture is asked for. Same rule as the AD's door (bible-picture.ts).
        for (const c of characters) {
            const a = c.appearance;
            const clash = contradictsCard({ name: c.name, age: a?.age, gender: a?.gender, look: c.profileText ?? [a?.hair, a?.distinguishing].filter(Boolean).join('. '), wardrobe: a?.clothing }, userNote);
            if (clash) return NextResponse.json({ error: clash }, { status: 422 });
        }
        const noteClause = userNote?.trim() ? `\nUSER ADJUSTMENT — apply this change while keeping everything else: ${userNote.trim()}` : '';
        const activeStyle = visualStyle || DEFAULT_STYLE;
        const stylePrompt = buildVisualStylePrompt(activeStyle);
        const t0 = performance.now();
        let successfulImageCount = 0;

        // ── VISUAL DNA (MOOD BOARD) ──
        // Two-tier approach:
        //   1. TEXT (primary): A dense style description extracted by Gemini Vision
        //      from ALL 10-20 mood board images. This captures the full mood.
        //   2. IMAGES (secondary): 3 thumbnail refs as visual anchors.
        const moodRefs = moodBoardRefs.slice(0, 3).map((url, i) => ({
            type: 'mood-board-style',
            label: `Visual DNA Reference ${i + 1}`,
            dataUrl: url,
        }));
        const moodPromptClause = visualDnaStyle
            ? ` [VISUAL DNA — apply this cinematic look to this image]: ${visualDnaStyle}`
            : moodRefs.length > 0
                ? ' MATCH THE VISUAL STYLE, COLOR PALETTE, LIGHTING MOOD, AND ATMOSPHERE SHOWN IN THE REFERENCE IMAGES.'
                : '';
        if (visualDnaStyle) {
            console.log(`[AUTO-ROLL] Visual DNA active (text): "${visualDnaStyle.substring(0, 80)}..."`);
        } else if (moodRefs.length > 0) {
            console.log(`[AUTO-ROLL] Visual DNA active (images only): ${moodRefs.length} references`);
        }

        // ── MODEL-FIRST, ROUTE-SECOND ARCHITECTURE ──
        // The model is LOCKED: Nano Banana Pro (Gemini).
        // The user's API keys determine the ROUTE, not the model.
        // NO silent fallback to DALL-E or any other model.
        // MONEY-GRID (2026-11-11): the engine comes from the Bridge registry (the grid's source), never the old
        // PROVIDER_CATALOG — that list had one fal model, so a fal Nano Banana 2 pick ran (and billed) Pro, and a
        // provider missing from it (Nano Banana 2.1) was silently swapped for the auto pick.
        type Engine = { id: string; name: string; models: { id: string; name: string }[] };
        let provider: Engine | undefined;

        if (providerId) {
            const m = getProviderById(providerId);
            if (!m || !(m.capabilities as string[]).includes('text-to-image')) {
                return NextResponse.json({ error: `"${providerId}" can't make Story Bible pictures. Pick another model — StoryTown won't swap in a different one. Nothing was made.` }, { status: 400 });
            }
            provider = { id: m.id, name: m.name, models: m.models.map((x) => ({ id: x.id, name: x.name })) };
        }

        // The user's OWN keys (Bridge S3, Axon): built here, before the engine pick — the old
        // pick read the SERVER's keys (getAvailableProviders → process.env), so on the live site
        // nothing was ever "available" unless the panel named an engine.
        const bridgeKeyBag = await resolveKeyBag(request, keyBagFromRequest(body as unknown as Record<string, unknown>)); // KEY-G1 guest pass

        if (!provider) {
            // No pick: Nano Banana first (Google, then fal), else the best picture engine the
            // user's keys run (Bridge priority) — never ComfyUI uninvited.
            const ready = getVerifiedProvidersForCapability('text-to-image', bridgeKeyBag).filter((m) => m.id !== 'comfyui');
            const chosen = ready.find((m) => m.id === 'nano-banana') || ready.find((m) => m.id === 'fal-nano-banana') || ready[0];
            if (chosen) {
                provider = { id: chosen.id, name: chosen.name, models: chosen.models.map((m) => ({ id: m.id, name: m.name })) };
                console.log(`[AUTO-ROLL] Auto-selected from the user's keys: ${chosen.id}`);
            }
        }

        if (!provider) {
            return NextResponse.json(
                { error: missingKeyMessage('text-to-image', bridgeKeyBag) || 'Bible pictures need a picture key — add one in Settings → Access.' },
                { status: 400 },
            );
        }

        const model = modelId ? provider.models.find((m) => m.id === modelId) : defaultModelOn(provider.id, provider.models); // model-names-1: THE one default
        if (modelId && !model) {
            return NextResponse.json({ error: `${provider.name} has no model "${modelId}" (it has: ${provider.models.map((m) => m.id).join(', ')}). StoryTown won't swap in a different model. Nothing was made.` }, { status: 400 });
        }

        console.log(`[AUTO-ROLL] Using provider: ${provider.id} (${provider.name}), model: ${model?.id}`);

        pipelineStart('bible-auto-roll', 'Bible Auto-Roll', {
            characters: characters.length,
            locations: locations.length,
            objects: objects.length,
            provider: provider.id,
            model: model?.id,
        });

        // Build world prefix for coherent prompts
        const worldPrefix = buildWorldPrefix(worldContext);
        if (worldPrefix) {
            console.log(`[AUTO-ROLL] World context: ${worldPrefix}`);
        }

        // H-RUN-106: the shape AND size of each picture come from ONE decider (biblePictureSend) — the AD's pay card
        // sizes and prices the very same send. Portrait for characters, landscape for locations, 4:3 for objects.
        // Shape-not-resolution (owner 2026-11-25): a size the director ASKED (makeBiblePicture `size`) wins; else the
        // picture model's TOP size from its own size list (topPictureTier) — never a film resolution.
        const askedRaw = (body as { resolution?: string }).resolution;
        const asked = askedRaw === '1K' || askedRaw === '2K' || askedRaw === '4K' ? (askedRaw as PictureTier) : undefined;
        const size = asked ?? topPictureTier(provider.id, model?.id) ?? NO_SIZE_SETTING_WIRE;
        const charConfig = biblePictureSend('character', size);
        const locConfig = biblePictureSend('location', size);
        const objConfig = biblePictureSend('object', size);

        // ── Studio Bridge wiring (the ONE engine path) ──
        // route() picks Google-direct vs fal by the user's key; the size above goes on the wire as imageSize.
        const imageSize = charConfig.resolution;
        let totalCost = 0;
        const genViaBridge = async (
            p: string,
            aspect: string,
            refs?: Array<{ type: string; label: string; dataUrl: string }>,
        ): Promise<string> => {
            const out = await route(
                {
                    capability: 'text-to-image',
                    prompt: p,
                    aspectRatio: aspect,
                    resolution: imageSize,
                    allReferenceImages: refs && refs.length > 0 ? refs : undefined,
                    // Hole #13: carry the CHOSEN model to the bridge — without it Google-direct always ran
                    // Nano Banana 2 (the manifest's default), whatever the card or the Model menu said.
                    ...(model?.id && model.id !== provider.id ? { providerOptions: { model: model.id } } : {}),
                } as GenerationRequest,
                bridgeKeyBag,
                // #70B: honor the provider the panel resolved (model-locked doctrine).
                // Without this the bridge's own priority wins — ComfyUI (priority 0,
                // local) hijacked Bible generation when enabled, and its failure
                // surfaced as "all providers failed". Same pattern as generate-image
                // and generate-video routes.
                { preferredProvider: provider.id },
            );
            if (out.cost) totalCost += out.cost;
            return out.outputUrl;
        };

        // Generate images in parallel (max 2 concurrent to avoid Gemini rate limits)
        const BATCH_SIZE = 2;
        const charResults: AutoRollResult['characters'] = [];
        const locResults: AutoRollResult['locations'] = [];
        const objResults: AutoRollResult['objects'] = [];
        const allPrompts: { type: string; name: string; prompt: string }[] = [];

        // Process characters (portrait orientation)
        for (let i = 0; i < characters.length; i += BATCH_SIZE) {
            const batch = characters.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
                batch.map(async (char) => {
                    // Strengthen prompt when a wardrobe reference photo is provided
                    const wardrobeClause = char.wardrobeImageUrl
                        ? ' IMPORTANT: The reference image shows the CLOTHING ONLY — do NOT copy the person in it. Generate a NEW person matching the gender, age, and description above, wearing that exact uniform (same color, same patches/logos, same fit).'
                        : '';
                    const prompt = buildCharacterPrompt(char, worldPrefix) + wardrobeClause + moodPromptClause + (stylePrompt ? `. ${stylePrompt}` : '') + noteClause;
                    allPrompts.push({ type: 'character', name: char.name, prompt });
                    console.log(`[AUTO-ROLL] Character "${char.name}": ${prompt.substring(0, 150)}...`);
                    pipelineWire('bible-auto-roll', 'gen-text-to-image', {
                        entity: 'character',
                        name: char.name,
                        provider: provider.id,
                        model: model?.id,
                    }, `[CHARACTER] ${char.name}:\n${prompt}`);
                    // Pass wardrobe reference + mood board refs as image guides
                    const wardrobeRef = char.wardrobeImageUrl
                        ? [{ type: 'wardrobe', label: 'Wardrobe Reference', dataUrl: char.wardrobeImageUrl }]
                        : [];
                    const charRefs = [...wardrobeRef, ...moodRefs];
                    
                    const imageUrl = await genViaBridge(prompt, charConfig.aspectRatio, charRefs);
                    return { id: char.id, imageUrl };
                }),
            );
            for (let j = 0; j < results.length; j++) {
                const result = results[j];
                if (result.status === 'fulfilled' && result.value.imageUrl) {
                    charResults.push(result.value);
                    successfulImageCount++;
                } else {
                    const charId = batch[j]?.id || `unknown-${charResults.length}`;
                    const errorMsg = result.status === 'rejected'
                        ? result.reason?.message || 'Generation failed'
                        : 'No image URL returned';
                    console.error(`[AUTO-ROLL] ❌ Character "${batch[j]?.name}" failed: ${errorMsg}`);
                    charResults.push({ id: charId, imageUrl: null, error: errorMsg });
                }
            }
        }

        // Process locations (landscape orientation — NO HUMANS)
        for (let i = 0; i < locations.length; i += BATCH_SIZE) {
            const batch = locations.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
                batch.map(async (loc) => {
                    // Collect all reference images: explicit uploads + user-uploaded zone photos
                    const explicitRefs = loc.referenceImageUrls && loc.referenceImageUrls.length > 0
                        ? loc.referenceImageUrls
                        : (loc.referenceImageUrl ? [loc.referenceImageUrl] : []);
                    // Pull in user-uploaded zone/angle images as additional references (up to 5 total)
                    const zoneRefs = (loc.angles || [])
                        .filter(a => a.uploadedByUser && a.imageUrl)
                        .map(a => a.imageUrl as string);
                    const allRefs = [...new Set([...explicitRefs, ...zoneRefs])].slice(0, 5);
                    const refClause = allRefs.length > 0
                        ? ' MATCH THE ATMOSPHERE, LIGHTING, AND SPATIAL LAYOUT SHOWN IN THE REFERENCE IMAGES.'
                        : '';
                    const prompt = buildLocationPrompt(loc, worldPrefix) + refClause + moodPromptClause + (stylePrompt ? `. ${stylePrompt}` : '') + noteClause;
                    allPrompts.push({ type: 'location', name: loc.name, prompt });
                    console.log(`[AUTO-ROLL] Location "${loc.name}": ${prompt.substring(0, 150)}...`);
                    pipelineWire('bible-auto-roll', 'gen-text-to-image', {
                        entity: 'location',
                        name: loc.name,
                        provider: provider.id,
                        model: model?.id,
                    }, `[LOCATION] ${loc.name}:\n${prompt}`);
                    // Pass location references + mood board refs as image guides
                    const locationRefs = allRefs.length > 0
                        ? allRefs.map((url, i) => ({ type: 'location-reference', label: `Location Reference ${i + 1}`, dataUrl: url }))
                        : [];
                    const locRefs = [...locationRefs, ...moodRefs];

                    const imageUrl = await genViaBridge(prompt, locConfig.aspectRatio, locRefs);
                    return { id: loc.id, imageUrl };
                }),
            );
            for (let j = 0; j < results.length; j++) {
                const result = results[j];
                if (result.status === 'fulfilled' && result.value.imageUrl) {
                    locResults.push(result.value);
                    successfulImageCount++;
                } else {
                    const locId = batch[j]?.id || `unknown-${locResults.length}`;
                    const errorMsg = result.status === 'rejected'
                        ? result.reason?.message || 'Generation failed'
                        : 'No image URL returned';
                    console.error(result.status === 'rejected' ? result.reason : errorMsg);
                    locResults.push({ id: locId, imageUrl: null, error: errorMsg });
                }
            }
        }

        // Process objects (4:3 product-style)
        for (let i = 0; i < objects.length; i += BATCH_SIZE) {
            const batch = objects.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
                batch.map(async (obj) => {
                    // bible-durable-fix (2026-11-26): the saved prop photo is now a MediaKey (not a picture address) — only a real
                    // address goes to the engine (before, the photo was never saved, so nothing was sent). Sending it = a later job.
                    const propRefUrl = obj.referenceImageUrl && /^(data:|https?:)/.test(obj.referenceImageUrl) ? obj.referenceImageUrl : undefined;
                    const propRefClause = propRefUrl
                        ? ' MATCH THE EXACT PROP SHOWN IN THE REFERENCE IMAGE — same model, same color, same design. Do NOT copy any person in the image, only the object/prop itself.'
                        : '';
                    const prompt = buildObjectPrompt(obj, worldPrefix) + propRefClause + moodPromptClause + (stylePrompt ? `. ${stylePrompt}` : '') + noteClause;
                    allPrompts.push({ type: 'object', name: obj.name, prompt });
                    console.log(`[AUTO-ROLL] Object "${obj.name}": ${prompt.substring(0, 150)}...`);
                    pipelineWire('bible-auto-roll', 'gen-text-to-image', {
                        entity: 'object',
                        name: obj.name,
                        provider: provider.id,
                        model: model?.id,
                    }, `[OBJECT] ${obj.name}:\n${prompt}`);
                    const propRef = propRefUrl
                        ? [{ type: 'prop-reference', label: 'Prop Reference', dataUrl: propRefUrl }]
                        : [];
                    const settingRef = obj.settingImageUrl
                        ? [{ type: 'location-reference', label: `Location: ${obj.settingName ?? 'setting'} (match its surfaces)`, dataUrl: obj.settingImageUrl }]
                        : [];
                    const objRefs = [...propRef, ...settingRef, ...moodRefs];

                    const imageUrl = await genViaBridge(prompt, objConfig.aspectRatio, objRefs);
                    return { id: obj.id, imageUrl };
                }),
            );
            for (let j = 0; j < results.length; j++) {
                const result = results[j];
                if (result.status === 'fulfilled' && result.value.imageUrl) {
                    objResults.push(result.value);
                    successfulImageCount++;
                } else {
                    const objId = batch[j]?.id || `unknown-${objResults.length}`;
                    const errorMsg = result.status === 'rejected'
                        ? result.reason?.message || 'Generation failed'
                        : 'No image URL returned';
                    console.error(`[AUTO-ROLL] ❌ Object "${batch[j]?.name}" failed: ${errorMsg}`);
                    objResults.push({ id: objId, imageUrl: null, error: errorMsg });
                }
            }
        }

        // Build a combined prompt snapshot showing all prompts sent
        const promptSummary = allPrompts.map(p =>
            `[${p.type.toUpperCase()}] ${p.name}:\n${p.prompt}`
        ).join('\n\n---\n\n');

        pipelineDone('bible-auto-roll', 'Bible Auto-Roll', {
            output: {
                characters: charResults.length,
                locations: locResults.length,
                objects: objResults.length,
                total: charResults.length + locResults.length + objResults.length,
                prompts: allPrompts.map(p => ({ type: p.type, name: p.name, prompt: p.prompt })),
            },
            promptSnapshot: promptSummary,
        });

        // Wire: bible-auto-roll → gen-text-to-image (matches WIRE_REGISTRY)
        pipelineWire('bible-auto-roll', 'gen-text-to-image', {
            characters: charResults.filter(r => r.imageUrl).length,
            locations: locResults.filter(r => r.imageUrl).length,
            objects: objResults.filter(r => r.imageUrl).length,
            provider: provider?.id || 'unknown',
            prompts: allPrompts.map(p => ({ type: p.type, name: p.name, prompt: p.prompt })),
        }, promptSummary);

        return respondWithUsage(
            { characters: charResults, locations: locResults, objects: objResults },
            {
                channel: 'image',
                task: 'world-builder',
                provider: provider?.id || 'unknown',
                model: model?.id,
                latencyMs: Math.round(performance.now() - t0),
                estimatedCost: totalCost > 0 ? totalCost : successfulImageCount * estimateImageCost(model?.id || ''),
                // #70B: no green check on a blank card — zero images = not a success.
                success: successfulImageCount > 0,
            },
            request,
        );
    } catch (error) {
        const g = guestErrorResponse(error);
        if (g) return g;
        const requestId = crypto.randomUUID();
        const message = error instanceof Error ? error.message : 'Auto-roll failed';
        const upstreamBody = (error as any)?.response?.body || (error as any)?.responseText;
        console.error(`[AUTO-ROLL] Error (requestId=${requestId}):`, error instanceof Error ? error.message : '[redacted]');
        if (upstreamBody) console.error(`[AUTO-ROLL] Upstream body:`, redactString(String(upstreamBody).slice(0, 500)));
        pipelineError('bible-auto-roll', 'Bible Auto-Roll', message);
        return NextResponse.json({ error: message, requestId, ...aiErrorKind(error) }, { status: 500 });
    }
}
