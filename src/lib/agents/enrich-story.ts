/* ─── Story Town — Enrich Story with Vision Gap Answers ─── */
/* Mode-aware + scale-aware rewrite engine.
   Each content type has its own structural grammar.
   Beat count scales with storyScale so a Micro doesn't force 7 beats
   and a Saga isn't starved at 7.                                       */

import type { GeneratedConcept, Shot, StoryScene, BeatSheetEntry, StoryScale } from '@/lib/types';
import type { LLMKeyBag } from '@/lib/llm/llmTypes';
import type { NextRequest } from 'next/server';
import { bridgeText } from '@/lib/llm/bridge-text';

export interface GapAnswer {
    category: string;
    question: string;
    answer: string;
}

export interface EnrichProjectContext {
    storyVision?: string;
    storyWorld?: string;
    projectName?: string;
    /** @deprecated — use sequenceMode */
    storyMode?: 'scene' | 'montage';
    sequenceMode?: 'narrative' | 'freeform';
    messageType?: string;          // 'narrative' | 'visual-essay' | 'brand' | 'advocacy' | etc.
    storyScale?: StoryScale;       // micro | tight | standard | extended | epic | saga
    genre?: string;                // structureType from CreativeControls
    emotionLevel?: number;         // 0–100 (voice slider)
    paceLevel?: number;            // 0–100 (tension slider)
    keywords?: string[];
    platform?: string;
    locationContext?: string;
}

interface EnrichInput {
    concept: GeneratedConcept;
    gapAnswers: GapAnswer[];
    projectContext?: EnrichProjectContext;
    /** BYOK: all LLM provider keys, forwarded from the route body. */
    llmKeys?: LLMKeyBag;
    /** Explicit brain pick from Brain Picker (e.g. "google:gemini-2.5-flash") */
    brain?: string;
    /** NextRequest for Supabase usage recording (MGP FINISH) */
    request?: NextRequest;
}

// ─────────────────────────────────────────────────────────
// SCALE TABLE — maps storyScale to beat budget + scene range
// ─────────────────────────────────────────────────────────

interface ScaleSpec {
    sceneRange: string;
    minBeats: number;
    maxBeats: number;
    actLabel: string; // guidance for how acts compress/expand
    maxTokens: number; // scale-aware token budget for enricher
}

const SCALE_SPECS: Record<string, ScaleSpec> = {
    micro:    { sceneRange: '1–2',   minBeats: 2,  maxBeats: 4,  actLabel: 'HOOK + PUNCH (2-beat micro-story — no room for act structure, just inciting moment and consequence)', maxTokens: 2048 },
    tight:    { sceneRange: '3–4',   minBeats: 4,  maxBeats: 8,  actLabel: 'compressed 3-act (Setup → Turn → Resolution, one beat per act minimum)', maxTokens: 4096 },
    standard: { sceneRange: '5–7',   minBeats: 8,  maxBeats: 16, actLabel: 'full classic 3-act (Setup → Inciting → Rising → Crisis → Climax → Resolution)', maxTokens: 6144 },
    extended: { sceneRange: '8–10',  minBeats: 15, maxBeats: 22, actLabel: '3-act with subplot beats — room for character and B-story beats', maxTokens: 8192 },
    epic:     { sceneRange: '12–15', minBeats: 25, maxBeats: 35, actLabel: 'expanded 4-act (Exposition → Rising → Dark Night → Climax) with multiple complication beats', maxTokens: 12288 },
    saga:     { sceneRange: '18–25', minBeats: 35, maxBeats: 50, actLabel: 'multi-arc saga — multiple protagonists or timelines, each with their own mini-arc', maxTokens: 16384 },
};

const DEFAULT_SCALE: ScaleSpec = SCALE_SPECS.standard;

function getScaleSpec(scale?: StoryScale): ScaleSpec {
    return (scale && SCALE_SPECS[scale]) ? SCALE_SPECS[scale] : DEFAULT_SCALE;
}

// ─────────────────────────────────────────────────────────
// STRUCTURAL GRAMMARS — one per content type
// ─────────────────────────────────────────────────────────

