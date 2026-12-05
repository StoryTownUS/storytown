/* ─── Story Town — API Route: /api/extract-bibles ─── */
import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { canRun } from '@/lib/studio-bridge/key-access';
import { buildKeyBag } from '@/lib/ai/key-bag';
/* Extracts character/location/object bibles from a GeneratedConcept using LLM analysis. */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { generateText } from '@/lib/llm/llmClient';
import { pipelineStart, pipelineDone, pipelineError } from '@/lib/pipeline-bus';
import type { GeneratedConcept } from '@/lib/types';
import type {
    ProductionBibles,
    CharacterBible,
    LocationBible,
    ObjectBible,
    WorldContext,
} from '@/lib/agents/types';
import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

interface ExtractRequest {
    concept: GeneratedConcept;
    openaiKey?: string;
}

/* ─── Build prompt for bible extraction ─── */
function buildExtractionPrompt(concept: GeneratedConcept): string {
    // Build a compact representation of the story
    const shotSummaries = (concept.shots || [])
        .slice(0, 50) // cap to avoid token overflow
        .map((s, i) => {
            const parts = [`Shot ${i + 1}`];
            if (s.setting) parts.push(`Setting: ${s.setting}`);
            if (s.subjectDescription) parts.push(`Subject: ${s.subjectDescription}`);
            if (s.action) parts.push(`Action: ${s.action}`);
            if (s.emotion) parts.push(`Emotion: ${s.emotion}`);
            return parts.join(' | ');
        })
        .join('\n');

    const screenplay = concept.screenplay
        ? concept.screenplay.slice(0, 8000)
        : '';

    return `You are a production assistant analyzing a screenplay/story for pre-production.

TITLE: ${concept.title || 'Untitled'}

STORY SUMMARY:
${concept.storySummary || concept.script || ''}

${screenplay ? `SCREENPLAY (excerpt):\n${screenplay}\n` : ''}

SHOT LIST:
${shotSummaries}

TASK: Extract ALL recurring characters, locations, and key props/objects from this story.

For each CHARACTER, provide:
- name (as written in the script, ALL CAPS for character cues)
- appearance: raceOrSpecies (e.g., "Human (Caucasian)", "Dog (Golden Retriever)"), gender, hair/fur, clothing, age (approximate), distinguishing features
- personality (1-line summary)

For each LOCATION, provide:
- name (e.g. "Apartment Kitchen", "City Park")
- environment: "interior" | "exterior" | "mixed"
- timeOfDay (e.g. "day", "night", "golden hour")
- keyFeatures (3-5 visual details)

For each KEY OBJECT/PROP, provide:
- name (e.g. "Police Badge", "Old Photograph")
- description (what it looks like)
- significance (why it matters to the story)
- visualDetails (specific visual details for image generation)

Also provide a WORLD CONTEXT:
- era, region, architecturalStyle, colorPalette, atmosphere, season

Return ONLY valid JSON in this exact format:
{
  "characters": [
    {
      "name": "CHARACTER NAME",
      "appearance": { "raceOrSpecies": "...", "gender": "...", "hair": "...", "clothing": "...", "age": "...", "distinguishing": "..." },
      "personality": "..."
    }
  ],
  "locations": [
    {
      "name": "LOCATION NAME",
      "environment": "interior",
      "timeOfDay": "day",
      "keyFeatures": ["feature1", "feature2", "feature3"]
    }
  ],
  "objects": [
    {
      "name": "OBJECT NAME",
      "description": "...",
      "significance": "...",
      "visualDetails": "..."
    }
  ],
  "worldContext": {
    "era": "contemporary",
    "region": "...",
    "architecturalStyle": "...",
    "colorPalette": "...",
    "atmosphere": "...",
    "season": "..."
  }
}`;
}

