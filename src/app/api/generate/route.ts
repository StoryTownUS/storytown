/* ─── Storytelling Town — API Route: /api/generate ─── */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { ConsoleFormState, GeneratedConcept, GeneratedOutput } from '@/lib/types';
import { mapParametersToConfig } from '@/engine/story-planner';
import { buildPrompt } from '@/engine/prompt-builder';
import { validateAllConcepts } from '@/lib/validator';
import { generateText, LLMError } from '@/lib/llm';
import { pipelineStart, pipelineDone, pipelineError, pipelineWire } from '@/lib/pipeline-bus';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
// normalize-beats and beat-validator removed in v0.2 — stubs
function normalizeBeatSheet(bs: any[]): any[] { return bs; }
function validateBeatSheet(_bs: any[]): { issues: any[]; score: number; valid: boolean } { return { issues: [], score: 1, valid: true }; }
function getCriticalIssues(validation: any): any[] { return (validation.issues || []).filter((i: any) => i.severity === 'critical'); }

export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const { municipalityProfile, openaiKey, editorialSettings, ...formState } = body as ConsoleFormState & {
            municipalityProfile?: { city: string; state: string; department: string; audience: string };
            openaiKey?: string;
            editorialSettings?: { directingStyle?: string; pacing?: 'slow' | 'moderate' | 'fast' };
        };

        // Step 1: Map parameters to narrative config
        const config = mapParametersToConfig(formState);

        // Inject municipality context — ONLY for civic content types
        // Filmmaking types get city-only "setting" context, not full civic profile
        const messageType = (formState as ConsoleFormState).messageType || '';
        const CIVIC_TYPES = ['public-safety', 'infrastructure', 'community-event', 'official-statement', 'crisis'];
        
        if (municipalityProfile && municipalityProfile.city) {
            if (CIVIC_TYPES.includes(messageType)) {
                // Full civic context for municipal content types
                config.municipalityContext = {
                    city: municipalityProfile.city,
                    state: municipalityProfile.state,
                    department: municipalityProfile.department || '',
                    audience: municipalityProfile.audience || '',
                };
            } else {
                // Filmmaking types: city name only for setting/flavor, no civic context
                config.municipalityContext = {
                    city: municipalityProfile.city,
                    state: municipalityProfile.state,
                    department: '',
                    audience: '',
                };
            }
        }

        pipelineStart('story-planner', 'Story Planner', {
            topic: body.anchor?.topic || body.topic || '',
            format: body.constraints?.platform || body.format || '',
            duration: body.constraints?.duration || body.duration || '',
            city: municipalityProfile?.city,
            visualTone: body.anchor?.visualTone || '',
            storyVision: (body.anchor?.storyVision || '').slice(0, 200),
        });

        // Step 2: Build prompt
        const { systemPrompt, userPrompt } = buildPrompt(config);

        pipelineWire('story-planner', 'enrich-story', {
            systemPromptLength: systemPrompt.length,
            userPromptLength: userPrompt.length,
            promptPreview: userPrompt.slice(0, 300),
            fullSystemPrompt: systemPrompt,
            fullUserPrompt: userPrompt,
        });

        // ── FULL PROMPT DUMP (remove after debugging) ──
        console.log('\n' + '═'.repeat(80));
        console.log('SYSTEM PROMPT (full):');
        console.log('═'.repeat(80));
        console.log(systemPrompt);
        console.log('═'.repeat(80));
        console.log('USER PROMPT (full):');
        console.log('═'.repeat(80));
        console.log(userPrompt);
        console.log('═'.repeat(80) + '\n');

        // Step 3: Call LLM via gateway
        let content: string;
        let usage: unknown;
        let switched: string | undefined;
        try {
            pipelineStart('enrich-story', 'Story Enricher', {
                systemPromptLength: systemPrompt.length,
                userPromptLength: userPrompt.length,
            }, undefined, userPrompt.slice(0, 500));
            console.log(`[Generate] Calling LLM...`);
            console.log(`[Generate] System prompt: ${systemPrompt.length} chars`);
            console.log(`[Generate] User prompt: ${userPrompt.length} chars`);
            console.log(`[Generate] Total prompt: ${systemPrompt.length + userPrompt.length} chars (~${Math.round((systemPrompt.length + userPrompt.length) / 4)} tokens est.)`);
            const start = Date.now();
            const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody({ ...body, openaiKey }));
            const result = await generateText({
                task: 'story-writer',
                llmKeys,
                brain: body.brain,
                system: systemPrompt,
                prompt: userPrompt,
                maxTokens: 16_384,
                temperature: 0.85,
                timeoutMs: 300_000, // 5 minutes
                request, // MGP FINISH: enables Supabase usage recording
            });
            content = result.text!;
            switched = result.switched;
            usage = result._usage; // MONEY-GRID: back to the client ledger (generateConcepts recordUsageFromResponse)
            console.log(`LLM responded in ${((Date.now() - start) / 1000).toFixed(1)}s`);

            pipelineDone('enrich-story', 'Story Enricher', {
                output: {
                    responseLength: content.length,
                    preview: content.slice(0, 200),
                },
                durationMs: Date.now() - start,
            });
        } catch (err: unknown) {
            const ai = aiSwitchFailure(err, 'generate');
            if (ai) return ai;
            const errMsg = err instanceof LLMError ? err.message : (err instanceof Error ? err.message : String(err));
            console.error('LLM call failed:', errMsg.substring(0, 300));
            pipelineError('enrich-story', 'Story Enricher', errMsg.substring(0, 200));
            const isTimeout = err instanceof LLMError && err.code === 'TIMEOUT';
            return NextResponse.json(
                {
                    error: isTimeout
                        ? 'Connection to LLM timed out. Please check your internet connection and try again.'
                        : `LLM error: ${errMsg.substring(0, 200)}`
                },
                { status: 503 },
            );
        }

        // Step 4: Parse JSON response
        let parsed: { concepts: GeneratedConcept[] };
        try {
            // Remove any markdown code fences if present
            const cleaned = content
                .replace(/^```json?\s*/i, '')
                .replace(/\s*```$/i, '')
                .trim();
            parsed = JSON.parse(cleaned);
        } catch {
            console.error('Failed to parse LLM response:', content.substring(0, 500));
            return NextResponse.json(
                { error: 'Failed to parse AI response. Please try again.' },
                { status: 500 }
            );
        }

        // Step 5: Validate Scene Graph format — ONE PATH ONLY, no legacy fallbacks
        for (const concept of parsed.concepts) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const raw = concept as any;

            if (raw.scenes && raw.scenes.length > 0) {
                // ✅ Scene Graph format — the only valid path
                concept.storySummary = raw.storySummary || raw.script || '';
                concept.script = concept.script || concept.storySummary || '';
                concept.beatSheet = normalizeBeatSheet(raw.beatSheet || []);
                concept.scenes = raw.scenes;

                // Shots start empty — the Shot Grammar Engine (deterministic)
                // will populate them after concept selection
                concept.shots = [];

                console.log(`[Scene Graph] Concept "${concept.title}": ${concept.beatSheet?.length || 0} beats, ${concept.scenes?.length || 0} scenes`);
            } else {
                // ❌ LLM did not return scenes[] — this is an error, not a fallback
                console.error(`[Scene Graph] ERROR: Concept "${concept.title}" missing scenes[]. LLM returned wrong format.`);
                concept.shots = [];
                concept.scenes = [];
                concept.beatSheet = [];
                concept.storySummary = concept.script || raw.storySummary || '';
                concept.script = concept.script || concept.storySummary || '';
            }
        }

        // Step 6: Validate Mamet dramatic integrity on each concept's beat sheet
        for (const concept of parsed.concepts) {
            if (concept.beatSheet && concept.beatSheet.length > 0) {
                const beatValidation = validateBeatSheet(concept.beatSheet);
                concept.beatValidation = beatValidation;

                const criticals = getCriticalIssues(beatValidation);
                if (criticals.length > 0) {
                    console.warn(`[Mamet Validator] Concept "${concept.title}": ${criticals.length} critical issues`);
                    for (const issue of criticals) {
                        console.warn(`  ✗ ${issue.beatId}: ${issue.message}`);
                    }
                    // TODO Phase 4b: Surgical retry — regenerate only broken beats
                    // For now, log and continue. The UI will show warnings.
                }

                const warnings = beatValidation.issues.filter(i => i.severity === 'warning');
                if (warnings.length > 0) {
                    console.log(`[Mamet Validator] Concept "${concept.title}": ${warnings.length} warnings`);
                }
            }
        }

        // Step 7: Validate all concepts (existing content validation)
        const validationResults = validateAllConcepts(parsed.concepts, config);

        const output: GeneratedOutput & { _usage?: unknown } = {
            concepts: parsed.concepts,
            validationResults,
            ...(usage ? { _usage: usage } : {}),
            ...(switched ? { switched } : {}),
        };

        pipelineDone('story-planner', 'Story Planner', {
            output: {
                conceptCount: parsed.concepts.length,
                conceptTitles: parsed.concepts.map((c: GeneratedConcept) => c.title),
                totalShots: parsed.concepts.reduce((sum: number, c: GeneratedConcept) => sum + (c.shots?.length || 0), 0),
                hasScreenplay: parsed.concepts.some((c: GeneratedConcept) => !!c.script),
            },
            promptSnapshot: userPrompt.slice(0, 500),
        });

        return NextResponse.json(output);
    } catch (error) {
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('Generation error:', error);
        return NextResponse.json(
            { error: 'An unexpected error occurred. Please try again.' },
            { status: 500 }
        );
    }
}