function getTreatmentLengthGuidance(spec: ScaleSpec): string {
    // Scale-aware treatment length — proportional to story complexity
    if (spec.minBeats <= 4) return '2–3 sentences (one focused paragraph)';           // micro
    if (spec.minBeats <= 8) return '4–6 sentences (2 short paragraphs)';              // tight
    if (spec.minBeats <= 16) return '2–3 paragraphs covering each act';               // standard
    if (spec.minBeats <= 22) return '3–4 paragraphs with room for subplot texture';   // extended
    if (spec.minBeats <= 35) return '4–6 paragraphs — each act gets its own section'; // epic
    return '6–8 paragraphs — multi-arc treatment with distinct threads';              // saga
}

function buildScenePrompt(spec: ScaleSpec): string {
    return `You are a world-class story editor and dramaturg. EXPAND this story into a dramatically richer version.

════ EXPANSION RULE (CRITICAL) ════

Your output MUST be LONGER and MORE DETAILED than the input.
- The \`logline\` field PRESERVES the original logline. You may refine phrasing but NEVER remove detail or shorten it.
- The \`treatment\` field EXPANDS the logline by weaving in the user's gap answers.
- Treatment length: ${getTreatmentLengthGuidance(spec)}.
- Treatment must follow this structure:
  1. SETUP — who + world (establish protagonist and setting)
  2. CONFLICT — what happens (the obstacle, the tension)
  3. TURN — shift/escalation (something changes, stakes rise)
  4. OUTCOME — resolution or implied ending
- Every gap answer the user provided MUST appear in the treatment as story detail.
- If you produce fewer words in the treatment than the original logline, you have FAILED.

════ MANDATORY STRUCTURE — DRAMATIC NARRATIVE ════

## STORY SCALE: ${spec.sceneRange} scenes / ${spec.minBeats}–${spec.maxBeats} beats
Structure: ${spec.actLabel}

## SCALE ENFORCEMENT (CRITICAL)
IMPORTANT: Do NOT force more beats than the scale supports.
- A micro story MUST stay at 2–4 beats. A tight story at 4–8. Match the scale exactly.
- Conversely, an epic story MUST have at least ${spec.minBeats} beats. Do NOT compress it.
- If your output beat count falls outside ${spec.minBeats}–${spec.maxBeats}, you have FAILED.
- The difference between a Micro and an Epic should be ENORMOUS — not just scene count but depth, complexity, character development, and narrative texture.

## PROTAGONIST (required)
- Give the protagonist a FIRST NAME. "Young scooter rider" is not a character.
- Define: WOUND (past event shaping them), DESIRE (what they pursue here), FEAR (what they risk emotionally), CONTRADICTION (who they are vs who they need to become).
- Every scene must advance their inner arc, not just the plot.

## DRAMATIC SCENE RULES
- Every scene ends differently than it started — someone changes, something reveals, stakes shift.
- Conflict is SHOWN as filmable action, not narrated in VO.
- Character descriptions are VIVID and specific: wardrobe, body language, emotional state, age.
- Dialogue reveals character under pressure. People say wrong things, go silent, interrupt.
- VO complements visuals — works eyes-closed. NEVER describes what we already see.
- Props = ONLY objects a character physically handles on camera. Background details = location description.

## TREATMENT RULES (CRITICAL)
- The treatment is NOT a summary. It is a visual and emotional description of the film as it would be experienced.
- Write in PRESENT TENSE, ACTIVE VOICE — as if the movie is playing in the reader's head.
- Show emotion through PHYSICAL DETAIL and BODY LANGUAGE, not adjectives.
- Name SPECIFIC OBJECTS: not "a mysterious melody" but "a creased sheet of music folded inside the reed box."
- Include ONE line of dialogue or internal moment that captures the protagonist's voice.
- The prose TONE must match the genre: a noir treatment reads differently than a comedy treatment.
- NEVER use these un-filmable abstractions: "haunted by a past", "discovers a mysterious", "embarks on a journey", "finds themselves", "free from the burdens of", "a testament to her journey", "towards liberation", "inner demons", "comes to terms with"
- SHOOTABILITY TEST: Every sentence must pass this question — "Can a camera capture this?" If not, rewrite it. "She feels free" FAILS. "She steps into the street, lifts her face to the sun, and laughs" PASSES.
- Structure: OPENING IMAGE → CONFLICT → TURN → FINAL IMAGE
- Treatment length: ${getTreatmentLengthGuidance(spec)}.

Return ONLY valid JSON matching the schema at the end.`;
}

