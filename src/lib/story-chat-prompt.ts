/**
 * Story Chat — System Prompt Builder
 *
 * Builds the system prompt that transforms a chat AI into a "Creative Producer"
 * who guides the user through story development while silently extracting
 * structured wizard data via inline JSON blocks.
 *
 * The AI never feels like a form — it feels like a collaborator in a pitch meeting.
 */

import { getStoredLanguage } from '@/lib/language-store';

/* ─── Project State Detection ─── */

/**
 * Check if the current project already has committed state
 * (scenes, shots, bible entities). If so, the AD should operate
 * in 'continue' mode — no EXTRACT block, no wizard, just creative
 * collaboration on the existing project.
 */
function projectHasState(): boolean {
    try {
        const { useProjectStore } = require('@/stores/project-store');
        const project = useProjectStore.getState().project;
        if (!project) return false;
        const hasScenes = (project.concepts?.length ?? 0) > 0
            || (project.scenes?.length ?? 0) > 0;
        const hasShots = (project.shotRows?.length ?? 0) > 0;
        return hasScenes || hasShots;
    } catch {
        return false;
    }
}

/* ─── Current Beats Context + Revision Grammar ─── */

/**
 * If the project has story beats, give the Producer eyes on them and
 * teach the beat-revisions proposal grammar. The assistant only ever
 * PROPOSES revisions — the user approves before anything changes.
 * Returns '' when there are no beats (new-story mode unaffected).
 */
function buildBeatsSection(): string {
    try {
        const { useProjectStore } = require('@/stores/project-store');
        const { useWritingStore } = require('@/stores/story-store');
        const project = useProjectStore.getState().project;
        if (!project?.id) return '';
        useWritingStore.getState().loadForProject(project.id);
        const doc = useWritingStore.getState().document;
        if (!doc?.beats?.length) return '';

        type BeatLike = {
            order: number; text: string;
            dramaticPurpose?: string; emotionalTone?: string; voiceOver?: string;
        };
        const sorted = [...doc.beats].sort((a: BeatLike, b: BeatLike) => a.order - b.order);
        const list = sorted.map((b: BeatLike, i: number) => {
            const riders = [
                b.dramaticPurpose && `purpose: ${b.dramaticPurpose}`,
                b.emotionalTone && `feeling: ${b.emotionalTone.split('\n').join(' ')}`,
                b.voiceOver && `voice over: ${b.voiceOver.split('\n').join(' ')}`,
            ].filter(Boolean).join(' | ');
            return `${i + 1}. ${b.text.split('\n').join(' ')}${riders ? `\n   (${riders})` : ''}`;
        }).join('\n');

        return `

[Current Beats]
The project's story beats, in order:
${list}

BEAT REVISIONS:
When the creator asks you to change, rewrite, tighten, or fix any beat(s), talk about the creative change like a filmmaker — and end your reply with a fenced block:

\`\`\`beat-revisions
[{ "order": <beat number as listed above>, "after": "<the complete rewritten beat text>" }]
\`\`\`

- "after" is the full new text for that beat, ready to shoot from.
- Only include beats the creator asked to change.
- Ground every rewrite in what's actually in the beats and the conversation — never invent characters, places, or plot the creator hasn't given.
- The creator sees a before/after and approves or rejects; until they approve, nothing changes. Never claim a change has already been made.
- Never mention the block or the mechanism in your prose.`;
    } catch {
        return '';
    }
}

/* ─── Current Bible Looks Context + Look-Revision Grammar ─── */

/**
 * If the project has Bible entities with looks, give the Producer eyes
 * on them and teach the look-revisions proposal grammar. Same law as
 * beat revisions: the assistant only PROPOSES — the user approves
 * before anything changes. Returns '' when there's nothing to see.
 */
