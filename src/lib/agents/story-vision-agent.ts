/* ─── Story Town — Story Vision Agent (Gap Analyzer) ─── */
/* Mode-aware gap analysis — dramatic theory for scene mode, visual essay
   theory for montage mode. Reads the right source fields.
   
   v3.0 — Smarter pre-scanning, cinematic suggestions, readiness signal.
   "Vision Check should feel like the moment the idea becomes a story."     */

import type { AgentDefinition, AgentInput, AgentReport, Issue } from './types';
import type { StoryScale } from '@/lib/types';
import { bridgeText } from '@/lib/llm/bridge-text';

// ─────────────────────────────────────────────────────────
// PRE-SCANNER: Build "PARTIALLY ESTABLISHED" context
// ─────────────────────────────────────────────────────────

interface PartiallyEstablished {
    protagonist: { name?: string; hasIntention: boolean; hasTension: boolean };
    location: { names: string[]; hasWorldDetail: boolean };
    tone: { detected?: string; isExplicit: boolean };
    conflict: { hasConflict: boolean; hint?: string };
    ending: { hasEnding: boolean; hint?: string };
    audience: { hasPurpose: boolean; hint?: string };
}

/**
 * Scan concept data to identify what's partially established.
 * This prevents the LLM from flagging elements that exist at a surface level.
 * The LLM still decides if the DEEPER layer is missing.
 */
