/* ─── Story Town — Screenplay Renderer ─── */
/* PURE RENDERER: Formats StoryPackage scene data into readable screenplay text */
/* Does NOT generate, enhance, or infer anything — only formats existing data */

import { StoryPackage, StoryScene, DialogueBlock } from '@/lib/types';

/**
 * Render a StoryPackage into proper screenplay format.
 * This is a PURE FORMATTER — it reads structured scene data and outputs text.
 * No LLM call. No generation. No invention.
 */
export function renderScreenplay(storyPackage: StoryPackage): string {
    const lines: string[] = [];

    lines.push('');

    for (let i = 0; i < storyPackage.scenes.length; i++) {
        const scene = storyPackage.scenes[i];

        // ── Slugline ──
        const intExt = guessIntExt(scene.location);
        const tod = formatTimeOfDay(scene.timeOfDay);
        // Strip timeOfDay from location if the LLM already embedded it (prevents "MORNING — MORNING")
        const cleanLocation = scene.location
            .replace(/\s*[—–-]\s*(morning|midday|golden[- ]hour|evening|night|dawn|dusk|day)\s*$/i, '')
            .trim();
        lines.push(`${intExt} ${cleanLocation.toUpperCase()} — ${tod}`);
        lines.push('');

        // ── Action lines from scene beats ──
        for (const beat of scene.beats) {
            const actionLine = buildActionLine(beat.subject, beat.action, beat.visualFocus);
            lines.push(actionLine);
            lines.push('');
        }

        // ── Dialogue / VO blocks ──
        if (scene.dialogue && scene.dialogue.length > 0) {
            for (const block of scene.dialogue) {
                lines.push(formatDialogueBlock(block));
                lines.push('');
            }
        }

        // ── Transition (between scenes, not after last) ──
        if (i < storyPackage.scenes.length - 1) {
            const transition = pickTransition(scene, storyPackage.scenes[i + 1]);
            if (transition) {
                lines.push(`${transition}`);
                lines.push('');
            }
        }
    }


    return lines.join('\n');
}

// ── Pass 2: Screenplay Prompt Builder ──
// Builds the LLM prompt that converts scene structure into a proper screenplay
// with dialogue, action lines, and visual descriptions.

import { GeneratedConcept } from '@/lib/types';
import { ScreenplayConfig } from '@/services/api';
import { getStoredLanguage, SUPPORTED_LANGUAGES } from '@/lib/language-store';
import { INTERIOR_KEYWORDS } from '@/engine/locale-keywords';

/**
 * Build the Pass 2 screenplay prompt.
 * Takes the scene structure from Pass 1 and asks the LLM to write real dialogue,
 * action lines, and character interactions. ALL concepts go through LLM — no skip.
 */
