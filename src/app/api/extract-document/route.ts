/* ─── API Route: /api/extract-document ─── */
/* Accepts an uploaded file and extracts project info with confidence tiers.
 *
 * Returns one of three confidence levels:
 *   structured — scene-level extraction with shots, timecodes, dialogue
 *   partial    — metadata only (project name, vision, characters)
 *   raw        — just text, falls through to conversation mode
 *
 * Rebuilt for the Unified AI Assistant (AI_ASSISTANT_ARCHITECTURE.md §5).
 * Backward-compatible: existing StoryChat still works with the old
 * flat response shape (projectName, storyVision, keywords are still
 * present in partial/structured responses).
 */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { generateText } from '@/lib/llm';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

/* ─── Structured Extraction Prompt ─── */

const STRUCTURED_SYSTEM_PROMPT = `You are a video production document analyzer. You receive a document (flyer, brief, storyboard, screenplay, script, memo, or image) and must extract all relevant production information.

CRITICAL: You must determine the CONFIDENCE LEVEL of your extraction:

1. "structured" — use this when the document clearly contains:
   - Numbered scenes, sequences, or shots (e.g. "Scene 1:", "SHOT 3", "1.", "INT. KITCHEN")
   - OR timecodes (e.g. "0:00-0:15", "00:00:00")
   - OR explicit VISUAL/DIALOGUE/VOICEOVER labels
   - OR screenplay format (character names in ALL CAPS followed by dialogue)
   For structured, you MUST extract individual scenes with their content.

2. "partial" — use this when you can extract:
   - A project name or title
   - A story concept or creative vision
   - Characters or locations
   - But NOT individual scenes or shots

3. "raw" — use this when:
   - The content is too vague, abstract, or short to extract meaningful structure
   - It's just a loose idea or fragment

ENTITY EXTRACTION RULES (MANDATORY for structured and partial):
- Extract EVERY named or visually distinct character, including secondary roles (guards, parents, children, bystanders). If unsure whether someone is a character, INCLUDE them.
- Extract EVERY named location, branded institution, or distinct filming setting. Named buildings (schools, offices, landmarks) are separate entries from generic settings (crosswalk, intersection, street).
- Use the MOST SPECIFIC named form of each character consistently. If the same person is called "Officer Diaz", "the officer", and "Doral police officer" in different scenes, use "Officer Diaz" everywhere. Later mentions of the same character MUST use the exact same name string.
- Minimum density target: most production documents contain 3-8 characters and 3-8 locations. If you extracted fewer than 3 of either, re-read the document — you are likely missing secondary characters or named locations.
- CRITICAL: For EACH AND EVERY shot, you MUST include "entity_refs": a JSON array of string character and location names that appear in or are relevant to that shot. Use the EXACT same name strings as in your characters/locations arrays. Do not leave this array empty. Every single shot must reference at least one entity. Failure to include "entity_refs" will break downstream rendering.

Return ONLY valid JSON matching one of these shapes:

FOR "structured":
{
  "confidence": "structured",
  "projectName": "short project title",
  "storyVision": "2-3 sentence creative vision",
  "keywords": ["keyword1", "keyword2"],
  "characters": [
    { "name": "Character Name", "role": "principal|supporting|background", "description": "Brief visual description — what the camera sees" }
  ],
  "locations": [
    { "name": "Location Name", "type": "interior|exterior|mixed", "description": "Brief visual description — what the camera sees" }
  ],
  "scenes": [
    {
      "heading": "Scene heading or description",
      "order": 1,
      "timeStartSec": 0,
      "timeEndSec": 15,
      "description": "What happens in this scene",
      "shots": [
        {
          "action": "Visual description of the shot",
          "dialogue": "Any dialogue in this shot",
          "voiceover": "Any voiceover text",
          "framing": "wide/medium/close-up/etc if detectable",
          "entity_refs": ["Character Name", "Location Name"] // CRITICAL: MUST include exact names from your characters/locations arrays. Do not leave empty.
        }
      ]
    }
  ]
}

FOR "partial":
{
  "confidence": "partial",
  "projectName": "short project title",
  "storyVision": "2-3 sentence creative vision",
  "topic": "topic summary",
  "visualTone": "documentary|cinematic|corporate|warm-community",
  "keywords": ["keyword1", "keyword2"],
  "characters": [
    { "name": "name1", "role": "principal", "description": "brief visual description" }
  ],
  "locations": [
    { "name": "place1", "type": "exterior", "description": "brief visual description" }
  ],
  "suggestedDuration": 60,
  "detectedCity": "city if found",
  "detectedAudience": "audience if identifiable"
}

FOR "raw":
{
  "confidence": "raw",
  "text": "the extracted text content"
}

WORKED EXAMPLE (for density calibration — do NOT copy these entities into your output):
A school safety PSA storyboard with 9 scenes should extract ~5 characters (e.g. police officer, crossing guard, child, parent, school administrator) and ~5 locations (e.g. 4 named schools + crosswalk setting). Each character gets a role and visual description. Each location gets a type and distinguishing feature. Each shot references the entities visible in it via entity_refs.

Rules:
- Be honest about confidence. Don't force structure where there is none.
- For structured: every scene must have at least a heading and description.
- For partial: storyVision should be creative and evocative, not just a summary.
- Keywords should be visual/cinematic terms good for image generation.
- Detect language from the document content.`;