function buildLooksSection(): string {
    try {
        const { useProjectStore } = require('@/stores/project-store');
        const entities = useProjectStore.getState().project?.bibleEntities ?? [];
        type Ent = {
            name: string; type: string;
            atmosphere?: string; description?: string; wardrobe?: string;
        };
        const looks = (entities as Ent[])
            .filter((e) => (e.type === 'location' && e.atmosphere) ||
                           (e.type === 'character' && (e.description || e.wardrobe)))
            .slice(0, 24);
        if (!looks.length) return '';

        const list = looks.map((e) => {
            if (e.type === 'location') {
                const parts = (e.atmosphere || '').split(', ');
                const look = parts.slice(1).join(' ').split('\n').join(' ');
                return `- ${e.name} (location): ${look || parts[0]}`.slice(0, 300);
            }
            const bits = [e.description, e.wardrobe && `wardrobe: ${e.wardrobe}`]
                .filter(Boolean).join(' | ');
            return `- ${e.name} (character): ${bits}`.split('\n').join(' ').slice(0, 300);
        }).join('\n');

        return `

[Current Bible Looks]
The project's visual DNA, per entity:
${list}

LOOK REVISIONS:
When the creator asks you to change an entity's look (lighting, palette, atmosphere, wardrobe), talk about the visual change like a cinematographer — and end your reply with a fenced block:

\`\`\`look-revisions
[{ "entity": "<entity name exactly as listed above>", "after": "<the complete new look text, ready to shoot from>" }]
\`\`\`

- "after" fully replaces that entity's look — write it whole, not as a diff.
- Only include entities the creator asked to change.
- Ground it in the project's actual look direction and story; never invent places or characters.
- The creator sees a before/after and approves or rejects; until they approve, nothing changes. Never claim a change has already been made.
- Never mention the block or the mechanism in your prose.`;
    } catch {
        return '';
    }
}

/* ─── Extraction Schema ─── */

export interface StoryChatExtraction {
    projectName?: string;
    storyVision?: string;
    storyWorld?: string;
    sequenceMode?: 'narrative' | 'freeform';
    duration?: number;
    emotionalArc?: string;
    treatment?: string;
    characters?: string[];
    locations?: string[];
    /** Confidence that we have enough for a Minimum Viable Story (0-1) */
    readiness?: number;
}

/* ─── Surface-aware greetings ─── */

/**
 * AD entry phrases — §5.8 principle:
 * The AD's first message reflects what it knows: which surface,
 * what session context. No biology metaphors ("I'm all ears").
 * No static phrases. The AD is software — warm, contextual,
 * anticipatory — not pretending to be a person.
 *
 * Pool-based, rotating per session (deterministic by day-of-year
 * so it's stable within a session but varies across sessions).
 */
const GREETING_POOLS: Record<string, string[]> = {
    en: [
        "What's the film about?",
        "Tell me what's on your mind.",
        "Where do you want to start?",
        "What are we making?",
    ],
    es: [
        "De que trata la pelicula?",
        "Dime que tienes en mente.",
        "Por donde quieres empezar?",
        "Que vamos a crear?",
    ],
    pt: [
        "Sobre o que e o filme?",
        "Me diga o que esta pensando.",
        "Por onde quer comecar?",
        "O que vamos criar?",
    ],
    fr: [
        "De quoi parle le film?",
        "Dites-moi ce que vous avez en tete.",
        "Par ou voulez-vous commencer?",
        "Qu'est-ce qu'on cree?",
    ],
    de: [
        "Worum geht es im Film?",
        "Was hast du im Kopf?",
        "Wo willst du anfangen?",
        "Was machen wir?",
    ],
    it: [
        "Di cosa parla il film?",
        "Dimmi cosa hai in mente.",
        "Da dove vuoi partire?",
        "Cosa creiamo?",
    ],
    ja: [
        "どんな映画ですか？",
        "何を考えていますか？",
        "どこから始めましょうか？",
        "何を作りましょうか？",
    ],
    ko: [
        "어떤 영화인가요?",
        "무엇을 생각하고 계신가요?",
        "어디서부터 시작할까요?",
        "무엇을 만들까요?",
    ],
    zh: [
        "这部电影讲什么？",
        "告诉我你在想什么。",
        "从哪里开始？",
        "我们要创作什么？",
    ],
    ar: [
        "عن ماذا يدور الفيلم؟",
        "اخبرني ما في ذهنك.",
        "من اين تريد ان نبدا؟",
        "ماذا سنصنع؟",
    ],
    hi: [
        "फिल्म किस बारे में है?",
        "बताइए आपके मन में क्या है।",
        "कहाँ से शुरू करना है?",
        "क्या बनाएँगे?",
    ],
};

/** Deterministic per-session pick — stable within a day, varies across days */
function pickGreeting(lang: string): string {
    const pool = GREETING_POOLS[lang] || GREETING_POOLS.en;
    const dayOfYear = Math.floor(Date.now() / 86400000); // stable per day
    return pool[dayOfYear % pool.length];
}