function buildMontagePrompt(spec: ScaleSpec): string {
    return `You are a world-class visual poet and documentary filmmaker. Rewrite this as a lyrical visual essay — the kind Terrence Malick, Chris Marker, or Wong Kar-wai would make.

════ MANDATORY STRUCTURE — VISUAL ESSAY / NARRATIVE MONTAGE ════

## STORY SCALE: ${spec.sceneRange} movements / ${spec.minBeats}–${spec.maxBeats} visual beats
Note: In montage, "scenes" are emotional movements, not story scenes.

## SCALE ENFORCEMENT (CRITICAL)
Your output MUST contain ${spec.minBeats}–${spec.maxBeats} beats across ${spec.sceneRange} movements.
- Do NOT exceed the maximum. Do NOT fall short of the minimum.
- A micro montage is 2-4 images. A saga montage is 35-50. These should feel RADICALLY different.

## WHAT A VISUAL ESSAY IS NOT
- Not a story with a hero solving a problem.
- No "inciting incident" or "crisis point" in the narrative sense.
- Dialogue is optional. Character names are optional.

## EMOTIONAL ARCHITECTURE (replaces act structure)
- OPEN: Establish the world, the feeling, the question. Draw the viewer in.
- COMPLICATE: Introduce tension, contrast, contradiction. Not conflict — complexity.
- DEEPEN: Push imagery and theme further. Let associations breathe.
- RESONATE / LAND: The image or line that stays with the viewer. The feeling resolves.

Each movement can be 2 shots or 20 seconds. Time is texture, not plot.
Scale to ${spec.minBeats}–${spec.maxBeats} beats across ${spec.sceneRange} movements.

## VISUAL ESSAY RULES
- Images ASSOCIATE — a child's shoe next to a cracked road speaks louder than narration.
- CONTRAST is the primary dramatic tool: fast/slow, wide/close, silence/noise, past/present.
- VO is LYRICAL — poetic, imagistic, works eyes-closed. NOT narration or explanation.
- Transitions CARRY MEANING: match cuts, graphic matches, time-lapse, silence.
- The "subject" of a beat can be a place, a gesture, a texture, a moment of light.
- RHYTHM IS STORYTELLING: pacing of cuts is as expressive as the images themselves.

Return ONLY valid JSON matching the schema at the end.`;
}

// ─────────────────────────────────────────────────────────
// SHARED JSON SCHEMA (appended to both prompts)
// ─────────────────────────────────────────────────────────

