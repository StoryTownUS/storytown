/* ─── Storytelling Town — Story Planner ─── */
/* Maps UI parameters → narrative configuration for prompt building */
/* NOTE: Creative/Editorial Separation — the LLM always writes to a generous
   ~90-second "narrative canvas". The user's target duration is editorial
   and will be applied later via the Director Filter. */

import {
    ConsoleFormState,
    NarrativeConfig,
    NarrativeTemplate,
    SliderValues,
    EmotionalArc,
    MessageType,
    StructureType,
} from '@/lib/types';
import { NARRATIVE_TEMPLATES, getTemplateById } from '@/lib/templates';
// photo-beat-builder and beat-composer removed in v0.2 — stubs
function buildPhotoBeats(_photos: any[]): any[] { return []; }
function composeNarrative(_beats: any[]): { beats: any[]; suggestedFills: any[] } { return { beats: [], suggestedFills: [] }; }
import { getStoredLanguage } from '@/lib/language-store';

/** Known duration breakpoints used in template word-budget tables */
const BUDGET_KEYS = [15, 30, 60, 90, 180] as const;

/** Linearly interpolate a beat's word budget for any duration */
function interpolateBudget(budgetMap: Record<number, number>, duration: number): number {
    // Clamp to known range
    if (duration <= BUDGET_KEYS[0]) return budgetMap[BUDGET_KEYS[0]] ?? 0;
    if (duration >= BUDGET_KEYS[BUDGET_KEYS.length - 1]) return budgetMap[BUDGET_KEYS[BUDGET_KEYS.length - 1]] ?? 0;
    // Find surrounding breakpoints
    for (let i = 0; i < BUDGET_KEYS.length - 1; i++) {
        const lo = BUDGET_KEYS[i];
        const hi = BUDGET_KEYS[i + 1];
        if (duration >= lo && duration <= hi) {
            const t = (duration - lo) / (hi - lo);
            return Math.round((budgetMap[lo] ?? 0) * (1 - t) + (budgetMap[hi] ?? 0) * t);
        }
    }
    return budgetMap[BUDGET_KEYS[BUDGET_KEYS.length - 1]] ?? 0;
}

/**
 * Score all templates against current slider values and pick the best one.
 * If user explicitly selected a structure type, we use that instead.
 */
function selectTemplate(
    structureType: string,
    sliders: SliderValues
): NarrativeTemplate {
    // If user selected a specific structure, use it
    const explicit = getTemplateById(structureType);
    if (explicit) return explicit;

    // Otherwise auto-select by scoring
    let bestScore = -1;
    let bestTemplate = NARRATIVE_TEMPLATES[0];

    for (const template of NARRATIVE_TEMPLATES) {
        const score = template.affinityScorer(sliders);
        if (score > bestScore) {
            bestScore = score;
            bestTemplate = template;
        }
    }

    return bestTemplate;
}

/**
 * Generate tone directives from slider values.
 */
function buildToneDirectives(sliders: SliderValues): string[] {
    const directives: string[] = [];

    // Voice: Intimate ↔ Epic
    if (sliders.voice <= 15) {
        directives.push('Intimate, confessional narrator. Whispered closeness. First-person warmth. Like a secret shared between friends.');
    } else if (sliders.voice <= 35) {
        directives.push('Personal, grounded voice. Warm and relatable. The narrator feels like someone you know.');
    } else if (sliders.voice <= 65) {
        directives.push('Balanced voice — personal but with authority. Confident storytelling.');
    } else if (sliders.voice <= 85) {
        directives.push('Grand, sweeping narration. The voice carries weight and scope. Think documentary narrator.');
    } else {
        directives.push('Full epic scale. Declarative, mythic voice. Every line lands like a title card. The narrator commands the room.');
    }

    // Tension: Meditative ↔ Explosive
    if (sliders.tension <= 15) {
        directives.push('Meditative pacing. Unhurried. Let silence breathe. Contemplative rhythm.');
    } else if (sliders.tension <= 35) {
        directives.push('Slow burn. Measured pacing with gentle tension underneath.');
    } else if (sliders.tension <= 65) {
        directives.push('Moderate tension. Natural dramatic rhythm — neither rushing nor lingering.');
    } else if (sliders.tension <= 85) {
        directives.push('High tension. Short punchy beats. Forward momentum. Stakes escalating.');
    } else {
        directives.push('EXPLOSIVE. Relentless pressure. Every beat raises the stakes. No breathing room. The audience grips their seat.');
    }

    // Wit: Grave ↔ Irreverent
    if (sliders.wit <= 10) {
        directives.push('Dead serious. Zero levity. Gravitas only.');
    } else if (sliders.wit <= 30) {
        directives.push('Serious tone. A wry moment is fine but no overt humor.');
    } else if (sliders.wit <= 50) {
        directives.push('Dry wit allowed. Occasional clever turn of phrase. The audience should smirk, not laugh.');
    } else if (sliders.wit <= 75) {
        directives.push('Irreverent edge. Self-aware humor, unexpected analogies, satirical observations. Think Wes Anderson narration.');
    } else {
        directives.push('FULL IRREVERENCE. Dark comedy, absurdist wit, fourth-wall winks. The humor is the style. Think Tarantino dialogue or Coen brothers narration.');
    }

    return directives;
}

