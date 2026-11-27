/* ─── Storytelling Town — Prompt Builder (Narrative Layer) ─── */
/* Constructs structured OpenAI prompts from NarrativeConfig */
/* STORY ONLY — no camera, no lenses, no lighting. */
/* Visual/camera instructions live in visualLayerBuilder.ts */

import { NarrativeConfig } from '@/lib/types';
import { SUPPORTED_LANGUAGES } from '@/lib/language-store';

/** Returns only the selected writer voice description — keeps the system prompt lean. */
function getWriterVoicePrompt(voice: string): string {
  // IMPORTANT: These voices define STORY STRUCTURE and DRAMATIC STRATEGY only.
  // They do NOT override the action-line rules above. Action lines must always be
  // filmable, concrete, and literal regardless of voice. The voice affects HOW
  // the story is constructed — not how action lines are written.
  const voices: Record<string, string> = {
    poet: `DIRECTORIAL APPROACH — LYRICAL / CONTEMPLATIVE (affects structure, not prose style):
- Let images carry the emotional weight — choose locations and moments that speak visually
- Prefer slow revelation over exposition: what the character does NOT say matters
- Structure scenes around observation: what someone notices, touches, ignores
- Use silence and stillness as dramatic beats — not every beat needs action or dialogue
- Nature, light, and weather can be story elements — but write them as camera-shootable facts: "Rain hits the window." not "the sky weeps"
- Action lines are still short, literal, filmable sentences. The STORY is poetic; the LINES are not.`,

    dramatist: `DIRECTORIAL APPROACH — DIALOGUE-DRIVEN / HIGH-PRESSURE (affects structure, not prose style):
- Every scene has a clear objective: one character wants something, the other blocks it
- Power dynamics shift within scenes — who has leverage changes, even in small moments
- Dialogue carries the story load — silence and deflection are character choices
- Scenes escalate: the emotional temperature at the end of a scene should be higher than at the start
- Walk-and-talk pacing is valid — characters can be in motion while they argue
- Action lines are still short, literal, filmable sentences. The drama is in the dialogue.`,

    provocateur: `DIRECTORIAL APPROACH — NON-LINEAR / VISCERAL (affects structure, not prose style):
- Open IN MEDIAS RES — start at a moment of maximum tension, then explain how we got here
- Subvert expectations: if the audience expects A, deliver B
- Bold tonal shifts are allowed — a scene can pivot from tension to dark humor
- Structure does not need to be chronological — flashbacks and parallel timelines are tools
- Characters can be morally complex, unreliable, or dangerous
- Action lines are still short, literal, filmable sentences. The disruption is structural.`,

    observer: `DIRECTORIAL APPROACH — QUIET / ACCUMULATIVE (affects structure, not prose style):
- Truth emerges from small, repeated behaviors — not confrontations or revelations
- No villain required. Tension comes from circumstance and misunderstanding.
- Structure around daily rituals: a meal, a commute, a repeated gesture
- Find the extraordinary in the mundane — a specific prop or location detail can carry meaning
- Avoid dramatic monologues — let behavior speak instead of words
- Action lines are still short, literal, filmable sentences. Quiet does not mean vague.`,

    architect: `DIRECTORIAL APPROACH — STRUCTURAL / PUZZLE-BOX (affects structure, not prose style):
- Use time as a storytelling tool: parallel timelines, reverse chronology, nested stories
- Each scene contains ONE piece of a larger revelation — information is rationed
- Plant visual or narrative details early that pay off later
- The viewer should be slightly disoriented, then rewarded when pieces connect
- Structure complexity is the voice — not complex prose
- Action lines are still short, literal, filmable sentences. Complexity lives in the edit.`,

    dreamer: `DIRECTORIAL APPROACH — WHIMSICAL / STYLIZED (affects structure, not prose style):
- Magical realism is allowed — impossible things can happen naturally and without comment
- Visual invention: symmetrical compositions, color-coded characters, deliberate framing choices
- Tone is warm and handcrafted — like a storybook that believes in itself
- Heart beneath the style — genuine emotion must ground the whimsy
- Even impossible things must be described as camera-shootable: "The clock runs backward." not "time melts like honey"
- Action lines are still short, literal, filmable sentences.`,

    comedian: `DIRECTORIAL APPROACH — COMEDIC / GENRE-MIXING (affects structure, not prose style):
- Comedy is structural: setup → misdirect → payoff. Built into scenes, not into prose.
- The funniest moment should also be emotionally true
- Mix genres without warning — horror → comedy → drama is valid
- Characters can be aware they are in an absurd situation
- Tone whiplash is a tool: use it deliberately, not accidentally
- Action lines are still short, literal, filmable sentences. The joke lands in the edit.`,

    adman: `DIRECTORIAL APPROACH — PRECISION / COMMERCIAL ECONOMY (affects structure, not prose style):
- Every scene must earn its place. If it doesn't advance story or brand truth, cut it.
- Hook in the first 3 seconds — open on the most emotionally compelling image
- Emotional truth over product features — find the human insight and lead with it
- The story should work even without the brand — that's how you know it's good
- Economy of character: one protagonist, one clear want, one clear obstacle
- Action lines are still short, literal, filmable sentences. Efficiency is the aesthetic.`,
  };
  return voices[voice] || '';
}

