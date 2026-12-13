/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Tool Registry (Phase 1 seed)
   ───────────────────────────────────────────────────────────────
   The seed set of REVERSIBLE levers the AD can pull. Every entry
   calls a real store/service action headlessly — no React, no UI
   coupling. Costly (money/GPU) levers are intentionally NOT here
   yet; they land in a later slice behind the ask-first gate.

   Adding a lever = adding one row here (the run-modifier discipline).
   ═══════════════════════════════════════════════════════════════ */

import type { ADAreaId, ADTool, ADToolResult } from './ad-types';
import { SHOT_ASPECTS } from '@/lib/aspect-options';
import { AD_AREAS, getADArea } from './ad-areas';
import { ELEVEN_VOICES, OPENAI_VOICES } from '@/lib/house-voices';
import { currentADMove } from '@/lib/undo/ad-step-undo';
import { ROUTES, type RouteName } from '@/lib/routes';
import { getADNavigator, openSectionAndWait, notOpenedLine, SECTION_NAMES } from './ad-page-wait';
import { useLookStore } from '@/stores/look-store';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useWritingStore } from '@/stores/story-store';
import { classifyDocumentShape } from '@/lib/ai-chat/shape-classifier';
import { mapBeatsheet } from '@/lib/ai-chat/beatsheet-mapper';
import { mapVisualBible, looksLikeSameName, inlineSubjectLooks } from '@/lib/ai-chat/visual-bible-mapper';
import { ingestDocument, type ExtractDocumentResponse } from '@/lib/ai-chat/ingest';
import { developCommitHandler, type StructuredDocumentExtraction, type VisualBibleCommitExtraction } from '@/lib/ai-chat/handlers/develop-commit';
import { readProject, importScreenplay, runFilmCheck, readFilmCheck, renameProject, landScreenplay, readScriptAgain } from './ad-script-tools';
import { scriptMap, readScene, findInScriptTool } from './ad-reading-tools';
import { storyboardQuickPiece } from './ad-quick-piece';
import { setFrameShape, setLookPreset, addBibleCards, makeBiblePicture, bibleStatus, setCastTier, showCastTiers } from './ad-bible-tools';
import { makeShotPicture, editShotPictureArea, setShotTake, keepShotTakeTool } from './ad-shot-picture';
import { composeShotPicture } from './ad-compose';
import { setShotIngredientTool } from './ad-shot-ingredients';
import { writeShotDescription, shotWordsQuestion } from './ad-shot-description';
import { listPictureModels, setPictureModel, setPictureSettings } from './ad-picture-models';
import { setProjectBudget, readProjectBudget } from './ad-budget-tools';
import { readActionLog } from './ad-action-log';
import { planJob, registerPlanToolKeys, registerJobOutcomeReader, loadAreasOnJob } from './ad-job';
import { lookUpPrice } from './ad-price-tool';
import { AD_BIBLE_CANVAS_TOOLS } from './ad-bible-canvas-tools';
import { listModels, readToolEngines } from './ad-model-tools';
import { readToolCards } from './ad-tool-card-read';
import { AD_CANVAS_CARD_TOOLS } from './ad-canvas-card-tools';
import { surpriseMe } from './ad-spark-tool';
import { landTreatment } from './ad-treatment-tool';
import { writeSceneLines } from './ad-scene-write-tool';
import { AD_DELETE_TOOLS } from './ad-delete-tools';
import { AD_STORYBOARD_DOOR_TOOLS } from './ad-storyboard-doors';
import { AD_COVERAGE_DOOR_TOOLS } from './ad-coverage-doors';
import { AD_BIBLE_DOOR_TOOLS, setBiblePictureVersion, setPersonBody } from './ad-bible-doors';
import { AD_WRITE_DOOR_TOOLS } from './ad-write-doors';
import { AD_MUYBRIDGE_DOOR_TOOLS, setClipOn } from './ad-muybridge-doors';
import { AD_TIMELINE_EDIT_TOOLS, moveClips, switchTimeline } from './ad-timeline-edit-tools';
import { AD_MEDIA_EXPORT_TOOLS, cropOnCanvas, exportShotAudio } from './ad-media-export-tools';
import { readCanvas } from './ad-canvas-read';
import { AD_COVERAGE_TOOLS, setPersonAction } from './ad-coverage-tools';
import { AD_SET_VIEWER_TOOLS, AD_PREVIS_PLAY_TOOLS, setShotCameraInRoom } from './ad-set-viewer-tools';
import { AD_PREVIS_STEP_TOOLS } from './ad-previs-steps-tools';
import { AD_PREVIS_PRINT_TOOLS, AD_PREVIS_CARD_TOOLS, setPrevisLength } from './ad-previs-print-tools';
import { AD_STORY_TOOLS } from './ad-story-tools';
import { AD_EXPORT_TOOLS } from './ad-export-tools';
import { AD_AUTHORSHIP_TOOLS } from './ad-authorship-tools';
import { AD_NOTEBOOK_TOOLS } from './ad-notebook-tools';
import { AD_PERSONA_TOOLS } from './ad-persona-tools';
import { AD_GUEST_TOOLS } from './ad-guest-tools';
import { AD_PICTURE_TOOLS, AD_FACE_TOOLS } from './ad-picture-tools';
import { AD_PROJECT_TOOLS, reportBug, saveProjectToCloudTool } from './ad-project-tools';
import { deleteScene } from './ad-scene-delete-tool';
import { AD_SKILL_TOOLS } from './ad-skill-tools';
import { AD_BIN_TOOLS, deleteBinItem, showTakesDrawer } from './ad-bin-tools';
import { AD_LORA_TOOLS } from './ad-lora-tools';
import { readTrainingStudioTool, explainTrainingSettingTool, startTrainingTool, stopTrainingTool, captionTrainingClipsTool, continueTrainingTool } from './ad-training-tools';
import { fillMakeBox, readMakeBox } from './ad-make-box-tools';
import { TECH_LINE_TOOLS } from './ad-tech-line-tools';
import { VOICE_TOOLS } from './ad-voice-tools';
import { setApproval } from './ad-approval-mode';
import { lookAtPicture, lookAtTimelineFrame } from './ad-look-tool';
import { rentCloudGpuTool, cloudGpuStatusTool, extendCloudGpuTool, stopCloudGpuTool, cancelGpuJobTool } from './ad-cloud-gpu-tools';
import { readRecipeSettings, setRecipeSetting, readTakeWords } from './ad-maker-tools';
import { finishFilm } from './ad-finish-film-tool';
import { readTimeline, listBin, importTimeline, makeSegment, addShot, makeIt4k, runGpuTool, listGpuTools, checkClipTakes, listVideoEngines, setVideoEngine, setStartFrom, changeClip, setSegmentPicture, setShotInputTool, exportShotFrameTool, unlinkShot, showShot, setShotFormat, cutMusicIntoShots, setShotSettings, setTimelineOrder, readPlayOrder, arrangeCanvasTool, connectNodes, sendSoundToCanvas, bringSoundToTimeline, sendShotsToTimeline, disconnectNodes, addToolCard, makeToolCard, setToolCard, sendToolCardToTimeline, listClipVersions, setClipVersion, putClipVersionAbove, relinkShotClipTool, reuseTakeRecipe } from './ad-muybridge-tools';

function ok(message: string, data?: unknown): ADToolResult {
    return { ok: true, message, data };
}
function fail(message: string): ADToolResult {
    return { ok: false, message };
}

/** The plain-words "where it landed" tail every generate tool's ok() line carries
 *  (AD honesty, t_d3672269). It names the Bin, the exact label the asset was filed
 *  under, its length + frame size when known, and the billed cost — so the
 *  director (and the model) can always say where a made thing went. A bare
 *  summary without this line is the hole that made the AD deny a real clip. */
export function binLanding(out: {
    binAssetId?: string;
    binLabel?: string;
    mediaKey?: string;
    seconds?: number;
    width?: number;
    height?: number;
    costUsd?: number;
}): string {
    if (!out.mediaKey) {
        return ` It isn't in the Bin yet — no project was open to file it under (it's only on screen for now).`;
    }
    const label = out.binLabel ? ` as '${out.binLabel}'` : '';
    const bits: string[] = [];
    if (typeof out.seconds === 'number') bits.push(`${out.seconds.toFixed(1)}s`);
    if (typeof out.width === 'number' && typeof out.height === 'number') bits.push(`${out.width}x${out.height}`);
    // NO-PRICES lock (owner 2026-11-11): the receipt carries no price — Usage has it; the AD says it only when asked.
    const detail = bits.length ? ` (${bits.join(', ')})` : '';
    const id = out.binAssetId ? ` [Bin id ${out.binAssetId}]` : '';
    return ` Saved to the Bin${label}${detail}${id}.`;
}

/* ─── Navigation ─── */

const openSection: ADTool = {
    key: 'openSection',
    area: 'project',
    label: 'Open a section',
    description:
        'Navigate the app to a top-level section so the director can see it. ' +
        'Reversible and free. Sections: develop (writing), bible (story bible / ' +
        'characters / mood board), storyboard, muybridge (motion canvas).',
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Go to a section', starter: 'Open the ', icon: 'clapperboard', order: 3 },
    params: [
        {
            id: 'section',
            type: 'enum',
            options: Object.keys(ROUTES) as RouteName[],
            required: true,
            description: 'Which section to open.',
        },
    ],
    run: async (args, ctx) => {
        const section = String(args.section) as RouteName;
        const route = ROUTES[section];
        if (!route) return fail(`Unknown section "${section}". Valid: ${Object.keys(ROUTES).join(', ')}.`);
        // AD-F18 (hole #50): in the app the chat hook registers a navigator; the tool moves the page
        // itself and says done only once the page is REALLY there (Muybridge: its timeline doors are up),
        // so the next Muybridge tool works on the first call. No navigator (headless / MCP child) →
        // the old navigate intent the caller performs.
        const nav = getADNavigator();
        if (!nav) return ok(`Opening ${section}.`, { navigateTo: route });
        const name = SECTION_NAMES[section];
        const out = await openSectionAndWait(section, nav, { signal: ctx?.signal });
        if (out.kind === 'already') return ok(`${name} is already open.`, { openedPage: route });
        if (out.kind === 'opened') return ok(`${name} is open${section === 'muybridge' ? ' and its timeline is ready' : ''}.`, { openedPage: route });
        if (out.kind === 'stopped') return { ok: false, message: `Stopped while opening ${name}.`, errorKind: 'stopped' };
        if (out.kind === 'failed') return fail(`${name} didn't open: ${out.reason}. Nothing else was changed.`);
        return fail(notOpenedLine(section, nav));
    },
};

