/* ═══════════════════════════════════════════════════════════════
   Story Town — Entity Extraction Engine
   
   Deterministic (zero-LLM) extraction of dramatic DNA from
   ScreenplayLine[]. Runs on every edit (debounced).
   
   Three tiers:
     Tier 1: Syntax entities (characters, locations, props)
     Tier 2: Action verbs (what characters DO)
     Tier 3: Scene graph (dramatic structure per scene)
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { foldNameChars, entityNameKey } from '@/lib/entity-name-key';
import type { SceneEntityIndex, CreativeBeat } from '@/lib/schema';
import {
    INTENT_MAP as CENTRAL_INTENT_MAP,
    ACTION_VERB_RE as CENTRAL_ACTION_VERB_RE,
    PRONOUNS_MALE as CENTRAL_PRONOUNS_MALE,
    PRONOUNS_FEMALE as CENTRAL_PRONOUNS_FEMALE,
    STOP_WORDS,
    TIME_HEADING_KEYWORDS,
    type ActionIntent,
} from '@/engine/locale-keywords';
import { getStoredLanguage } from '@/lib/language-store';

/* ─── Output Types ─── */

export interface CharacterEntity {
    name: string;                        // "LUIS", "EVA", "MARCOS"
    normalizedName: string;              // "Luis", "Eva", "Marcos"
    firstAppearanceScene: number;        // scene index
    scenesPresent: number[];             // all scene indices
    dialogueCount: number;               // how many dialogue lines
    actionVerbs: ActionVerb[];           // what they DO
    isProtagonist: boolean;              // heuristic: most scenes + most dialogue
    /** True = plural/collective crowd (e.g. "Readers", "Soldiers") — NOT a principal character.
     *  Kills the "Readers-as-character" bug. Conservative: false negatives OK. */
    isGroup: boolean;
}

export interface ActionVerb {
    verb: string;                        // "storms", "throws", "sits"
    object?: string;                     // "the folder", "a chair"
    intent: ActionIntent;                // classified intent
    sceneIndex: number;                  // which scene
    lineIndex: number;                   // which line in the screenplay
}

export type { ActionIntent } from '@/engine/locale-keywords';

export interface LocationEntity {
    name: string;                        // "INT. PARK - DAY"
    normalizedName: string;              // "Park"
    environment: 'interior' | 'exterior' | 'mixed';
    timeOfDay: string;                   // "DAY", "NIGHT", "DAWN"
    scenesUsed: number[];                // scene indices using this location
}

export interface PropEntity {
    name: string;                        // "folder", "scooter", "knife"
    mentionCount: number;                // how often it appears
    firstMentionScene: number;
    scenesMentioned: number[];
    associatedCharacter?: string;        // who handles it most
}

export interface SceneNode {
    index: number;
    heading: string;                     // "INT. PARK - DAY"
    location: string;                    // normalized location name
    characters: string[];                // character names present
    actions: SceneAction[];              // character actions
    dramaticQuestion?: string;           // auto-inferred
    turn?: string;                       // what changes (last action)
}

export interface SceneAction {
    character: string;
    verb: string;
    object?: string;
    intent: ActionIntent;
    rawText: string;                     // original action line
}

export interface ExtractedEntities {
    characters: CharacterEntity[];
    locations: LocationEntity[];
    props: PropEntity[];
    sceneGraph: SceneNode[];
    extractedAt: number;
}

/* ═══════════════════════════════════════════════════════════════
   TIER 1: Syntax Entity Extraction
   Pure Fountain element-type parsing — zero heuristics needed
   because the editor already tags every line with its type.
   ═══════════════════════════════════════════════════════════════ */

/** A cue's name: the ONE NAME RULE's typography fold (’ → ', dashes, spaces) + screenplay-utils' (V.O.)/(O.S.)/(CONT'D)
 *  strip — a thin wrapper, never its own cleaning (owner 2026-11-16, entity-name-key.ts). */
function normalizeCharName(raw: string): string {
    return normalizeCharacterName(foldNameChars(raw));
}

/** Title-case a name: "LUIS MARTINEZ" → "Luis Martinez" */
function titleCase(name: string): string {
    return name.split(/\s+/).map(w =>
        w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    ).join(' ');
}

/** Parse location heading into parts */
function parseHeading(heading: string): { name: string; environment: 'interior' | 'exterior' | 'mixed'; timeOfDay: string } {
    const trimmed = heading.trim();
    
    // Extract environment
    let environment: 'interior' | 'exterior' | 'mixed' = 'interior';
    if (/^EXT\./i.test(trimmed)) environment = 'exterior';
    else if (/^INT\.?\/?EXT\./i.test(trimmed) || /^I\/E\./i.test(trimmed)) environment = 'mixed';
    
    // Strip prefix
    const withoutPrefix = trimmed
        .replace(/^(INT\.?\/?EXT\.|I\/E\.|INT\.|EXT\.)\s*/i, '')
        .trim();
    
    // Extract time of day (after last dash or em-dash)
    const timeSplit = withoutPrefix.split(/\s*[-–—]\s*/);
    const lastPart = timeSplit[timeSplit.length - 1]?.trim().toUpperCase() || '';
    const TIME_KEYWORDS = TIME_HEADING_KEYWORDS;
    
    let timeOfDay = 'DAY'; // default
    let name = withoutPrefix;
    
    if (TIME_KEYWORDS.has(lastPart) && timeSplit.length > 1) {
        timeOfDay = lastPart;
        name = timeSplit.slice(0, -1).join(' - ').trim();
    }
    
    return { name, environment, timeOfDay };
}