function buildPartiallyEstablished(input: AgentInput, storyVision?: string): PartiallyEstablished {
    const concept = input.concept;
    const scenes = concept.scenes || [];
    const summary = concept.storySummary || storyVision || '';
    const script = concept.screenplay || concept.script || '';
    const allText = `${summary}\n${script}`.toLowerCase();

    // ── Protagonist detection ──
    const charNames: string[] = [];
    for (const scene of scenes) {
        for (const ch of (scene.characters || [])) {
            const cleaned = ch.trim();
            // Filter out generic pronouns and descriptions
            if (cleaned.length > 1 && !/^(he|she|they|it|the|a|an)$/i.test(cleaned)) {
                charNames.push(cleaned);
            }
        }
    }
    // Also check storyVision for names (capitalized words that aren't common)
    const visionNames = (storyVision || '').match(/\b[A-Z][a-z]{2,}\b/g) || [];
    const commonWords = new Set(['The', 'This', 'That', 'When', 'After', 'Before', 'Their', 'From', 'With', 'Into', 'About']);
    const uniqueNames = [...new Set([...charNames, ...visionNames.filter(n => !commonWords.has(n))])];

    const hasIntention = /want|need|seek|hope|dream|find|search|meet|discover|escape|risk|fight|prove|save/i.test(allText);
    const hasTension = /but|however|risk|fear|against|despite|struggle|conflict|tension|doubt|uncertain|danger|lose|afraid|anxious/i.test(allText);

    // ── Location detection ──
    const locNames: string[] = [];
    for (const scene of scenes) {
        if (scene.location) locNames.push(scene.location);
    }
    const hasWorldDetail = scenes.some(s => 
        (s.emotionalTone && s.emotionalTone.length > 5) ||
        (s.props && s.props.length > 0) ||
        (s.timeOfDay && s.timeOfDay !== 'day')
    );

    // ── Tone detection ──
    const toneHints = scenes.map(s => s.emotionalTone).filter(Boolean);
    const detectedTone = toneHints.length > 0 ? toneHints[0] : undefined;
    const toneExplicit = /romantic|comedic|dramatic|thriller|horror|poetic|nostalgic|surreal|documentary|heartwarming|dark|gritty|whimsical/i.test(allText);

    // ── Conflict ──
    const hasConflict = hasTension || /conflict|obstacle|challenge|problem|fight|argue|break|lose|fail|betray|lie|secret|reveal/i.test(allText);
    const conflictHint = hasConflict ? allText.match(/(but|however|risk|despite|against)[^.!?]{5,50}/i)?.[0]?.trim() : undefined;

    // ── Ending ──
    const hasEnding = /end|resolve|final|conclude|return|leave|transform|change|realize|accept|let go|move on|together|apart/i.test(allText);
    const endingHint = hasEnding ? allText.match(/(finally|in the end|ultimately|realizes?|transforms?|returns?)[^.!?]{5,50}/i)?.[0]?.trim() : undefined;

    // ── Audience / Purpose ──
    const hasPurpose = /for|audience|viewer|make.*feel|inspire|convince|show|raise awareness|celebrate|honor|remember/i.test(allText);

    return {
        protagonist: { name: uniqueNames[0], hasIntention, hasTension },
        location: { names: locNames.length > 0 ? locNames : (storyVision?.match(/\b(in|at|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/g) || []).map(m => m.replace(/^(in|at|to)\s+/, '')), hasWorldDetail },
        tone: { detected: detectedTone, isExplicit: toneExplicit },
        conflict: { hasConflict, hint: conflictHint },
        ending: { hasEnding, hint: endingHint },
        audience: { hasPurpose },
    };
}

/**
 * Format PARTIALLY ESTABLISHED context for the LLM prompt.
 * Uses the "exists but may lack depth" framing to prevent false positives
 * without suppressing genuine gaps.
 */
function formatPartialContext(pe: PartiallyEstablished): string {
    const lines: string[] = ['── PARTIALLY ESTABLISHED ELEMENTS (exists at surface level — only flag if deeper layer is truly absent) ──'];

    // Protagonist
    if (pe.protagonist.name) {
        const depth: string[] = [];
        if (pe.protagonist.hasIntention) depth.push('intention detected');
        if (pe.protagonist.hasTension) depth.push('tension detected');
        lines.push(`• Protagonist name detected: "${pe.protagonist.name}" ${depth.length > 0 ? `(${depth.join(', ')})` : '— check if intention/desire/tension are clear'}`);
    }

    // Location
    if (pe.location.names.length > 0) {
        lines.push(`• Location(s) detected: ${pe.location.names.slice(0, 3).join(', ')} ${pe.location.hasWorldDetail ? '(has texture/detail)' : '— check if world is vivid enough'}`);
    }

    // Tone
    if (pe.tone.detected || pe.tone.isExplicit) {
        lines.push(`• Tone ${pe.tone.isExplicit ? 'explicitly stated' : 'implied'}: ${pe.tone.detected || 'genre language present'}`);
    }

    // Conflict
    if (pe.conflict.hasConflict) {
        lines.push(`• Conflict/tension detected${pe.conflict.hint ? `: "${pe.conflict.hint}"` : ''} — check if stakes are clear enough`);
    }

    // Ending
    if (pe.ending.hasEnding) {
        lines.push(`• Resolution/ending hinted${pe.ending.hint ? `: "${pe.ending.hint}"` : ''} — check if final image is clear`);
    }

    // Purpose
    if (pe.audience.hasPurpose) {
        lines.push('• Audience/purpose language detected');
    }

    if (lines.length === 1) {
        lines.push('• No elements pre-detected — all categories may need review');
    }

    lines.push('');
    lines.push('IMPORTANT: If a category shows as "detected" above, only flag it if the DEEPER creative layer is genuinely missing — not just because the answer is brief. A name without intention is still a gap. A location without atmosphere is still a gap. But a name WITH intention is NOT a gap.');

    return lines.join('\n');
}

// ─────────────────────────────────────────────────────────
// SUGGESTION QUALITY CONSTRAINT — appended to both prompts
// ─────────────────────────────────────────────────────────

const SUGGESTION_CONSTRAINT = `
## SUGGESTION QUALITY (CRITICAL)

Each suggestedAnswer MUST be:
- A single, specific, FILMABLE moment the user can visualize
- Visually concrete — describe what the camera SEES
- No explanation, no analysis, no summary
- No more than 2 sentences
- Written as if a director is pitching the moment to a DP

BAD: "the owner risks disappointment if the chemistry doesn't match his expectations, but gains hope if it does."
GOOD: "He's sketched her face from phone photos a hundred times. When he rounds the corner and sees her at the lamppost, she looks nothing like his drawings — and she's more beautiful."

BAD: "A romantic and poetic story emphasizing emotional vulnerability."
GOOD: "His hands shake as he holds out the sketchbook — she sees her own face on every page."`;

// ─────────────────────────────────────────────────────────
// READINESS SIGNAL — added to JSON schema
// ─────────────────────────────────────────────────────────

const READINESS_SCHEMA = `
  "storyReadiness": "strong-foundation | needs-depth | fragile — one of these three. strong-foundation = story has enough to generate well. needs-depth = will generate but may feel generic. fragile = key elements missing, will produce weak output."`;

// ─────────────────────────────────────────────────────────
// SCALE-AWARE GAP CATEGORIES
// ─────────────────────────────────────────────────────────

interface ScaleConfig {
    maxIssues: number;
    maxTokens: number;
    extraCategories: string;  // additional categories for longer formats
    scaleGuidance: string;    // calibration note for the LLM
}

const SCALE_CONFIGS: Record<string, ScaleConfig> = {
    micro: {
        maxIssues: 4,
        maxTokens: 1200,
        extraCategories: '',
        scaleGuidance: `STORY SCALE: MICRO (1-2 scenes, 2-4 beats)
This is a SHORT-FORM piece. Only flag essential gaps. A micro story needs:
- A clear subject (doesn't need a full character arc)
- One moment of tension or surprise
- A tone
Do NOT flag: antagonist, subplots, world rules, ending resolution, or audience. These are unnecessary for micro scale.`,
    },
    tight: {
        maxIssues: 5,
        maxTokens: 1500,
        extraCategories: '',
        scaleGuidance: `STORY SCALE: TIGHT (3-4 scenes, 4-8 beats)
This is compressed storytelling. Flag the core gaps only:
- Protagonist with clear desire
- One central conflict/tension
- Tone and setting
- A sense of where it ends
Do NOT flag: subplots, antagonist depth, world-building rules. Too short for those.`,
    },
    standard: {
        maxIssues: 6,
        maxTokens: 1800,
        extraCategories: '',
        scaleGuidance: `STORY SCALE: STANDARD (5-7 scenes, 8-16 beats)
Classic short-form narrative. Evaluate all 6 core categories.`,
    },
    extended: {
        maxIssues: 8,
        maxTokens: 2200,
        extraCategories: `
7. ANTAGONIST / OPPOSING FORCE (antagonist)
   - Who or what stands in the way? A longer story without opposition goes flat.
   - This can be a person, a system, an inner demon, or nature itself.

8. B-STORY / SUBPLOT (subplot)
   - Is there a secondary thread — a relationship, a parallel journey, a contrasting perspective?
   - Extended stories without B-stories feel one-dimensional.`,
        scaleGuidance: `STORY SCALE: EXTENDED (8-10 scenes, 15-22 beats)
This is a LONGER narrative that needs richer structure. In addition to the 6 core categories, also evaluate ANTAGONIST and SUBPLOT. An extended story without an opposing force or secondary thread will feel thin for its length.`,
    },
    epic: {
        maxIssues: 10,
        maxTokens: 2500,
        extraCategories: `
7. ANTAGONIST / OPPOSING FORCE (antagonist)
   - Who or what stands in the way? An epic without a worthy antagonist collapses.
   - Define: their motivation, their relationship to the protagonist, what makes them formidable.

8. B-STORY / SUBPLOT (subplot)
   - What secondary threads weave through? Romance while the main plot is war? Friendship while the arc is about ambition?
   - An epic without subplots will feel monolithic.

9. WORLD RULES / INTERNAL LOGIC (world-rules)
   - What are the rules of this world? What's possible and what isn't?
   - Epic stories create worlds — undefined rules lead to inconsistent generation.

10. THEMATIC PROGRESSION (theme)
    - What is the story REALLY about underneath the plot?
    - An epic needs a theme that deepens across acts — not just one idea stated once.`,
        scaleGuidance: `STORY SCALE: EPIC (12-15 scenes, 25-35 beats)
This is a MAJOR narrative requiring DEEP structural foundation. You MUST evaluate all 10 categories. An epic with only surface-level answers for protagonist and conflict will generate repetitive, flat scenes. Push for depth in every category.`,
    },
    saga: {
        maxIssues: 10,
        maxTokens: 2800,
        extraCategories: `
7. ANTAGONIST / OPPOSING FORCE (antagonist)
   - A saga demands a multi-dimensional antagonist — someone the audience almost agrees with.
   - Their arc should mirror or invert the protagonist's.

8. B-STORY / SUBPLOT (subplot)
   - Multiple subplots needed. Define at least 2 secondary threads.
   - How do they intersect with or comment on the main arc?

9. WORLD RULES / INTERNAL LOGIC (world-rules)
   - What are the governing rules of this world? Political, physical, social, supernatural?
   - A saga generates dozens of scenes — without rules, they'll contradict each other.

10. THEMATIC PROGRESSION (theme)
    - What is the central question the saga explores? How does the answer evolve across arcs?
    - Think: "Does power corrupt, or does it reveal?" — not "power is bad."`,
        scaleGuidance: `STORY SCALE: SAGA (18-25 scenes, 35-50 beats)
This is the LARGEST narrative form. You MUST evaluate all 10 categories with maximum rigor. A saga with vague foundations will generate hundreds of disconnected shots. Every category needs concrete, specific answers. Be thorough — this is the most important Vision Check run.`,
    },
};

function getScaleConfig(scale?: StoryScale): ScaleConfig {
    return (scale && SCALE_CONFIGS[scale]) ? SCALE_CONFIGS[scale] : SCALE_CONFIGS.standard;
}

const buildSceneSystemPrompt = (scaleConfig: ScaleConfig) => `You are a world-class creative development executive with deep knowledge of dramaturgy, storytelling theory, and screenplay craft. You are reviewing a story vision / pitch document.

# YOUR KNOWLEDGE BASE — THE MASTERS

You evaluate stories through the lens of:

**Aristotle's Poetics**: Unity of action (every beat must be necessary), reversal (peripeteia), recognition (anagnorisis), and catharsis. A story without a clear beginning-middle-end will feel shapeless.

**Joseph Campbell (Hero's Journey)**: Ordinary World → Call → Threshold → Tests → Ordeal → Reward → Return → Transformation. Even a 30-second video needs a character who crosses a threshold and is changed.

**Georges Polti (36 Dramatic Situations)**: Every story maps to one of 36 fundamental conflicts. If you can't identify which situation drives this story, the conflict is missing.

**Robert McKee (Story)**: Every scene must TURN. The "Gap" — the space between expectation and result — is what creates engagement. Progressive complications must escalate, never repeat at the same level.

**Blake Snyder (Save the Cat)**: Opening Image → Catalyst → Debate → Midpoint → All Is Lost → Finale → Final Image. The Final Image should mirror the Opening to show transformation.

**Dan Harmon (Story Circle)**: You → Need → Go → Search → Find → Take → Return → Change. Even in short-form: comfort zone → disruption → transformation → new normal.

# SCALE CONTEXT

${scaleConfig.scaleGuidance}

# YOUR JOB

Identify GAPS — things the creator hasn't clarified that will cause problems when generating the story, storyboard, and video.

IMPORTANT: You will be given a "PARTIALLY ESTABLISHED" section listing elements already detected in the story data. Do NOT flag a category as missing if it's already present at a meaningful level. Only flag it if the DEEPER creative layer is genuinely absent.

Evaluate these categories:

1. PROTAGONIST (character)
   - Is there a clear main character? Do we know their name, what they look like, what they want?
   - If a name is detected but desire/fear/wound is missing → flag as "needs depth" not "missing"

2. CONFLICT / STAKES (drama)
   - What does the character want? What's stopping them? Is there a turning point?
   - If tension language exists but no specific obstacle → flag as "needs clarity"

3. TONE / GENRE (style)
   - Is it funny, dramatic, documentary, surreal, heartwarming?
   - If tone is implied but not explicit → this is a LOWER priority gap

4. SETTING (world)
   - Where and when does this take place?
   - If location names exist but lack texture/atmosphere → flag as "needs texture"

5. ENDING (resolution)
   - How does the story end? Does the Final Image contrast the Opening?
   - Missing = the AI will generate a generic ending

6. AUDIENCE / PURPOSE (intent)
   - Who is this video for? What should they feel or do?
   - Missing = unfocused messaging
${scaleConfig.extraCategories}

Rules:
- Only flag categories that are genuinely MISSING or VAGUE at the deeper level
- If the vision clearly addresses a category, skip it
- For each gap, generate 1 SPECIFIC question — grounded in the story's actual content
- Confidence: 0.9+ = definitely missing, 0.7-0.9 = vague, <0.7 = don't report
- Maximum ${scaleConfig.maxIssues} issues
${SUGGESTION_CONSTRAINT}

Return ONLY valid JSON:
{
  "issues": [
    {
      "id": "gap-1",
      "severity": "warning",
      "category": "character",
      "description": "the owner exists but we don't know what he's risking — without personal stakes, his journey won't land",
      "confidence": 0.85,
      "question": "What is the owner afraid might happen when he meets Marie? What would make this meeting a failure for him?",
      "suggestedAnswers": [
        "He's sketched her face from phone photos a hundred times. When he sees her, she looks nothing like his drawings — and he panics that he's fallen for someone who doesn't exist.",
        "He rehearsed his opening line in the mirror all morning. But when she smiles at him from across the street, he forgets every word.",
        "He brought a gift — a watercolor of Tarifa's rooftops painted from Google Street View. If she doesn't like it, he'll know the whole trip was a fantasy."
      ]
    }
  ],
  "summary": "X of Y elements are complete. Z gaps need clarification.",
  "completenessScore": 0.0,
${READINESS_SCHEMA}
}`;

// ─────────────────────────────────────────────────────────
// SYSTEM PROMPT — VISUAL ESSAY / NARRATIVE MONTAGE MODE
// ─────────────────────────────────────────────────────────
const MONTAGE_SYSTEM_PROMPT = `You are a world-class visual development executive specializing in lyrical documentary, music video, and visual essay filmmaking. You are reviewing a mood film / visual essay concept.

# YOUR REFERENCE FRAMEWORK — VISUAL ESSAY MASTERS

You evaluate through the lens of:

**Chris Marker (La Jetée, Sans Soleil)**: Voice-over creates a subjective consciousness. Images evoke memory and time. The question matters more than the answer.

**Terrence Malick**: Nature as interiority. Images as impressions. The camera follows feeling, not plot. Whispered VO externalizes consciousness.

**Chantal Akerman**: The power of duration. Everyday routines reveal the extraordinary. Silence IS meaningful.

**Music Video Craft (Fincher, Jonze, Glazer)**: Image and rhythm locked together. Editing IS the emotion. Contrast between audio and visual creates meaning.

**Agnes Varda**: The gaze is a moral act. Who and what we point a camera at is a statement. Curiosity over judgment.

# YOUR JOB

Identify GAPS that will cause problems when generating a visual essay.

IMPORTANT: You will be given a "PARTIALLY ESTABLISHED" section listing elements already detected. Do NOT flag a category as missing if it's already present at a meaningful level.

Note: protagonist, linear conflict, and plot resolution are NOT required for this form. Evaluate these 6 categories:

1. VISUAL CONCEPT / CENTRAL IMAGE
   - Is there a specific visual world, motif, or recurring image anchoring the film?

2. EMOTIONAL JOURNEY (replaces conflict)
   - What emotion does the viewer arrive with and leave with?
   - Is there an emotional arc: open → complicate → resonate?

3. TONE / TEXTURE (style)
   - Is the palette warm/cool, slow/kinetic, intimate/epic, silent/noisy?

4. WORLD / SETTING
   - Where does this take place? What does this world look, smell, sound like?

5. VOICE-OVER / AUDIO CONCEPT
   - Is there narration, music, ambient sound, or silence?

6. CORE QUESTION / THEMATIC TENSION
   - Every great visual essay poses a question or explores a tension

Rules:
- Do NOT flag missing protagonist, conflict-as-drama, or climax/resolution
- Only flag what is genuinely missing or unclear for THIS form
- Maximum 6 issues
${SUGGESTION_CONSTRAINT}

Return ONLY valid JSON matching this structure:
{
  "issues": [
    {
      "id": "gap-1",
      "severity": "warning",
      "category": "visual-concept",
      "description": "No central visual motif defined — images will feel disconnected without a recurring anchor",
      "confidence": 0.90,
      "question": "What is the one image or texture this film keeps returning to?",
      "suggestedAnswers": [
        "A pair of hands — first gripping a steering wheel at dawn, then opening to catch rain, finally resting on a sleeping child's back.",
        "Empty café tables before the first customer arrives. The chairs still pushed in, the light still blue.",
        "The shadow of a bicycle moving across a wall — never the rider, just the shadow."
      ]
    }
  ],
  "summary": "X of 6 elements are complete. Y gaps need clarification.",
  "completenessScore": 0.0,
${READINESS_SCHEMA}
}`;

// ─────────────────────────────────────────────────────────
// MAIN FUNCTION
// ─────────────────────────────────────────────────────────

async function runVisionCheck(input: AgentInput): Promise<AgentReport> {
    const startTime = Date.now();

    // ── Detect sequence mode from the concept ──
    const conceptAny = input.concept as unknown as Record<string, unknown>;
    const sequenceMode = conceptAny.sequenceMode as string | undefined;
    const legacyStoryMode = conceptAny.storyMode as string | undefined;
    const storyScale = conceptAny.storyScale as StoryScale | undefined;
    const isFreeform = sequenceMode === 'freeform' || legacyStoryMode === 'montage';
    const scaleConfig = getScaleConfig(storyScale);

    // ── Pre-scan for partially established elements ──
    const storyVision = (conceptAny.storyVision as string) || (conceptAny.storySummary as string) || '';
    const partialContext = buildPartiallyEstablished(input, storyVision);
    const partialSection = formatPartialContext(partialContext);

    // ── Build vision context from the BEST available sources ──
    const parts: string[] = [];

    // 0. Partially established elements (pre-scanned)
    parts.push(partialSection);

    // 1. The user's original story summary (logline) — highest priority
    if (input.concept.storySummary) {
        parts.push('── STORY SUMMARY / LOGLINE ──');
        parts.push(input.concept.storySummary);
    }

    // 1b. Story vision from the creative brief (if separate from summary)
    if (storyVision && storyVision !== input.concept.storySummary) {
        parts.push('\n── ORIGINAL CREATIVE BRIEF ──');
        parts.push(storyVision);
    }

    // 2. Scene graph summaries (enriched story data)
    if (input.concept.scenes && input.concept.scenes.length > 0) {
        parts.push('\n── SCENE STRUCTURE ──');
        input.concept.scenes.forEach((scene, i) => {
            parts.push(`Scene ${i + 1}: ${scene.location} — ${scene.timeOfDay}`);
            if (scene.summary) parts.push(`  Summary: ${scene.summary}`);
            if (scene.dramaticPurpose) parts.push(`  Purpose: ${scene.dramaticPurpose}`);
            if (scene.emotionalTone) parts.push(`  Tone: ${scene.emotionalTone}`);
            if (scene.characters?.length) parts.push(`  Characters: ${scene.characters.join(', ')}`);
        });
    }

    // 3. Beat sheet (story structure)
    if (input.concept.beatSheet && input.concept.beatSheet.length > 0) {
        parts.push('\n── BEAT SHEET ──');
        input.concept.beatSheet.forEach(b => {
            parts.push(`[${b.type}] ${b.driver ?? ''} → ${b.want ?? ''} → ${b.action ?? ''}`);
        });
    }

    // 4. Screenplay (only if no scene graph)
    if (!input.concept.scenes?.length && input.concept.screenplay) {
        parts.push('\n── SCREENPLAY ──');
        parts.push(input.concept.screenplay.slice(0, 2000));
    }

    // 5. Shot descriptions as additional context
    if (input.shots.length > 0) {
        parts.push('\n── SHOT DESCRIPTIONS ──');
        input.shots.slice(0, 8).forEach((s, i) => {
            parts.push(`Shot ${i + 1}: ${s.subjectDescription} — ${s.setting} — ${s.action}`);
        });
    }

    // 6. Legacy fallback
    if (parts.length <= 1 && input.concept.script) {
        parts.push('── STORY VISION ──');
        parts.push(input.concept.script.slice(0, 2000));
    }

    const content = parts.join('\n') || '(No story vision provided yet)';

    const systemPrompt = isFreeform ? MONTAGE_SYSTEM_PROMPT : buildSceneSystemPrompt(scaleConfig);

    // leftovers-bridge (2026-11-26): through route() (bridgeText) — one door, the request's key bag, one Usage row.
    if (!input.request) throw new Error('The story vision check runs on the server only (no request to bill it to).');
    const { text } = await bridgeText(input.request, { llmKeys: input.llmKeys }, {
        task: 'vision-analyzer',
        system: systemPrompt,
        prompt: `SEQUENCE MODE: ${isFreeform ? 'VISUAL ESSAY / FREEFORM MONTAGE' : 'DRAMATIC NARRATIVE (scene-based)'}\nSTORY SCALE: ${storyScale || 'standard'}\n\n${content}`,
        maxTokens: scaleConfig.maxTokens,
        temperature: 0.3,
        jsonMode: true,
    });

    const parsed = JSON.parse(text);
    const tokenCost = 0; // ponytail: no reader outside this file; the real tokens + cost are on the Usage row (bridgeText)

    // Map raw output to typed Issues
    const issues: Issue[] = (parsed.issues || []).map((raw: Record<string, unknown>): Issue => ({
        id: String(raw.id || `gap-${Math.random().toString(36).slice(2, 8)}`),
        severity: (raw.severity as Issue['severity']) || 'warning',
        category: (raw.category as Issue['category']) || 'character',
        description: String(raw.description || ''),
        confidence: Number(raw.confidence || 0.8),
        evidence: [],
        targetIds: [],
        suggestedOps: raw.question ? [{
            type: 'patch_prompt' as const,
            targetId: 'story-vision',
            description: String(raw.question),
            payload: {
                question: raw.question,
                suggestedAnswers: raw.suggestedAnswers || [],
            },
            reversible: true,
        }] : [],
    }));

    return {
        agentName: 'story-vision',
        agentVersion: '3.0.0',
        issues,
        summary: String(parsed.summary || `Found ${issues.length} gap(s)`),
        runDurationMs: Date.now() - startTime,
        tokenCost,
        // Pass through extra fields for the UI
        ...(parsed.storyReadiness ? { storyReadiness: parsed.storyReadiness } : {}),
        ...(parsed.completenessScore !== undefined ? { completenessScore: parsed.completenessScore } : {}),
    };
}

export const storyVisionAgent: AgentDefinition = {
    name: 'story-vision',
    version: '3.1.0',
    description: 'Scale-aware, mode-aware dev executive. Micro stories get 4 essential questions; epics get 10 including antagonist, subplots, world rules, theme.',

    budget: {
        maxTokens: 2800, // saga max — actual per-call is dynamically set by scaleConfig
        maxCostUSD: 0.06,
        maxDurationMs: 30000,
    },

    stopConditions: {
        maxIssues: 10, // saga max — actual per-call is dynamically set
        confidenceThreshold: 0.7,
    },

    run: runVisionCheck,
};