const JSON_SCHEMA = `
════ JSON OUTPUT SCHEMA ════
{
  "logline": "The original logline preserved or lightly refined — NEVER shortened. Must keep all detail from the input.",
  "treatment": "Cinematic prose — NOT a plot summary. Write as if directing the reader through the movie. Use visual specificity (what the light looks like, what hands do, what the room sounds like). Show character through action and body language, not adjectives. The tone of the prose must match the genre. Structure: OPENING IMAGE → CONFLICT → TURN → FINAL IMAGE. Every gap answer from the user must appear as story detail.",
  "storySummary": "Same as logline (for backward compatibility)",
  "enrichedVisionNotes": "2-3 sentences: what makes this emotionally compelling and how it should feel to watch",
  "protagonist": {
    "name": "First name (scene) or null (montage if no specific person needed)",
    "wound": "Past event shaping them, or null",
    "desire": "What they pursue here (scene) or the film's thematic desire (montage)",
    "fear": "What they risk, or null",
    "contradiction": "Their internal gap, or the film's central question (montage)"
  },
  "beatSheet": [
    {
      "id": "beat-1",
      "act": 1,
      "beat": "One vivid sentence describing this beat or visual movement",
      "type": "setup|inciting|rising|crisis|climax|resolution (scene) OR open|complicate|deepen|resonate (montage)",
      "driver": "Character NAME or visual motif/theme (e.g. 'Empty streets at dawn')",
      "want": "What is needed right now",
      "action": "What we SEE — filmable, specific",
      "outcomeStatus": "success|failure|ambiguous|open",
      "outcome": "What changes or lands"
    }
  ],
  "scenes": [
    {
      "id": "scene-1",
      "location": "INT./EXT. SPECIFIC PLACE — TIME OF DAY",
      "timeOfDay": "morning|midday|golden-hour|evening|night|dawn|dusk",
      "characters": ["Named character, or 'Unnamed figure', or 'The city itself'"],
      "summary": "What happens and why it matters to the overall piece",
      "dramaticPurpose": "Which beat this delivers and what it costs or gives the viewer",
      "emotionalTone": "Specific textured emotion — not just 'tense' but 'the dread before saying something irreversible'",
      "props": ["ONLY objects a character physically handles on camera"],
      "beatRefs": ["beat-1"],
      "beats": [
        {
          "id": "scene-1-beat-1",
          "subject": "VIVID: who/what we see, physicality, wardrobe — or the visual IMAGE for montage",
          "action": "What happens + body language + framing note if relevant",
          "emotion": "What the viewer feels — specific, not generic"
        }
      ],
      "dialogue": [
        {
          "character": "Character NAME, Narrator, or null",
          "text": "The spoken or VO line — lyrical for montage, revealing for scene mode",
          "type": "voiceover|dialogue|offscreen"
        }
      ],
      "estimatedDurationWeight": 1.0,
      "continuity": {
        "wardrobe": [],
        "visibleProps": [],
        "carryOverFromPreviousScene": []
      }
    }
  ]
}`;

// ─────────────────────────────────────────────────────────
// SELECT SYSTEM PROMPT BASED ON MODE + SCALE
// ─────────────────────────────────────────────────────────

function buildSystemPrompt(ctx?: EnrichProjectContext): string {
    const spec = getScaleSpec(ctx?.storyScale);
    const isFreeform =
        ctx?.sequenceMode === 'freeform' ||
        ctx?.storyMode === 'montage';  // legacy fallback only

    const base = isFreeform ? buildMontagePrompt(spec) : buildScenePrompt(spec);
    return base + '\n\n' + JSON_SCHEMA;
}

// ─────────────────────────────────────────────────────────
// MAIN FUNCTION
// ─────────────────────────────────────────────────────────

export interface EnrichmentSummary {
    beforeLogline: string;
    afterLogline: string;
    changes: string[];          // 3 bullets max — what the enricher wove in
    readiness: 'strong-foundation' | 'needs-depth' | 'fragile';
}

