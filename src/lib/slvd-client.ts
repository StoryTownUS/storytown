/* ─── Story Town — SLVD Server Client ──────────────────────────────
   Server-side helper that calls /api/decompose-sentences internally
   (as a fetch to the same Next.js app) or can be imported directly
   into other API routes to run SLVD inline.
   
   This is the single point of integration for any server-side caller
   that wants to decompose action lines into shots.
   ──────────────────────────────────────────────────────────────────── */

import type { StoryScene } from '@/lib/types';
import { decomposeScenes } from '@/engine/sentence-decomposer';
import type { DecomposerOptions } from '@/engine/sentence-decomposer';
import {
    buildShotsFromDecomposition,
    processStoryScenes,
} from '@/engine/shot-grammar-engine';
import type { SLVDSentence } from '@/engine/shot-grammar-engine';
import { generateText } from '@/lib/llm';
import { pipelineStart, pipelineDone, pipelineError } from '@/lib/pipeline-bus';
import type { Shot } from '@/lib/types';
import { DIRECTING_STYLES } from '@/engine/grammar-types';
import type { DirectingStyleId } from '@/engine/grammar-types';

// ─── Public Interface ────────────────────────────────────────────

export interface SLVDClientOptions {
    directingStyle: string;
    pacing: 'slow' | 'moderate' | 'fast';
    storyWorld?: string;
}

export interface SLVDResult {
    shots: Shot[];
    /** true if SLVD fully or partially succeeded */
    slvdUsed: boolean;
    /** Number of sentences that fell back to the template engine */
    fallbackCount: number;
    /** Total sentences processed */
    total: number;
}

// ─── Internal LLM call (reuses the same prompt logic as route.ts) ─

const SYSTEM_PROMPT = `You are a professional cinematographer reading action lines from a screenplay.
Your job is to decompose each sentence into concrete, filmable shots.

Rules:
- Return a JSON OBJECT with a single key "sentences" containing an array. Example: { "sentences": [...] }
- You MUST echo back the exact "id" field for every input sentence.
- Respect the "budget" — that is the maximum number of shots for that sentence.
- Each shot needs: scale, subject (specific, visual, filmable), motionHint, durationSeconds.
- Valid scales: wide, medium, close, detail, establishing, insert, reaction, two-shot, tracking, overhead
- Valid motionHints: static, pan, tilt, tracking, handheld
- Durations: wide shots 2–5s, medium 2–4s, close/detail 1–3s
- Think like a director of photography. Subjects must be specific and visual.
- Never describe emotional states as subjects — only what the camera actually frames.`;

const VALID_SCALES = ['wide','medium','close','detail','establishing','insert','reaction','two-shot','tracking','overhead'] as const;
type ShotScale = typeof VALID_SCALES[number];

function validateScale(s: unknown): ShotScale {
    if (typeof s === 'string' && VALID_SCALES.includes(s as ShotScale)) return s as ShotScale;
    return 'medium';
}

function parseAndBind(rawText: string, inputIdSet: Set<string>): Map<string, Array<{ scale: string; subject: string; motionHint: string; durationSeconds: number }>> {
    const result = new Map<string, Array<{ scale: string; subject: string; motionHint: string; durationSeconds: number }>>();
    try {
        const cleaned = rawText.replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim();
        const raw = JSON.parse(cleaned);
        // Support both wrapped { sentences: [...] } and bare array
        const parsed: unknown[] = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.sentences) ? raw.sentences : []);
        for (const entry of parsed) {
            const e = entry as Record<string, unknown>;
            const id = typeof e.id === 'string' ? e.id : null;
            if (!id || !inputIdSet.has(id)) continue; // §A: reject unknown IDs
            if (!Array.isArray(e.shots) || e.shots.length === 0) continue;
            result.set(id, e.shots.slice(0, 5).map((s: Record<string, unknown>) => ({
                scale: validateScale(s.scale),
                subject: typeof s.subject === 'string' ? s.subject.slice(0, 200) : 'subject',
                motionHint: typeof s.motionHint === 'string' ? s.motionHint : 'static',
                durationSeconds: typeof s.durationSeconds === 'number' ? Math.max(1, Math.min(8, s.durationSeconds)) : 2.5,
            })));
        }
    } catch { /* parse failed — empty map = all fallback */ }
    return result;
}

// ─── Main Entry Point ────────────────────────────────────────────

/**
 * Runs the SLVD pipeline on a set of scenes.
 * Returns Shot[] that should replace concept.shots.
 *
 * On failure, falls back to processStoryScenes() (template engine)
 * and emits a pipelineError event — never fails silently (§B).
 */