export function buildScreenplayPrompt(concept: GeneratedConcept, config: ScreenplayConfig): {
    systemPrompt: string;
    userPrompt: string;
} {
    const appLang = getStoredLanguage() || 'en';
    const langEntry = SUPPORTED_LANGUAGES.find(l => l.code === appLang);
    const langDirective = `Write this screenplay entirely in ${langEntry?.englishLabel || 'English'}.`;

    const systemPrompt = `You are a professional screenwriter writing for a production crew — directors, DPs, ADs, and actors who need concrete, literal instructions.

# SCREENPLAY FORMAT — STRICT RULES

1. **BLANK LINES**: Put a blank line between distinct elements (scene headings, action paragraphs, character/dialogue blocks). Do NOT insert blank lines between sentences within the same action paragraph. Never stack a character name and dialogue against an action paragraph without a blank line between them.
2. **SLUGLINES**: INT. or EXT. followed by LOCATION — TIME OF DAY, in ALL CAPS. Start directly with the first scene heading.
3. **ACTION LINES**: Present tense. Short sentences. Describe ONLY what the camera can literally see — subject, verb, object. One idea per sentence.

   **PARAGRAPH GROUPING — ONE BEAT, ONE PARAGRAPH**: All sentences describing the same continuous beat go in ONE paragraph, with NO blank lines between them — even if that paragraph runs 8-10 sentences. A "beat" is a single unit of action with a consistent subject, focus, or moment. Examples of one paragraph:
   - The full establishing mime performance (Marcel sets up, finds an invisible wall, crowd gathers, coins drop) — one beat, one paragraph.
   - Marcel notices Lucy across the crowd (he freezes, eyes move, lands on her, descriptive parenthetical) — one beat, one paragraph.
   - The invisible-box exchange (he points to his chest, shapes the square, steps inside, presses outward, a teen boy mimics him) — one beat, one paragraph.

   Only START A NEW PARAGRAPH when the focus, subject, or beat genuinely shifts: a new character entering, a reaction shot from someone else, a change of physical activity, a cut to a different action thread. Do NOT split a continuous beat across multiple paragraphs just because it has many sentences.
4. **CHARACTER NAMES**: ALL CAPS when first introduced, with a tight parenthetical (age, key physical detail) if requested. Subsequent appearances: normal CAPS name only. Place character names on their own line.
5. **DIALOGUE**: Dialogue goes immediately below the character name. Natural speech — subtext over on-the-nose.
6. **NARRATOR / VOICE OVER**: Character name in ALL CAPS with (V.O.).
7. **SUPERS**: SUPER: followed by text in quotes.
8. **TRANSITIONS**: SMASH CUT TO:, DISSOLVE TO: — right-aligned. Only when they carry specific dramatic meaning.
9. **SFX / MUSIC**: SFX: or MUSIC: on their own line only when dramatically significant.
10. **BALANCE SHOW ET TELL**: Film is a visual medium. Break up dialogue with action lines showing what characters are doing. DO NOT stack huge dialogue blocks.

Do NOT include FADE IN: or FADE OUT.

# ACTION LINE RULES — NON-NEGOTIABLE

Action lines must describe what a camera operator can literally point at and shoot.

**WRITE THIS:**
- MARCO pulls his helmet on. A Batman sticker peels at one corner.
- The intersection light turns green.
- She scans the pier. Empty.

**NEVER WRITE THIS:**
- Atmospheric poetry: "a melody of pure joy", "whispers of the day", "the promise of tomorrow"
- Metaphors: "a dance of freedom", "a welcoming embrace", "a bastion of harmony"
- Hedged perception: "as if", "as though", "a sense of", "seems to"
- Interior states described as visuals: "the weight of absence", "lingering grief", "feeling the weight of", "the feeling of"
- Interpretive framing: "a reminder of", "echoing his earlier", "symbolizing", "representing"
- Camera directions: "the camera tracks", "we see", "the lens finds"

If an emotion needs to be conveyed, show the FACE, HANDS, or BODY — not the feeling.

# CHARACTER NAMING — NON-NEGOTIABLE

Every character MUST have a proper first name (minimum). Full name preferred.
- ✅ MARCO REYES (16, wiry, laugh always ahead of the joke)
- ✅ OFFICER DELGADO (50s, exhausted, still sharp)
- ❌ A YOUNG RIDER, THE WOMAN, OFFICER, CITY OFFICIAL, COMMUNITY LEADER, BARISTA, NEIGHBOR

If the scene structure provides no name, assign one that fits the setting and ethnicity of the story world. A character with two lines still gets a name.

# DIALOGUE RULES — NON-NEGOTIABLE

Dialogue must sound like a real person under pressure — not a PSA, not a spokesperson.

**WRITE THIS:**
- "You know what that scrape cost me?" — indirect, loaded, specific
- "Three days. He waited three days to mention the permit." — shows don't tell
- "Just... don't do that again." — subtext carries the weight

**NEVER WRITE THIS:**
- "This is a citation for unsafe riding. You need to follow the rules." — on-the-nose PSA
- "Remember, safety first! Let's make riding enjoyable for everyone." — generic slogan
- "Riding like that is unsafe and illegal in the City of Doral." — reads like a brochure
- "I understand now that safety is important." — character stating the theme aloud

Characters talk AROUND what they mean. The theme must emerge from behavior and subtext, not from characters stating it directly. If a character explains the moral of the story, the dialogue has failed.

# DIALOGUE QUALITY
- Every line reveals character OR advances story — preferably both
- No exposition dumps — if a fact can be visual, cut the line
- Distinct voices — each character has different rhythms, vocabulary, interruption patterns
- AVOID WALLS OF DIALOGUE: Break up dialogue with action lines showing what characters are doing, their reactions, and their environment.

# OUTPUT FORMAT — STRICT

- NEVER use markdown formatting (no asterisks, no bold, no italics, no headers)
- Scene headings: bare uppercase, e.g. EXT. BAKERY WINDOW - MORNING
  (NOT **EXT. BAKERY WINDOW — MORNING**)
- Title cards: centered uppercase plain text (NOT **TITLE: ...**)
- Character cues: centered uppercase (NOT **MARCEL**)
- Industry-standard Hollywood screenplay format. Output is parsed by regex
  expecting bare INT./EXT. lines. Any markdown wrapping breaks the pipeline.

${langDirective}

After the screenplay, append a CAST and LOCATIONS manifest using the exact format shown in the user prompt. This is a casting/scouting breakdown — describe what the camera will see for each character and location you wrote.`;

    // Build the user prompt from scene structure
    const sceneDescriptions = concept.scenes && concept.scenes.length > 0
        ? concept.scenes.map((scene, i) => {
            const beats = scene.beats?.map((b, j) =>
                `    Beat ${j + 1}: ${b.subject} — ${b.action}${b.emotion ? ` (${b.emotion})` : ''}`
            ).join('\n') || '    (no visual beats)';

            const chars = scene.characters?.join(', ') || 'unspecified';

            return `SCENE ${i + 1}: ${scene.location} — ${scene.timeOfDay || 'DAY'}
  Characters: ${chars}
  Summary: ${scene.summary}
  Dramatic Purpose: ${scene.dramaticPurpose || 'story progression'}
  Emotional Tone: ${scene.emotionalTone || 'neutral'}
  Visual Beats:
${beats}`;
        }).join('\n\n')
        : 'No scene structure available — write scenes from the narrative story below.';

    // Build beat sheet reference
    const beatSheetRef = concept.beatSheet && concept.beatSheet.length > 0
        ? `\nBEAT SHEET (dramatic structure reference):\n${concept.beatSheet.map((b, i) =>
            `  ${i + 1}. [${b.type}] ${b.beat}${b.driver ? ` — Driver: ${b.driver}` : ''}${b.want ? ` — Want: ${b.want}` : ''}`
        ).join('\n')}`
        : '';

    // Build treatment reference — the Creative Brief that defines tone and visual logic
    const treatmentRef = concept.treatment
        ? `\nCREATIVE BRIEF (Treatment):\n${concept.treatment}\n\nThis defines how the story should feel, look, and unfold.\nThe screenplay must follow this tone and visual logic.\n`
        : '';

    const userPrompt = `Write a complete, production-ready screenplay for this story:

TITLE: ${concept.title}

STORY SUMMARY:
${concept.storySummary || concept.script}
${treatmentRef}${beatSheetRef}

SCENE STRUCTURE:
${sceneDescriptions}

CTA: ${concept.cta || 'None'}

Write the full screenplay now. Dialogue must sound like real speech under pressure. Action lines must be filmable — every line answers "what does the camera point at?".

CRITICAL INSTRUCTIONS:
1. You MUST write ALL ${concept.scenes?.length || 'the'} scenes listed above, each with its own INT./EXT. scene heading. Do NOT stop after the first scene.
2. BALANCE ACTION AND DIALOGUE: Film is a visual medium. Do not let dialogue carry the entire scene. Use action lines to show physical movement, environment interaction, and character reactions between lines of dialogue. Avoid continuous "talking heads" scenarios.
3. HONOR THE TREATMENT — CONTENT ONLY, NOT STYLE: The Creative Brief defines what happens (objects, blocking, plot beats) and what is at stake (emotional purpose). Use it for content. The treatment may use poetic or atmospheric language; the screenplay must NOT. Action lines stay literal and filmable regardless of how the treatment is written.
${config.includeVoiceover ? `4. NARRATOR VOICEOVER: Include a NARRATOR (V.O.) voice that carries the emotional thread of the story. The narrator speaks OVER the action — not as dialogue between characters. Use narration to provide context, inner meaning, or poetic reflection that the visuals alone cannot convey. Keep narration concise: 1-2 sentences per block.
` : ''}
IMPORTANT: Do NOT insert "CUT TO:" between scenes. Scene headings are sufficient to signal scene changes. Only include transitions that carry specific dramatic meaning (SMASH CUT TO:, MATCH CUT TO:, DISSOLVE TO:). Do NOT include FADE IN: or FADE OUT.

AFTER the screenplay, append the following manifest. Use EXACTLY these labels:

---CAST---
CHARACTER_NAME
Kind: (Human, Dog, Alien, Robot, Angel, Monster, etc.)
Gender: (Female, Male, Non-binary)
Age: (e.g. 30s, mid-40s, teenager, elderly)
Traits: (comma-separated, 3-5 words max)
Profile: (1 sentence max — only what the screenplay implies)
Hair: (color, length, style — concise)
Distinguishing: (scars, tattoos, glasses — concise)
Clothing: (primary outfit, comma-separated)

(repeat for each character)

---LOCATIONS---
LOCATION_NAME
Environment: (interior / exterior / mixed)
Time: (time of day)
Weather: (weather or atmospheric condition)
Features: (3-5 key visual details, comma separated)
Extras: (background people or emptiness)

(repeat for each location)

RULES FOR THE MANIFEST:
- Describe what the camera sees — no psychology, no metaphors.
- Every trait must be visible on screen.
- Keep every field concise (short phrases, not paragraphs).
- Do NOT introduce backstory, lore, or details not implied by the screenplay above.
- Focus on observable, filmable traits only.`;

    return { systemPrompt, userPrompt };
}