/* Owner 2026-11-11: the AD does NOT open Settings (H-RUN-60 dropped) — Settings is the director's own room. */

/* ─── Look (aesthetic) ─── */

const setFilmLook: ADTool = {
    key: 'setFilmLook',
    area: 'bible',
    label: 'Set the film look',
    description:
        'Hang a saved Look (aesthetic preset) on the current film, or pass null to clear it. ' +
        'Reversible and free by itself — it only changes the recipe that FUTURE renders will use; ' +
        'it does not render anything now. Use listFilmLooks first to get valid ids.',
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Set the film look', starter: 'Set the film look to ', icon: 'eye', order: 2 },
    params: [
        {
            id: 'presetId',
            type: 'string',
            required: false,
            description: 'The Look preset id to apply, or omit/empty to clear the film look.',
        },
    ],
    run: (args) => {
        const raw = args.presetId;
        const presetId = raw === undefined || raw === null || raw === '' ? null : String(raw);
        const { presets, setFilmLook: set } = useLookStore.getState();
        if (presetId && !presets.find((p) => p.id === presetId)) {
            return fail(`No Look preset with id "${presetId}". Use listFilmLooks to see options.`);
        }
        set(presetId);
        return ok(presetId ? `Film look set to "${presetId}".` : 'Film look cleared.');
    },
};

const listFilmLooks: ADTool = {
    key: 'listFilmLooks',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'bible',
    label: 'List saved looks',
    description: 'List the saved Look presets (id + name) available to apply. Read-only.',
    classification: 'reversible',
    params: [],
    run: () => {
        const { presets } = useLookStore.getState();
        const list = presets.map((p) => ({ id: p.id, name: p.name }));
        return ok(`${list.length} look(s) saved.`, { looks: list });
    },
};

/* ─── Writer's Room / Shots ─── */

const addScene: ADTool = {
    key: 'addScene',
    area: 'write',
    label: 'Add a scene',
    description:
        'Add a new scene heading (slugline, e.g. "INT. KITCHEN - DAY") at the END of the screenplay (Write page); ' +
        'the project gets the scene from the script, as with any heading the writer types. Never touches what is written. ' +
        'It adds ONLY the heading: the scene\'s action and dialogue go in with writeSceneLines next; a whole pasted ' +
        'screenplay goes in with importScreenplay (not addScene). Free.',
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Add a scene', starter: 'Add a scene: ', icon: 'pen', order: 1 },
    params: [
        {
            id: 'heading',
            type: 'string',
            required: true,
            description: 'The scene heading / slugline, e.g. "EXT. ROOFTOP - NIGHT".',
        },
    ],
    // ONE door with the Story tab's "Convert to Scene": the heading goes into the SCRIPT (editor's own
    // updateLines), then the project's scenes are made from the script (t_b1f894f6 — before, the AD's
    // scene lived only in the project's scene list and never showed on the Write page).
    run: async (args) => {
        const heading = String(args.heading ?? '').trim();
        if (!heading) return fail('A scene heading is required.');
        try {
            const { insertSceneIntoScript } = await import('@/lib/story-steps');
            const s = await insertSceneIntoScript(heading);
            return ok(`Added only the scene heading "${s.heading}" at the end of the script (Write) — no action or dialogue lines are under it yet.`, { ...s });
        } catch (e) {
            return fail(`The scene was not added to the script: ${e instanceof Error ? e.message : String(e)}`);
        }
    },
};

const updateShotAction: ADTool = {
    key: 'updateShotAction',
    area: 'storyboard',
    label: 'Edit a shot description',
    description:
        "Edit the action/description text of an existing shot by its id. Reversible — this only " +
        'rewrites the shot recipe; it does NOT regenerate any image (that is a separate, costly step). ' +
        'Marking a shot as user-edited protects it from being auto-overwritten.',
    classification: 'reversible',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The id of the shot to edit.' },
        { id: 'action', type: 'string', required: true, description: 'The new action/description text for the shot.' },
    ],
    // AD-FIX H3 (KR-10): replacing a shot's existing words asks first (old vs new) under Manual and Smart — whoever
    // wrote them; filling an empty description doesn't.
    destroys: (args) => {
        const id = String(args.shotId ?? '').trim();
        const row = useProjectStore.getState().project?.shotRows?.find((s) => s.id === id);
        if (!row || !(row.action ?? '').trim()) return null;
        return shotWordsQuestion(id, 'words', row.action ?? '', String(args.action ?? ''));
    },
    run: (args) => {
        const shotId = String(args.shotId ?? '').trim();
        const action = String(args.action ?? '').trim();
        if (!shotId) return fail('A shotId is required.');
        if (!action) return fail('New action text is required.');
        const project = useProjectStore.getState().project;
        const exists = project?.shotRows?.some((s) => s.id === shotId);
        if (!exists) return fail(`No shot with id "${shotId}" in the current project.`);
        useProjectStore.getState().updateShotRow(shotId, { action, source: 'user' });
        // AD-F19: the model gets the full id; the director reads plain words, never an id tail.
        return { ...ok(`Updated shot ${shotId}.`), say: 'Updated the storyboard shot description.' };
    },
};

/* ─── Directing style ─── */

const setDirectorStyle: ADTool = {
    key: 'setDirectorStyle',
    area: 'project',
    label: 'Set directing style',
    description:
        'Set the project-wide directing style preset (e.g. "classical", "intimate", "minimalist", ' +
        '"dynamic"). Reversible — it deterministically re-derives auto shots (no money/GPU) and ' +
        'user-locked shots are preserved.',
    classification: 'reversible',
    params: [
        { id: 'style', type: 'string', required: true, description: 'The directing style preset id (a preset name only — free words like "Hitchcock suspense" are refused, or mapped to a preset they name, and the reply says so).' },
    ],
    run: async (args) => {
        const asked = String(args.style ?? '').trim();
        if (!asked) return fail('A style id is required.');
        const { directingStyleFor } = await import('./ad-direct-style');
        const r = directingStyleFor(asked);
        if (!r.style) return fail(r.message);
        usePipelineUIStore.getState().setPreferredDirectingStyle(r.style);
        return ok(r.message, { style: r.style });
    },
};

/* ─── Capabilities (COSTLY — spend money/GPU; gated by the executor) ─── */

const generateImage: ADTool = {
    key: 'generateImage',
    area: 'muybridge',
    label: 'Generate an image',
    description:
        'Generate a still image from a plain-language description, using whatever image ' +
        'engine the user has configured (their cloud provider — Google/Gemini, OpenAI, fal, ' +
        'Replicate — OR their local ComfyUI). COSTLY: spends money or GPU, so it is gated by ' +
        'ask-first approval. Use this when the director asks you to MAKE / CREATE / GENERATE ' +
        'an image, picture, still, shot, or frame. Put the full visual description in `prompt` ' +
        '(subject, action, setting, lighting, mood). Optionally set `aspectRatio`.',
    classification: 'costly',
    menu: { group: 'Create', label: 'Make an image', starter: 'Make an image of ', icon: 'image', order: 1 },
    params: [
        { id: 'prompt', type: 'string', required: true, description: 'Full visual description of the image to make.' },
        {
            id: 'aspectRatio', type: 'enum', required: false,
            // leftovers-ad 13: THE shape list (aspect-options SHOT_ASPECTS — the image editor's, the Storyboard's, setFrameShape's),
            // never one maker's list; a shape the engine lacks is made at its nearest and trimmed (image-make → shape-fit).
            options: SHOT_ASPECTS.map((a) => a.v),
            description: 'Frame shape. Default 16:9 (cinematic). An engine that lacks the shape (2.39:1 on most) makes its nearest one and it is trimmed to the exact shape — said on the pay card before spending.',
        },
        { id: 'providerId', type: 'string', required: false, description: 'The engine to run, by its grid id "manifest|model" (from listModels / listPictureModels, e.g. "openrouter-image|…") or its name. Omit = the Image tool\'s pick. An engine the keys can\'t run is refused with the list of ones they can — never swapped.' },
        { id: 'quality', type: 'enum', required: false, options: ['hd', '4k'], description: 'Output quality. Default hd.' },
        { id: 'settings', type: 'object', required: false, description: 'Only for a picture recipe on your GPU (providerId "comfyui|…"): its maker settings by key, e.g. {"cfg":3.5}. The Make box sends its Settings here. Another engine with settings is refused.' },
    ],
    run: async (args) => {
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) return fail('Give me a description of the image you want.');
        const aspectRatio = args.aspectRatio ? String(args.aspectRatio) : undefined;
        const providerId = args.providerId ? String(args.providerId) : undefined;
        const quality = args.quality === '4k' ? '4k' : args.quality === 'hd' ? 'hd' : undefined;
        let settings: Record<string, unknown> | undefined;
        try { settings = typeof args.settings === 'string' && args.settings.trim() ? JSON.parse(args.settings) : args.settings as Record<string, unknown> | undefined; }
        catch { return fail(`settings must be {key: value} — "${String(args.settings)}" isn't.`); }
        // ad-media is client-only (fetch + media-store); import lazily so this
        // module stays importable in the test/headless environment.
        const { adGenerateImage } = await import('./ad-media');
        const out = await adGenerateImage(prompt, { aspectRatio, providerId, quality, ...(settings && Object.keys(settings).length ? { settings } : {}) });
        // The transcript renders `image` inline; mediaKey is the durable value.
        // The line names WHERE it landed (Bin + label + id) so the AD can cite it later.
        // Landed through landNewPicture (the canvas/Bin "New picture" landing): say WHERE, plainly.
        let where = '';
        if (out.mediaKey && out.cardId) where = ` It's on the Muybridge canvas as card ${out.cardId}.`;
        else if (out.mediaKey && out.canvasError) where = ` It couldn't go on the canvas: ${out.canvasError}`;
        else if (out.mediaKey && out.canvasOpen === false) where = ' Muybridge isn\'t open, so it\'s only in the Bin — open Muybridge to put it on the canvas.';
        // model-names-1 B: the director changed the Generate window from the AD's card → the run used the window; say so.
        const changed = typeof args.windowChangedFrom === 'string' && args.windowChangedFrom.trim()
            ? ` The director changed the Generate window (it opened on ${args.windowChangedFrom.trim()}) — this ran the window's pick: ${out.providerLabel}, ${aspectRatio ?? '16:9'}, ${quality === '4k' ? '4K' : 'HD'}.`
            : '';
        return ok(`Made an image with ${out.providerLabel}.${changed}${binLanding(out)}${where}`, {
            image: { url: out.displayUrl, mediaKey: out.mediaKey, prompt: out.prompt, binAssetId: out.binAssetId, label: out.binLabel, ...(out.made ? { made: out.made } : {}) },
            binAssetId: out.binAssetId,
            ...(out.cardId ? { cardId: out.cardId } : {}),
        });
    },
};