export async function runSLVDForScenes(
    scenes: StoryScene[],
    options: SLVDClientOptions,
): Promise<SLVDResult> {
    pipelineStart('slvd', 'Visual Decomposer', undefined);

    const decomposerOptions: DecomposerOptions = {
        pacing: options.pacing,
        directingStyle: options.directingStyle,
    };

    // Build action text per scene by joining beat summaries + scene summary
    const sceneInputs = scenes
        .filter(s => s.id && (s.summary || s.beats?.length))
        .map(s => ({
            sceneId: s.id,
            actionText: [
                s.summary,
                ...(s.beats?.map(b => `${b.action}${b.subject ? '. ' + b.subject : ''}`) ?? []),
            ].filter(Boolean).join(' '),
        }))
        .filter(s => s.actionText.trim().length > 0);

    if (sceneInputs.length === 0) {
        pipelineError('slvd', 'Visual Decomposer', 'No action text found in scenes — using template fallback');
        return fallbackToTemplate(scenes, options);
    }

    const sentencePlans = decomposeScenes(sceneInputs, decomposerOptions);

    if (sentencePlans.length === 0) {
        pipelineError('slvd', 'Visual Decomposer', 'No sentences decomposed — using template fallback');
        return fallbackToTemplate(scenes, options);
    }

    // Build LLM prompt
    const styleId = options.directingStyle as DirectingStyleId;
    const style = DIRECTING_STYLES[styleId] ?? DIRECTING_STYLES['classical'];
    const pacingLabel = options.pacing;
    const worldContext = options.storyWorld ? `\nStory world: ${options.storyWorld.slice(0, 200)}` : '';

    const promptInput = sentencePlans.map(p => ({ id: p.id, text: p.text, budget: p.shotBudget }));
    const userPrompt = `Directing style: ${style.label}. Pacing: ${pacingLabel}.${worldContext}

Decompose these action sentences into shots:

${JSON.stringify(promptInput, null, 2)}

Return a JSON OBJECT with this shape:
{ "sentences": [{ "id": "...", "shots": [{"scale":"...","subject":"...","motionHint":"...","durationSeconds":0}] }] }`;

    let boundResults: Map<string, Array<{ scale: string; subject: string; motionHint: string; durationSeconds: number }>>;

    try {
        const llmResult = await generateText({
            task: 'shot-breakdown',
            system: SYSTEM_PROMPT,
            prompt: userPrompt,
            // Reasoning headroom (audit #6): shot-breakdown is flagship tier, and a
            // reasoning model's hidden thinking tokens share this SAME budget with the
            // visible JSON output. The 300 tok/sentence estimate had zero headroom for
            // that — bump the floor and add a flat reasoning allowance on top.
            maxTokens: Math.max(2048, sentencePlans.length * 300) + 2048,
            temperature: 0.4,
            timeoutMs: 45_000,
            jsonMode: true,
        });

        if (!llmResult.text) throw new Error('Empty LLM response');
        const inputIdSet = new Set(sentencePlans.map(p => p.id));
        boundResults = parseAndBind(llmResult.text, inputIdSet);
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'LLM call failed';
        pipelineError('slvd', 'Visual Decomposer', `SLVD failed: ${msg}. Using template fallback.`);
        return fallbackToTemplate(scenes, options);
    }

    // Map bound results to SLVDSentence[]
    let fallbackCount = 0;
    let decomposedCount = 0;
    const slvdSentences: SLVDSentence[] = sentencePlans.map(plan => {
        const shots = boundResults.get(plan.id);
        if (shots && shots.length > 0) {
            decomposedCount++;
            return { id: plan.id, shots, fallback: false };
        }
        fallbackCount++;
        return { id: plan.id, shots: [], fallback: true, fallbackReason: 'LLM did not return valid shots' };
    });

    const { shots: slvdShots, fallbackSentenceIds } = buildShotsFromDecomposition(slvdSentences, 1);

    // For fallback sentences, run the template engine on their parent scenes
    let templateShots: Shot[] = [];
    if (fallbackSentenceIds.length > 0) {
        const fallbackSceneIds = new Set(fallbackSentenceIds.map(id => id.split('_s')[0]));
        const fallbackScenes = scenes.filter(s => fallbackSceneIds.has(s.id));
        templateShots = getTemplateShots(fallbackScenes, options.directingStyle, slvdShots.length + 1);
    }

    const allShots = [...slvdShots, ...templateShots].map((s, i) => ({ ...s, shotNumber: i + 1 }));

    if (fallbackCount === 0) {
        pipelineDone('slvd', 'Visual Decomposer', {
            output: { decomposed: decomposedCount, fallback: 0, total: sentencePlans.length }
        });
    } else {
        pipelineError('slvd', 'Visual Decomposer',
            `${decomposedCount} of ${sentencePlans.length} sentences decomposed — ${fallbackCount} used template fallback`);
    }

    return {
        shots: allShots,
        slvdUsed: true,
        fallbackCount,
        total: sentencePlans.length,
    };
}

// ─── Template Fallback ───────────────────────────────────────────

function getTemplateShots(scenes: StoryScene[], directingStyleStr: string, startShotNumber: number): Shot[] {
    const styleId = directingStyleStr as DirectingStyleId;
    const style = DIRECTING_STYLES[styleId] ?? DIRECTING_STYLES['classical'];
    const result = processStoryScenes(scenes, style);

    // processStoryScenes returns ShotSkeleton[] — convert to minimal Shot[]
    return result.skeletons.map((sk, i) => ({
        shotNumber: startShotNumber + i,
        shotId: `template-${sk.sceneId}-${sk.shotNumber}`,
        sceneId: String(sk.sceneId),
        beatLabel: `${sk.shotType} (template)`,
        beatType: 'body',
        scriptText: '',
        voiceover: '',
        action: '',
        subjectDescription: '',
        setting: '',
        emotion: '',
        visualPrompt: '',
        durationSeconds: sk.durationSeconds,
        grammarLock: {
            framing: sk.shotType,
            angle: 'eye-level',
            locked: false,
        },
    }) satisfies Shot);
}

function fallbackToTemplate(scenes: StoryScene[], options: SLVDClientOptions): SLVDResult {
    const shots = getTemplateShots(scenes, options.directingStyle, 1);
    return { shots, slvdUsed: false, fallbackCount: scenes.length, total: 0 };
}