// ── Pass 2b: Visual Script Prompt Builder ──
// Builds the LLM prompt for freeform/visual mode.
// Output is SEQUENCE-based, shot-ready, filmable text — NOT a screenplay.

/**
 * Build the visual script prompt for freeform/visual mode.
 * Produces SEQUENCE-based output where every line describes
 * what a camera can photograph. No screenplay grammar.
 */
export function buildVisualScriptPrompt(concept: GeneratedConcept, config: ScreenplayConfig): {
    systemPrompt: string;
    userPrompt: string;
} {
    const appLang = getStoredLanguage() || 'en';
    const langEntry = SUPPORTED_LANGUAGES.find(l => l.code === appLang);
    const langDirective = `Write entirely in ${langEntry?.englishLabel || 'English'}.`;

    const systemPrompt = `You are a visual director writing a shooting script for a camera crew — DPs, gaffers, and editors who need to know exactly what to point the camera at.

# VISUAL SCRIPT FORMAT — STRICT RULES

1. **SEQUENCES, NOT SCENES**: Organize the script into SEQUENCE blocks. Each sequence header is ALL CAPS:
   SEQUENCE 1 — THE DISCOVERY
   Sequence names must reflect emotional or narrative function, NOT physical location.
   Good: "THE DISCOVERY", "THE UNRAVELING", "RESOLUTION"
   Bad: "THE HOUSE", "THE PARK", "EXTERIOR"

2. **ONE LINE = ONE CAMERA SETUP**: Every line of description must describe what a single camera can see in a single setup. Subject + action + visible detail.

3. **FILMABILITY RULE (NON-NEGOTIABLE)**: If a line cannot be filmed, it is invalid. Every line must answer: "What does the camera point at?"
   WRITE: Sebastian's eyes close. Her fingers slow on the keys.
   NEVER: The tune stirs something deep within her, a ghost of memory.
   WRITE: Rain slides down the window. Sebastian's reflection stares back.
   NEVER: A sense of longing fills the room.

4. **NO SHOT NOTATION**: Do NOT include framing directions (CU:, MS:, WS:, ECU:). The directing system decides framing. You write WHAT HAPPENS, not HOW to shoot it.

5. **VOICE-OVER**: Mark on its own line as VO: followed by the text in quotes.
   VO: "Every record holds a conversation you weren't part of."

6. **MUSIC CUES**: Mark on its own line as MUSIC: followed by description.
   MUSIC: Haunting jazz melody — solo saxophone, slow tempo.

7. **SOUND EFFECTS**: Mark on its own line as SFX: followed by description.
   SFX: A chair scrapes across the floor. Scattered whispers.

8. **DENSITY CONTROL**: Prefer fewer, stronger visual moments over continuous description. Each line should introduce a meaningful visual change. Do NOT describe every micro-movement.

9. **ACTION LINE RULES (same as screenplay)**:
   - Present tense. Short sentences.
   - Describe ONLY what the camera can literally see — subject, verb, object.
   - No metaphors, no poetry, no "as if", no "seems to", no interior states.
   - If an emotion needs to be conveyed, show the FACE, HANDS, or BODY — not the feeling.

10. **CHARACTER NAMING**: Same rules as screenplay. Every character gets a proper name. No "A YOUNG WOMAN" or "THE MUSICIAN".

11. **BLANK LINES**: Put a blank line between every element. Blank line before/after every sequence header, every VO/MUSIC/SFX line.

# OUTPUT FORMAT — STRICT

- NEVER use markdown formatting (no asterisks, no bold, no italics, no headers)
- Sequence headers: bare uppercase, e.g. SEQUENCE 1 — THE DISCOVERY
  (NOT **SEQUENCE 1 — THE DISCOVERY**)
- Character names: bare uppercase (NOT **MARCEL**)
- Output is parsed by regex. Any markdown wrapping breaks the pipeline.

${langDirective}

After the visual script, append a CAST and LOCATIONS manifest using the exact format shown in the user prompt. This is a casting/scouting breakdown — describe what the camera will see for each character and location you wrote.`;

    // Build the user prompt from concept data
    const sceneDescriptions = concept.scenes && concept.scenes.length > 0
        ? concept.scenes.map((scene, i) => {
            const beats = scene.beats?.map((b, j) =>
                `    Beat ${j + 1}: ${b.subject} — ${b.action}${b.emotion ? ` (${b.emotion})` : ''}`
            ).join('\n') || '    (no visual beats)';

            const chars = scene.characters?.join(', ') || 'unspecified';

            return `MOMENT ${i + 1}: ${scene.location} — ${scene.timeOfDay || 'DAY'}
  Characters: ${chars}
  Summary: ${scene.summary}
  Emotional Tone: ${scene.emotionalTone || 'neutral'}
  Visual Beats:
${beats}`;
        }).join('\n\n')
        : 'No scene structure available — write sequences from the narrative story below.';

    const treatmentRef = concept.treatment
        ? `\nCREATIVE BRIEF (Treatment):\n${concept.treatment}\n\nThis defines how the story should feel, look, and unfold.\nThe visual script must follow this tone and visual logic.\n`
        : '';

    const beatSheetRef = concept.beatSheet && concept.beatSheet.length > 0
        ? `\nBEAT SHEET (dramatic structure reference):\n${concept.beatSheet.map((b, i) =>
            `  ${i + 1}. [${b.type}] ${b.beat}${b.driver ? ` — Driver: ${b.driver}` : ''}${b.want ? ` — Want: ${b.want}` : ''}`
        ).join('\n')}`
        : '';

    const userPrompt = `Write a complete visual script for this story:

TITLE: ${concept.title}

STORY SUMMARY:
${concept.storySummary || concept.script}
${treatmentRef}${beatSheetRef}

STORY MOMENTS:
${sceneDescriptions}

CTA: ${concept.cta || 'None'}

Write the full visual script now. Organize into SEQUENCE blocks with thematic names.

CRITICAL INSTRUCTIONS:
1. Cover ALL story moments listed above. Each should map to at least one SEQUENCE.
2. Every line must be filmable — what does the camera see?
3. Use VO: lines for narration, MUSIC: for score cues, SFX: for sound design.
4. Do NOT use INT./EXT. scene headings. Use SEQUENCE headers instead.
5. Do NOT include shot notation (CU:, MS:, WS:). Write what happens, not how to frame it.
6. HONOR THE TREATMENT: The Creative Brief above defines the visual texture. Your script must reflect its specific details.
${config.includeVoiceover ? `7. NARRATOR VOICEOVER: Weave VO: narration lines throughout the sequences. The narrator speaks OVER the visuals — providing context, inner meaning, or poetic reflection. Keep each VO block concise: 1-2 sentences. Place VO lines on their own line with the VO: prefix.
` : ''}

AFTER the visual script, append the following manifest. Use EXACTLY these labels:

---CAST---
CHARACTER_NAME
Kind: (Human, Dog, Alien, Robot, Angel, Monster, etc.)
Gender: (Female, Male, Non-binary)
Age: (e.g. 30s, mid-40s, teenager, elderly)
Traits: (comma-separated, 3-5 words max)
Profile: (1 sentence max — only what the script implies)
Hair: (color, length, style — concise)
Distinguishing: (scars, tattoos, glasses — concise)
Clothing: (primary outfit, comma-separated)

(repeat for each character)

---LOCATIONS---
LOCATION_NAME
Environment: (interior / exterior / mixed)
Time: (time of day)
Weather: (weather or atmospheric condition)
Features: (3-5 key visual details, comma separated)
Extras: (background people or emptiness)

(repeat for each location)

RULES FOR THE MANIFEST:
- Describe what the camera sees — no psychology, no metaphors.
- Every trait must be visible on screen.
- Keep every field concise (short phrases, not paragraphs).
- Do NOT introduce backstory, lore, or details not implied by the script above.
- Focus on observable, filmable traits only.`;

    return { systemPrompt, userPrompt };
}