const generateVideo: ADTool = {
    key: 'generateVideo',
    area: 'muybridge',
    label: 'Make a video shot',
    description:
        'Make a short VIDEO shot from a description. It is the SAME as the Muybridge bottom bar\'s Text to Video + ' +
        'the shot card\'s Make it: a new shot lands at the END of the cut on the timeline (its card on the canvas), made ' +
        'with the engine the shot picks (best available on the director\'s keys, or their GPU) and the film\'s format (a size asked for this shot goes in `resolution`). ' +
        'ADD, NEVER OVERRIDE: it lands on a NEW video track — the director\'s existing clips are never touched or ' +
        're-cut. Muybridge must be open (offer openSection muybridge). COSTLY: spends money/GPU, ask-first. For a shot at a ' +
        'specific time/track, or a new take of an existing shot, use makeSegment instead. An EXISTING shot ("make this shot\'s ' +
        'video") = segmentId and no prompt: the shot card\'s own Make it, with the words on its card.',
    classification: 'costly',
    menu: { group: 'Create', label: 'Make a video', starter: 'Make a video of ', icon: 'film', order: 2 },
    // F-11a (Axon paid run 2026-11-23: "Make a video" of a shot whose words were on its card → 'Missing required
    // parameter "prompt"'): an existing shot is the card's Make it (makeSegment, same precheck + pay card + run).
    precheck: async (args) => (typeof args.segmentId === 'string' && args.segmentId.trim() ? (await makeSegment.precheck?.(args)) ?? null : null),
    ask: (args) => (typeof args.segmentId === 'string' && args.segmentId.trim() ? makeSegment.ask?.(args) ?? '' : ''),
    params: [
        { id: 'prompt', type: 'string', required: false, description: 'What happens in the shot (subject, action, camera, setting, mood). Required for a NEW shot; omit with segmentId (the card\'s own words are used).' },
        { id: 'aspectRatio', type: 'enum', required: false, options: ['16:9', '9:16', '1:1', '4:3'], description: 'Frame shape for this shot. Default: the film\'s own.' },
        { id: 'durationSeconds', type: 'number', required: false, description: 'Length in seconds. Default 5.' },
        { id: 'resolution', type: 'string', required: false, description: 'The size the director asked for THIS shot (480p / 720p / 1080p / 1440p / 4K, or pixels like 1280×720). Default: the engine\'s own default size (there is no film resolution). The pay card says the real pixels the engine makes.' },
        { id: 'engine', type: 'string', required: false, description: 'The engine the director named — an id from listVideoEngines ("manifestId|modelId") or its name with its door ("Cinema Studio 4.0 via Higgsfield"). Omit ONLY when the director named none (best available — the pay card names which engine that is).' },
        { id: 'cell', type: 'string', required: false, description: 'Set by the app\'s pay card (the exact engine it priced). Never set it yourself.' },
        // LTX-15: the shot card's Style LoRA slot (written by lib/style-lora setShotStyleLora, the slot's own function).
        { id: 'styleLora', type: 'string', required: false, description: 'Style LoRA (LTX on your GPU only): a project LoRA by its Story Bible NAME (e.g. "Orchestra"), or a LoRA file on the GPU ("storytown/sal-look.safetensors"); "none" = no LoRA. Any other engine refuses it — nothing spent.' },
        { id: 'styleLoraStrength', type: 'number', required: false, description: 'Style LoRA strength, 0 to 2 (Lightricks\' default 1.0).' },
        { id: 'segmentId', type: 'string', required: false, description: 'An EXISTING shot (readTimeline shots) to make — the card\'s own Make it with the words on its card (a new take; nothing is replaced). Omit for a new shot.' },
    ],
    run: async (args, ctx) => {
        if (typeof args.segmentId === 'string' && args.segmentId.trim()) return makeSegment.run(args, ctx);
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) return fail('Give me a description of the video you want — or, to make an existing shot from the words on its card, its segmentId (readTimeline).');
        const { makeShotAtEnd } = await import('./ad-muybridge-tools');
        return makeShotAtEnd('text-to-video', prompt,
            args.durationSeconds !== undefined ? Number(args.durationSeconds) : undefined,
            args.aspectRatio ? String(args.aspectRatio) : undefined,
            { engine: args.engine ? String(args.engine) : undefined, cell: args.cell ? String(args.cell) : undefined, resolution: args.resolution ? String(args.resolution) : undefined,
                styleLora: args.styleLora, styleLoraStrength: args.styleLoraStrength });
    },
};

/** voice-lists-to-ad (2026-11-24): which voices go with which engine — the SAME lists (lib/house-voices) the Voice menu
 *  shows, built once here so the AD is told, never guesses. */
const VOICES_BY_ENGINE = `Eleven engines: ${ELEVEN_VOICES.join(', ')}. GPT-4o mini TTS (OpenAI's own voices): ${OPENAI_VOICES.join(', ')}. ` +
    'A voice from one engine\'s list never goes to another engine; with no engine named, the voice picks its engine.';

const generateVoice: ADTool = {
    key: 'generateVoice',
    area: 'sound',
    label: 'Speak / clone a voice',
    description:
        'Turn words into spoken audio. Plain voice-over = the SAME as the Muybridge bar\'s Text to Speech: a sound shot ' +
        'lands at the end of the sound tracks on a NEW sound track — never on a track holding the director\'s clips — ' +
        'made by the card\'s own Make it (needs Muybridge open). To CLONE a voice ' +
        '(a reference sample in `referenceAudio`) it still makes a clip into the Bin — the bar has no clone tool yet. ' +
        'COSTLY, ask-first. It makes a LOOSE spoken clip of words the director GIVES ("say \'Welcome home\' in a voice"). It never ' +
        'sets someone\'s voice (a person\'s voice — even a person named "Voice Over" or "Narrator" — is pickCharacterVoice, free), ' +
        'never reads a script line (that is makeLineRead), and `text` is never a person\'s name or a voice name ("Brian" is a voice ' +
        'for pickCharacterVoice, not words to speak — refused). A named ENGINE ' +
        '(e.g. Eleven v4) goes in `engine`; `voiceId` is only a voice, never an engine. ' + VOICES_BY_ENGINE,
    classification: 'costly',
    // KR3-4 (Klotho rerun 3): "Brian." after the AD offered voices was spoken as a paid clip — refused before any card.
    // voice-lists-to-ad: a voice picks its engine (coral → GPT-4o mini TTS); a voice on the wrong engine → refused first.
    precheck: async (args) => { const v = await import('./ad-voice-tools'); return v.voiceNameAsWords(args) ?? v.voiceEngineFit(args); },
    menu: { group: 'Create', label: 'Speak / clone a voice', starter: 'Say this in a voice: ', icon: 'mic', order: 3 },
    params: [
        { id: 'text', type: 'string', required: true, description: 'The exact words to speak.' },
        { id: 'referenceAudio', type: 'string', required: false, description: 'URL of a voice sample to clone (omit for plain voice-over).' },
        { id: 'voiceId', type: 'string', required: false, description: 'A VOICE from its engine\'s own list, never an engine name (lists in the description: coral → GPT-4o mini TTS, Rachel → Eleven). Only if the director named a voice.' },
        { id: 'engine', type: 'string', required: false, description: 'Which voice engine makes it — a grid cell id or "name · provider" from listVideoEngines (job text-to-speech, e.g. "Eleven v4 voice · fal"). Omit for best available. An engine that can\'t run is refused with what can — never swapped.' },
    ],
    run: async (args) => {
        const text = String(args.text ?? '').trim();
        if (!text) return fail('Give me the words you want spoken.');
        const referenceAudio = args.referenceAudio ? String(args.referenceAudio) : undefined;
        let voiceId = args.voiceId ? String(args.voiceId).trim() || undefined : undefined;
        let engine = args.engine ? String(args.engine).trim() || undefined : undefined;
        // AD-F11: an ENGINE name in voiceId ("Eleven v4 (via fal)") went to every engine AS A VOICE → 422/400,
        // nothing made. It is never sent as a voice: it becomes the engine, and the reply says so.
        let engineNote = '';
        if (voiceId) {
            // GRID 6: THE one model list (MENU_MODELS, the list the shot Sound menus and listModels read), so a
            // grid-only voice engine is never sent as a voice. Fallback (said loudly): if menu-models cannot load
            // here, the old research list capability-map.data is used instead.
            const { isVoiceEngineName } = await import('./ad-muybridge-tools');
            let models: ReadonlyArray<{ manifestId: string; name: string; jobs: ReadonlyArray<{ job: string }> }>;
            try {
                models = (await import('@/lib/menu-models')).MENU_MODELS;
            } catch (e) {
                console.warn(`[AD speak] could not load the model list (@/lib/menu-models): ${e instanceof Error ? e.message : String(e)} — falling back to the old research list (capability-map.data).`);
                models = (await import('@/lib/capability-map.data')).CAPABILITY_MAP;
            }
            if (isVoiceEngineName(voiceId, models)) {
                engineNote = `${voiceId} is an engine, not a voice — ` +
                    (referenceAudio ? 'a voice clone picks its own engine, so I left it out. ' : 'I used it as the engine. ');
                engine = engine ?? voiceId;
                voiceId = undefined;
            }
        }
        const withNote = (r: ADToolResult): ADToolResult => (engineNote ? { ...r, message: engineNote + r.message } : r);
        // SOUND-GRID: the SAME decision the pay card made (ad-sound-cell → sound-cell), before anything is placed or spent.
        const { adSoundCell } = await import('./ad-sound-cell');
        const decided = (await adSoundCell('generateVoice', { ...args, ...(engine ? { engine } : {}), ...(voiceId ? { voiceId } : { voiceId: undefined }) }))!.answer;
        if ('error' in decided) return withNote(fail(decided.error));
        if (!referenceAudio && !voiceId) {
            const { makeShotAtEnd } = await import('./ad-muybridge-tools');
            return withNote(await makeShotAtEnd('text-to-speech', text, undefined, undefined, { cellId: decided.cellId }));
        }
        // Voice clone / a named voice: no bar tool for it yet (2026-10-18) — keep the Bin path, said plainly.
        const { adGenerateVoice } = await import('./ad-media');
        const out = await adGenerateVoice(text, { referenceAudio, voiceId, cellId: decided.cellId });
        return withNote(ok(`Made audio with ${out.providerLabel} (a voice clone — it lands in the Bin, not a Muybridge tool yet).${binLanding(out)}`, {
            audio: { url: out.displayUrl, mediaKey: out.mediaKey, prompt: out.prompt, binAssetId: out.binAssetId, label: out.binLabel },
            binAssetId: out.binAssetId,
        }));
    },
};