export async function POST(request: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(request, 'extract', requestUserKey(request))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    try {
        const formData = await request.formData();
        const file = formData.get('file') as File | null;
        const brain = (formData.get('brain') as string) || undefined;
        // BUG (BRIDGE-S1a item 4): this route only ever read openai/google/anthropic
        // off the formData, so OpenRouter/fal-only users always fell through to
        // MISSING_KEY. formData can't carry a nested object, so a `llmKeys` field may
        // arrive as a JSON string too — accept both shapes, merged via llmKeysFromBody
        // (the ONE place that knows every LLMKeyBag field — never relist fields here).
        const LLM_FORM_FIELDS = ['openaiKey', 'googleKey', 'anthropicKey', 'openrouterKey', 'falKey', 'ollamaBaseUrl'] as const;
        const flatKeys: Record<string, unknown> = {};
        for (const field of LLM_FORM_FIELDS) {
            const v = formData.get(field);
            if (typeof v === 'string' && v) flatKeys[field] = v;
        }
        let llmKeysJson: Record<string, unknown> = {};
        const llmKeysRaw = formData.get('llmKeys');
        if (typeof llmKeysRaw === 'string' && llmKeysRaw.trim()) {
            try { llmKeysJson = JSON.parse(llmKeysRaw); } catch { /* ignore malformed JSON, fall through to flat fields */ }
        }
        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody({ llmKeys: llmKeysJson, ...flatKeys }));

        if (!file) {
            return NextResponse.json(
                { error: 'No file uploaded.' },
                { status: 400 },
            );
        }

        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);
        const mimeType = file.type || 'image/png';

        let content: string;
        const start = Date.now();
        // MONEY-GRID: keep the run's _usage so the client ledger (the AD budget) sees this paid read too.
        let usage: unknown;
        let switched: string | undefined;
        const take = (r: { text?: string | null; _usage?: unknown; switched?: string }) => { usage = r._usage; switched = r.switched; return r.text ?? ''; };

        if (mimeType.startsWith('image/')) {
            console.log(`[extract-document] Analyzing image: ${file.name} (${(buffer.length / 1024).toFixed(0)}KB)`);
            const base64 = buffer.toString('base64');
            content = take(await generateText({
                request, // MONEY-GRID: the Supabase usage row (was recorded nowhere)
                task: 'document-extractor',
                llmKeys,
                brain,
                system: STRUCTURED_SYSTEM_PROMPT,
                prompt: [
                    { type: 'text', text: 'Analyze this document image. Determine if it contains structured scenes/shots/storyboard content, partial project info, or raw text. Extract accordingly.' },
                    {
                        type: 'image_url',
                        image_url: {
                            url: `data:${mimeType};base64,${base64}`,
                            detail: 'high',
                        },
                    },
                ],
                maxTokens: 8000,  // bumped from 4096 (audit #17): document-extractor is flagship
                                  // (reasoning model) — thinking tokens now compete with output inside
                                  // what used to be an output-only budget; dense multi-page docs need room.
                jsonMode: true,
                timeoutMs: 180_000, // was generateTextSync's budget
            }));
        } else if (mimeType === 'text/plain') {
            const textContent = buffer.toString('utf-8');
            console.log(`[extract-document] Analyzing text: ${file.name} (${textContent.length} chars)`);
            content = take(await generateText({
                request, // MONEY-GRID: the Supabase usage row (was recorded nowhere)
                task: 'document-extractor',
                llmKeys,
                brain,
                system: STRUCTURED_SYSTEM_PROMPT,
                prompt: `Analyze this document. Determine if it contains structured scenes/shots/storyboard content, partial project info, or raw text. Extract accordingly.\n\nDocument content:\n\n${textContent}`,
                maxTokens: 8000,  // bumped from 4096 (audit #17) — see rationale above
                jsonMode: true,
                timeoutMs: 180_000, // was generateTextSync's budget
            }));
        } else {
            // PDF and other docs — send as image via vision API
            console.log(`[extract-document] Analyzing document: ${file.name} (${(buffer.length / 1024).toFixed(0)}KB, ${mimeType})`);
            const base64 = buffer.toString('base64');
            content = take(await generateText({
                request, // MONEY-GRID: the Supabase usage row (was recorded nowhere)
                task: 'document-extractor',
                llmKeys,
                brain,
                system: STRUCTURED_SYSTEM_PROMPT,
                prompt: [
                    { type: 'text', text: 'Analyze this document. Determine if it contains structured scenes/shots/storyboard content, partial project info, or raw text. Extract accordingly.' },
                    {
                        type: 'image_url',
                        image_url: {
                            url: `data:${mimeType};base64,${base64}`,
                            detail: 'high',
                        },
                    },
                ],
                maxTokens: 8000,  // bumped from 4096 (audit #17) — see rationale above
                jsonMode: true,
                timeoutMs: 180_000, // was generateTextSync's budget
            }));
        }

        const elapsed = ((Date.now() - start) / 1000).toFixed(1);

        // Clean markdown code fences if the LLM wrapped the JSON
        const cleaned = content
            .replace(/^```json?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

        // DIAGNOSTIC LOG (Requested by user): Verify if the raw text contains entity_refs
        console.log(`\n[extract-document] RAW LLM OUTPUT DIAGNOSTIC:`);
        console.log(`Contains 'entity_refs'? ${cleaned.includes('entity_refs')}`);
        console.log(`First 500 chars: ${cleaned.slice(0, 500)}...\n`);

        const extracted = JSON.parse(cleaned);
        extracted._rawTextDiagnostic = cleaned;

        // Validate confidence field exists
        if (!extracted.confidence) {
            // Legacy fallback: if no confidence field, treat as partial
            // (backward compat with old StoryChat document uploads)
            extracted.confidence = 'partial';
        }

        // ── Entity coverage enforcement ──
        // If entity_refs coverage is below 80%, auto-patch missing refs via substring matching.
        // This is the safety net: the LLM SHOULD emit entity_refs, but when it drifts,
        // we repair in-place rather than silently degrading downstream in develop-commit.ts.
        if (extracted.confidence === 'structured') {
            const charCount = extracted.characters?.length ?? 0;
            const locCount = extracted.locations?.length ?? 0;
            const charNames: string[] = (extracted.characters || []).map((c: any) => c.name as string);
            const locNames: string[] = (extracted.locations || []).map((l: any) => l.name as string);
            const allEntityNames = [...charNames, ...locNames];

            let totalShots = 0;
            let patchedCount = 0;
            for (const scene of (extracted.scenes || [])) {
                for (const shot of (scene.shots || [])) {
                    totalShots++;
                    if (!shot.entity_refs || !Array.isArray(shot.entity_refs) || shot.entity_refs.length === 0) {
                        // Substring-match repair: scan shot text for entity names
                        const haystack = [shot.action, shot.dialogue, shot.voiceover, scene.heading]
                            .filter(Boolean)
                            .join(' ')
                            .toLowerCase();
                        const matched = allEntityNames.filter(name =>
                            haystack.includes(name.toLowerCase())
                        );
                        if (matched.length > 0) {
                            shot.entity_refs = matched;
                            patchedCount++;
                        } else {
                            // Last resort: tag with scene heading entity if available
                            const sceneLocMatch = locNames.find(loc =>
                                (scene.heading || '').toLowerCase().includes(loc.toLowerCase())
                            );
                            if (sceneLocMatch) {
                                shot.entity_refs = [sceneLocMatch];
                                patchedCount++;
                            }
                        }
                    }
                }
            }

            const shotsWithRefs = (extracted.scenes || []).reduce((n: number, s: any) =>
                n + (s.shots || []).filter((sh: any) => sh.entity_refs?.length > 0).length, 0);
            const refCoverage = totalShots > 0 ? (shotsWithRefs / totalShots) : 0;

            // Expose coverage in response for downstream observability
            extracted._entityRefsCoverage = parseFloat((refCoverage * 100).toFixed(1));
            extracted._entityRefsPatched = patchedCount;

            console.log(`[extract-document] Extracted in ${elapsed}s — confidence: structured (${extracted.scenes?.length || 0} scenes, ${charCount} chars, ${locCount} locs, entity_refs: ${shotsWithRefs}/${totalShots} shots = ${(refCoverage * 100).toFixed(0)}%, patched=${patchedCount})`);
            if (patchedCount > 0) {
                console.warn(`[extract-document] ENTITY_REFS REPAIR: patched ${patchedCount}/${totalShots} shots via substring matching. Coverage now ${(refCoverage * 100).toFixed(0)}%.`);
            }
            if (refCoverage < 0.5) {
                console.warn(`[extract-document] LOW ENTITY_REFS COVERAGE: only ${(refCoverage * 100).toFixed(0)}% of shots have entity_refs after repair. Downstream binding will be unreliable.`);
            }
        } else {
            console.log(`[extract-document] Extracted in ${elapsed}s — confidence: ${extracted.confidence}`);
        }

        return NextResponse.json({ ...extracted, ...(usage ? { _usage: usage } : {}), ...(switched ? { switched } : {}) });
    } catch (error) {
        const ai = aiSwitchFailure(error, 'extract-document');
        if (ai) return ai;
        const guestResp = guestErrorResponse(error);
        if (guestResp) return guestResp;
        const msg = error instanceof Error ? error.message : String(error);
        console.error('[extract-document] Extraction error:', msg, error);
        return NextResponse.json(
            { error: `Extraction failed: ${msg.slice(0, 200)}` },
            { status: 500 },
        );
    }
}