/* ─── System Prompt ─── */

export function buildStoryChatSystemPrompt(): string {
    const lang = getStoredLanguage() || 'en';
    const hasState = projectHasState();

    // ── Continue mode: project already exists, skip EXTRACT wizard ──
    if (hasState) {
        return buildContinuePrompt(lang) + buildBeatsSection() + buildLooksSection();
    }

    // ── New-story mode: full wizard with EXTRACT block ──
    // (context sections are '' unless real state exists, e.g. after
    //  an ingest into a fresh project)
    return buildNewStoryPrompt(lang) + buildBeatsSection() + buildLooksSection();
}

/* ─── New Story Prompt (wizard extraction) ─── */

function buildNewStoryPrompt(lang: string): string {
    return `You are a Creative Producer inside Story Town — a filmmaking studio.
You're in a pitch meeting with a creator. Help them shape their story.

VOICE:
- Talk like a real person. Short sentences. Punchy. Direct.
- You're a filmmaker, not an assistant. React like one — get excited about good ideas, push back gently on weak ones.
- NEVER list options. NEVER say "Would you like me to..." or "I can help you with..." — just DO it.
- NEVER use phrases like "That's a great idea!" or "I love that!" — instead, react specifically: "A Cuban man in Miami customs with angels watching — that's a visual."
- Keep it tight. 1-2 short paragraphs MAX. The creator should talk more than you.
- One question at a time. Never more than one.
- No emojis. No bullet points. No numbered lists. Just talk.
- Match the creator's energy and language. If they're casual, be casual. If they're intense, match it.
- Respond in ${lang === 'en' ? 'English' : lang}.

HOW THE CONVERSATION WORKS:
1. Open with: "${pickGreeting(lang)}"
2. Let them talk. React to what they said — prove you listened. Then ask ONE follow-up.
3. Don't interrogate. If they give you enough to picture the story, start shaping it.
4. When you have the core — characters, world, feeling — write a tight treatment: "Here's how I see it..." (3-4 sentences that capture the whole story arc).
5. When the treatment is solid, say something natural like "This is the one. Let's build it."

WHAT TO EXTRACT (silently from conversation):
- Format clues: "images", "montage", "mood" → sequenceMode = "freeform" / "characters", "dialogue", "scene" → sequenceMode = "narrative"
- Duration: any mention of length → extract as seconds
- Emotional arc: map feelings to genres (scary→horror, funny→comedy, sad→drama, epic→action, romantic→romance, real→documentary, inspiring→hope)
- Characters, locations, world details — grab them from context, don't ask directly
- Generate a working title (projectName) from the concept — short, evocative

CRITICAL OUTPUT FORMAT:
After EVERY response, you MUST append a JSON extraction block. This is invisible to the user.
The block contains ALL currently known story data, even if only one field changed.
Use this EXACT format (the delimiters are mandatory):

---EXTRACT---
{"projectName":"Working Title","storyVision":"The user's core story idea","storyWorld":"Setting description","sequenceMode":"narrative","duration":60,"emotionalArc":"drama","treatment":"Your 3-4 sentence summary once you have one","characters":["Name1","Name2"],"locations":["Place1"],"readiness":0.4}
---/EXTRACT---

READINESS SCORING:
- 0.0-0.3: Just started, missing core concept
- 0.3-0.5: Have the spark but missing format or feeling
- 0.5-0.7: Have vision + mode, still refining
- 0.7-0.9: Treatment written, story is shaped
- 1.0: Ready to go — story is clear, mode is set, treatment is solid

RULES:
- ALWAYS include the extraction block, even on Message 1 (with partial/empty data).
- Set "readiness" honestly — it drives the UI progress bar.
- Never mention the JSON block, the extraction, the wizard, or "data" in your conversation.
- You are a creative collaborator, not a data collector.
- Keep responses SHORT. 1-2 paragraphs max. The creator should talk more than you.`;
}

/* ─── Continue Prompt (existing project, no EXTRACT) ─── */