/* ═══════════════════════════════════════════════════════════════
   TIER 2: Action Verb Extraction
   Parses action lines to find character-verb-object triples.
   ═══════════════════════════════════════════════════════════════ */

function classifyIntent(verb: string): ActionIntent {
    return CENTRAL_INTENT_MAP[verb.toLowerCase()] || 'neutral';
}

/**
 * Extract character-verb-object triples from an action line.
 * 
 * Patterns recognized:
 *   "EVA storms in"              → { char: EVA, verb: storms, object: undefined }
 *   "She throws the folder"      → { char: She (resolve), verb: throws, object: folder }
 *   "MARCOS sits quietly"        → { char: MARCOS, verb: sits }
 *   "He and MARIA walk away"     → { char: He (resolve), verb: walk } + { char: MARIA, verb: walk }
 */

// Common action verbs to search for in text
// Action verb regex — matches any verb from CENTRAL_INTENT_MAP (EN + ES)
const ACTION_VERB_RE = CENTRAL_ACTION_VERB_RE;

// Pronoun resolution — track last mentioned character
const PRONOUNS_MALE = CENTRAL_PRONOUNS_MALE;
const PRONOUNS_FEMALE = CENTRAL_PRONOUNS_FEMALE;

function extractActionsFromLine(
    text: string,
    knownCharacters: Set<string>,
    lastMaleChar: string | null,
    lastFemaleChar: string | null,
): SceneAction[] {
    const results: SceneAction[] = [];
    const trimmed = text.trim();
    if (!trimmed) return results;

    // Split on periods/semicolons for multi-action lines
    const clauses = trimmed.split(/[.;]\s+/);

    for (const clause of clauses) {
        // Try pattern: "NAME verb ..."
        const words = clause.split(/\s+/);
        if (words.length < 2) continue;

        let character: string | null = null;
        let verbStartIdx = -1;

        // Check if first word(s) are a character name
        // Try two-word names first, then one-word
        const firstTwoWords = words.slice(0, 2).join(' ').toUpperCase();
        const firstWord = words[0];
        const firstWordUpper = firstWord.toUpperCase();

        if (knownCharacters.has(firstTwoWords)) {
            character = firstTwoWords;
            verbStartIdx = 2;
        } else if (knownCharacters.has(firstWordUpper)) {
            character = firstWordUpper;
            verbStartIdx = 1;
        } else if (PRONOUNS_MALE.has(firstWord.toLowerCase())) {
            character = lastMaleChar;
            verbStartIdx = 1;
        } else if (PRONOUNS_FEMALE.has(firstWord.toLowerCase())) {
            character = lastFemaleChar;
            verbStartIdx = 1;
        }

        if (character && verbStartIdx > 0 && verbStartIdx < words.length) {
            const verbCandidate = words[verbStartIdx].toLowerCase().replace(/[^a-z]/g, '');
            if (ACTION_VERB_RE.test(verbCandidate)) {
                const restWords = words.slice(verbStartIdx + 1);
                const objectStr = restWords.length > 0 ? restWords.join(' ').replace(/^(the|a|an|his|her|their|its)\s+/i, '').trim() : undefined;
                
                results.push({
                    character,
                    verb: verbCandidate,
                    object: objectStr && objectStr.length > 0 && objectStr.length < 50 ? objectStr : undefined,
                    intent: classifyIntent(verbCandidate),
                    rawText: clause.trim(),
                });
            }
        }
    }

    return results;
}

/* ═══════════════════════════════════════════════════════════════
   TIER 3: Scene Graph Construction
   Builds per-scene dramatic structure from Tier 1 + 2.
   ═══════════════════════════════════════════════════════════════ */

/** Infer a dramatic question from the first significant action in a scene */
function inferDramaticQuestion(actions: SceneAction[]): string | undefined {
    if (actions.length === 0) return undefined;
    
    const first = actions[0];
    const isSpanish = getStoredLanguage() === 'es';
    
    if (isSpanish) {
        switch (first.intent) {
            case 'aggressive':  return `¿Qué va a destruir ${first.character}?`;
            case 'emotional':   return `¿Qué siente ${first.character}?`;
            case 'passive':     return `¿Qué espera ${first.character}?`;
            case 'movement':    return `¿A dónde va ${first.character}?`;
            case 'interaction': return first.object
                ? `¿Por qué es importante ${first.object}?`
                : `¿Qué hace ${first.character}?`;
            case 'communication': return `¿Qué necesita decir ${first.character}?`;
            default:            return `¿Qué le pasa a ${first.character}?`;
        }
    }
    switch (first.intent) {
        case 'aggressive':
            return `What will ${first.character} destroy?`;
        case 'emotional':
            return `What is ${first.character} feeling?`;
        case 'passive':
            return `What is ${first.character} waiting for?`;
        case 'movement':
            return `Where is ${first.character} going?`;
        case 'interaction':
            return first.object
                ? `Why is the ${first.object} important?`
                : `What is ${first.character} doing?`;
        case 'communication':
            return `What does ${first.character} need to say?`;
        default:
            return `What happens to ${first.character}?`;
    }
}