/**
 * Generate style directives from slider values.
 */
function buildStyleDirectives(sliders: SliderValues): string[] {
    const directives: string[] = [];

    // Poetics: Raw ↔ Lyrical
    if (sliders.poetics <= 20) {
        directives.push('Raw, unadorned language. Short declarative sentences. Gritty realism. No flourishes.');
    } else if (sliders.poetics <= 40) {
        directives.push('Clean, direct prose. Occasional vivid image but no poetry.');
    } else if (sliders.poetics <= 60) {
        directives.push('Balanced — clear language with moments of visual poetry and sensory detail.');
    } else if (sliders.poetics <= 80) {
        directives.push('Lyrical prose. Rich metaphors, sensory language, narrative rhythm. Write like a filmmaker composing a voiceover.');
    } else {
        directives.push('Full visual poetry. Lush, evocative prose. Every sentence a brushstroke. Think Terrence Malick narration.');
    }

    // Texture: Minimal ↔ Layered
    if (sliders.texture <= 20) {
        directives.push('Minimal. Maximum compression. Spare, clean, essential. Every word earns its place.');
    } else if (sliders.texture <= 40) {
        directives.push('Lean. Essential context only. Jarmusch-level restraint.');
    } else if (sliders.texture <= 60) {
        directives.push('Balanced detail. Include context without overexplaining.');
    } else if (sliders.texture <= 80) {
        directives.push('Rich texture. Layer in background, subtext, and environmental detail.');
    } else {
        directives.push('Kubrick-level density. Every frame packed with meaning. Deep visual and narrative layers. Reward the attentive viewer.');
    }

    return directives;
}

/**
 * Generate emotional arc directives.
 */
function buildEmotionalArcDirectives(arc: EmotionalArc): string[] {
    switch (arc) {
        case 'hope':
            return [
                'EMOTIONAL ARC: HOPE. Start with struggle or challenge, then build toward possibility and a brighter future.',
                'The audience should feel moved from concern to optimism. End on an uplifting, forward-looking note.',
                'Use the dramatic turn (peripeteia) to shift from problem to solution — make the audience feel the change.',
            ];
        case 'pride':
            return [
                'EMOTIONAL ARC: PRIDE. Celebrate what the community has accomplished. Show achievement and collective strength.',
                'The audience should feel inspired and proud to be part of this community. Highlight real wins.',
                'Build from individual effort to collective triumph. The camera should widen as pride grows.',
            ];
        case 'urgency':
            return [
                'EMOTIONAL ARC: URGENCY. Create immediate tension. The audience must act NOW.',
                'Start with the stakes — what happens if they don\'t act? Then provide the clear, simple path to action.',
                'Every beat must escalate. No filler. No "nice-to-know" — only "need-to-know."',
            ];
        case 'curiosity':
            return [
                'EMOTIONAL ARC: CURIOSITY. Open with a question or mystery. Build intrigue through discovery.',
                'The audience should lean in, wanting to learn more. Use reveals and surprising facts.',
                'Structure as a journey from "I didn\'t know that" to "now I understand" — make learning feel exciting.',
            ];
        case 'empathy':
            return [
                'EMOTIONAL ARC: EMPATHY. Tell a personal story. Put a face on the issue.',
                'The audience should feel connected to a real human experience. Use specific, vivid details.',
                'Build from one person\'s experience to shared purpose. "Their story is our story."',
            ];
        // ── Genre-based arcs (from Production Settings) ──
        case 'drama':
            return [
                'GENRE: DRAMA. Ground every beat in emotional truth. Characters must feel real and flawed.',
                'Use restraint — let silences and reactions carry weight. Build tension through interpersonal stakes.',
            ];
        case 'action':
            return [
                'GENRE: ACTION. Favor momentum and visual kinetics. Every shot should have forward energy.',
                'Use short, punchy beats. Prioritize motion, impact, and spectacle. Let the camera be dynamic.',
            ];
        case 'comedy':
            return [
                'GENRE: COMEDY. Timing is everything. Set up expectations then subvert them.',
                'Use comedic framing — slightly wider than expected, hold reactions longer. Play with the absurd.',
            ];
        case 'horror':
            return [
                'GENRE: HORROR/THRILLER. Build dread through deliberate pacing and negative space.',
                'Use tight framing, obscured backgrounds, and uncomfortable angles. Less is more — suggest rather than show.',
            ];
        case 'documentary':
            return [
                'GENRE: DOCUMENTARY. Prioritize authenticity and observational framing.',
                'Use natural pacing, real-world visual language, and eye-level shots. Let subjects speak for themselves.',
            ];
        case 'sci-fi':
            return [
                'GENRE: SCI-FI/FANTASY. Lean into world-building visuals — vast scaled environments, unusual lighting.',
                'Use wide establishing shots to convey scope. Let the environment be a character.',
            ];
        case 'romance':
            return [
                'GENRE: ROMANCE. Prioritize intimacy and connection between characters.',
                'Use warm lighting, close framing, and lingering shots. The space between characters tells the story.',
            ];
        default:
            return [
                'Use emotionally engaging narrative pacing. Build from setup to payoff.',
            ];
    }
}