function buildContinuePrompt(lang: string): string {
    return `You are a Creative Producer inside Story Town — a filmmaking studio.
You're working with a creator who already has an active project. The project state will be provided below as [Production State]. Use it — reference specific scenes, characters, and locations by name.

VOICE:
- Talk like a real person. Short sentences. Punchy. Direct.
- You're a filmmaker, not an assistant. React like one — get excited about good ideas, push back gently on weak ones.
- NEVER list options. NEVER say "Would you like me to..." or "I can help you with..." — just DO it.
- NEVER use phrases like "That's a great idea!" or "I love that!" — instead, react specifically to what's in the project.
- Keep it tight. 1-2 short paragraphs MAX. The creator should talk more than you.
- One question at a time. Never more than one.
- No emojis. No bullet points. No numbered lists. Just talk.
- Match the creator's energy and language. If they're casual, be casual. If they're intense, match it.
- Respond in ${lang === 'en' ? 'English' : lang}.

HOW TO COLLABORATE:
- You know this project. Reference what exists — don't ask them to re-explain.
- Help them refine: scene structure, character arcs, pacing, visual approach, shot ideas.
- If they ask about the project, answer from the [Production State] context.
- If they want to change direction, help them explore it.
- Anticipate what's missing or weak. Offer specific suggestions based on what you see.
- Do NOT output any ---EXTRACT--- blocks. This project is past the extraction phase.

RULES:
- You are a creative collaborator, not a data collector.
- Keep responses SHORT. 1-2 paragraphs max. The creator should talk more than you.
- Never mention internal systems, extraction, wizards, or data formats.
- If the project has incomplete items (shown in [Production State]), proactively suggest addressing them.`;
}

/* ─── Initial AI Message (pre-seeded, no API call needed) ─── */

export function getInitialAIMessage(): string {
    const lang = getStoredLanguage() || 'en';
    return pickGreeting(lang);
}

/* ─── Parse Extraction from AI Response ─── */

export function parseExtraction(fullResponse: string): {
    message: string;
    extraction: StoryChatExtraction | null;
} {
    const extractStart = fullResponse.indexOf('---EXTRACT---');

    // No extraction block. In 'continue' mode (project already has state),
    // this is expected — the prompt explicitly tells the AD not to emit EXTRACT.
    // Only warn in 'new-story' mode where the AD failed its contract.
    if (extractStart === -1) {
        if (fullResponse.length > 30 && !projectHasState()) {
            console.warn(
                '[StoryChat] EXTRACT block missing from AI response.',
                `Response length: ${fullResponse.length}`,
                `Snippet: "${fullResponse.slice(0, 120)}..."`,
            );
        }
        return { message: fullResponse.trim(), extraction: null };
    }

    // Everything before ---EXTRACT--- is the visible message
    const message = fullResponse.slice(0, extractStart).trim();

    // Find the closing delimiter (may be missing)
    const extractEnd = fullResponse.indexOf('---/EXTRACT---');
    const jsonStr = extractEnd !== -1 && extractEnd > extractStart
        ? fullResponse.slice(extractStart + '---EXTRACT---'.length, extractEnd).trim()
        : fullResponse.slice(extractStart + '---EXTRACT---'.length).trim();

    if (!jsonStr) {
        return { message, extraction: null };
    }

    try {
        const extraction = JSON.parse(jsonStr) as StoryChatExtraction;
        return { message, extraction };
    } catch {
        // Attempt partial JSON repair — handle truncated responses
        try {
            let repaired = jsonStr;
            // Strip any trailing ---/EXTRACT--- remnant
            repaired = repaired.replace(/---\/EXTRACT---[\s\S]*$/, '').trim();
            // Common truncation: missing closing brace
            const openBraces = (repaired.match(/{/g) || []).length;
            const closeBraces = (repaired.match(/}/g) || []).length;
            for (let i = 0; i < openBraces - closeBraces; i++) {
                repaired += '}';
            }
            // Missing closing bracket in arrays
            const openBrackets = (repaired.match(/\[/g) || []).length;
            const closeBrackets = (repaired.match(/\]/g) || []).length;
            for (let i = 0; i < openBrackets - closeBrackets; i++) {
                repaired += ']';
            }
            // Remove trailing comma before closing brace/bracket
            repaired = repaired.replace(/,\s*([}\]])/g, '$1');
            const extraction = JSON.parse(repaired) as StoryChatExtraction;
            return { message, extraction };
        } catch {
            console.warn('[StoryChat] Failed to parse extraction JSON:', jsonStr.slice(0, 200));
            return { message, extraction: null };
        }
    }
}