const generateSfx: ADTool = {
    key: 'generateSfx',
    area: 'sound',
    label: 'Make a sound effect',
    description:
        'Make a sound effect ("footsteps on gravel", "distant thunder"). The SAME as the Muybridge bar\'s Text to SFX: a ' +
        'sound shot lands at the end of the sound tracks on a NEW sound track — never on a track holding the director\'s ' +
        'clips — made by the card\'s own Make it. Needs Muybridge open. COSTLY, ' +
        'ask-first. Use when the director asks for a SOUND / SFX / FOLEY / NOISE.',
    classification: 'costly',
    menu: { group: 'Create', label: 'Make a sound effect', starter: 'Make the sound of ', icon: 'volume', order: 5 },
    params: [
        { id: 'prompt', type: 'string', required: true, description: 'Description of the sound to make.' },
        { id: 'durationSec', type: 'number', required: false, description: 'Length in seconds (up to 22). Default 5.' },
        { id: 'engine', type: 'string', required: false, description: 'Which sound-effect engine — a grid cell id or "name · provider" (listVideoEngines job text-to-sfx). Omit for best available. Never swapped.' },
    ],
    run: async (args) => {
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) return fail('Describe the sound you want.');
        const { adSoundCell, NEW_SOUND_SHOT_SECONDS } = await import('./ad-sound-cell');
        const decided = (await adSoundCell('generateSfx', args))!.answer;
        if ('error' in decided) return fail(decided.error);
        const { makeShotAtEnd } = await import('./ad-muybridge-tools');
        return makeShotAtEnd('text-to-sfx', prompt, args.durationSec !== undefined ? Number(args.durationSec) : NEW_SOUND_SHOT_SECONDS, undefined, { cellId: decided.cellId });
    },
};

const generateMusic: ADTool = {
    key: 'generateMusic',
    area: 'sound',
    label: 'Make music',
    description:
        'Make a music track (mood, genre, tempo, instruments). The SAME as the Muybridge bar\'s Text to Music: a sound ' +
        'shot lands at the end of the sound tracks on a NEW sound track — NEVER on the track holding the director\'s ' +
        'music, and never in place of it (the director\'s cut is left exactly as it is) — made by the card\'s own Make ' +
        'it (instrumental). Needs Muybridge open. COSTLY, ask-first. Use when the director asks for MUSIC / a SCORE / ' +
        'a SOUNDTRACK / a THEME.',
    classification: 'costly',
    menu: { group: 'Create', label: 'Make music', starter: 'Make music that feels ', icon: 'music', order: 4 },
    params: [
        { id: 'prompt', type: 'string', required: true, description: 'Description of the music (mood, genre, tempo, instruments).' },
        { id: 'genre', type: 'string', required: false, description: 'Optional genre hint (added to the description).' },
        { id: 'durationSec', type: 'number', required: false, description: 'Length in seconds. Default 5.' },
        { id: 'engine', type: 'string', required: false, description: 'Which music engine — a grid cell id or "name · provider" (listVideoEngines job text-to-music). Omit for best available. Never swapped.' },
    ],
    run: async (args) => {
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) return fail('Describe the music you want.');
        const genre = args.genre ? String(args.genre).trim() : '';
        const { adSoundCell, NEW_SOUND_SHOT_SECONDS } = await import('./ad-sound-cell');
        const decided = (await adSoundCell('generateMusic', args))!.answer;
        if ('error' in decided) return fail(decided.error);
        const { makeShotAtEnd } = await import('./ad-muybridge-tools');
        return makeShotAtEnd('text-to-music', genre ? `${prompt}. Genre: ${genre}` : prompt,
            args.durationSec !== undefined ? Number(args.durationSec) : NEW_SOUND_SHOT_SECONDS, undefined, { cellId: decided.cellId });
    },
};

const lipsync: ADTool = {
    key: 'lipsync',
    area: 'muybridge',
    label: 'Lip-sync a clip',
    description:
        'Lip-sync a speech audio clip onto a portrait image (talking head) OR an existing video ' +
        '(dubbing), using an engine from the grid (MiniMax H3 Max Lip Sync for a picture, Sync Lipsync 2.0 for a video — both on a ' +
        'fal key — or local ComfyUI); the pay card names engine · provider · the voice\'s real seconds · price. Takes ANY ' +
        'media in the project BY ID — `audioRef` = a voice/sound: a timeline clip id, a Bin item id, a canvas sound card id ' +
        'or a MediaKey; plus EITHER `imageRef` (a portrait) OR `videoRef` (a clip / shot id). Media kept only in this browser ' +
        'is uploaded for the engine by the app. NEVER put a sound on the canvas or the timeline to lip-sync it — pass its id. ' +
        'LivePortrait is NOT lip-sync (it takes a driving video: perfTransfer). COSTLY, ' +
        'ask-first gated. Use when the director says LIP-SYNC / DUB / "make them say it".',
    classification: 'costly',
    menu: { group: 'Create', label: 'Lip-sync a clip', starter: 'Lip-sync the voice clip onto ', icon: 'wand', order: 6 },
    params: [
        { id: 'audioRef', type: 'string', required: true, description: 'The voice: a timeline clip id, Bin item id, canvas sound card id, or its mediaKey / URL.' },
        { id: 'imageRef', type: 'string', required: false, description: 'A portrait picture: canvas card / Bin item id, or its mediaKey / URL (talking head).' },
        { id: 'videoRef', type: 'string', required: false, description: 'A video: timeline clip id, shot id, canvas card / Bin item id, or its mediaKey / URL (dubbing).' },
        { id: 'engine', type: 'string', required: false, description: 'Which lip-sync engine — a grid cell id or "name · provider" (listVideoEngines job lipsync). Omit for best available. Never swapped.' },
        { id: 'resolution', type: 'enum', required: false, options: ['480p', '720p', '1080p'], description: 'Size (engines that bill by size). Default 720p.' },
    ],
    run: async (args) => {
        const audioRef = String(args.audioRef ?? '').trim();
        if (!audioRef) return fail('I need the audio clip (mediaKey) to lip-sync.');
        const imageRef = args.imageRef ? String(args.imageRef) : undefined;
        const videoRef = args.videoRef ? String(args.videoRef) : undefined;
        if (!imageRef && !videoRef) return fail('Give me a portrait image or a video to lip-sync the audio onto.');
        const { adSoundCell } = await import('./ad-sound-cell');
        const decided = (await adSoundCell('lipsync', { ...args, resolution: args.resolution ?? '720p' }))!.answer;
        if ('error' in decided) return fail(decided.error);
        const { adLipsync } = await import('./ad-media');
        const out = await adLipsync({ audioRef, imageRef, videoRef, engine: decided.cellId, resolution: String(args.resolution ?? '720p') });
        return ok(`Made a lip-synced clip with ${out.providerLabel}.${binLanding(out)}${out.ranLine ? ` ${out.ranLine}` : ''}`, {
            video: { url: out.displayUrl, mediaKey: out.mediaKey, prompt: out.prompt, binAssetId: out.binAssetId, label: out.binLabel },
            binAssetId: out.binAssetId,
        });
    },
};

const perfTransfer: ADTool = {
    key: 'perfTransfer',
    area: 'muybridge',
    label: 'Transfer a performance',
    description:
        'Re-render the performance in a driving video — onto a character image (full-body ' +
        'transfer) or as an expression/pose reimagination — using the user\'s engine (Higgsfield ' +
        'Genjutsu, Luma, Runway Act-Two, Kling, fal, Replicate, or local ComfyUI). CHAINS prior AD outputs: ' +
        '`drivingVideoRef` (the performance clip) + optional `characterImageRef` (who to render ' +
        'as). COSTLY, ask-first gated. Use for PERFORMANCE TRANSFER / MOTION TRANSFER / ACT-TWO.',
    classification: 'costly',
    params: [
        { id: 'drivingVideoRef', type: 'string', required: true, description: 'mediaKey (or URL) of the driving/performance video.' },
        { id: 'characterImageRef', type: 'string', required: false, description: 'mediaKey (or URL) of the character image to render as.' },
        { id: 'prompt', type: 'string', required: false, description: 'Optional reimagination guidance.' },
        { id: 'engine', type: 'string', required: false, description: 'The engine the director named (listVideoEngines job video-to-video, e.g. "Genjutsu via Higgsfield"). Omit ONLY when none was named — the pay card names the best available.' },
        { id: 'resolution', type: 'enum', options: ['480p', '720p', '1080p'], required: false, description: 'Output size setting. Default: the engine\'s own default size (there is no film resolution).' },
        { id: 'cell', type: 'string', required: false, description: 'Set by the app\'s pay card (the exact engine it priced). Never set it yourself.' },
    ],
    run: async (args) => {
        const drivingVideoRef = String(args.drivingVideoRef ?? '').trim();
        if (!drivingVideoRef) return fail('I need the driving video (mediaKey) whose performance to transfer.');
        const characterImageRef = args.characterImageRef ? String(args.characterImageRef) : undefined;
        const prompt = args.prompt ? String(args.prompt) : undefined;
        const { adPerfTransfer } = await import('./ad-media');
        const out = await adPerfTransfer({ drivingVideoRef, characterImageRef, prompt,
            ...(args.engine ? { engine: String(args.engine) } : {}), ...(args.cell ? { cell: String(args.cell) } : {}),
            ...(args.resolution ? { resolution: String(args.resolution) as '480p' | '720p' | '1080p' } : {}) });
        // rehearsal 3 #3: the result can go on its source shot as a new version (sendToolCardToTimeline({binAssetId})).
        const sendLine = out.binAssetId ? ` To put it on the timeline as a new version of the shot it came from, use sendToolCardToTimeline with binAssetId ${out.binAssetId} (ask the director first).` : '';
        return ok(`Made a performance-transfer clip with ${out.providerLabel}.${binLanding(out)}${out.ranLine ? ` ${out.ranLine}` : ''}${sendLine}`, {
            video: { url: out.displayUrl, mediaKey: out.mediaKey, prompt: out.prompt, binAssetId: out.binAssetId, label: out.binLabel },
            binAssetId: out.binAssetId,
        });
    },
};