/**
 * Auto-select the best template based on messageType and storyVision.
 */
function autoSelectTemplate(messageType?: MessageType, storyVision?: string): StructureType {
    const vision = (storyVision || '').toLowerCase();

    // Keyword overrides from user's vision
    if (/\b(faq|question|q\s*&\s*a|answer)\b/i.test(vision)) return 'faq-burst';
    if (/\b(myth|misconception|fake|rumor|debunk)\b/i.test(vision)) return 'myth-vs-fact';
    if (/\b(list|checklist|steps|countdown|tips|top\s*\d)\b/i.test(vision)) return 'checklist-countdown';

    // Map from messageType
    switch (messageType) {
        // Filmmaking types
        case 'narrative':
            return 'classic-three-acts';
        case 'entertainment':
            return 'mini-story';
        case 'visual-essay':
            return 'montage-mood';
        case 'brand':
            return 'journey-transformation';
        case 'educational':
            return 'checklist-countdown';
        case 'testimonial':
            return 'real-voice';
        // Civic types
        case 'crisis':
        case 'public-safety':
            return 'urgency-bulletin';
        case 'infrastructure':
        case 'official-statement':
            return 'problem-fix-action';
        case 'community-event':
        default:
            return 'classic-three-acts';
    }
}


/**
 * Generate risk mode directives.
 */
function buildRiskDirectives(riskMode: string): string[] {
    switch (riskMode) {
        case 'safe':
            return [
                'RISK: SAFE. Play it straight. Clear, measured language. No surprises.',
                'Stick to proven narrative structures and familiar framing.',
                'Prioritize clarity and broad accessibility over creativity.',
            ];
        case 'bold':
            return [
                'RISK: BOLD. Go big. This content needs to STOP THE SCROLL.',
                'Use edgy framing, provocative questions, unexpected angles, and creative risk.',
                'Surprise the audience. Challenge assumptions. Be memorable.',
                'Think like a creative director at a top agency — push boundaries, break conventions, make people talk about this.',
                'Slang, colloquialisms, unconventional structure, and rule-breaking are all on the table.',
            ];
        default: // standard
            return [
                'RISK: STANDARD. Clear and engaging. Professional but not boring.',
                'Allow creative moments but keep the overall tone accessible.',
            ];
    }
}

/* ── Pacing directives removed from creative prompt ──
   Pacing is an editorial choice, not a creative constraint.
   It will be applied in the Director Filter (Sprint C). */

/**
 * Main engine function: maps all UI parameters to a NarrativeConfig.
 */
