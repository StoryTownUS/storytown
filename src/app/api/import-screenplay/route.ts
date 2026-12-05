/* ═══════════════════════════════════════════════════════════════
   Story Town — API Route: /api/import-screenplay
   Imports raw screenplay text → Shot Grammar Engine → LLM enrichment
   → GeneratedConcept ready for the existing pipeline.
   
   v2: Streams NDJSON progress events for real-time UI feedback.
   ═══════════════════════════════════════════════════════════════ */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { canRun } from '@/lib/studio-bridge/key-access';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { NextRequest, NextResponse } from 'next/server';
import {
    parseScreenplayTextToLines,
    parseFdxToLines,
    detectScreenplayFormat,
    validateScreenplay,
    segmentIntoScenes,
} from '@/lib/screenplay-model';
// shot-grammar-engine and camera-trajectory-planner removed in v0.2 — inline stubs
type DirectingStyleId = string;
interface ShotSkeleton {
    shotNumber: number;
    shotType: string;
    sceneId: number;
    beatIndex: number;
    cameraMovement?: string;
    spatialContext?: { subjectPosition: string; angleHint: string; facingDirection: string };
    setting?: string;
    action?: string;
    subjectDescription?: string;
    emotion?: string;
    visualPrompt?: string;
    rhythmHint?: string;
    motifRole?: string;
    motifAnchorType?: string;
    powerArcRole?: string;
    dominantCharacter?: string;
}
interface ScreenplayScene { sceneIndex: number; heading: string; lines: { type: string; text: string }[]; }
const SHOT_DURATIONS: Record<string, number> = { establishing: 4, 'medium-shot': 3, 'close-up': 2, 'wide-shot': 4, 'over-the-shoulder': 3, 'insert': 2 };
const DIRECTING_STYLES: Record<string, { label: string }> = { classical: { label: 'Classical' } };
function processScene(scene: ScreenplayScene, nextShotNumber: number, _style: any): { skeleton: ShotSkeleton[]; cameraPath?: any; tensionCurve?: any; beats?: any[] } {
    // Simple fallback: one shot per scene
    return {
        skeleton: [{
            shotNumber: nextShotNumber,
            shotType: 'medium-shot',
            sceneId: scene.sceneIndex,
            beatIndex: 0,
            setting: scene.heading,
        }],
    };
}
function buildTrajectoryPromptHint(_state: any): string | undefined { return undefined; }
import { generateText } from '@/lib/llm/llmClient';
import { pipelineStart, pipelineDone, pipelineError, pipelineWire } from '@/lib/pipeline-bus';
import type { Shot, GeneratedConcept } from '@/lib/types';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

/* ─── Request / Response ─── */

interface ImportRequest {
    screenplayText: string;
    title?: string;
    openaiKey?: string;
    llmKeys?: Record<string, string | undefined>;
    providerKeys?: Record<string, string | undefined>;
    style?: DirectingStyleId;
}

interface ImportResponse {
    concept: Partial<GeneratedConcept>;
    stats: {
        sceneCount: number;
        shotCount: number;
        charactersDetected: string[];
        locationsDetected: string[];
    };
    validation?: {
        issues: { severity: string; code: string; message: string }[];
        stats: {
            lineCount: number;
            sceneHeadingCount: number;
            characterCount: number;
            dialogueLineCount: number;
            actionLineCount: number;
            estimatedPages: number;
        };
    };
}

/* ─── Rate-limited Promise Pool with onProgress ─── */

async function promisePool<T, R>(
    items: T[],
    concurrency: number,
    fn: (item: T, index: number) => Promise<R>,
    onProgress?: (completed: number, total: number) => void,
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let idx = 0;
    let completed = 0;

    async function worker() {
        while (idx < items.length) {
            const i = idx++;
            results[i] = await fn(items[i], i);
            completed++;
            onProgress?.(completed, items.length);
        }
    }

    const workers = Array.from(
        { length: Math.min(concurrency, items.length) },
        () => worker(),
    );
    await Promise.all(workers);
    return results;
}

/* ─── Build Enrichment Prompt ─── */