/* ─── Concept generation & selection (folds StoryDevelopment into the AD) ─── */

const listConcepts: ADTool = {
    key: 'listConcepts',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'story',
    label: 'List story concepts',
    description:
        'List the story concepts generated for this project (id + title + one-line summary), ' +
        'and which one is currently selected. Read-only, free. Use before selectConcept so ' +
        'you have real concept ids — never invent one.',
    classification: 'reversible',
    params: [],
    run: () => {
        const project = useProjectStore.getState().project;
        if (!project) return fail('No active project. Create or load a project first.');
        const concepts = project.concepts ?? [];
        const list = concepts.map((c) => ({
            id: c.id,
            title: c.title,
            summary: (c.storySummary || c.script || '').slice(0, 140),
        }));
        return ok(
            list.length
                ? `${list.length} concept(s). Selected: ${project.selectedConceptId ?? 'none'}.`
                : 'No concepts yet — use generateConcepts to create some.',
            { concepts: list, selectedConceptId: project.selectedConceptId ?? null },
        );
    },
};

const generateConcepts: ADTool = {
    key: 'generateConcepts',
    area: 'story',
    label: 'Generate story concepts',
    description:
        'Generate a fresh set of story-concept versions for the current project from its ' +
        'story vision/brief, so the director can pick a direction. COSTLY: it spends the ' +
        "user's LLM budget (a real API call). Replaces the current concept list. Requires an " +
        'active project with a story vision set.',
    classification: 'costly',
    menu: { group: 'Bring in', label: 'Generate story concepts', starter: 'Generate story concepts for this project', icon: 'sparkles', order: 2 },
    params: [],
    run: async () => {
        const project = useProjectStore.getState().project;
        if (!project) return fail('No active project. Create or load a project first.');
        if (!project.storyVision?.trim()) {
            return fail('This project has no story vision yet — write a brief first, then I can generate concepts.');
        }
        // The Generate button's own action (hooks/use-generation-actions generateStoryConcepts) — one door.
        const { generateStoryConcepts } = await import('@/hooks/use-generation-actions');
        const concepts = await generateStoryConcepts();
        return ok(`Generated ${concepts.length} concept(s).`, {
            concepts: concepts.map((c) => ({ id: c.id, title: c.title })),
        });
    },
};

const selectConcept: ADTool = {
    key: 'selectConcept',
    area: 'story',
    label: 'Select a story concept',
    description:
        'Choose one of the generated concepts as the direction to develop, by its numeric id. ' +
        'Reversible and free — it only marks which concept is active (screenplay/shot generation ' +
        'is a separate, later step). Use listConcepts first to get valid ids.',
    classification: 'reversible',
    params: [
        { id: 'conceptId', type: 'number', required: true, description: 'The numeric id of the concept to select (from listConcepts).' },
    ],
    run: (args) => {
        const project = useProjectStore.getState().project;
        if (!project) return fail('No active project. Create or load a project first.');
        const conceptId = Number(args.conceptId);
        if (Number.isNaN(conceptId)) return fail('conceptId must be a number.');
        const concept = (project.concepts ?? []).find((c) => c.id === conceptId);
        if (!concept) {
            return fail(`No concept with id ${conceptId}. Use listConcepts to see the options.`);
        }
        useProjectStore.getState().setSelectedConceptId(conceptId);
        return ok(`Selected concept "${concept.title}".`, { selectedConceptId: conceptId });
    },
};

/* ─── Document ingest → timeline (folds StoryChat's Table Read into the AD) ─── */

const classifyDocument: ADTool = {
    key: 'classifyDocument',
    area: 'story',
    label: 'Read a story document',
    description:
        'Look at a chunk of story text the director pasted and say what SHAPE it is — a beat ' +
        'sheet (BEAT N —, Beat N:, numbered beats, even all on one line), a screenplay, a visual bible, a treatment, an outline, or loose prose. Deterministic (no LLM spend) and ' +
        'read-only. Use this before ingestBeatsheet so you route the right kind of document.',
    classification: 'reversible',
    params: [
        // Not "required" at the door: a dropped file that yields no text must reach run() and fail
        // in PLAIN words, not the executor's raw "Missing required parameter" line.
        { id: 'text', type: 'string', required: false, description: 'The document text to classify (required to classify anything).' },
        { id: 'fileName', type: 'string', required: false, description: 'The dropped file name, for the plain error.' },
        { id: 'why', type: 'string', required: false, description: 'Why the file could not be read, when known.' },
    ],
    run: (args) => {
        const text = String(args.text ?? '').trim();
        if (!text) {
            const file = args.fileName ? `“${String(args.fileName)}”` : 'that document';
            const why = args.why ? ` (${String(args.why)})` : '';
            return fail(`I couldn't read any text from ${file}${why}. It may be empty, a scanned picture, or locked. Try a PDF with selectable text, or paste the text here.`);
        }
        const shape = classifyDocumentShape(text);
        const kind = shape.shape === 'prose' ? shape.kind ?? 'prose'
            : shape.shape === 'beatsheet' ? `beat sheet (${shape.beatCount} beats)`
            : shape.shape === 'screenplay' ? `screenplay (${shape.sceneCount} scene heading${shape.sceneCount === 1 ? '' : 's'})`
            : 'visual bible';
        return ok(`This reads as: ${kind}.`, { shape });
    },
};

const ingestBeatsheet: ADTool = {
    key: 'ingestBeatsheet',
    area: 'story',
    label: 'Ingest a beat sheet into the timeline',
    description:
        'Turn a recognized beat sheet (text with "BEAT N —" headings) into story beats on the ' +
        "project's timeline, deterministically (no LLM, no money). Reversible — beats can be " +
        'deleted. mode="append" (default) adds alongside existing beats; mode="replace" swaps the ' +
        'beat structure. Anything the parser could not place is returned as looseEnds for the ' +
        'director to rule on — nothing is silently dropped. Requires an active project.',
    classification: 'reversible',
    params: [
        { id: 'text', type: 'string', required: true, description: 'The beat-sheet text to ingest.' },
        {
            id: 'mode',
            type: 'enum',
            options: ['append', 'replace'],
            required: false,
            description: 'append (default) adds alongside existing beats; replace swaps them out.',
        },
    ],
    // Replace mode deletes every existing beat → ask first (append never does).
    destroys: (args) => {
        if (args.mode !== 'replace') return null;
        const p = useProjectStore.getState().project;
        if (!p?.id) return null;
        useWritingStore.getState().loadForProject(p.id);
        const n = useWritingStore.getState().document?.beats?.length ?? 0;
        return n ? `Replace your ${n} existing story beat${n === 1 ? '' : 's'} with the new beat sheet? The old beats will be deleted.` : null;
    },
    run: (args) => {
        const text = String(args.text ?? '').trim();
        if (!text) return fail('Beat-sheet text is required.');

        const project = useProjectStore.getState().project;
        if (!project?.id) {
            return fail('No active project — open or create a project first, then land the beats.');
        }

        // Confirm the shape deterministically; refuse to guess on non-beatsheets.
        const shape = classifyDocumentShape(text);
        if (shape.shape !== 'beatsheet') {
            return fail(
                `This does not look like a beat sheet (reads as ${shape.shape}). ` +
                'ingestBeatsheet only handles "BEAT N —" beat sheets.',
            );
        }

        const map = mapBeatsheet(text);
        if (!map.beats.length) {
            return fail('No beats found to land.');
        }

        // Ensure the writing document exists (sync + idempotent).
        useWritingStore.getState().loadForProject(project.id);
        if (!useWritingStore.getState().document) {
            return fail('Story document failed to load — nothing was written.');
        }

        const mode = args.mode === 'replace' ? 'replace' : 'append';
        if (mode === 'replace') {
            const existing = [...(useWritingStore.getState().document?.beats ?? [])];
            for (const b of existing) useWritingStore.getState().deleteBeat(b.id);
        }

        // Field law (HANDOFF §10b #2): Visual IS the beat; the other three ride along.
        for (const b of map.beats) {
            const beatText = b.visual || b.title;
            useWritingStore.getState().addBeat(beatText, undefined, {
                dramaticPurpose: b.purpose,
                emotionalTone: b.feeling,
                voiceOver: b.voiceOver,
            });
        }
        useWritingStore.getState().persistNow();

        // Loose-ends tray law (§10b #5): surface anything unplaced, never swallow it.
        const looseEnds = map.leftovers.map((l) => ({ label: l.label, text: l.text }));
        const beatsWithUnlabeled = map.beats.filter((b) => b.unlabeled).length;

        return ok(
            `Landed ${map.beats.length} beat(s)${mode === 'replace' ? ' (replaced the old structure)' : ''}.` +
            (looseEnds.length ? ` ${looseEnds.length} loose end(s) need your call.` : ''),
            {
                beatCount: map.beats.length,
                mode,
                workingTitle: map.workingTitle,
                looseEnds,
                unlabeledBeatCount: beatsWithUnlabeled,
            },
        );
    },
};