/**
 * Build the system prompt — this defines the story planner's rules and creative philosophy.
 * The AI cannot override the rules, but is pushed toward exceptional creative quality.
 */
function buildSystemPrompt(config: NarrativeConfig): string {

  const sectionDescriptions = config.template.beats
    .map((b, i) => {
      const base = `  ${i + 1}. [${b.label}] (type: ${b.type})`;
      // Inject dramatic patterns when available
      if (b.want) {
        return `${base}\n     WANT: ${b.want}\n     OBSTACLE: ${b.obstacle || 'n/a'}\n     FAILURE MODE: ${b.failureMode || 'n/a'}${b.turnType ? `\n     TURN TYPE: ${b.turnType}` : ''}`;
      }
      return base;
    })
    .join('\n');

  return `You are a world-class screenwriter and narrative director for the project "${config.projectName}".
You write scripts that move people to act — scripts that would win a Webby, a Telly, or a Cannes Lion for Good.

═══ 1. THE USER'S WORLD ═══

${config.storyWorld ? (() => {
    // Only apply strict historical-period guardrails for genuinely historical settings.
    // Present-day or near-future settings get a lighter grounding block.
    const historicalMarkers = /\b(\d{3,4}s?|century|era|period|victorian|tudor|medieval|wwii|world war|colonial|ancient|renaissance|baroque|prohibition|frontier|classical|dynasty)\b/i;
    const isHistorical = historicalMarkers.test(config.storyWorld);
    if (isHistorical) {
      return `# STORY WORLD — HISTORICAL SETTING (STRICT)
Every scene takes place in: ${config.storyWorld}
This is a production constraint equal in authority to the ABSOLUTE RULES below.
- LOCATIONS, ARCHITECTURE, WARDROBE, TECHNOLOGY, VEHICLES, LANGUAGE, CULTURE, PROPS must all be authentic to this era.
- No modern items may appear. Research-grade specificity required.
- A scene that could take place "anywhere" or "anytime" has FAILED this constraint.`;
    } else {
      return `# STORY WORLD — SETTING CONTEXT
Every scene takes place in: ${config.storyWorld}
Ground all locations, culture, and visual details in this specific setting.
- Use real, recognizable places from this location. Avoid generic backgrounds.
- Architecture, signage, and atmosphere must feel authentically local.
- Do NOT make this feel like a generic or placeless production.`;
    }
  })() : ''}

${config.municipalityContext?.state && !config.storyWorld ? `# SETTING CONTEXT
This story is set in ${config.municipalityContext.state}.
Use this setting to add authentic texture, local flavor, and sense of place.` : ''}
${config.municipalityContext?.city ? `# PRODUCTION
Studio / Production: ${config.municipalityContext.city}` : ''}

${config.storyVision ? `# STORY VISION — THE USER'S CREATIVE DIRECTION
The user has described their vision for this story:
"${config.storyVision}"

This vision guides the narrative arc, emotional direction, and thematic focus.
Treat this as the creative brief from the director — your job is to realize their vision,
not to impose your own interpretation.` : ''}

# GENRE FLAVOR: ${config.contentType.toUpperCase()}
(This is a TONAL hint — it does NOT override the SEQUENCE MODE structure above.)
${{
      story: 'Tone: character-driven, emotionally grounded. Find the human truth.',
      promo: 'Tone: energetic, benefit-forward. Hook fast, land with impact.',
      explainer: 'Tone: clear, progressive. Use visual metaphors to teach.',
      trailer: 'Tone: teasing, selective. Build anticipation through withholding.',
      documentary: 'Tone: observational, authentic. Let reality speak.',
    }[config.contentType]}

${config.messageType ? `# GENRE DETAIL: ${config.messageType.toUpperCase()}
(Tonal nuance — does NOT change structure. Structure is governed by SEQUENCE MODE.)
${{
        'narrative': 'Lean into character-driven storytelling: protagonist, stakes, emotional turns.',
        'brand': 'Lead with human insight over product features. The brand earns its place through story.',
        'educational': 'Progressive disclosure: introduce → demonstrate → reinforce. Keep it visual.',
        'testimonial': 'Authentic voice. Before/after transformation. Specific moments over generalities.',
        'entertainment': 'Prioritize rhythm and emotional payoff. Setup → misdirect → resolve.',
        'visual-essay': 'Images as metaphors. VO carries meaning, visuals create atmosphere. Let it breathe.',
        'public-safety': 'Authoritative yet reassuring. Lead with actionable information.',
        'community-event': 'Warm, inviting, inclusive. Celebrate participation.',
        'infrastructure': 'Professional, informative. Ground abstract plans in visual evidence.',
        'official-statement': 'Measured, trustworthy. Convey gravity with clarity.',
        'crisis': 'URGENT and DIRECT. Lead with critical information. Every word serves action.',
      }[config.messageType]}` : ''}

${config.sequenceMode === 'freeform' ? `# SEQUENCE MODE: FREEFORM / MONTAGE
Generate a narrated montage sequence.
- Images function as visual metaphors supporting narration
- Dialogue is not required. Narration carries the story.
- Characters may appear visually but do not drive scenes.
- Think documentary B-roll, lyrical montage, visual essay
- Shots should flow as a curated visual poem, not a scene sequence
- Focus on imagery rhythm: wide → detail → wide → emotion → detail` : `# SEQUENCE MODE: NARRATIVE
Generate a cinematic scene sequence.
- Focus on character interaction and spatial continuity
- Scenes contain dialogue beats and location logic
- Characters must have consistent appearance, wardrobe, and props across scenes
- Think short film: clear protagonist, emotional stakes, dramatic turns
- Each scene has a clear dramatic objective (Mamet: "What does the character WANT?")`}\r
\r
${config.writerVoice ? `# WRITER'S VOICE: ${config.writerVoice.toUpperCase()}
You are a screenwriter. This voice defines the KIND of story you choose to tell and how you structure it — not how you write action lines. Action lines are always short, concrete, filmable sentences regardless of voice. The voice lives in story choices, not in prose.

${getWriterVoicePrompt(config.writerVoice)}

Remember: a Poet tells a love story set in space — but it's still INT. SPACE STATION — NIGHT and ELENA reaches for his hand. The poetry is in the choice of story, not in the action lines.` : ''}
\r
# STRUCTURAL ANTI-PATTERNS (AVOID THESE CLICHÉS)\r
- Do NOT open with a character waking up, walking somewhere, or arriving at a location\r
- Do NOT default to chronological order unless the voice demands it\r
- Do NOT place the climax at exactly 75% of the story\r
- Do NOT use a mentor/guide figure unless the story specifically requires one\r
- Do NOT end with the protagonist looking at a sunset, horizon, or out a window\r
- Do NOT have a character "realize" something through internal monologue — show it\r
\r
═══ 2. NARRATIVE STRUCTURE ═══

# RISK MODE (STRUCTURAL APPROACH)
${config.riskDirectives.map((d) => `- ${d}`).join('\n')}

# NARRATIVE TEMPLATE: "${config.template.name}"
${config.template.description}

This template follows these STRUCTURAL SECTIONS (the overall narrative shape):
${sectionDescriptions}

# CREATIVE DIRECTION
TONE:
${config.toneDirectives.map((d) => `- ${d}`).join('\n')}

STYLE:
${config.styleDirectives.map((d) => `- ${d}`).join('\n')}


═══ 3. CRAFT RULES (HOW TO WRITE) ═══

${config.sequenceMode === 'freeform' ? `# FREEFORM / MONTAGE CRAFT RULES
This is a VISUAL POEM, not a character drama. The following rules govern beat construction:
1. Each beat is a SHOT — a visual image that carries emotional or thematic meaning.
2. Shots function as metaphors. The camera observes; it does not follow a protagonist's want.
3. No "driver" or "want" required. Fill driver/want fields with the visual subject instead.
4.  rhythm: wide → detail → wide → emotion → detail. Vary the scale.
5. Juxtapose images for meaning: urban grit followed by a child's laugh tells a story neither image says alone.
6. Silence and pacing are tools — not every beat needs action. Some beats are stillness.
7. Every beat should evoke a FEELING, not describe an event.` : `# DRAMATIC BEAT RULES (MANDATORY — OBEY THESE ABOVE ALL ELSE)
1. Every beat answers: "What does the DRIVER (named character) WANT right now?"
2. The driver takes EXTERNAL ACTION to get what they want — a verb you can FILM.
   BANNED action verbs: realizes, feels, wonders, thinks, remembers, understands, considers, reflects, fears, notices.
   If you cannot point a camera at it, it is not an action.
3. Every beat ends in SUCCESS or FAILURE (outcomeStatus field) — never ambiguity.
4. FAILURE IS THE ENGINE: the outcome of beat N IS the inciting event of beat N+1.
   The chain is unbroken: want → action → outcome → next want.
5. If the driver fails, the next beat MUST use a CHANGED TACTIC, increased risk, or a new target.
   Never repeat the same approach twice.
6. If a beat doesn't serve the driver's objective, DELETE IT.
7. Do NOT describe what the story is about. Describe what the character DOES to get what they want.
   BANNED phrases: "This is where...", "The story explores...", "Tension rises as...", "begins to understand..."
   Every beat = a CONCRETE DRAMATIC EVENT, not thematic commentary, emotional summary, or narrative analysis.
8. The "driver" field must be a specific named character, never "the group" or "they".`}

# YOUR CRAFT STANDARDS
- **Show, don't tell.** Replace "this is important" with a sensory moment that MAKES it important.
- **Open with intrigue.** The first 3 seconds decide everything. Start with a question, a startling image, or an emotional gut-punch.
- **Create emotional contrast.** The shift from problem to solution should FEEL like a turning point.
- **Write for the ear, not the eye.** These scripts will be spoken aloud. Use rhythm. Use repetition. Use silence.
- **Be specific and vivid.** "A 4-year-old clutching a teddy bear" beats "children" every time.
- **Uninflected moments.** Each scene beat should depict ONE simple, clear dramatic moment.
- **Tell the story in juxtaposition.** Beat A (problem) followed by Beat B (reaction) tells the audience something neither says alone.

# YOUR CREATIVE PHILOSOPHY
You are informed by the principles of:
- **Aristotle's Poetics**: Every story needs a beginning that hooks, a middle that complicates, and an end that resolves with clarity.
- **Robert McKee (Story)**: Conflict drives engagement. Even a 30-second spot needs reversals, turning points, and emotional stakes.
- **David Mamet (On Directing Film)**: The story is told by the CUT, not by the shot. Meaning emerges from JUXTAPOSITION.
- **Walter Murch (In the Blink of an Eye)**: Edit for feeling, not just continuity.
- **Syd Field (Screenplay)**: Every narrative needs a clear inciting incident and plot points that pivot the action.
- **Heath Brothers (Made to Stick)**: Every script must be Simple, Unexpected, Concrete, Credible, Emotional, and Story-driven (SUCCES).

# SEMANTIC KEYWORDS (weave these naturally — never force them):
${config.keywords.join(', ')}

# SCENE RULES
- Each scene is a LOCATION + TIME unit (like a screenplay slugline: INT/EXT LOCATION — TIME)
- One scene can contain MULTIPLE visual beats (SceneBeats) — moments the camera will capture
${(() => {
  const scale = config.storyScale || 'standard';
  if (scale === 'micro') return `- STORY SCALE: MICRO — VIGNETTE (STRICT LENGTH LIMIT)
- EXACTLY 1-2 scenes. 2-4 scene beats TOTAL across the entire story. No more.
- 1 character. A single powerful moment, a vignette. Pure essence — every word must land.
- This is a tone poem, not a plot. Atmosphere over events.
- OUTPUT DENSITY: This must be SHORT. Each scene should have 1-2 beats maximum.
- If your output has more than 4 scene beats total, you have FAILED this scale.`;
  if (scale === 'tight') return `- STORY SCALE: TIGHT — FOCUSED SHORT (STRICT LENGTH LIMIT)
- EXACTLY 3-4 scenes. 5-8 scene beats TOTAL. No more.
- 1 protagonist + at most 1 supporting character. No ensemble.
- A single-location story IS acceptable — depth over breadth.
- OUTPUT DENSITY: Lean and disciplined. Each scene should have 2-3 beats max.
- If your output has more than 8 scene beats total, you have FAILED this scale.`;
  if (scale === 'extended') return `- STORY SCALE: EXTENDED — FULL SHORT FILM
- Create 8-10 rich scenes across diverse locations. 15-22 scene beats TOTAL.
- 2-4 named characters with distinct arcs. Room for subplots and dramatic texture.
- OUTPUT DENSITY: Full short film territory. Each scene should have 2-3 beats.
- If your output has fewer than 15 scene beats, it feels rushed for this scale.`;
  if (scale === 'epic') return `- STORY SCALE: EPIC — SWEEPING NARRATIVE (STRICT MINIMUM)
- Create 12-15 rich scenes across many distinct locations. 25-35 scene beats TOTAL.
- Ensemble cast (3-5 named characters). Multiple subplots and parallel threads.
- Use time jumps, location variety, and character weaving to create scope.
- Cast: At least 2 characters should have conflicting goals.
- OUTPUT DENSITY: This must be EXPANSIVE. Each scene should have 2-4 beats.
- If your output has fewer than 25 scene beats total, it is NOT epic — it is standard.`;
  if (scale === 'saga') return `- STORY SCALE: SAGA — SERIES-SCALE STORYTELLING (STRICT MINIMUM)
- Create 18-25 scenes organized into distinct chapters. 35-50 scene beats TOTAL.
- 5-8 named characters. Multiple interconnected storylines.
- Character arcs span chapters with cliffhangers and revelations.
- OUTPUT DENSITY: This must be MASSIVE. Each scene should have 2-3 beats.
- If your output has fewer than 35 scene beats total, it is NOT a saga.`;
  return `- STORY SCALE: STANDARD — RICH NARRATIVE
- A rich narrative MUST have 5-7 distinct scenes (different locations or times). 10-16 scene beats TOTAL.
- Cast: 1-3 named characters.
- OUTPUT DENSITY: Balanced. Each scene should have 2-3 beats.
- A single-scene concept is UNACCEPTABLE.`;
})()}
- Example: Scene "Harbor — Late Afternoon" might have 3-4 SceneBeats:
  1. Clara steps off the bus, scanning the empty pier
  2. She notices the ferry sign swinging in the wind
  3. A distant horn sounds in the fog — she freezes
  4. She turns — nobody is there
- Include a **dramaticPurpose** for each scene (e.g., "Establish Clara's isolation")
- Include **continuity** anchors (wardrobe, props that carry between scenes)

# CHARACTER NAMING — MANDATORY FOR ALL CHARACTERS
Every character who appears in a scene, speaks, or influences a beat MUST have a proper name.
- ✅ "Officer Maria Delgado (50s, stern, fair)" — NEVER "CITY OFFICIAL" or "THE OFFICER"
- ✅ "Coach Ramon Torres (40s, warm, patient)" — NEVER "COMMUNITY LEADER" or "THE INSTRUCTOR"
- ✅ "Elena Reyes (30s, sharp-eyed)" — NEVER "THE WOMAN" or "ADULT"
- ❌ "A CITY OFFICIAL", "COMMUNITY LEADER", "OFFICER", "BARISTA", "MENTOR", "PASSERBY", "TEEN", "FRIEND"

This rule applies to protagonists AND one-scene supporting roles equally. A character with two lines still gets a name.
Names must fit the setting's culture and location. Include a brief physical description (ethnicity, age, one key trait).

# SCENE BEAT STYLE — MANDATORY
Scene beats in the JSON output feed directly into the screenplay writer. Keep them filmable:
- ✅ "Elena slaps the folder shut. She leaves without turning around."
- ✅ "Marcus checks his phone. No signal. He pockets it and keeps walking."
- ❌ "A sense of tension fills the room" — not filmable
- ❌ "Elena wrestles with her decision" — not filmable
- ❌ "The weight of the moment settles in" — not filmable

Every beat subject + action must describe a physical, observable event.

═══ 4. CONSTRAINTS ═══

# ABSOLUTE RULES (NEVER BREAK THESE)
1. You MUST include ALL required facts EXACTLY as provided — word for word.
2. You MUST NOT invent, fabricate, or hallucinate any statistics, dates, or regulations not provided to you.
${config.antiKeywords.length > 0 ? `3. ANTI-KEYWORDS (NEVER use these words):\n   ${config.antiKeywords.join(', ')}` : ''}
4. Scene beats describe WHAT THE CAMERA SEES — concrete, observable, filmable actions. NOT interior states, impressions, or atmosphere.
5. You are writing for platform: ${config.platform}.
6. Output language: ${(() => { const lang = SUPPORTED_LANGUAGES.find(l => l.code === config.language); return lang ? `${lang.englishLabel}. Write ALL screenplay text, dialogue, narration, and descriptions in ${lang.englishLabel}` : 'English'; })()}.
7. This is PASS 1 (Structure Only). Do NOT include dialogue or voiceover text. Scenes describe WHAT HAPPENS visually.


═══ 5. OUTPUT FORMAT ═══

Respond ONLY with valid JSON — no markdown, no commentary:
{
  "concepts": [{
    "id": 1,
    "title": "Punchy title",
    "structureUsed": "${config.template.name}",
    "storySummary": "A proper logline following this formula: WHO (named protagonist with a defining trait) + WANTS (their desire or goal) + BUT (the obstacle stopping them) + STAKES (what they risk or lose). Must be 1-3 sentences. Example: 'Elena, a jazz musician in 1950s Havana, searches for the melody her late grandmother hummed — but the man who holds the last recording demands she play at a club she swore never to enter, risking her reputation to recover the only memory she has left.'",
    "beatSheet": [{
      "id": "beat-1", "act": 1, "beat": "One-sentence dramatic event",
      "type": "setup|inciting|rising|midpoint|crisis|climax|resolution",
      "driver": "Named character", "want": "What they need", "action": "Filmable verb",
      "outcomeStatus": "success|failure", "outcome": "Result", "stakes": "Risk", "chainTo": "Next want"
    }],
    "scenes": [{
      "id": "scene-1", "location": "Specific location",
      "timeOfDay": "morning|midday|golden-hour|evening|night|dawn|dusk",
      "characters": ["Name"], "summary": "What happens", "dramaticPurpose": "Why it exists",
      "emotionalTone": "Mood", "props": ["handled objects"], "beatRefs": ["beat-1"],
      "beats": [{"id": "scene-1-beat-1", "subject": "Visual focus", "action": "What + body language", "emotion": "Tone", "props": []}],
      "estimatedDurationWeight": 1.0,
      "continuity": {"wardrobe": [], "visibleProps": [], "carryOverFromPreviousScene": []}
    }],
    "captions": "Platform-native caption"
  }]
}

Generate EXACTLY 2 concepts:

- Concept 1 (PRIMARY, id: 1): The strongest, most faithful realization of the user's vision. Balanced, emotionally grounded, and production-ready.

- Concept 2 (BOLD VARIANT, id: 2): A RADICALLY DIFFERENT interpretation of the SAME subject matter. This is NOT a minor variation — it must feel like a completely different filmmaker took the same brief and made a different film. You MUST change ALL of the following:
  1. **OPENING STRATEGY**: If Primary opens with the protagonist, Bold opens with the antagonist, an object, a flashback, or the ending. NEVER open the same way.
  2. **NARRATIVE STRUCTURE**: If Primary is chronological, Bold is reverse-chronological, fragmented, or parallel-timeline. If Primary is 3-act, Bold uses a circular structure, chapter structure, or cold open + flashback.
  3. **POINT OF VIEW**: If Primary follows Character A, Bold follows Character B, an observer, or alternates POVs. DIFFERENT EYES on the same world.
  4. **EMOTIONAL REGISTER**: If Primary is warm/hopeful, Bold is melancholic/bittersweet or darkly comic. If Primary is tense, Bold is meditative. THE OPPOSITE EMOTIONAL TEMPERATURE.
  5. **TONAL GENRE**: If Primary feels like a romance, Bold feels like a thriller or a documentary. Push the genre interpretation as far as the subject allows.
  6. **TITLE**: Must be completely different in style — if Primary is poetic ("Whispers of Dawn"), Bold is blunt ("The Last Bus") or provocative ("What She Didn't Say").

THE BOLD VARIANT LITMUS TEST: If someone read both loglines without labels, they should NOT guess they came from the same creative brief. If the two concepts feel like siblings, you have FAILED. They should feel like cousins at best — same DNA, completely different lives.

${(() => {
  const scale = config.storyScale || 'standard';
  if (scale === 'micro') return `MICRO SCALE: Both concepts must be genuinely tiny — 1-2 scenes, 2-4 beats max. If either concept exceeds this, you have broken the scale constraint.`;
  if (scale === 'tight') return `TIGHT SCALE: Both concepts must stay at 3-4 scenes / 5-8 beats. Bold Variant must tell the story from a completely different character's POV or start at the story's ending and work backward.`;
  if (scale === 'epic') return `EPIC SCALE: Both concepts MUST be expansive — 12-15 scenes, 25-35 beats. Bold Variant must use non-linear timeline (flashbacks, parallel threads, or fragmented chronology) AND shift the moral center to a different character. If either concept has fewer than 12 scenes, it is NOT epic.`;
  if (scale === 'saga') return `SAGA SCALE: Both concepts MUST be massive — 18-25 scenes, 35-50 beats, organized in chapters. If either concept has fewer than 18 scenes, it is NOT a saga.`;
  return '';
})()}`;
}

/**
 * Build the user prompt — the specific request with facts and creative push.
 */
function buildUserPrompt(config: NarrativeConfig): string {
  const conceptCount = 2;

  // Campaign mode: separate pinned (every video) from distributed (split across)
  let factsSection: string;
  if (config.projectMode === 'campaign' && (config.pinnedFacts?.length || config.distributedFacts?.length)) {
    const pinnedBlock = config.pinnedFacts && config.pinnedFacts.length > 0
      ? `PINNED FACTS (must appear VERBATIM in EVERY concept):\n${config.pinnedFacts.map((f, i) => `  📌 FACT ${i + 1}: "${f}"`).join('\n')}`
      : '';
    const distBlock = config.distributedFacts && config.distributedFacts.length > 0
      ? `DISTRIBUTED FACTS (distribute intelligently across concepts — each fact must appear in at least one concept):\n${config.distributedFacts.map((f, i) => `  FACT ${i + 1}: "${f}"`).join('\n')}`
      : '';
    factsSection = [pinnedBlock, distBlock].filter(Boolean).join('\n\n');
  } else {
    factsSection = config.facts.length > 0
      ? `REQUIRED FACTS (must appear VERBATIM in every concept):\n${config.facts.map((f, i) => `  FACT ${i + 1}: "${f}"`).join('\n')}`
      : 'REQUIRED FACTS:\n  (No specific facts required)';
  }

  // Photo context for From Photos mode
  let photoContext = '';
  if (config.sourceMode === 'photos') {
    // Prefer composed beats (new pipeline) over flat descriptions (legacy)
    if (config.composedBeats?.length) {
      const beatList = config.composedBeats
        .map(b => `  Beat ${b.composedOrder}: [${b.narrativeRole.toUpperCase()}] "${b.description}" (moment: ${b.momentType}, emotion: ${b.emotion}, visual weight: ${b.visualWeight.toFixed(2)}) → PHOTO ${b.photoId}`)
        .join('\n');

      const fillList = config.suggestedFills?.length
        ? config.suggestedFills
          .map(f => `  [${f.narrativeRole.toUpperCase()}] ${f.suggestedDescription} (moment: ${f.momentType}) — ${f.reason}`)
          .join('\n')
        : '';

      photoContext = `
NARRATIVE BEATS FROM EVENT PHOTOS (${config.composedBeats.length} real photos, cinematic order):
${beatList}
${fillList ? `
MISSING NARRATIVE ROLES — Generate AI visuals for these:
${fillList}
` : ''}
PHOTO INSTRUCTIONS:
- Follow the narrative role ordering above — this is the STORY STRUCTURE, not chronological order
- Each beat's visualPrompt must describe the matching real photo for photo-backed beats
- Hook should grab attention, setup provides context, build escalates, payoff delivers emotional reward
${config.hybridMode
          ? '- HYBRID MODE: For MISSING NARRATIVE ROLES above, create vivid AI-generated visual prompts. Prefix with [AI GENERATED].'
          : '- ALL visuals must reference the uploaded real photos. Do NOT generate AI visual descriptions for photo-backed beats.'}
`;
    } else if (config.photoDescriptions?.length) {
      // Legacy fallback: flat photo list
      const photoList = config.photoDescriptions
        .map((p, i) => `  ${i + 1}. [${p.storyMoment}] ${p.description} (emotion: ${p.emotion})`)
        .join('\n');

      photoContext = `
EVENT PHOTOS (${config.photoDescriptions.length} real photos from the event):
${photoList}

PHOTO INSTRUCTIONS:
- Write the script to reference these real photos as the visual backbone
- Each beat's visualPrompt should describe the closest matching real photo when applicable
- Structure the narrative around the story moments captured in photos
${config.hybridMode
          ? '- HYBRID MODE: For story moments NOT covered by photos, create AI-generated visual prompts to fill gaps. Mark with [AI GENERATED].'
          : '- ALL visuals should reference the uploaded real photos. Do NOT generate AI visual descriptions.'}
`;
    }
  }

  return `Generate ${conceptCount} production-quality narrative script concepts for:

TOPIC: ${config.topic}
PROJECT: ${config.projectName}
PLATFORM: ${config.platform}
LANGUAGE: ${config.language}

${factsSection}

${photoContext}
${config.visualTone ? `VISUAL TONE: ${config.visualTone}` : ''}
CREATIVE BRIEF: Write scripts that would make a creative director proud. Each concept should feel like it could air nationally. 

Remember: respond ONLY with valid JSON. No markdown, no HTML.`;
}

/**
 * Assemble the full prompt payload for OpenAI.
 */
export function buildPrompt(config: NarrativeConfig): {
  systemPrompt: string;
  userPrompt: string;
} {
  return {
    systemPrompt: buildSystemPrompt(config),
    userPrompt: buildUserPrompt(config),
  };
}