function buildEnrichmentPrompt(
    scene: ScreenplayScene,
    skeletons: ShotSkeleton[],
): string {
    const sceneText = scene.lines
        .map(l => l.text)
        .filter(Boolean)
        .join('\n');

    const skeletonText = skeletons
        .map((s, i) => {
            let line = `${i + 1}. ${s.shotType}`;
            if (s.cameraMovement) line += ` — CAMERA: ${s.cameraMovement}`;
            if (s.spatialContext) {
                const sc = s.spatialContext;
                line += ` | POSITION: ${sc.subjectPosition}, ANGLE: ${sc.angleHint}, FACING: ${sc.facingDirection}`;
            }
            return line;
        })
        .join('\n');

    return `You are a film director preparing a shot list for production.

SCENE:
${scene.heading}

${sceneText}

SHOT SKELETON (do NOT change the types or order):
${skeletonText}

Fill each shot with descriptive details. For each shot, provide:
- action (what happens in this shot)
- subjectDescription (who/what is the visual focus, with vivid detail)
- setting (where, with specific visual detail)
- emotion (the feeling of this moment)
- visualPrompt (image generation prompt: include lens, framing, composition, lighting - 80-150 words)

Also return at the end:
- charactersDetected (array of character names found in this scene)
- locationsDetected (array of distinct locations/sub-spaces)

Return ONLY valid JSON in this exact format:
{
  "shots": [
    {
      "shotType": "establishing",
      "action": "...",
      "subjectDescription": "...",
      "setting": "...",
      "emotion": "...",
      "visualPrompt": "..."
    }
  ],
  "charactersDetected": ["Name1", "Name2"],
  "locationsDetected": ["Location Name"]
}`;
}

/* ─── Build Summary Prompt ─── */

function buildSummaryPrompt(screenplayText: string, title: string): string {
    return `Write a 1-paragraph synopsis (3-5 sentences) of this screenplay titled "${title}". Focus on the main character, central conflict, and emotional arc. Be concise.

SCREENPLAY:
${screenplayText.slice(0, 6000)}`;
}

/* ─── Infer Title from Screenplay ─── */

function inferTitle(screenplayText: string): string {
    const lines = screenplayText.split('\n');
    for (const line of lines.slice(0, 10)) {
        const trimmed = line.trim();
        if (
            trimmed &&
            !trimmed.startsWith('INT.') &&
            !trimmed.startsWith('EXT.') &&
            !trimmed.startsWith('FADE') &&
            trimmed.length < 60
        ) {
            return trimmed;
        }
    }
    return 'Imported Screenplay';
}

/* ═══════════════════════════════════════════════════════════════
   ROUTE HANDLER — Streaming NDJSON Response
   
   Emits progress events as newline-delimited JSON:
   { type: "stage", stage: "parsing"|"enriching"|"summarizing" }
   { type: "scene-progress", current: 3, total: 10 }
   { type: "complete", data: ImportResponse }
   { type: "error", error: "message" }
   ═══════════════════════════════════════════════════════════════ */