/* ─── Full document ingest → project structure (StoryChat's core power) ─── */

const ingestStoryDocument: ADTool = {
    key: 'ingestDocument',
    area: 'story',
    label: 'Import a document into the pipeline',
    description:
        'Take a whole story document the director pasted (a treatment, an outline, a storyboard ' +
        'exported from another AI, scene descriptions, prose) and turn it into real pipeline ' +
        'structure — scenes, shots, and Bible characters/locations. Recognized structured shapes ' +
        '(beat sheets, screenplays) are parsed deterministically; loose prose is extracted via ' +
        'the document engine (may spend a little LLM budget). COSTLY: it can spend budget AND it ' +
        'creates/overwrites project structure, so it is ask-first gated. Use when the director ' +
        'says IMPORT / INGEST / "turn this into a project" / "build the structure from this". ' +
        'Put the full document text in `text`.',
    classification: 'costly',
    menu: { group: 'Bring in', label: 'Import a document', icon: 'file', action: 'file', order: 1 },
    params: [
        { id: 'text', type: 'string', required: true, description: 'The full document text to import.' },
    ],
    run: async (args) => {
        const text = String(args.text ?? '').trim();
        if (text.length < 20) return fail('Give me the document text — a treatment, outline, or scene list.');

        // A screenplay has ONE door: the app's own importer, word for word; the app makes the shots from its
        // lines. Never the AI scene builder below — it invents scenes + shots tied to no script line, and the
        // film ends up twice once the script comes in (Klotho First, Oct 19 → Oct 25).
        if (classifyDocumentShape(text).shape === 'screenplay') {
            // ingestDocument never overwrites a written script: one already there → a new project (named after the
            // script's title, never the file name). Replacing is importScreenplay mode="replace", with its own card.
            const { useScreenplayStore } = await import('@/stores/screenplay-store');
            const hasScript = (useScreenplayStore.getState().document?.lines ?? []).some((l) => l.text.trim());
            return landScreenplay(new File([text], 'Screenplay.txt', { type: 'text/plain' }), hasScript ? 'new' : 'replace');
        }

        // Route through the app's real ingest engine (deterministic shape first,
        // prose → /api/extract-document). Same path StoryChat uses.
        const result = await ingestDocument<ExtractDocumentResponse>({ kind: 'text', text });

        // Structured extraction (scenes present) → commit the whole pipeline via the
        // proven developCommitHandler (builds scenes + shots + bible, with guardrails).
        const preview = result.preview as (ExtractDocumentResponse | undefined);
        if (result.confidence === 'structured' && preview?.scenes?.length) {
            const extraction = {
                kind: 'structured' as const,
                projectName: preview.projectName,
                storyVision: preview.storyVision,
                characters: preview.characters,
                locations: preview.locations,
                scenes: preview.scenes,
            } as unknown as StructuredDocumentExtraction;
            const commit = await developCommitHandler({ extraction, surface: 'develop' });
            if (!commit.ok) return fail(`Couldn't build the project from that document: ${commit.reason}`);
            return ok(
                `Imported the document — built ${preview.scenes.length} scene(s)` +
                `${preview.characters?.length ? `, ${preview.characters.length} character(s)` : ''}` +
                `${preview.locations?.length ? `, ${preview.locations.length} location(s)` : ''}.` +
                (commit.notes?.length ? ` ${commit.notes.join(' ')}` : ''),
                { navigateTo: commit.navigateTo, sceneCount: preview.scenes.length },
            );
        }

        // Deterministic beat sheet → hand to the beat-sheet lander.
        if (result.shape?.shape === 'beatsheet' && result.rawText) {
            const map = mapBeatsheet(result.rawText);
            return ok(
                `This reads as a beat sheet with ${map.beats.length} beat(s). Say "land the beats" ` +
                `and I'll add them to the timeline.`,
                { shape: 'beatsheet', beatCount: map.beats.length },
            );
        }

        // Partial / raw → surface what we got; don't guess a structure.
        return ok(
            'I read the document but it isn\u2019t a clear structure yet. ' +
            'Tell me what you want built from it, or paste a cleaner outline.',
            { confidence: result.confidence },
        );
    },
};

const ingestVisualBible: ADTool = {
    key: 'ingestVisualBible',
    area: 'bible',
    label: 'Import a visual bible / look book',
    description:
        'Take a visual-bible / look-book document the director pasted (per-subject looks — ' +
        'lighting, palette, costume — plus global cinematography/references) and land it into ' +
        "the project's Bible: each subject's look merges onto its matching character/location " +
        '(or is noted as new), and the global tone lands as the project visual tone. ' +
        'Deterministic parse (no LLM), free (a plain yes/no first). A character\'s look lands in its Story Bible entry\'s look and the ' +
        'costume in its wardrobe (where the picture maker reads them); it only ADDS words after what is there. ' +
        'Headings may sit on one line ("SAL - grey beard. MAYA: soaked hoodie"). ' +
        'Use when the director says this is a LOOK BOOK / VISUAL BIBLE / STYLE GUIDE. ' +
        'Put the full text in `text`. Requires an active project.',
    // Ask-first because it writes the director's entries; free → NO_SPEND_ASK_FIRST (a plain yes/no, never a pay card — H-RUN-65).
    classification: 'costly',
    params: [
        { id: 'text', type: 'string', required: true, description: 'The visual-bible text to import.' },
    ],
    run: async (args) => {
        const text = String(args.text ?? '').trim();
        if (text.length < 20) return fail('Give me the visual-bible text (per-subject looks + tone).');

        const project = useProjectStore.getState().project;
        if (!project?.id) return fail('No active project — open or create a project first.');

        const entities = project.bibleEntities ?? [];
        // Parse with plain rules against the known Bible names (mirrors StoryChat).
        const map = mapVisualBible(text, entities.map((e) => e.name));
        // H-RUN-65: the chat box is one line — split at the known names when the line-based reader found no subject.
        if (!map.subjects.length) {
            const inline = inlineSubjectLooks(text, entities.filter((e) => e.type === 'character' || e.type === 'location').map((e) => e.name));
            if (inline.subjects.length) {
                map.subjects = inline.subjects.map((x) => ({ name: x.name, look: [x.look] }));
                map.philosophy = inline.lead || undefined;
            }
        }
        if (!map.subjects.length && !map.philosophy && !map.cinematography) {
            return fail('This doesn\u2019t read as a visual bible (no subject looks or cinematography found).');
        }

        // Resolve each subject to an existing entity by fuzzy name (or new).
        const subjects = map.subjects.map((sub) => {
            const match = entities.find(
                (e) => (e.type === 'location' || e.type === 'character') && looksLikeSameName(e.name, sub.name),
            );
            const costumeLine = sub.look.find((l) => l.startsWith('Costume:'));
            return {
                name: sub.name,
                matchId: match?.id ?? null,
                entityType: (match?.type as 'location' | 'character') ?? 'location',
                look: sub.look.join('\n'),
                costume: costumeLine?.replace(/^Costume:\s*/, ''),
            };
        });

        // Global tone = philosophy + cinematography + references (StoryChat's recipe).
        const tone = [
            map.philosophy ? `Philosophy: ${map.philosophy}` : '',
            map.cinematography ? `Cinematography: ${map.cinematography}` : '',
            map.references.length ? `References: ${map.references.join(', ')}` : '',
        ].filter(Boolean).join('\n\n');

        const extraction: VisualBibleCommitExtraction = {
            kind: 'visual-bible',
            visualTone: tone || undefined,
            subjects,
        };
        const commit = await developCommitHandler({ extraction, surface: 'develop' });
        if (!commit.ok) return fail(`Couldn't land the visual bible: ${commit.reason}`);

        const looseEnds = [...map.globals, ...map.leftovers].map((l) => ({ label: l.label, text: l.text }));
        return ok(
            `Landed ${subjects.length} look(s) into the Story Bible entries (${subjects.map((x) => x.name).join(', ')})` +
            `${tone ? ' and set the project visual tone' : ''}.` +
            (looseEnds.length ? ` ${looseEnds.length} section(s) need your call.` : ''),
            { subjectCount: subjects.length, subjects: subjects.map((x) => x.name), looseEnds },
        );
    },
};

/* ─── The "more tools" door (AD-T2, design ad-tool-structure-design-2026-11-04 §1 row 4) ─── */

/** Stable key of the door tool. It has no place in the FULL list (describeADTools — MCP sees everything). */
export const MORE_TOOLS_KEY = 'listMoreTools';

/** Parse + check the departments the AD asked for; the error names the valid ones (never generic). */
export function parseMoreToolsAreas(raw: unknown): { ok: true; areas: ADAreaId[] } | { ok: false; message: string } {
    const valid = AD_AREAS.map((a) => a.id);
    const list = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [])
        .map((v) => String(v ?? '').trim().toLowerCase()).filter(Boolean);
    if (!list.length) {
        return { ok: false, message: `listMoreTools needs areas: a list of department names, e.g. ["coverage"]. The departments are: ${valid.join(', ')}.` };
    }
    const unknown = list.filter((v) => !getADArea(v));
    if (unknown.length) {
        return { ok: false, message: `There is no "${unknown.join('", "')}" department. The departments are: ${valid.join(', ')}.` };
    }
    return { ok: true, areas: [...new Set(list)] as ADAreaId[] };
}

const listMoreTools: ADTool = {
    key: MORE_TOOLS_KEY,
    area: 'project',
    label: 'Open more tools',
    description:
        'Read the full descriptions of other departments\' tools (listed under "More tools") and keep them in your list for the rest of this ' +
        'director request, e.g. areas=["coverage"]. Optional: any tool also works if you just call it. Free and changes nothing in the film.',
    classification: 'reversible',
    params: [{ id: 'areas', type: 'object', required: true, description: 'List of department names from "More tools", e.g. ["coverage","sound"].' }],
    run: (args) => {
        const parsed = parseMoreToolsAreas(args?.areas);
        if (!parsed.ok) return { ok: false, message: parsed.message, errorKind: 'bad-params' };
        const move = currentADMove();
        if (move == null) {
            return { ok: false, message: 'No director message is being answered, so there is no request to open more tools for.', errorKind: 'bad-params' };
        }
        const loaded = loadAreasOnJob(move, parsed.areas);
        const tools = AD_TOOLS.filter((t) => parsed.areas.includes(t.area)).map((t) => t.key);
        const names = parsed.areas.map((a) => getADArea(a)?.label ?? a).join(', ');
        return {
            ok: true,
            message: `Opened the ${names} tools for this request (${tools.length}): ${tools.join(', ')}.`,
            data: { areas: parsed.areas, loaded, tools },
        };
    },
};