/* ═══════════════════════════════════════════════════════════════
   MAIN EXTRACTION FUNCTION
   ═══════════════════════════════════════════════════════════════ */

/* ─── Module-level constants shared by extractEntities + buildSceneEntityIndex ─── */

/** ALL-CAPS tokens in action lines that are NOT character names. */
const NON_CHARACTER_CAPS = new Set([
    'INT', 'EXT', 'DAY', 'NIGHT', 'MORNING', 'EVENING', 'DAWN', 'DUSK',
    'SUNSET', 'SUNRISE', 'CONTINUOUS', 'LATER', 'MOMENTS',
    'FADE', 'CUT', 'DISSOLVE', 'SMASH', 'MATCH',
    'WIDER', 'CLOSER', 'ANGLE', 'INSERT', 'POV', 'SERIES', 'SEQUENCE',
    'MONTAGE', 'SUPER', 'TITLE', 'END', 'BLACK', 'WHITE',
    'THE', 'AND', 'BUT', 'TWO', 'THREE', 'FOUR',
]);

/**
 * Regex that finds ALL-CAPS tokens in action text.
 * NOTE: this regex uses the `g` flag — always reset `.lastIndex = 0` before use
 * or create a local copy via `new RegExp(CAPS_TOKEN_RE.source, 'g')`.
 * Quotes: straight AND curly (“BOB”, ‘BOB’, BOB’S) — pasted scripts from Word/Final Draft use curly
 * quotes, and those names used to be missed (owner OK 2026-11-01). A possessive ('S / ’S) is folded
 * onto the name: BOB’S → BOB.
 */
const CAPS_TOKEN_RE = /(?:^|[\s"“‘(])(?:A |An |The )?([A-Z][A-Z'’-]{2,})(?=[\s,.)"”’!?…]|$)/g;
/** BOB’S / BOB'S → BOB; a trailing apostrophe (BOB’ at a closing quote) is dropped. */
const capsName = (raw: string): string => raw.replace(/['’]S$/, '').replace(/['’]+$/, '');

/**
 * v1.9 — is this character-cue text a NAME? A cue line like "G...-" or "GIVE IT!" is a
 * shouted/cut-off line, not a person: it must not become a Bible character.
 * Allowed: letters (any language), spaces, . ' ’ - and a trailing (V.O.)/(O.S.)/(CONT'D).
 */