export async function POST(request: NextRequest) {
    try {
        const body: ImportRequest = await request.json();

        if (!body.screenplayText?.trim()) {
            return NextResponse.json(
                { error: 'No screenplay text provided' },
                { status: 400 },
            );
        }

        // BUG (BRIDGE-S1a item 5): this route refused anything but an OpenAI key.
        // Any writing key now works — same prompt, same output shape, through the
        // user's whole key bag.
        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body as unknown as Record<string, unknown>));
        if (!canRun('llm-chat', buildKeyBag(llmKeys as Record<string, string | undefined>))) { // Bridge S2: key-access decides (OpenRouter-only users were refused here)
            return NextResponse.json(
                { error: 'No writing key configured. Add an API key in Settings.' },
                { status: 400 },
            );
        }

        const title = body.title || inferTitle(body.screenplayText);
        const directingStyle = DIRECTING_STYLES[body.style || 'classical'];

        // ─── Stage 1: Parse + Segment (deterministic, instant) ───
        pipelineStart('user-input', 'User Input', {
            source: 'import-screenplay',
            title,
            style: body.style || 'classical',
            textLength: body.screenplayText.length,
        });

        const format = detectScreenplayFormat(body.screenplayText);
        const lines = format === 'fdx'
            ? parseFdxToLines(body.screenplayText)
            : parseScreenplayTextToLines(body.screenplayText);

        // ─── Stage 1.5: Pre-import validation ───
        const validation = validateScreenplay(lines);
        if (!validation.valid) {
            const errorMessages = validation.issues
                .filter(i => i.severity === 'error')
                .map(i => i.message);
            return NextResponse.json(
                { error: errorMessages.join(' '), validation },
                { status: 400 },
            );
        }

        const scenes = segmentIntoScenes(lines);
        if (scenes.length === 0) {
            return NextResponse.json(
                { error: 'No scenes found. Make sure your screenplay has scene headings (INT./EXT.).' },
                { status: 400 },
            );
        }

        pipelineDone('user-input', 'User Input', {
            output: { format, lineCount: lines.length, sceneCount: scenes.length },
        });

        pipelineWire('user-input', 'story-planner', { sceneCount: scenes.length });

        // ─── Stage 2: Grammar Engine (deterministic, instant) ───
        pipelineStart('shot-grammar-engine', 'Shot Grammar Engine', {
            sceneCount: scenes.length,
            directingStyle: body.style || 'classical',
        });
        // Run per-scene (not processAllScenes) so we can capture cameraPath + tensionCurve
        let nextShotNumber = 1;
        const sceneResultMap = new Map<number, ReturnType<typeof processScene>>();
        for (const scene of scenes) {
            const result = processScene(scene, nextShotNumber, directingStyle);
            sceneResultMap.set(scene.sceneIndex, result);
            nextShotNumber += result.skeleton.length;
        }

        const skeletonsByScene = new Map<number, ShotSkeleton[]>();
        for (const scene of scenes) {
            const result = sceneResultMap.get(scene.sceneIndex);
            if (result) skeletonsByScene.set(scene.sceneIndex, result.skeleton);
        }

        const totalShots = Array.from(skeletonsByScene.values()).reduce((sum, s) => sum + s.length, 0);

        pipelineDone('shot-grammar-engine', 'Shot Grammar Engine', {
            output: { totalShots, scenesProcessed: scenes.length },
        });

        // Wire: story-planner → enrich-story (matches WIRE_REGISTRY)
        pipelineWire('story-planner', 'enrich-story', {
            sceneCount: scenes.length,
            totalShots,
            directingStyle: body.style || 'classical',
        });

        // Wire: enrich-story → shot-grammar-engine (matches WIRE_REGISTRY)
        pipelineWire('enrich-story', 'shot-grammar-engine', {
            totalShots,
            scenesProcessed: scenes.length,
        });

        // ─── STREAMING RESPONSE ───
        const stream = new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();
                function emit(event: Record<string, unknown>) {
                    controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
                }

                try {
                    emit({
                        type: 'stage',
                        stage: 'parsing',
                        message: `Parsed ${lines.length} lines → ${scenes.length} scenes → ${totalShots} shots`,
                        sceneCount: scenes.length,
                        shotCount: totalShots,
                    });

                    if (validation.issues.length > 0) {
                        emit({ type: 'validation', issues: validation.issues, stats: validation.stats });
                    }
                    // ── Stage 3: LLM Enrichment with progress ──
                    pipelineStart('enrich-story', 'Story Enricher', {
                        sceneCount: scenes.length,
                        totalShots,
                    });
                    emit({ type: 'stage', stage: 'enriching', message: 'Enriching shots with AI...' });

                    const allCharacters = new Set<string>();
                    const allLocations = new Set<string>();
                    // Loud per the audit (#15): the skeleton fallback below only ever
                    // reached console.error — the director never learned enrichment
                    // silently degraded for a scene. Track it and emit an NDJSON event.
                    const degradedScenes: number[] = [];

                    const enrichedScenes = await promisePool(
                        scenes,
                        4,
                        async (scene) => {
                            const sceneSkel = skeletonsByScene.get(scene.sceneIndex) || [];
                            if (sceneSkel.length === 0) return [];

                            const prompt = buildEnrichmentPrompt(scene, sceneSkel);

                            try {
                                const { text } = await generateText({
                                    task: 'import-enrich',
                                    llmKeys,
                                    system: 'You are a film director creating a shot list. Return only valid JSON.',
                                    prompt,
                                    // Bumped 2000→3000 (the owner's audit, item #15): visualPrompt alone asks for
                                    // 80-150 words PER SHOT and a scene can hold up to 5 shots — 2000 left no
                                    // headroom and a cut-off silently dropped straight to the skeleton fallback.
                                    maxTokens: 3000,
                                    temperature: 0.4,
                                    jsonMode: true,
            request, // MGP FINISH: enables Supabase usage recording
                                });

                                const parsed = JSON.parse(text!);

                                // Validate LLM returned correct shot count
                                if (!parsed.shots || parsed.shots.length !== sceneSkel.length) {
                                    console.warn(`LLM returned ${parsed.shots?.length ?? 0} shots, expected ${sceneSkel.length} — using skeleton fallback`);
                                    throw new Error('Shot count mismatch');
                                }

                                if (parsed.charactersDetected) {
                                    for (const c of parsed.charactersDetected) allCharacters.add(c);
                                }
                                if (parsed.locationsDetected) {
                                    for (const l of parsed.locationsDetected) allLocations.add(l);
                                }

                                return sceneSkel.map((skel, idx) => {
                                    const enriched = parsed.shots?.[idx] || {};
                                    return {
                                        ...skel,
                                        action: enriched.action || '',
                                        subjectDescription: enriched.subjectDescription || '',
                                        setting: enriched.setting || scene.heading,
                                        emotion: enriched.emotion || '',
                                        visualPrompt: enriched.visualPrompt || '',
                                    };
                                });
                            } catch (err) {
                                // ai-switch-offer: no brain can answer (out of credits / bad key, nothing to switch to) —
                                // stop loud with the switch's plain line, never a quiet skeleton for every scene.
                                if (aiSwitchFailure(err, 'import-screenplay')) throw err;
                                console.error(`Enrichment failed for scene ${scene.sceneIndex}:`, err);
                                degradedScenes.push(scene.sceneIndex);
                                return sceneSkel.map(skel => ({
                                    ...skel,
                                    action: '',
                                    subjectDescription: '',
                                    setting: scene.heading,
                                    emotion: '',
                                    visualPrompt: '',
                                }));
                            }
                        },
                        // onProgress callback — emits after each scene completes
                        (completed, _total) => {
                            // Track shots completed for smoother progress
                            let shotsCompleted = 0;
                            for (let s = 0; s < completed; s++) {
                                const sceneSkel = skeletonsByScene.get(scenes[s]?.sceneIndex) || [];
                                shotsCompleted += sceneSkel.length;
                            }
                            emit({
                                type: 'scene-progress',
                                current: shotsCompleted,
                                total: totalShots,
                            });
                        },
                    );

                    // Loud degrade notice (audit #15): tell the director which scenes
                    // fell back to empty skeleton fields instead of only logging it.
                    if (degradedScenes.length > 0) {
                        emit({
                            type: 'warning',
                            message: `${degradedScenes.length} of ${scenes.length} scene(s) could not be AI-enriched (model error, cut-off, or malformed JSON) — they were imported with blank action/visual fields. You can re-run enrichment on them from the shot list.`,
                            degradedSceneIndexes: degradedScenes,
                        });
                    }

                    // ── Stage 4: Merge into Shot[] ──
                const allShots: Shot[] = [];
                for (const sceneShots of enrichedScenes) {
                    for (const shot of sceneShots) {
                        // Look up camera trajectory hint + tension for this shot
                        const sceneResult = sceneResultMap.get(Number(shot.sceneId));
                        const cameraState = sceneResult?.cameraPath?.states?.find(
                            (s: any) => s.shotIndex === (shot.shotNumber - 1 - (sceneResult.skeleton[0]?.shotNumber ?? 1) + 1)
                        );
                        const tensionState = sceneResult?.tensionCurve?.find(
                            (t: any) => t.beatIndex === shot.beatIndex
                        );
                        allShots.push({
                            shotNumber: shot.shotNumber,
                            shotId: crypto.randomUUID(),
                            sceneId: String(shot.sceneId),
                            beatLabel: (() => {
                                const h = (shot.setting || '')
                                    .replace(/^(INT\.|EXT\.|INT\/EXT\.)\s*/i, '')
                                    .replace(/\s*[-–—.]\s*(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|LATER|MORNING|EVENING|SUNSET).*$/i, '')
                                    .trim();
                                return h ? `${h} — ${shot.shotType}` : `Shot ${shot.shotNumber}`;
                            })(),
                            beatType: (() => {
                                const narrativeBeat = sceneResult?.beats?.find(
                                    (b: { beatIndex: number }) => b.beatIndex === shot.beatIndex
                                );
                                return narrativeBeat?.beatType || (shot.shotType === 'establishing' ? 'arrival' : 'action-beat');
                            })(),
                            scriptText: '',
                            voiceover: '',
                            action: shot.action,
                            subjectDescription: shot.subjectDescription,
                            setting: shot.setting,
                            emotion: shot.emotion,
                            visualPrompt: shot.visualPrompt,
                            durationSeconds: SHOT_DURATIONS[shot.shotType] || 3,
                            // ── Camera Trajectory Data ──
                            trajectoryHint: cameraState ? buildTrajectoryPromptHint(cameraState) : undefined,
                            tensionLevel: tensionState?.tension,
                            // ── Shot Rhythm Optimizer Data ──
                            rhythmHint: shot.rhythmHint,
                            // ── Visual Motif Recurrence Data ──
                            motifRole: shot.motifRole as any,
                            motifAnchorType: shot.motifAnchorType as any,
                            // ── Actor Power Framing Arc Data ──
                            powerArcRole: shot.powerArcRole as any,
                            dominantCharacter: shot.dominantCharacter,
                        });
                    }
                }

                    pipelineDone('enrich-story', 'Story Enricher', {
                        output: {
                            shotsEnriched: allShots.length,
                            characters: Array.from(allCharacters),
                            locations: Array.from(allLocations),
                        },
                    });

                    // Wire: enrich-story → extract-bibles (matches WIRE_REGISTRY)
                    pipelineWire('enrich-story', 'extract-bibles', {
                        shotsEnriched: allShots.length,
                        characters: Array.from(allCharacters),
                        locations: Array.from(allLocations),
                    });

                    // ── Stage 5: Story summary ──
                    pipelineStart('story-planner', 'Story Planner', { stage: 'summary' });
                    emit({ type: 'stage', stage: 'summarizing', message: 'Generating story summary...' });

                    let storySummary = '';
                    try {
                        const { text } = await generateText({
                            task: 'import-summary',
                            llmKeys,
                            prompt: buildSummaryPrompt(body.screenplayText, title),
                            maxTokens: 300,
                            temperature: 0.5,
            request, // MGP FINISH: enables Supabase usage recording
                        });
                        storySummary = text || '';
                    } catch {
                        storySummary = `Imported screenplay: ${title}`;
                    }

                    // ── Stage 6: Emit final result ──
                    const concept: Partial<GeneratedConcept> = {
                        id: Date.now(),
                        title,
                        structureUsed: 'imported',
                        script: storySummary,
                        storySummary,
                        screenplay: body.screenplayText,
                        shots: allShots,
                        captions: '',
                    };

                    const response: ImportResponse = {
                        concept,
                        stats: {
                            sceneCount: scenes.length,
                            shotCount: allShots.length,
                            charactersDetected: Array.from(allCharacters),
                            locationsDetected: Array.from(allLocations),
                        },
                        validation: validation.issues.length > 0 ? {
                            issues: validation.issues,
                            stats: validation.stats,
                        } : undefined,
                    };

                    pipelineDone('story-planner', 'Story Planner', {
                        output: {
                            title,
                            sceneCount: scenes.length,
                            shotCount: allShots.length,
                            characters: Array.from(allCharacters),
                            locations: Array.from(allLocations),
                        },
                    });

                    emit({ type: 'complete', data: response });
                    controller.close();
                } catch (error) {
                    console.error('Streaming import error:', error);
                    const said = (error as { said?: unknown } | null)?.said;
                    const message = typeof said === 'string' ? said : error instanceof Error ? error.message : 'An unexpected error occurred';
                    pipelineError('enrich-story', 'Story Enricher', message);
                    const { offers, fix } = (error ?? {}) as { offers?: unknown; fix?: unknown };
                    emit({ type: 'error', error: message, ...(offers ? { offers } : {}), ...(fix ? { fix } : {}) });
                    controller.close();
                }
            },
        });

        return new Response(stream, {
            headers: {
                'Content-Type': 'application/x-ndjson',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive',
                'X-Accel-Buffering': 'no',
            },
        });
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Screenplay import error:', error);
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