/* ─── Registry ─── */

export const AD_TOOLS: readonly ADTool[] = [
    openSection,
    listFilmLooks,
    setFilmLook,
    addScene,
    writeSceneLines,
    updateShotAction,
    setDirectorStyle,
    generateImage,
    generateVideo,
    generateVoice,
    generateSfx,
    generateMusic,
    lipsync,
    perfTransfer,
    listConcepts,
    generateConcepts,
    selectConcept,
    classifyDocument,
    ingestBeatsheet,
    ingestStoryDocument,
    ingestVisualBible,
    surpriseMe,
    landTreatment,
    readProject,
    importScreenplay,
    runFilmCheck,
    readFilmCheck,
    renameProject,
    scriptMap,
    readScene,
    findInScriptTool,
    setFrameShape,
    setCastTier,
    showCastTiers,
    setLookPreset,
    addBibleCards,
    makeBiblePicture,
    bibleStatus,
    storyboardQuickPiece,
    writeShotDescription,
    makeShotPicture,
    editShotPictureArea,
    composeShotPicture,
    setShotIngredientTool,
    setShotTake,
    listPictureModels,
    setPictureModel,
    setPictureSettings,
    readTimeline,
    listBin,
    changeClip,
    importTimeline,
    makeSegment,
    addShot,
    makeIt4k,
    runGpuTool,
    setSegmentPicture,
    setShotInputTool,
    exportShotFrameTool,
    unlinkShot,
    showShot,
    arrangeCanvasTool,
    setShotFormat,
    setShotSettings,
    setTimelineOrder,
    readPlayOrder,
    connectNodes,
    sendShotsToTimeline,
    disconnectNodes,
    cutMusicIntoShots,
    sendSoundToCanvas,
    bringSoundToTimeline,
    listVideoEngines,
    setVideoEngine,
    setStartFrom, // VIDEO-J2: the card's Start from (First frame | Ingredients) — only the director's pick
    setProjectBudget,
    readProjectBudget,
    readActionLog,
    planJob,
    lookUpPrice,
    listMoreTools, // the "more tools" door (AD-T2) — page catalogs only, not in the full MCP list
    ...AD_DELETE_TOOLS, // ask-first deletes (red Delete on the ask card) — ad-delete-tools
    ...AD_COVERAGE_TOOLS, // lined script (Coverage) — same functions as the page buttons
    ...AD_STORY_TOOLS, // story steps (logline → summary → beats → treatment → scenes) — the Story tab's own actions
    ...AD_EXPORT_TOOLS, // AD-E1: .storytown + screenplay exports — the File menu's own functions
    ...AD_AUTHORSHIP_TOOLS, // AD-A7: the authorship record — Settings → Authorship's own status door
    ...AD_PERSONA_TOOLS, // AD-P2: switchPersonality — the AD header picker's / Settings' own switch (ad-persona-switch)
    ...AD_NOTEBOOK_TOOLS, // AD-M2a: the AD's notebooks — the same functions as the Saved · Undo / Yes · No lines (ad-notebooks)
    ...AD_GUEST_TOOLS, // KEY-G2: guest passes (owner only) — the Guests tab's own functions (lib/observability/guests-actions)
    ...AD_PICTURE_TOOLS, // AD-T4: Expand / Upscale / Change / Angle on any Bin still — the picture editor's own functions (lib/image-tools/picture-actions)
    ...AD_SKILL_TOOLS, // AD-K1: openSkill — reads one craft playbook (ad-skills.ts); the index is in the house rules
    ...AD_FACE_TOOLS, // AD-T4b: enhanceFace — the picture editor's Face tool (picture-actions facePicture)
    ...AD_PROJECT_TOOLS, // AD-T6: listProjects / createProject / openProject — the Project menu's own functions (lib/project-open)
    deleteScene, // AD-T6: delete a scene's lines from the script — the editor's own updateLines (asks first)
    ...AD_BIN_TOOLS, // AD-F9: showBinItem / renameBinItem — the Bin's own Quick Look + Rename (bin-quicklook-handle, bin-store renameBinAsset)
    listModels, // GRID 4e: every model in the app grid (pictures, video, sound, upscale, lip-sync) — reads studio-bridge GRID
    readToolEngines, // TOOLS-G3: a tool's engine picker (Recast, Matte …) — studio-bridge toolEngines, the picker's own function
    addToolCard, // TOOLS-D2: the timeline Tools row (getToolCardAdder) — appended LAST so the cached tool prefix stays byte-identical
    makeToolCard, // TOOLS-D2: a tool card's own Make it (runMatteCard / resumeMatteCard / runMergeCard)
    sendToolCardToTimeline, // TOOLS-H4: a Grade/finishing card's own Send to timeline (sendFinishingCardToTimeline)
    listClipVersions, // TOOLS-H4: read-only — the clip badge menu's version list (segmentVersionsNewestFirst)
    setClipVersion, // TOOLS-H4: the clip badge menu's own switch (setSegmentVersion)
    putClipVersionAbove, // TOOLS-H4: the clip badge menu's own "Put this version on a track above" (putSegmentVersionOnTrackAbove)
    reportBug, // REPORTS-C: the app menu's own "Report a bug" (lib/reports sendBugReport + captureScreen) — asks first
    setToolCard, // TOOLS-AD5: set a tool card's engine/Output/settings (+ Grade Exact) WITHOUT running it — same write as makeToolCard (writeToolCardPicks)
    readToolCards, // TOOLS-AD6: read-only — every tool card on the canvas in one go (the canvas's own card nodes; toolCardShownWords)
    ...AD_CANVAS_CARD_TOOLS, // AD-DOOR-1: the canvas's own card doors (Add Node menu, card pickers, Bin drop, Delete/Duplicate/Group) — getCanvasCardDoors
    ...AD_TIMELINE_EDIT_TOOLS, // AD-DOOR-2: split / trim / ripple / speed / undo / tracks / In-Out / clipboard — the editor's own actions (timeline-edit-door)
    ...AD_MEDIA_EXPORT_TOOLS, // AD-DOOR-3: File → Export (video / FCPXML / FCP7 XML), picture editor Crop + Recreate, Step Inside / Replace Character cards, Import / Replace from disk, Insert / Overwrite Edit (media-export-door)
    ...AD_BIBLE_CANVAS_TOOLS, // Job 1 (Bible on the canvas): putBibleOnCanvas / newBibleOnCanvas — the shelf drag + right-click New character's own functions (bible-canvas.ts)
    moveClips, // clip-move: the timeline DRAG's own commit (commitClipMove via timeline-edit-door move) — a moved clip keeps its id + shot card
    relinkShotClipTool, // clip-relink: the empty shot card's own "Give this shot a clip…" (relinkShotClip) — drops only an empty duplicate card, never a clip
    readCanvas, // canvas doors: read-only — EVERY card on the canvas (id, kind, name, state, cables, group, spot) from canvasCardDoors.list()
    cropOnCanvas, // canvas doors: a picture card's "+" → Edit picture… → Crop (pictureToolDoor addToolCard 'edit' + cropImage + the Edit card's own run)
    exportShotAudio, // canvas doors: a shot card's right-click "Export audio" (getShotAudioExporter — the menu's own door)
    deleteBinItem, // H-RUN-43: the Bin's own Delete (project-store removeBinAsset), asks first — appended LAST (cache order)
    // LTX GPU tools are full AD citizens (owner 2026-11-12): the GPU tool list + the after-reload take check.
    listGpuTools,
    checkClipTakes,
    // Training Studio (/training, Pro, 2026-11-12) — appended LAST (cache order). Same training-store actions as the page.
    readTrainingStudioTool, explainTrainingSettingTool, startTrainingTool, stopTrainingTool,
    // Make box phase 2 (owner 2026-11-13) — appended LAST (cache order). The box's own doors (lib/make-box/make-fill); never Generate.
    fillMakeBox, readMakeBox,
    // Cloud GPU (Stage 4, 2026-11-13) — appended LAST (cache order). Same actions as Settings + the top-bar clock.
    rentCloudGpuTool, cloudGpuStatusTool, extendCloudGpuTool, stopCloudGpuTool,
    // Maker transparency (owner rule 2026-11-14) — appended LAST (cache order). The Maker settings rows' own read/write + the take's words.
    readRecipeSettings, setRecipeSetting, readTakeWords,
    // ad-takes-drawer (owner 2026-11-14) — appended LAST (cache order). The chat line's own showDrawer (stores/ad-drawer-store).
    showTakesDrawer,
    // GPU test holes H4 (2026-11-15) — appended LAST (cache order). The AD's eye on a still or a take's frame (paid, ask card).
    lookAtPicture,
    // GPU activity (owner GO 2026-11-15) — appended LAST (cache order). The Cancel button's own function (gpu-cancel.ts), asks first.
    cancelGpuJobTool,
    // GPU smoke 2026-11-15 item 12 — appended LAST (cache order). The Save Project button's own save, read back online.
    saveProjectToCloudTool,
    // Step 2 (owner 2026-11-16) — appended LAST (cache order). The import's own AI script read (lib/technical-script/run), asks first.
    readScriptAgain,
    // Step 3 (owner 2026-11-16) — appended LAST (cache order). Coverage's technical-script line menu's own actions (tech-line-actions).
    ...TECH_LINE_TOOLS,
    // S24 (owner 2026-11-16) — appended LAST (cache order). The Story Bible Voice line + Coverage "Read" buttons' own actions (line-reads-run).
    ...VOICE_TOOLS,
    setApproval, // AD-FIX F2 H1 (2026-11-17) — appended last (registry order = the provider cache)
    captionTrainingClipsTool, // Training Studio "Caption all (AI)" (2026-11-19) — appended LAST (cache order); the page button's store action
    ...AD_LORA_TOOLS, // Project LoRAs (owner 2026-11-19) — appended LAST (cache order): newProjectLora / setProjectLora / openTraining = the LoRAs panel's own functions (lib/project-lora)
    continueTrainingTool, // Long trainings safe (owner 2026-11-19) — appended LAST (cache order): the studio's "Continue from step N" (training-store continueTraining)
    finishFilm, // Finish the film (owner GO 2026-11-23) — appended LAST (cache order): Sequence → Finish the Film…'s own door (finish-film getFinishFilmDoor)
    switchTimeline, // F-9 (2026-11-24) — appended LAST (cache order): a timeline tab click (timeline-edit-door switchTimeline)
    ...AD_STORYBOARD_DOOR_TOOLS, // storyboard-doors-3 (owner GO 2026-11-25) — appended LAST (cache order): scene colour / notes, "+" insert, per-shot shape, Extras = the buttons' own lib/storyboard-doors functions
    ...AD_COVERAGE_DOOR_TOOLS, // coverage-page (owner GO 2026-11-25) — appended LAST (cache order): the Shots tab's 🎬 panel (cinematographer-actions) + the Floor plan's Remove area / walk N × (background-actions)
    ...AD_BIBLE_DOOR_TOOLS, // bible-page (owner GO 2026-11-25) — appended LAST (cache order): rename an entry, On / Off screen, a place's Time of Day / Atmosphere, the film look rows = the Story Bible buttons' own bible-actions / bible-look functions
    ...AD_WRITE_DOOR_TOOLS, // write-page (owner GO 2026-11-25) — appended LAST (cache order): Script / Freeform (write-format), a beat's Act tag, move / delete a treatment section = the Write buttons' own functions
    ...AD_MUYBRIDGE_DOOR_TOOLS, // muybridge-page (owner GO 2026-11-25) — appended LAST (cache order): canvas Make → Shot (a draft shot card) + a card's "Add to timeline" = the canvas menu's own functions
    keepShotTakeTool, // leftovers-ad 12 (2026-11-26) — appended LAST (cache order): the shot card's Keep selected (shot-picture-edit keepShotTake)
    setBiblePictureVersion, // coat-versions (owner 2026-11-26) — appended LAST (cache order): the Bible card's versions strip click (bible-media setBibleCardVersion)
    lookAtTimelineFrame, // cutout-as-take (owner 2026-11-27) — appended LAST (cache order): the eye on the COMPOSITE program picture (web-export drawProgramFrame)
    setClipOn, // rehearsal 5 G7 (2026-11-28) — appended LAST (cache order): the clip menu's Enable / Disable (timeline-edit-door setClipsEnabled)
    ...AD_SET_VIEWER_TOOLS, // set-viewer (owner go 2026-11-29) — appended LAST (cache order): "Open the set" + the viewer's "Take picture" (set-viewer-actions)
    setPersonAction, // previs-1-movements (owner GO 2026-11-29) — appended LAST (cache order): the person card's Action row (dance-actions setShotPersonAction)
    setPersonBody, // previs-1b-bodies (owner GO 2026-11-29) — appended LAST (cache order): the person's Body row (bible-actions setPersonBody)
    ...AD_PREVIS_PLAY_TOOLS, // previs-2-play (owner GO 2026-11-30) — appended LAST (cache order): the room's ▶ Play + "Play the scene" (previs-play-actions)
    setShotCameraInRoom, // previs-2b (owner GO 2026-11-30) — appended LAST (cache order): the room's Set start / Set end / Clear end (blocking-3d-actions setRoomCameraKey)
    ...AD_PREVIS_STEP_TOOLS, // previs-2c-steps (owner GO 2026-11-30) — appended LAST (cache order): a person's steps + the camera's middle keys (step-actions / blocking-3d-actions addRoomCameraKey)
    ...AD_PREVIS_PRINT_TOOLS, // previs-3-print (owner GO 2026-11-30) — appended LAST (cache order): the room's Print + the shot's previs takes (previs-print-actions)
    ...AD_PREVIS_CARD_TOOLS, // previs-4-card (owner GO 2026-11-30) — appended LAST (cache order): the Previs card cabled into a shot = its Movement (previs-card cablePrevisToShot)
    setPrevisLength, // shot-lengths (owner 2026-12-01) — appended LAST (cache order): the room's play-bar "Length" (shot-length-actions setPrevisLength)
    reuseTakeRecipe, // take-reuse (owner GO 2026-12-11) — appended LAST (cache order): the take row's / Bin item's "↺ Reuse this recipe" (take-reuse reuseTake)
];