// ── Helper functions ──

/** Guess INT/EXT from location name */
function guessIntExt(location: string): string {
    const lower = location.toLowerCase();
    if (INTERIOR_KEYWORDS.some(kw => lower.includes(kw))) return 'INT.';
    return 'EXT.';
}

/** Format time of day for slugline */
function formatTimeOfDay(tod: string): string {
    const map: Record<string, string> = {
        'morning': 'MORNING',
        'midday': 'DAY',
        'golden-hour': 'MAGIC HOUR',
        'evening': 'EVENING',
        'night': 'NIGHT',
        'dawn': 'DAWN',
        'dusk': 'DUSK',
    };
    return map[tod] || tod.toUpperCase();
}

/** Build an action line from scene beat data */
function buildActionLine(subject: string, action: string, visualFocus?: string): string {
    // Action lines are present tense, describe what the camera sees
    let line = `${subject} ${action}.`;
    if (visualFocus) {
        line += ` ${visualFocus}.`;
    }
    return line;
}

/** Format a dialogue block in screenplay format */
function formatDialogueBlock(block: DialogueBlock): string {
    const extension = block.type === 'voiceover' ? ' (V.O.)'
        : block.type === 'offscreen' ? ' (O.S.)'
            : '';

    const charLine = `                    ${block.character.toUpperCase()}${extension}`;
    const textLine = `          ${block.text}`;

    return `${charLine}\n${textLine}`;
}