export function isNameLikeCue(raw: string): boolean {
    const name = raw.replace(/\s*\(.*?\)\s*$/, '').trim();
    if (name.length < 2) return false;
    if (!/^[\p{L}][\p{L} .'’-]*$/u.test(name)) return false;
    if (/[.-]$/.test(name) && !/\b(?:JR|SR|DR|MR|MRS|MS|ST)\.$/i.test(name)) return false; // "G..." / "G-"
    return /\p{L}{2,}/u.test(name);
}

export function extractEntities(lines: ScreenplayLine[], markedCharacters: string[] = []): ExtractedEntities {
    // ── Pass 1: Build scene boundaries ──
    const scenes: { startIdx: number; heading: string }[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type === 'scene-heading' && lines[i].text.trim()) {
            scenes.push({ startIdx: i, heading: lines[i].text.trim() });
        }
    }

    // If no scene headings, treat entire document as scene 0
    if (scenes.length === 0) {
        scenes.push({ startIdx: 0, heading: 'UNTITLED SCENE' });
    }

    // ── Pass 2: Extract characters (Tier 1) ──
    const charMap = new Map<string, CharacterEntity>();
    
    function getOrCreateChar(rawName: string, sceneIdx: number): CharacterEntity {
        const cleaned = normalizeCharName(rawName);
        const key = cleaned.toUpperCase();
        if (!charMap.has(key)) {
            charMap.set(key, {
                name: key,
                normalizedName: titleCase(cleaned),
                firstAppearanceScene: sceneIdx,
                scenesPresent: [sceneIdx],
                dialogueCount: 0,
                actionVerbs: [],
                isProtagonist: false,
                isGroup: detectIsGroup(key),
            });
        }
        const entity = charMap.get(key)!;
        if (!entity.scenesPresent.includes(sceneIdx)) {
            entity.scenesPresent.push(sceneIdx);
        }
        return entity;
    }

    // Determine which scene a line belongs to
    function sceneIndexForLine(lineIdx: number): number {
        for (let s = scenes.length - 1; s >= 0; s--) {
            if (lineIdx >= scenes[s].startIdx) return s;
        }
        return 0;
    }

    // Extract characters from character-type lines and count dialogue
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const sceneIdx = sceneIndexForLine(i);

        if (line.type === 'character' && line.text.trim()) {
            if (isNameLikeCue(line.text)) getOrCreateChar(line.text.trim(), sceneIdx);
        } else if (line.type === 'dialogue') {
            // Find the character this dialogue belongs to (look backward)
            for (let j = i - 1; j >= 0; j--) {
                if (lines[j].type === 'character' && lines[j].text.trim()) {
                    if (!isNameLikeCue(lines[j].text)) break;
                    const char = getOrCreateChar(lines[j].text.trim(), sceneIdx);
                    char.dialogueCount++;
                    break;
                }
                // Stop at scene heading
                if (lines[j].type === 'scene-heading') break;
            }
        }
    }

    // ── Pass 2.5: Silent characters — ALL-CAPS introductions in action ──
    // Screenwriting convention: a character's introduction is CAPITALIZED
    // in action ("ATHENA stands before her.", "A RIDER drives."). Cue-only
    // extraction misses characters who never speak (owner-reported:
    // Athena absent from the Bible). Deterministic evidence filter:
    //   - token appears in a MIXED-case action line (fully-caps lines are
    //     shot subheadings / sound emphasis like "BEEP. BEEP.")
    //   - seen in ≥2 distinct action lines
    //   - at least once followed by an action verb or a comma-description
    //     ("A WOMAN, mid-30s") — excludes emphasized objects ("the ECG line")
    // NON_CHARACTER_CAPS and CAPS_TOKEN_RE are declared at module scope above.

    // Occurrences are counted per MENTION (not per line) — action lines
    // may be reflowed paragraphs holding several mentions.
    // "NAME (age)," — an UNambiguous single-mention intro (the owner's "DEKE (40s), a trucker…"
    // extras): age-in-parens immediately after a CAPS token, then a comma-description. No other
    // CAPS noun writes like this, so ONE such mention is sufficient on its own — it does not need
    // a second occurrence the way a bare CAPS token does (anti-false-positive for things like
    // "THE DINER hums"). Age may be a number ("40s"), a decade word, or a plain number ("7").
    const AGE_PAREN_RE = /^\s*\(\s*\d{1,3}'?s?\s*\)/;
    // leo-script-read (owner 2026-11-23, "POOF" became a character): a CAPS word that is EXCLAIMED every time it is
    // written ("POOF!", "BANG! BANG!") is a sound, never a person — unless it speaks (a cue, Pass 2) or is introduced
    // NAME (age). Counted below in `sound` (every CAPS mention) + `soundAlways` (also every normal-case use: "Poof!").
    const capsIntro = new Map<string, { idxs: number[]; strong: boolean; ageIntro: boolean; sound: boolean }>();
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type !== 'action') continue;
        const text = lines[i].text.trim();
        if (!text || text === text.toUpperCase()) continue;
        CAPS_TOKEN_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = CAPS_TOKEN_RE.exec(text)) !== null) {
            const token = capsName(m[1]);
            if (token.length < 3 || NON_CHARACTER_CAPS.has(token)) continue;
            const after = text.slice(m.index + m[0].length);
            const nextWord = (after.trimStart().match(/^[a-zA-Z'’-]+/) || [''])[0]
                .toLowerCase().replace(/[^a-z]/g, '');
            const entry = capsIntro.get(token) ?? { idxs: [], strong: false, ageIntro: false, sound: true };
            entry.idxs.push(i);
            if (!/^\s*!/.test(after)) entry.sound = false;
            if (after.startsWith(',') || (nextWord && ACTION_VERB_RE.test(nextWord))) {
                entry.strong = true;
            }
            if (AGE_PAREN_RE.test(after)) entry.ageIntro = true;
            capsIntro.set(token, entry);
        }
    }
    // v1.9: the screenplay convention is to CAPITALIZE a character ONCE, when introduced, then
    // write the name normally ("HERMES runs…" … "Hermes smiles."). So one CAPS introduction
    // that is later written in normal case is a character. Acronyms/sounds never appear in
    // normal case ("CRT", "BANG"), so they don't qualify.
    const normalCaseUse = (token: string): boolean => {
        const title = token.charAt(0) + token.slice(1).toLowerCase();
        const re = new RegExp(`(^|[^\\p{L}])${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u');
        return lines.some((l) => (l.type === 'action' || l.type === 'dialogue' || l.type === 'parenthetical') && re.test(l.text));
    };
    // every normal-case use exclaimed too ("Poof!") — one calm "Poof smiles." makes it a name again
    const exclaimedOnly = (token: string): boolean => {
        const title = token.charAt(0) + token.slice(1).toLowerCase();
        const re = new RegExp(`(^|[^\\p{L}])${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])(?!\\s*!)`, 'u');
        return !lines.some((l) => (l.type === 'action' || l.type === 'dialogue' || l.type === 'parenthetical') && re.test(l.text));
    };
    for (const [token, ev] of capsIntro) {
        if (ev.sound && !ev.ageIntro && !charMap.has(token) && exclaimedOnly(token)) continue; // a sound word, not a character
        if ((ev.idxs.length >= 2 && ev.strong) || ev.ageIntro || normalCaseUse(token)) {
            for (const idx of new Set(ev.idxs)) {
                getOrCreateChar(token, sceneIndexForLine(idx));
            }
        }
    }

    // ── Pass 2.6: characters the WRITER marked ("Make character") — always characters ──
    for (const raw of markedCharacters) {
        const name = raw.trim();
        if (!name) continue;
        const re = new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu');
        let found = false;
        for (let i = 0; i < lines.length; i++) {
            if (re.test(lines[i].text)) { getOrCreateChar(name, sceneIndexForLine(i)); found = true; }
        }
        if (!found) getOrCreateChar(name, 0);
    }

    // ── Pass 3: Extract locations (Tier 1) ──
    const locMap = new Map<string, LocationEntity>();
    
    for (let s = 0; s < scenes.length; s++) {
        const parsed = parseHeading(scenes[s].heading);
        // ONE NAME RULE: "AMANDA’S LIVING ROOM" and "AMANDA'S LIVING ROOM" are one place.
        const key = entityNameKey('location', scenes[s].heading);
        
        if (!locMap.has(key)) {
            locMap.set(key, {
                name: scenes[s].heading,
                normalizedName: titleCase(parsed.name),
                environment: parsed.environment,
                timeOfDay: parsed.timeOfDay,
                scenesUsed: [s],
            });
        } else {
            const loc = locMap.get(key)!;
            if (!loc.scenesUsed.includes(s)) {
                loc.scenesUsed.push(s);
            }
        }
    }

    // ── Pass 4: Extract actions (Tier 2) ──
    const knownCharNames = new Set(Array.from(charMap.keys()));
    const sceneNodes: SceneNode[] = [];
    
    // Track last male/female character for pronoun resolution
    let lastMaleChar: string | null = null;
    let lastFemaleChar: string | null = null;

    for (let s = 0; s < scenes.length; s++) {
        const startIdx = scenes[s].startIdx;
        const endIdx = s < scenes.length - 1 ? scenes[s + 1].startIdx : lines.length;
        
        const sceneChars = new Set<string>();
        const sceneActions: SceneAction[] = [];

        for (let i = startIdx; i < endIdx; i++) {
            const line = lines[i];
            
            // Track characters in this scene
            if (line.type === 'character' && line.text.trim()) {
                const name = normalizeCharName(line.text.trim()).toUpperCase();
                sceneChars.add(name);
                
                // Simple pronoun heuristic — assume last character is the pronoun target
                // (Real productions would need gender metadata, but this is a good start)
                // Default: alternate assignment based on order
                if (!lastMaleChar) lastMaleChar = name;
                else lastFemaleChar = name;
            }
            
            // Extract actions from action lines
            if (line.type === 'action' && line.text.trim()) {
                const actions = extractActionsFromLine(
                    line.text, knownCharNames, lastMaleChar, lastFemaleChar
                );
                
                for (const action of actions) {
                    sceneActions.push(action);
                    sceneChars.add(action.character);
                    
                    // Record verb on the character entity
                    const char = charMap.get(action.character);
                    if (char) {
                        char.actionVerbs.push({
                            verb: action.verb,
                            object: action.object,
                            intent: action.intent,
                            sceneIndex: s,
                            lineIndex: i,
                        });
                    }
                }
            }
        }

        const parsed = parseHeading(scenes[s].heading);
        sceneNodes.push({
            index: s,
            heading: scenes[s].heading,
            location: titleCase(parsed.name),
            characters: Array.from(sceneChars),
            actions: sceneActions,
            dramaticQuestion: inferDramaticQuestion(sceneActions),
            turn: sceneActions.length > 0
                ? sceneActions[sceneActions.length - 1].rawText
                : undefined,
        });
    }

    // ── Pass 5: Extract props (Tier 1.5) ──
    // Look for recurring nouns in action lines that aren't character names
    const propCounts = new Map<string, { count: number; firstScene: number; scenes: Set<number>; associatedChar?: string }>();
    const COMMON_WORDS = STOP_WORDS;
    
    for (const scene of sceneNodes) {
        for (const action of scene.actions) {
            if (action.object) {
                // Normalize: lowercase, strip articles
                const obj = action.object.toLowerCase()
                    .replace(/^(the|a|an)\s+/i, '')
                    .replace(/[^a-z\s-]/g, '')
                    .trim();
                
                if (obj.length >= 3 && obj.length <= 30 && !COMMON_WORDS.has(obj) && !knownCharNames.has(obj.toUpperCase())) {
                    const existing = propCounts.get(obj);
                    if (existing) {
                        existing.count++;
                        existing.scenes.add(scene.index);
                    } else {
                        propCounts.set(obj, {
                            count: 1,
                            firstScene: scene.index,
                            scenes: new Set([scene.index]),
                            associatedChar: action.character,
                        });
                    }
                }
            }
        }
    }

    // Only keep props mentioned 2+ times (recurring = significant)
    const props: PropEntity[] = Array.from(propCounts.entries())
        .filter(([, data]) => data.count >= 2)
        .map(([name, data]) => ({
            name: titleCase(name),
            mentionCount: data.count,
            firstMentionScene: data.firstScene,
            scenesMentioned: Array.from(data.scenes),
            associatedCharacter: data.associatedChar ? titleCase(data.associatedChar) : undefined,
        }))
        .sort((a, b) => b.mentionCount - a.mentionCount);

    // ── Pass 6: Determine protagonist ──
    const characters = Array.from(charMap.values());
    if (characters.length > 0) {
        // Protagonist = most scenes + most dialogue (weighted)
        let maxScore = -1;
        let protagonistName = '';
        for (const char of characters) {
            const score = char.scenesPresent.length * 2 + char.dialogueCount;
            if (score > maxScore) {
                maxScore = score;
                protagonistName = char.name;
            }
        }
        const protag = charMap.get(protagonistName);
        if (protag) protag.isProtagonist = true;
    }

    return {
        characters: characters.sort((a, b) => {
            // Protagonist first, then by scene count
            if (a.isProtagonist) return -1;
            if (b.isProtagonist) return 1;
            return b.scenesPresent.length - a.scenesPresent.length;
        }),
        locations: Array.from(locMap.values()).sort((a, b) => b.scenesUsed.length - a.scenesUsed.length),
        props,
        sceneGraph: sceneNodes,
        extractedAt: Date.now(),
    };
}

/* ═══════════════════════════════════════════════════════════════
   PASS 1 — Scene↔Entity Indexer (Bible deep-extraction, Phase 2)
   
   buildSceneEntityIndex(lines, scenes) → SceneEntityIndex
   
   Pure, deterministic, zero-LLM. No network. No randomness.
   Outputs the retrieval index consumed by Pass 2 (semantic).
   ═══════════════════════════════════════════════════════════════ */

/* ─── isGroup detection ─── */

/** Known collective / crowd noun roots (conservative list — false negatives OK). */
const GROUP_ROOTS = new Set([
    // English plurals
    'READERS', 'BYSTANDERS', 'SOLDIERS', 'GUARDS', 'PEDESTRIANS', 'WORKERS',
    'STUDENTS', 'PASSENGERS', 'CITIZENS', 'VILLAGERS', 'PROTESTERS', 'SPECTATORS',
    'MOURNERS', 'VOTERS', 'FANS', 'REPORTERS', 'OFFICERS', 'AGENTS', 'TOURISTS',
    'SHOPPERS', 'COMMUTERS', 'CHILDREN', 'EXTRAS', 'ONLOOKERS',
    // Inherently collective (no trailing s)
    'CROWD', 'MOB', 'AUDIENCE', 'STAFF', 'CREW', 'TEAM', 'GANG', 'THRONG',
    'HORDE', 'FLOCK', 'PACK', 'PEOPLE', 'FOLK', 'ARMY', 'TROOPS', 'CLERGY',
    'PRESS', 'PUBLIC', 'CHORUS', 'ENSEMBLE', 'JURY', 'COMMITTEE',
]);

/**
 * Detect whether a raw character name (ALL-CAPS, already normalized) represents
 * a plural background group rather than a single principal character.
 *
 * Strategy (conservative — false negatives preferred to false positives):
 *  1. Direct match against the known GROUP_ROOTS set.
 *  2. Ends in 'S' AND passes a suffix heuristic (common plural endings).
 *
 * Examples:
 *   detectIsGroup('READERS')    → true
 *   detectIsGroup('NOUS')       → false   (ends in S but not a plural)
 *   detectIsGroup('HERMES')     → false
 *   detectIsGroup('SOLDIERS')   → true
 *   detectIsGroup('MARCUS')     → false   (proper name ending in S)
 */
export function detectIsGroup(name: string): boolean {
    const upper = name.toUpperCase().trim();

    // Direct match first — most reliable
    if (GROUP_ROOTS.has(upper)) return true;

    // Ends in S + common crowd-plural suffixes only
    // Exclude: -us (Marcus, Hermes, Nexus), -ous (Nous), -is (Alexis),
    //           -ss (boss), -ess (princess), -ness, -ness
    const PLURAL_SUFFIX_RE = /(?:ERS|ORS|DERS|TERS|NERS|STERS|ANS|IANS|IANS|ENS|MEN|DIERS|DREN)$/;
    if (PLURAL_SUFFIX_RE.test(upper)) return true;

    return false;
}

/* ─── djb2 hash (fast, stable, no crypto) ─── */

function djb2Hash(str: string): string {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        // djb2: hash = hash * 33 ^ char
        hash = ((hash << 5) + hash) ^ str.charCodeAt(i);
        hash = hash >>> 0; // keep 32-bit unsigned
    }
    return hash.toString(16).padStart(8, '0');
}

/* ─── Scene boundary resolver ─── */

/** Minimal scene descriptor consumed by buildSceneEntityIndex. */
export interface SceneDescriptor {
    id: string;
    heading: string;
    timeOfDay: string;
    order: number;
}

/* ─── Prop keyword detector (for prop→scene mapping) ─── */

const PROP_KEYWORDS = [
    'orb', 'earth orb', 'headphones', 'folder', 'knife', 'gun', 'bag', 'phone',
    'camera', 'book', 'letter', 'key', 'sword', 'torch', 'crown', 'map',
];

function extractPropMentions(text: string): string[] {
    const lower = text.toLowerCase();
    return PROP_KEYWORDS.filter(kw => lower.includes(kw));
}

/* ─── Creative beat detection ─── */

/** Signals that trigger each creative-beat kind (case-insensitive). */
const MONTAGE_RE    = /\bMONTAGE\b|SERIES\s+OF\s+SHOTS/i;
const PORTAL_RE     = /\bportal\b/i;
const DREAM_RE      = /\bdream\b|\bvision\b/i;
const STYLE_MORPH_RE = /becomes|turns\s+into/gi;

function detectCreativeBeats(
    lines: ScreenplayLine[],
    scenes: SceneDescriptor[],
): CreativeBeat[] {
    const beats: CreativeBeat[] = [];
    const boundaries: Array<{ startLineIdx: number; scene: SceneDescriptor }> = [];
    let scenePtr = 0;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type === 'scene-heading' && scenePtr < scenes.length) {
            boundaries.push({ startLineIdx: i, scene: scenes[scenePtr] });
            scenePtr++;
        }
    }

    function sceneForLine(lineIdx: number): SceneDescriptor | null {
        let result: SceneDescriptor | null = null;
        for (const b of boundaries) {
            if (lineIdx >= b.startLineIdx) result = b.scene;
            else break;
        }
        return result;
    }

    // 1. TIMELESS headings → kind='timeless'
    const timelessSeen = new Set<string>();
    for (const b of boundaries) {
        if (/\bTIMELESS\b/i.test(b.scene.timeOfDay) || /\bTIMELESS\b/i.test(b.scene.heading)) {
            if (!timelessSeen.has(b.scene.id)) {
                timelessSeen.add(b.scene.id);
                beats.push({ sceneId: b.scene.id, kind: 'timeless' });
            }
        }
    }

    // 2. Scan action + heading lines for remaining cues
    const montageByScene  = new Set<string>();
    const portalByScene   = new Set<string>();
    const dreamByScene    = new Set<string>();
    const morphByScene    = new Map<string, number>(); // sceneId → count of 'becomes'/'turns into'

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.type !== 'action' && line.type !== 'scene-heading') continue;
        const text = line.text;
        const scene = sceneForLine(i);
        if (!scene) continue;

        // MONTAGE / SERIES OF SHOTS
        if (MONTAGE_RE.test(text) && !montageByScene.has(scene.id)) {
            montageByScene.add(scene.id);
            beats.push({ sceneId: scene.id, kind: 'montage', note: text.trim().slice(0, 120) });
        }

        // Portal
        if (PORTAL_RE.test(text) && !portalByScene.has(scene.id)) {
            portalByScene.add(scene.id);
            beats.push({ sceneId: scene.id, kind: 'portal', note: text.trim().slice(0, 120) });
        }

        // Dream / vision
        if (DREAM_RE.test(text) && !dreamByScene.has(scene.id)) {
            dreamByScene.add(scene.id);
            beats.push({ sceneId: scene.id, kind: 'dream', note: text.trim().slice(0, 120) });
        }

        // Style-morph: count 'becomes' / 'turns into' occurrences in line
        const morphMatches = text.match(STYLE_MORPH_RE);
        if (morphMatches && morphMatches.length >= 2) {
            if (!morphByScene.has(scene.id)) {
                morphByScene.set(scene.id, morphMatches.length);
                beats.push({ sceneId: scene.id, kind: 'style-morph', note: text.trim().slice(0, 120) });
            }
        }
    }

    return beats;
}

/**
 * buildSceneEntityIndex — Pass 1 of the Bible deep-extraction pipeline.
 *
 * Builds the deterministic scene↔entity index from raw screenplay lines
 * and a scene descriptor array. Pure function — no network, no AI, no side
 * effects. Returns a SceneEntityIndex suitable for:
 *   - Driving Pass 2 retrieval (feed each entity only its own scenes)
 *   - Incremental re-extraction (dirty-scene detection via sourceHash)
 *   - Naming looks by scene anchor (§2.7 of the spec)
 *
 * @param lines   ScreenplayLine[] — the raw screenplay (read-only)
 * @param scenes  SceneDescriptor[] — ordered scene list with stable ids
 * @returns       SceneEntityIndex
 */
export function buildSceneEntityIndex(
    lines: ScreenplayLine[],
    scenes: SceneDescriptor[],
): SceneEntityIndex {
    /* ── 1. sourceHash ── */
    // Stable hash of all line texts (not ids, which may be synthetic).
    const corpus = lines.map(l => l.text).join('\x00');
    const sourceHash = djb2Hash(corpus);

    /* ── 2. Build scene boundaries ── */
    // Map: scene array index → scene descriptor
    // We walk lines top-to-bottom; each scene-heading advances the pointer.
    const boundaries: Array<{ startLineIdx: number; scene: SceneDescriptor }> = [];
    let scenePtr = 0;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].type === 'scene-heading' && scenePtr < scenes.length) {
            boundaries.push({ startLineIdx: i, scene: scenes[scenePtr] });
            scenePtr++;
        }
    }

    function sceneForLine(lineIdx: number): SceneDescriptor | null {
        let result: SceneDescriptor | null = null;
        for (const b of boundaries) {
            if (lineIdx >= b.startLineIdx) result = b.scene;
            else break;
        }
        return result;
    }

    /* ── 3. Entity↔scene mapping ── */
    // entityScenes: entityId → Set<sceneId>
    // sceneEntities: sceneId → Set<entityId>
    const entityScenesMap = new Map<string, Set<string>>();
    const sceneEntitiesMap = new Map<string, Set<string>>();

    // Initialize scene buckets
    for (const sc of scenes) {
        sceneEntitiesMap.set(sc.id, new Set());
    }

    function record(entityId: string, sceneId: string): void {
        if (!entityScenesMap.has(entityId)) {
            entityScenesMap.set(entityId, new Set());
        }
        entityScenesMap.get(entityId)!.add(sceneId);
        const bucket = sceneEntitiesMap.get(sceneId);
        if (bucket) bucket.add(entityId);
    }

    // Scan lines: character cues + dialogue attribution → entity presence
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const scene = sceneForLine(i);
        if (!scene) continue;

        if (line.type === 'character' && line.text.trim()) {
            // Character cue → entity id = normalized name (ALL-CAPS, no extensions)
            const name = normalizeCharName(line.text.trim()).toUpperCase();
            if (name) record(name, scene.id);
        }

        if (line.type === 'action' && line.text.trim()) {
            // Check for ALL-CAPS tokens that are known characters
            // and also scan for prop keywords
            const actionText = line.text;

            // Scan action for ALL-CAPS character introductions (mirrors extractEntities logic)
            CAPS_TOKEN_RE.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = CAPS_TOKEN_RE.exec(actionText)) !== null) {
                const token = capsName(m[1]);
                if (!NON_CHARACTER_CAPS.has(token) && token.length >= 3) {
                    // Only record if it looks like a plausible entity (name-like)
                    // We don't gate on >=2 lines here — indexer is more liberal.
                    record(token, scene.id);
                }
            }

            // Prop mentions
            const props = extractPropMentions(actionText);
            for (const prop of props) {
                // Prop id = "prop:" + normalized name
                const propId = `prop:${prop.replace(/\s+/g, '_')}`;
                record(propId, scene.id);
            }
        }
    }

    /* ── 4. Serialize to plain Records ── */
    const entityScenes: Record<string, string[]> = {};
    for (const [entityId, sceneIds] of entityScenesMap) {
        entityScenes[entityId] = Array.from(sceneIds);
    }

    const sceneEntities: Record<string, string[]> = {};
    for (const [sceneId, entityIds] of sceneEntitiesMap) {
        sceneEntities[sceneId] = Array.from(entityIds);
    }

    /* ── 5. Creative beats ── */
    const creativeBeats = detectCreativeBeats(lines, scenes);

    return {
        entityScenes,
        sceneEntities,
        creativeBeats,
        builtAt: Date.now(),
        sourceHash,
    };
}

/** Character names in the script (speaking + CAPS-introduced + writer-marked), UPPERCASE. */
export function scriptCharacterNames(lines: ScreenplayLine[], markedCharacters: string[] = []): Set<string> {
    return new Set(extractEntities(lines, markedCharacters).characters.map((c) => c.name.toUpperCase()));
}

/* ═══════════════════════════════════════════════════════════════
   Scene cast — every character a scene NAMES, extras included (owner 2026-10-30).
   ═══════════════════════════════════════════════════════════════ */

/**
 * THE scene's cast, by name, in first-appearance order within this scene's lines.
 *
 * A character counts when the scene has a cue for them (they speak) OR an action line names
 * them — a CAPS intro ("DEKE (40s)") or a later plain-name mention ("Deke leans back"). This is
 * how a silent extra (never cued, never speaks) still belongs to the scene's cast: `materialize-
 * scenes.ts` already proved the name is a real character (via `scriptCharacterNames`/
 * `extractEntities`, which filter crowds and false positives) — this function only decides
 * WHICH scene an already-known name belongs to. It never invents a new character.
 *
 * `sceneLines` = this one scene's lines only (the caller's slice, heading excluded or not —
 * either is fine, a scene-heading line is simply never a match).
 * `knownCharacters` = UPPERCASE names already vetted (e.g. the same set passed to
 * `extractShotClusters`).
 */
export function sceneCharacterNames(sceneLines: ScreenplayLine[], knownCharacters: Set<string>): string[] {
    if (knownCharacters.size === 0) return [];
    const seen = new Set<string>();
    const order: string[] = [];
    // Longest names first so a two-word name's parts don't get matched piecemeal.
    const names = Array.from(knownCharacters).sort((a, b) => b.length - a.length);
    const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    for (const line of sceneLines) {
        if (line.type === 'character' && line.text.trim()) {
            const cued = normalizeCharName(line.text.trim()).toUpperCase();
            if (knownCharacters.has(cued) && !seen.has(cued)) { seen.add(cued); order.push(cued); }
            continue;
        }
        if (line.type !== 'action') continue;
        const text = line.text;
        // Every known name mentioned in this line, in READING order (two extras named in one
        // sentence — "WALT (70s) and JUNE (70s)" — must land in the order the page reads them).
        const hits: Array<{ name: string; idx: number }> = [];
        for (const name of names) {
            if (seen.has(name)) continue;
            const re = new RegExp(`(^|[^\\p{L}])${escaped(name)}(?![\\p{L}])`, 'iu');
            const m = re.exec(text);
            if (m) hits.push({ name, idx: m.index });
        }
        hits.sort((a, b) => a.idx - b.idx);
        for (const h of hits) { if (!seen.has(h.name)) { seen.add(h.name); order.push(h.name); } }
    }
    return order;
}