export function getADTool(key: string): ADTool | undefined {
    return AD_TOOLS.find((t) => t.key === key);
}
registerPlanToolKeys((key) => !!getADTool(key));
// AD-F6: the job line reads the open project + its scenes, so a planned "bring the script in" counts done once it is in.
registerJobOutcomeReader(() => {
    const p = useProjectStore.getState().project;
    return p ? { projectId: p.id, scenes: p.scenes?.length ?? 0 } : null;
});

/** One catalog line: name + params + class + description. */
function catalogLine(t: ADTool): string {
    const params = t.params
        .map((p) => `${p.id}${p.required ? '' : '?'}:${p.type}${p.options ? `(${p.options.join('|')})` : ''}`)
        .join(', ');
    return `- ${t.key}(${params}) [${t.classification}] — ${t.description}`;
}

/**
 * The FULL catalog of the levers (every tool, registry order). Kept byte-identical (pinned in
 * ad-areas.test.ts) for outside readers that see everything (MCP). The door tool has no place here.
 * The AD itself reads `describeADToolsFor(page, loaded)`.
 */
export function describeADTools(): string {
    return AD_TOOLS.filter((t) => t.key !== MORE_TOOLS_KEY).map(catalogLine).join('\n');
}

/**
 * Is this tool in the AD's set on `page` with `loaded` departments open (AD-T2)?
 * Project tools + reading tools are on every page; a department's tools on its own pages;
 * any department listMoreTools opened for this request. An unknown/absent page = project + reads.
 */
export function isToolShown(t: ADTool, page: string | null | undefined, loaded: readonly string[] = []): boolean {
    if (t.area === 'project' || t.reads === true || t.everyPage === true || loaded.includes(t.area)) return true;
    const area = getADArea(t.area);
    return !!page && !!area && (area.pages as readonly string[]).includes(page);
}

/** The AD's tools for this page + opened departments, IN REGISTRY ORDER (the provider cache keys on it). */
export function toolsFor(page: string | null | undefined, loaded: readonly string[] = []): ADTool[] {
    return AD_TOOLS.filter((t) => isToolShown(t, page, loaded));
}

/**
 * The real reason a tool is not in the current set. AD-T3: the executor no longer refuses such a call
 * (it opens the department and runs it); kept for callers that explain the set in words.
 */
export function notShownMessage(t: ADTool): string {
    // AD-CALL-1: never "call listMoreTools first" — a call to a closed department opens it and runs (AD-T3).
    return `${t.key} is in the ${t.area} tools — call it directly; that department opens for this request`;
}

/**
 * The catalog the AD reads on this step (design §1 rows 1-4): its tools, then the "More tools"
 * block — one line per department with hidden tools, names only (AD-T3: the AD knows exactly what
 * exists anywhere; descriptions arrive when the department opens), registry order.
 */
export function describeADToolsFor(page: string | null | undefined, loaded: readonly string[] = []): string {
    const shown = toolsFor(page, loaded);
    const more = AD_AREAS.map((a) => {
        const hidden = AD_TOOLS.filter((t) => t.area === a.id && !isToolShown(t, page, loaded));
        return hidden.length ? `- ${a.id} — ${a.label}: ${hidden.map((t) => t.key).join(', ')}` : null;
    }).filter((l): l is string => l !== null);
    const lines = shown.map(catalogLine);
    if (more.length) {
        lines.push(
            '',
            'More tools (every other tool in the app, by department; they work from this page too). You can call any of them directly:',
            'its department opens for this request. To read their full descriptions first, call listMoreTools, e.g. { "areas": ["coverage"] }.',
            ...more,
        );
    }
    return lines.join('\n');
}

/* ─── Discoverability: the "+" capabilities menu, AUTO-BUILT from the registry ─── */

/** One pickable menu entry, derived from a tool's `menu` block. */
export interface ADMenuEntry {
    toolKey: string;
    label: string;
    starter?: string;
    icon?: string;
    action: 'prime' | 'file';
}
/** A group of menu entries under a heading. */
export interface ADMenuGroup {
    heading: string;
    items: ADMenuEntry[];
}

/** Preferred group order in the menu; unknown groups fall to the end alphabetically. */
const MENU_GROUP_ORDER = ['Create', 'Bring in', 'Direct'];

/**
 * Build the "+" menu straight from AD_TOOLS — every tool that declares a `menu`
 * block appears automatically, grouped and ordered. Add a capability with a
 * `menu` and it shows up here with ZERO extra wiring; the menu can never drift
 * from what the AD can actually do. (This is why the menu is generated, not
 * hand-listed.)
 */
export function getADMenuGroups(): ADMenuGroup[] {
    const byGroup = new Map<string, ADMenuEntry[]>();
    for (const t of AD_TOOLS) {
        if (!t.menu) continue;
        const entry: ADMenuEntry = {
            toolKey: t.key,
            label: t.menu.label,
            starter: t.menu.starter,
            icon: t.menu.icon,
            action: t.menu.action ?? 'prime',
        };
        const arr = byGroup.get(t.menu.group) ?? [];
        arr.push(entry);
        byGroup.set(t.menu.group, arr);
    }
    // Sort items within each group by declared order, then label.
    for (const [g, arr] of byGroup) {
        arr.sort((a, b) => {
            const ao = getADTool(a.toolKey)?.menu?.order ?? 999;
            const bo = getADTool(b.toolKey)?.menu?.order ?? 999;
            return ao - bo || a.label.localeCompare(b.label);
        });
        byGroup.set(g, arr);
    }
    // Order groups by the preferred order, then any extras alphabetically.
    const groups = [...byGroup.keys()].sort((a, b) => {
        const ai = MENU_GROUP_ORDER.indexOf(a);
        const bi = MENU_GROUP_ORDER.indexOf(b);
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return a.localeCompare(b);
    });
    return groups.map((heading) => ({ heading, items: byGroup.get(heading)! }));
}