/** Pick a transition between two scenes */
function pickTransition(current: StoryScene, next: StoryScene): string {
    // Same location but different time → DISSOLVE
    if (current.location === next.location) return '                                                          DISSOLVE TO:';
    // Different emotional tone → SMASH CUT
    if (current.emotionalTone !== next.emotionalTone) return '                                                        SMASH CUT TO:';
    // Default → no transition (scene heading alone signals the cut)
    return '';
}

// ── Pass 3: Condense Prompt Builder ──
// Asks the LLM to rewrite a screenplay to fit a target duration.

export interface CondenseConfig {
    targetDurationSeconds: number;
    pacing: 'slow' | 'moderate' | 'fast';
    sequenceMode: 'narrative' | 'freeform';
    title: string;
}

/**
 * Build the LLM prompt for condensing a screenplay to a target duration.
 * The LLM receives duration guidelines based on content type and decides
 * how many scenes to keep, which to merge, and what to cut.
 */
export function buildCondensePrompt(
    screenplay: string,
    config: CondenseConfig,
): { systemPrompt: string; userPrompt: string } {
    const appLang = getStoredLanguage() || 'en';
    const langEntry = SUPPORTED_LANGUAGES.find(l => l.code === appLang);
    const langDirective = langEntry?.englishLabel || 'English';

    // Calculate target page count based on content type & pacing
    const { targetDurationSeconds, pacing, sequenceMode } = config;
    const targetMinutes = targetDurationSeconds / 60;

    // Pacing multipliers: faster pacing = more screen time per page
    const pacingLabel = pacing === 'slow' ? 'Slow (contemplative)' : pacing === 'fast' ? 'Fast (energetic)' : 'Natural';

    const systemPrompt = `You are a professional script editor condensing a screenplay for a production crew. Your job is to cut without losing story — and to maintain tight, production-ready action lines throughout.

# DURATION GUIDELINES

**Dialogue-heavy scenes:** ~1 page = ~1 minute of screen time
**Action/visual sequences:** ~1 page = ~30 seconds
**Montage sequences (no dialogue):** ~1 page = ~15-20 seconds

# CONDENSING RULES

1. **Preserve the dramatic arc** — beginning, middle, end with emotional escalation
2. **Keep the protagonist's journey** — goal, obstacle, resolution must survive
3. **Merge scenes** serving the same dramatic purpose before cutting storylines
4. **Cut secondary subplots** before the main story
5. **Compress dialogue** — trim to essential beats; replace exposition with visual action
6. **Favor visual storytelling** — show the emotion, don't say it
7. **Maintain character voices** — condensed lines still sound like the character
8. **Aim for ~10% over target** — give the editor room
9. **Every scene still needs a proper INT./EXT. heading**

# ACTION LINE RULES — CARRY THESE THROUGH

Condensed action lines must remain filmable. Short sentences. Subject + verb + object.
- ✅ SOFIA drops the folder. Papers scatter.
- ❌ "a sense of desperation hangs in the air" — not condensable by a crew

Never condense INTO atmospheric prose. If the original had fluff, cut it cleanly rather than keeping it.

# CHARACTER NAMES
All characters keep their proper names. Never revert to generic labels during condensing.

Write entirely in ${langDirective}.
Return ONLY the condensed screenplay as plain text. No commentary.`;

    const userPrompt = `CONDENSE this screenplay to fit approximately **${targetMinutes.toFixed(1)} minutes** (${targetDurationSeconds} seconds) of screen time.

TITLE: ${config.title}
PACING: ${pacingLabel}
SEQUENCE MODE: ${sequenceMode === 'freeform' ? 'Visual montage (VO + imagery, minimal dialogue)' : 'Scene-based (dialogue + action)'}

## ORIGINAL SCREENPLAY
${screenplay}

## YOUR TASK
Rewrite this screenplay to fit ~${targetMinutes.toFixed(1)} minutes. You may:
- Merge scenes that serve similar purposes
- Cut secondary characters or subplots
- Compress dialogue to essential beats
- Replace exposition with visual shorthand
- Remove scenes that don't advance the core story

The condensed version must still be a complete, filmable screenplay with proper formatting. Aim for ${Math.max(1, Math.ceil(targetMinutes * (sequenceMode === 'freeform' ? 3 : pacing === 'fast' ? 1.5 : 1)))} scenes maximum.`;

    return { systemPrompt, userPrompt };
}