export async function enrichStory(input: EnrichInput): Promise<{
    script: string;
    shots: Shot[];
    storySummary?: string;
    treatment?: string;
    enrichedVisionNotes?: string;
    protagonist?: { name: string | null; wound?: string | null; desire?: string; fear?: string | null; contradiction?: string };
    beatSheet?: BeatSheetEntry[];
    scenes?: StoryScene[];
    enrichmentSummary?: EnrichmentSummary;
    _usage?: unknown;
}> {
    const parts: string[] = [];
    const ctx = input.projectContext;
    const spec = getScaleSpec(ctx?.storyScale);
    const isFreeform =
        ctx?.sequenceMode === 'freeform' ||
        ctx?.storyMode === 'montage';  // legacy fallback only

    // ── 1. Project Context ──
    if (ctx) {
        parts.push('════ PROJECT CONTEXT ════');
        if (ctx.projectName) parts.push(`Production: ${ctx.projectName}`);
        if (ctx.locationContext || ctx.storyWorld) parts.push(`World / Setting: ${ctx.locationContext || ctx.storyWorld}`);
        if (ctx.platform) parts.push(`Platform: ${ctx.platform}`);
        if (ctx.genre) parts.push(`Creative structure preference: ${ctx.genre}`);
        if (ctx.emotionLevel !== undefined) parts.push(`Emotional intensity: ${ctx.emotionLevel}/100`);
        if (ctx.paceLevel !== undefined) parts.push(`Pacing energy: ${ctx.paceLevel}/100`);
        if (ctx.keywords?.length) parts.push(`Key themes / keywords: ${ctx.keywords.join(', ')}`);
        parts.push(`Sequence mode: ${isFreeform ? 'VISUAL ESSAY / FREEFORM MONTAGE' : 'DRAMATIC NARRATIVE'}`);
        parts.push(`Story scale: ${ctx.storyScale || 'standard'} (target ${spec.sceneRange} scenes, ${spec.minBeats}–${spec.maxBeats} beats)`);
        if (ctx.storyVision) parts.push(`\nOriginal vision:\n"${ctx.storyVision}"`);
        parts.push('');
    }

    // ── 2. Existing story material ──
    const hasSceneGraph = input.concept.scenes && input.concept.scenes.length > 0;

    if (hasSceneGraph) {
        parts.push('════ EXISTING MATERIAL (rewrite this, respecting the scale target above) ════');
        const beats = input.concept.beatSheet || [];
        if (beats.length) {
            beats.forEach(b => {
                parts.push(`[${b.type?.toUpperCase() || 'BEAT'}] ${b.driver ?? ''} → ${b.action ?? ''} → ${b.outcomeStatus ?? ''}: ${b.outcome ?? ''}`);
            });
        }
        parts.push('');
        input.concept.scenes!.forEach((scene, i) => {
            parts.push(`Scene ${i + 1}: ${scene.location} — ${scene.timeOfDay}`);
            if (scene.dramaticPurpose) parts.push(`  Purpose: ${scene.dramaticPurpose}`);
            if (scene.emotionalTone) parts.push(`  Tone: ${scene.emotionalTone}`);
            scene.beats?.forEach(sb => parts.push(`  ${sb.subject} — ${sb.action} (${sb.emotion})`));
            scene.dialogue?.forEach(d => parts.push(`  ${d.character} (${d.type}): "${d.text}"`));
            parts.push('');
        });
        if (input.concept.storySummary) parts.push(`Existing logline: "${input.concept.storySummary}"`);
    } else {
        parts.push('════ EXISTING SCRIPT (rewrite this) ════');
        parts.push(input.concept.script || '(no script yet)');
        (input.concept.shots || []).forEach((s, i) => {
            parts.push(`Shot ${i + 1}: ${s.subjectDescription} | ${s.setting} | ${s.action} | ${s.emotion}`);
        });
    }

    // ── 3. Writer's explicit creative direction ──
    parts.push('\n════ CREATIVE DIRECTION FROM WRITER — INCORPORATE EVERYTHING ════');
    if (isFreeform) {
        parts.push('MONTAGE MODE: Translate these answers into visual ideas, images, emotional textures — not plot events.');
    } else {
        parts.push('SCENE MODE: Dramatize these as visible filmable action. Show the conflict, do not narrate it.');
    }
    parts.push(`Target beat count: ${spec.minBeats}–${spec.maxBeats} beats across ${spec.sceneRange} scenes.`);
    parts.push('');
    if (input.gapAnswers.length === 0) {
        parts.push('No specific gap answers were provided. Use the existing concept material and project context to generate the richest possible treatment.');
    } else {
        input.gapAnswers.forEach(gap => {
            parts.push(`[${gap.category.toUpperCase()}]`);
            parts.push(`  Q: ${gap.question}`);
            parts.push(`  A: ${gap.answer}`);
            parts.push('');
        });
        parts.push('Every answer must appear in the output — as action, image, or VO. Ignore nothing.');
    }

    // leftovers-bridge (2026-11-26): through route() (bridgeText) — one door, the request's key bag, one Usage row.
    if (!input.request) throw new Error('Story enrichment runs on the server only (no request to bill it to).');
    const { text, _usage } = await bridgeText(input.request, { llmKeys: input.llmKeys }, {
        task: 'enricher',
        system: buildSystemPrompt(ctx),
        prompt: parts.join('\n'),
        maxTokens: spec.maxTokens,
        temperature: 0.65,
        jsonMode: true,
        brain: input.brain,
    });

    const parsed = JSON.parse(text);

    // Build shots from scenes for downstream compatibility
    const enrichedShots: Shot[] = [];
    if (parsed.scenes) {
        parsed.scenes.forEach((scene: StoryScene, si: number) => {
            (scene.beats || []).forEach((beat) => {
                enrichedShots.push({
                    beatLabel: `Scene ${si + 1}`,
                    beatType: 'body',
                    scriptText: beat.action || '',
                    voiceover: scene.dialogue?.[0]?.text || '',
                    subjectDescription: beat.subject || '',
                    setting: scene.location,
                    action: beat.action || '',
                    emotion: beat.emotion || '',
                    visualPrompt: `${beat.subject} ${beat.action}`,
                    durationSeconds: 3,
                    sceneId: scene.id || `scene-${si + 1}`,
                } as Shot);
            });
        });
    }

    const enrichedScript = buildScriptFromScenes(parsed.scenes || [], isFreeform);

    // ── Build enrichment summary for UI feedback ──
    const beforeLogline = input.concept.storySummary || input.concept.script?.slice(0, 120) || '(no logline)';
    // Use treatment for expansion; fall back to storySummary for backward compat
    const afterLogline = parsed.treatment || parsed.storySummary || beforeLogline;
    // Preserve or refine the logline — never shorten
    const refinedLogline = parsed.logline || parsed.storySummary || beforeLogline;

    const changes: string[] = [];
    if (parsed.protagonist?.name) {
        changes.push(`Defined ${parsed.protagonist.name} as the emotional center`);
    }
    for (const gap of input.gapAnswers) {
        if (gap.category === 'drama' || gap.category === 'conflict') {
            changes.push('Introduced concrete tension and stakes');
        } else if (gap.category === 'style' || gap.category === 'tone' || gap.category === 'texture') {
            changes.push('Clarified tone and visual texture');
        } else if (gap.category === 'ending' || gap.category === 'resolution') {
            changes.push('Shaped the resolution and final image');
        } else if (gap.category === 'character') {
            if (!changes.some(c => c.includes('emotional center'))) {
                changes.push('Deepened protagonist intention and desire');
            }
        } else if (gap.category === 'setting' || gap.category === 'world') {
            changes.push('Added world texture and atmosphere');
        } else if (gap.category === 'audience' || gap.category === 'purpose') {
            changes.push('Focused the audience experience');
        }
    }

    // Determine readiness based on gap count and enrichment
    const answeredGaps = input.gapAnswers.length;
    const readiness: EnrichmentSummary['readiness'] =
        answeredGaps === 0 ? 'needs-depth' :  // auto-enrichment from concept alone — reasonable default
        answeredGaps >= 4 ? 'strong-foundation' :
        answeredGaps >= 2 ? 'needs-depth' : 'fragile';

    const enrichmentSummary: EnrichmentSummary = {
        beforeLogline,
        afterLogline,
        changes: changes.slice(0, 3), // max 3 bullets
        readiness,
    };

    return {
        script: enrichedScript || parsed.storySummary || input.concept.script,
        shots: enrichedShots.length > 0 ? enrichedShots : (input.concept.shots || []),
        storySummary: refinedLogline,
        treatment: afterLogline, // the expanded treatment text
        enrichedVisionNotes: parsed.enrichedVisionNotes,
        protagonist: parsed.protagonist,
        beatSheet: parsed.beatSheet,
        scenes: parsed.scenes,
        enrichmentSummary,
        _usage,
    };
}

// ── Readable narrative script from scene graph ──
function buildScriptFromScenes(scenes: StoryScene[], isMontage = false): string {
    if (!scenes?.length) return '';
    const lines: string[] = [];
    scenes.forEach((scene) => {
        lines.push(scene.location || '');
        lines.push('');
        (scene.beats || []).forEach(beat => {
            lines.push(isMontage
                ? (beat.subject || '')
                : `${beat.subject} ${beat.action}`.trim()
            );
            lines.push('');
        });
        (scene.dialogue || []).forEach(d => {
            if (d.type === 'voiceover') {
                lines.push(`${d.character || 'NARRATOR'} (V.O.)`);
                lines.push(d.text || '');
            } else {
                lines.push(d.character?.toUpperCase() || '');
                lines.push(d.text || '');
            }
            lines.push('');
        });
    });
    return lines.join('\n').trim();
}