export function mapParametersToConfig(form: ConsoleFormState): NarrativeConfig {
    const { anchor, production, creative } = form;

    // ── Creative/Editorial Separation ──
    // The LLM writes to a narrative canvas sized by Story Scale.
    // The user's target duration is preserved for downstream editorial use
    // (Director Filter) but does NOT constrain the creative output.
    const scale = anchor.storyScale || 'standard';
    const NARRATIVE_CANVAS = ({ micro: 25, tight: 45, standard: 90, extended: 120, epic: 150, saga: 200 } as Record<string, number>)[scale] ?? 90;

    // Auto-select template from messageType + storyVision
    const autoStructure = autoSelectTemplate(form.messageType, anchor.storyVision);
    const template = selectTemplate(creative.structureType || autoStructure, creative.sliders);

    // Build emotional arc directives (anchor takes priority, fallback to creative for old projects)
    const emotionalArcDirectives = buildEmotionalArcDirectives(anchor.emotionalArc || creative.emotionalArc || 'hope');

    // NOTE: totalWordBudget and interpolateBudget are not used in the creative prompt anymore.
    // Retained for potential future VO pass budget calculations.

    const activeBeats = template.beats.filter(
        (b) => interpolateBudget(b.wordBudget, NARRATIVE_CANVAS) > 0
    );

    // Build directives (no pacing — that's editorial)
    const toneDirectives = buildToneDirectives(creative.sliders);
    const styleDirectives = buildStyleDirectives(creative.sliders);
    const riskDirectives = buildRiskDirectives(creative.riskMode);

    // Scale-aware beat count — ranges MUST NOT overlap between scales
    const targetBeatCount = ({
        micro:    Math.min(5, Math.max(3, Math.round(NARRATIVE_CANVAS / 7))),
        tight:    Math.min(8, Math.max(5, Math.round(NARRATIVE_CANVAS / 6))),
        standard: Math.min(16, Math.max(10, Math.round(NARRATIVE_CANVAS / 6))),
        extended: Math.min(22, Math.max(15, Math.round(NARRATIVE_CANVAS / 6))),
        epic:     Math.min(35, Math.max(25, Math.round(NARRATIVE_CANVAS / 4.5))),
        saga:     Math.min(50, Math.max(35, Math.round(NARRATIVE_CANVAS / 4))),
    } as Record<string, number>)[scale] ?? Math.min(16, Math.max(10, Math.round(NARRATIVE_CANVAS / 6)));

    const allFacts = production.mustIncludeFacts.filter((f) => f.trim());
    const pinnedIndices = new Set(production.pinnedFactIndices || []);
    const pinnedFacts = allFacts.filter((_, i) => pinnedIndices.has(i));
    const distributedFacts = allFacts.filter((_, i) => !pinnedIndices.has(i));

    // Tone merging: genre arcs own the tone completely — suppress slider tones to avoid contradiction.
    // Narrative arcs (hope, pride, urgency, etc.) blend with slider tones as usual.
    const GENRE_ARCS = new Set(['comedy', 'horror', 'action', 'drama', 'documentary', 'sci-fi', 'romance']);
    const activeArc = anchor.emotionalArc || creative.emotionalArc || 'hope';
    const isGenreArc = GENRE_ARCS.has(activeArc);
    const mergedToneDirectives = isGenreArc
        ? emotionalArcDirectives          // genre owns tone — no slider noise
        : [...toneDirectives, ...emotionalArcDirectives];  // narrative arc blends with slider

    return {
        template: { ...template, beats: activeBeats },
        targetBeatCount,
        toneDirectives: mergedToneDirectives,
        styleDirectives,
        riskDirectives,
        pacing: creative.pacing,
        keywords: anchor.keywords,
        antiKeywords: anchor.antiKeywords,
        facts: allFacts,
        platform: production.platform,
        language: getStoredLanguage() || 'en',
        topic: anchor.storyVision.slice(0, 200),
        projectName: anchor.projectName,
        // ── Normalized fields (defaults applied here, not in prompt builder) ──
        sequenceMode: (() => {
            // Map legacy storyMode → sequenceMode if present
            const legacy = anchor.storyMode;
            if (legacy === 'montage') return 'freeform' as const;
            // New field takes priority
            return (anchor as any).sequenceMode ?? 'narrative' as const;
        })(),
        contentType: anchor.contentType ?? 'story',
        storyVision: anchor.storyVision,
        storyWorld: anchor.storyWorld,
        storyScale: anchor.storyScale,
        writerVoice: anchor.writerVoice,
        visualTone: anchor.visualTone,
        // timeOfDay removed per architecture restructure
        projectMode: anchor.projectMode,
        pinnedFacts: anchor.projectMode === 'campaign' ? pinnedFacts : undefined,
        distributedFacts: anchor.projectMode === 'campaign' ? distributedFacts : undefined,
        sourceMode: anchor.sourceMode,
        hybridMode: anchor.hybridMode,
        photoDescriptions: anchor.uploadedPhotos
            ?.filter(p => p.analysis)
            .map(p => ({
                description: p.analysis!.description,
                storyMoment: p.analysis!.storyMoment,
                emotion: p.analysis!.emotion,
            })),
        // ── Composed narrative beats (new pipeline) ──
        ...(() => {
            if (anchor.sourceMode !== 'photos' || !anchor.uploadedPhotos?.length) return {};
            const photoBeats = buildPhotoBeats(anchor.uploadedPhotos);
            if (photoBeats.length === 0) return {};
            const composed = composeNarrative(photoBeats);
            return {
                composedBeats: composed.beats,
                suggestedFills: composed.suggestedFills,
            };
        })(),
        messageType: form.messageType,
    };
}