/* ─── Route Handler ─── */
export async function POST(request: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(request, 'extract', requestUserKey(request))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    const startTime = Date.now();

    try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const body: any = await request.json();
        const { concept } = body as ExtractRequest;

        if (!concept) {
            return NextResponse.json({ error: 'No concept provided' }, { status: 400 });
        }

        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body));
        const brain = body.brain;

        // At least one LLM key required
        if (!canRun('llm-chat', buildKeyBag(llmKeys as Record<string, string | undefined>))) { // Bridge S2: key-access decides (OpenRouter-only users were refused here)
            return NextResponse.json(
                { error: 'No writing key configured. Add an API key in Settings.' },
                { status: 400 },
            );
        }

        pipelineStart('extract-bibles', 'Bible Collector', {
            conceptId: concept.id,
            shotCount: concept.shots?.length || 0,
        });

        const prompt = buildExtractionPrompt(concept);

        const { text, _usage, switched } = await generateText({
            task: 'bible-extractor',
            llmKeys,
            brain,
            system: 'You are a film production assistant. Extract structured data from screenplays. Return only valid JSON.',
            prompt,
            maxTokens: 6000,  // bumped from 3000 (audit #2 highest-risk): a feature-length cast
                              // (15+ characters, full appearance/personality fields) can exceed 3000;
                              // JSON.parse(text!) has zero try/catch — a cut-off used to be an
                              // unhandled crash. Centralized CUT_OFF throw now catches it loudly first.
            temperature: 0.3,
            jsonMode: true,
            request, // MGP FINISH: enables Supabase usage recording
        });

        const parsed = JSON.parse(text!);

        // Build shot ID lookup maps
        const shotIds = (concept.shots || []).map(s => s.shotId || `shot-${s.shotNumber}`);

        // Enrich characters with IDs and shotIds
        const characters: CharacterBible[] = (parsed.characters || []).map(
            (c: { name: string; appearance: CharacterBible['appearance']; personality: string }, _i: number) => {
                const charName = normalizeCharacterName(c.name).toUpperCase();
                const matchingShotIds = concept.shots
                    ?.filter(s =>
                        (s.subjectDescription || '').toUpperCase().includes(charName) ||
                        (s.action || '').toUpperCase().includes(charName),
                    )
                    .map(s => s.shotId || `shot-${s.shotNumber}`) || [];

                return {
                    id: crypto.randomUUID(),
                    name: c.name,
                    appearance: {
                        raceOrSpecies: c.appearance?.raceOrSpecies || 'Human',
                        gender: c.appearance?.gender || 'unspecified',
                        hair: c.appearance?.hair || 'unspecified',
                        clothing: c.appearance?.clothing || 'unspecified',
                        age: c.appearance?.age || 'unspecified',
                        distinguishing: c.appearance?.distinguishing || 'unspecified',
                    },
                    personality: c.personality || '',
                    firstAppearanceShotId: matchingShotIds[0] || shotIds[0] || '',
                    shotIds: matchingShotIds.length > 0 ? matchingShotIds : [shotIds[0] || ''],
                };
            },
        );

        // Enrich locations with IDs and shotIds
        const locations: LocationBible[] = (parsed.locations || []).map(
            (l: { name: string; environment: string; timeOfDay: string; keyFeatures: string[]; weather?: string }) => {
                const locName = l.name.toUpperCase();
                const matchingShotIds = concept.shots
                    ?.filter(s =>
                        (s.setting || '').toUpperCase().includes(locName) ||
                        (s.beatLabel || '').toUpperCase().includes(locName),
                    )
                    .map(s => s.shotId || `shot-${s.shotNumber}`) || [];

                return {
                    id: crypto.randomUUID(),
                    name: l.name,
                    environment: (l.environment || 'mixed') as LocationBible['environment'],
                    timeOfDay: l.timeOfDay || 'day',
                    keyFeatures: l.keyFeatures || [],
                    weather: l.weather,
                    angles: [],
                    shotIds: matchingShotIds.length > 0 ? matchingShotIds : [shotIds[0] || ''],
                };
            },
        );

        // Enrich objects with IDs
        const objects: ObjectBible[] = (parsed.objects || []).map(
            (o: { name: string; description: string; significance: string; visualDetails: string }) => ({
                id: crypto.randomUUID(),
                name: o.name,
                description: o.description || '',
                significance: o.significance || '',
                visualDetails: o.visualDetails || '',
                shotIds: [],
            }),
        );

        // World context
        const wc = parsed.worldContext || {};
        const worldContext: WorldContext = {
            era: wc.era || 'contemporary',
            region: wc.region || 'unspecified',
            architecturalStyle: wc.architecturalStyle || 'unspecified',
            colorPalette: wc.colorPalette || 'natural tones',
            atmosphere: wc.atmosphere || 'unspecified',
            season: wc.season || 'unspecified',
        };

        const result: ProductionBibles = {
            characters,
            locations,
            objects,
            worldContext,
            extractedAt: Date.now(),
            sourceConceptId: concept.id,
        };

        pipelineDone('extract-bibles', 'Bible Collector', {
            output: {
                characters: characters.length,
                locations: locations.length,
                objects: objects.length,
                durationMs: Date.now() - startTime,
            },
        });

        return NextResponse.json({ ...result, _usage, ...(switched ? { switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'extract-bibles');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        console.error('[extract-bibles] Error:', error);
        const message = error instanceof Error ? error.message : 'Bible extraction failed';
        pipelineError('extract-bibles', 'Bible Collector', message);
        return NextResponse.json({ error: message }, { status: 500 });
    }
}
