/* ═══════════════════════════════════════════════════════════════
   Story Town — Deterministic Bible Collection from StoryScene[]

   Replaces the LLM-based Bible Extractor. The story LLM already
   puts all character, location, and object data into StoryScene[].
   This function collects and organizes it — zero API calls.
   ═══════════════════════════════════════════════════════════════ */

import type { StoryScene } from '@/lib/types';
import type {
    ProductionBibles,
    CharacterBible,
    LocationBible,
    ObjectBible,
    WorldContext,
} from '@/lib/agents/types';
import { normalizeCharacterName } from '@/lib/screenplay-utils';
import { CLOTHING_KEYWORDS, TRAIT_PATTERNS, TIME_GROUPS } from '@/engine/locale-keywords';

/**
 * Collect production bibles deterministically from StoryScene data.
 * No LLM call — just organizing what the story LLM already created.
 */
export function collectBiblesFromScenes(
    scenes: StoryScene[],
    conceptId: number,
): ProductionBibles {
    const characters = collectCharacters(scenes);
    const locations = collectLocations(scenes);
    const objects = collectObjects(scenes);
    const worldContext = inferWorldContext(scenes);

    return {
        characters,
        locations,
        objects,
        worldContext,
        extractedAt: Date.now(),
        sourceConceptId: conceptId,
    };
}

/* ─── Character Collection ─── */

function collectCharacters(scenes: StoryScene[]): CharacterBible[] {
    // Map: character name → aggregated data
    const charMap = new Map<string, {
        name: string;
        descriptions: string[];
        wardrobe: string[];
        emotions: string[];
        sceneIds: string[];
    }>();

    for (const scene of scenes) {
        // Register characters from scene.characters[]
        for (const charName of scene.characters) {
            const normalized = normalizeCharacterName(charName);
            if (!normalized) continue;

            if (!charMap.has(normalized)) {
                charMap.set(normalized, {
                    name: normalized,
                    descriptions: [],
                    wardrobe: [],
                    emotions: [],
                    sceneIds: [],
                });
            }

            const entry = charMap.get(normalized)!;
            entry.sceneIds.push(scene.id);
        }

        // Mine character descriptions from beats
        for (const beat of scene.beats) {
            if (!beat.subject) continue;

            // Find which character this beat describes.
            // Use word-boundary regex so short names (e.g. "Al") don't
            // false-positive on words like "also" or "already".
            for (const [name, entry] of charMap) {
                const namePattern = new RegExp(
                    `\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
                    'i',
                );
                if (namePattern.test(beat.subject)) {
                    entry.descriptions.push(beat.subject);
                    if (beat.emotion) entry.emotions.push(beat.emotion);
                    break;
                }
            }
        }

        // Collect wardrobe from continuity
        if (scene.continuity?.wardrobe?.length) {
            for (const [, entry] of charMap) {
                if (entry.sceneIds.includes(scene.id)) {
                    entry.wardrobe.push(...scene.continuity.wardrobe);
                }
            }
        }
    }

    // Convert to CharacterBible
    return Array.from(charMap.values()).map((entry, idx) => {
        // Find the richest description (longest)
        const bestDescription = entry.descriptions
            .sort((a, b) => b.length - a.length)[0] || entry.name;

        // Parse appearance from the best description
        const appearance = parseAppearance(bestDescription, entry.wardrobe);

        return {
            id: `char-${idx}-${Date.now()}`,
            name: entry.name,
            appearance,
            personality: entry.emotions.length > 0
                ? [...new Set(entry.emotions)].slice(0, 3).join(', ')
                : 'determined',
            firstAppearanceShotId: entry.sceneIds[0] || '',
            shotIds: [...new Set(entry.sceneIds)],
        };
    });
}

/**
 * Parse appearance details from a vivid subject description.
 * e.g. "exhausted mid-30s Latina woman in faded teal windbreaker and salt-stained boots"
 */
function parseAppearance(
    description: string,
    wardrobe: string[],
): CharacterBible['appearance'] {
    const desc = description.toLowerCase();

    // Extract age patterns
    const ageMatch = desc.match(
        /\b(early|mid|late)[\s-]?(teens|\d0s)\b|\b\d{1,2}[\s-]?year[\s-]?old\b|\b(young|elderly|teenage|middle[\s-]?aged)\b/i,
    );
    const age = ageMatch ? ageMatch[0] : 'adult';

    // Extract hair patterns
    const hairMatch = desc.match(
        /\b(\w+[\s-]?\w*\s+hair\b|bald|shaved head|buzz[\s-]?cut|braids?|dreads?|ponytail|bun)/i,
    );
    const hair = hairMatch ? hairMatch[0] : 'dark hair';

    // Clothing: prefer continuity wardrobe, fall back to description
    const clothing = wardrobe.length > 0
        ? [...new Set(wardrobe)].join(', ')
        : extractClothing(description);

    // Distinguishing features: everything else interesting
    const distinguishing = extractDistinguishing(description);

    return { raceOrSpecies: 'Human', gender: 'Unspecified', hair, clothing, age, distinguishing };
}

function extractClothing(description: string): string {
    const words = description.split(/[\s,]+/);
    const found: string[] = [];

    for (let i = 0; i < words.length; i++) {
        const word = words[i].toLowerCase().replace(/[^a-záéíóúñü-]/g, '');
        if (CLOTHING_KEYWORDS.includes(word)) {
            // Include the preceding adjective if available
            const phrase = i > 0 ? `${words[i - 1]} ${words[i]}` : words[i];
            found.push(phrase.replace(/[^a-zA-ZáéíóúñüÁÉÍÓÚÑÜ\s-]/g, '').trim());
        }
    }

    return found.length > 0 ? found.join(', ') : 'casual attire';
}

function extractDistinguishing(description: string): string {
    const traits: string[] = [];
    for (const pattern of TRAIT_PATTERNS) {
        // Reset lastIndex for global regexes
        pattern.lastIndex = 0;
        const matches = description.match(pattern);
        if (matches) traits.push(...matches);
    }

    return traits.length > 0
        ? [...new Set(traits)].slice(0, 3).join(', ')
        : 'distinctive appearance';
}

/* ─── Location Collection ─── */

function collectLocations(scenes: StoryScene[]): LocationBible[] {
    // Map: normalized location name → aggregated data
    const locMap = new Map<string, {
        name: string;
        environment: 'interior' | 'exterior' | 'mixed';
        timeOfDay: string;
        keyFeatures: string[];
        props: string[];
        emotionalTones: string[];
        sceneIds: string[];
    }>();

    for (const scene of scenes) {
        const locName = scene.location.trim();
        if (!locName) continue;

        const key = locName.toLowerCase();

        if (!locMap.has(key)) {
            // Detect interior/exterior from location name
            const upper = locName.toUpperCase();
            const environment = upper.startsWith('INT')
                ? 'interior' as const
                : upper.startsWith('EXT')
                    ? 'exterior' as const
                    : 'mixed' as const;

            locMap.set(key, {
                name: locName,
                environment,
                timeOfDay: scene.timeOfDay || 'day',
                keyFeatures: [],
                props: [],
                emotionalTones: [],
                sceneIds: [],
            });
        }

        const entry = locMap.get(key)!;
        entry.sceneIds.push(scene.id);

        // Collect props from the scene
        if (scene.props?.length) {
            entry.props.push(...scene.props);
        }

        // Collect beat props
        for (const beat of scene.beats) {
            if (beat.props?.length) {
                entry.props.push(...beat.props);
            }
        }

        // Track emotional tones
        if (scene.emotionalTone) {
            entry.emotionalTones.push(scene.emotionalTone);
        }

        // Continuity visible props as features
        if (scene.continuity?.visibleProps?.length) {
            entry.keyFeatures.push(...scene.continuity.visibleProps);
        }
    }

    return Array.from(locMap.values()).map((entry, idx) => ({
        id: `loc-${idx}-${Date.now()}`,
        name: entry.name,
        angles: [], // populated later by Bible Auto-Roll
        environment: entry.environment,
        timeOfDay: entry.timeOfDay,
        keyFeatures: [...new Set([...entry.keyFeatures, ...entry.props])].slice(0, 10),
        shotIds: [...new Set(entry.sceneIds)],
    }));
}

/* ─── Object Collection ─── */

function collectObjects(scenes: StoryScene[]): ObjectBible[] {
    const objMap = new Map<string, {
        name: string;
        sceneIds: string[];
        contexts: string[];
    }>();

    // Collect ALL beat action text for interaction matching
    const allBeatActions: string[] = [];
    for (const scene of scenes) {
        for (const beat of scene.beats) {
            if (beat.action) allBeatActions.push(beat.action.toLowerCase());
        }
    }

    /**
     * Check if a prop name appears in any beat action text.
     * This filters out set dressing — only props that characters
     * interact with on screen make it into the bible.
     */
    function isInteractionProp(propName: string): boolean {
        const lower = propName.toLowerCase().trim();
        if (!lower) return false;

        // Check if the prop (or a significant word from it) appears in any beat action
        if (allBeatActions.some(action => action.includes(lower))) return true;

        // For multi-word props, try the noun (last word) — e.g. "paint-splattered shirt" → "shirt"
        const words = lower.split(/[\s-]+/).filter(w => w.length > 3);
        if (words.length > 1) {
            const noun = words[words.length - 1];
            if (allBeatActions.some(action => action.includes(noun))) return true;
        }

        return false;
    }

    for (const scene of scenes) {
        // Collect from scene-level props — only if interaction-verified
        for (const prop of scene.props || []) {
            const key = prop.toLowerCase().trim();
            if (!key) continue;
            if (!isInteractionProp(prop)) continue; // ← interaction filter

            if (!objMap.has(key)) {
                objMap.set(key, { name: prop.trim(), sceneIds: [], contexts: [] });
            }
            const entry = objMap.get(key)!;
            entry.sceneIds.push(scene.id);
            entry.contexts.push(scene.dramaticPurpose || scene.summary || '');
        }

        // Beat-level props are inherently interaction-relevant (they're in a beat)
        for (const beat of scene.beats) {
            for (const prop of beat.props || []) {
                const key = prop.toLowerCase().trim();
                if (!key) continue;
                if (!objMap.has(key)) {
                    objMap.set(key, { name: prop.trim(), sceneIds: [], contexts: [] });
                }
                const entry = objMap.get(key)!;
                entry.sceneIds.push(scene.id);
                if (beat.action) entry.contexts.push(beat.action);
            }
        }

        // Continuity carry-overs are story-important by definition — keep them
        for (const carryOver of scene.continuity?.carryOverFromPreviousScene || []) {
            const key = carryOver.toLowerCase().trim();
            if (!key) continue;
            if (!objMap.has(key)) {
                objMap.set(key, { name: carryOver.trim(), sceneIds: [], contexts: [] });
            }
            objMap.get(key)!.sceneIds.push(scene.id);
        }
    }

    return Array.from(objMap.values()).map((entry, idx) => ({
        id: `obj-${idx}-${Date.now()}`,
        name: entry.name,
        description: entry.name,
        significance: entry.contexts[0] || 'story prop',
        visualDetails: entry.name,
        shotIds: [...new Set(entry.sceneIds)],
    }));
}

/* ─── World Context Inference ─── */

function inferWorldContext(scenes: StoryScene[]): WorldContext {
    // Collect all emotional tones to infer atmosphere
    const tones = scenes
        .map(s => s.emotionalTone)
        .filter(Boolean);

    // Collect locations for region inference
    const locations = scenes.map(s => s.location).filter(Boolean);

    // Collect times of day for season inference
    const times = scenes.map(s => s.timeOfDay).filter(Boolean);

    return {
        era: 'contemporary',
        region: locations.length > 0 ? locations[0] : 'unspecified',
        architecturalStyle: 'contemporary',
        colorPalette: tones.length > 0
            ? `${tones[0]} palette`
            : 'natural tones',
        atmosphere: tones.length > 0
            ? [...new Set(tones)].join(', ')
            : 'unspecified',
        season: inferSeasonFromTimeOfDay(times),
    };
}

function inferSeasonFromTimeOfDay(times: string[]): string {
    // Simple heuristic: if most scenes are golden-hour or dusk, suggest autumn/summer
    const goldenCount = times.filter(t => {
        const lower = t.toLowerCase();
        const group = Object.entries(TIME_GROUPS).find(([key]) => lower.includes(key));
        return group && group[1] === 'GOLDEN';
    }).length;

    if (goldenCount > times.length / 2) return 'late summer / early autumn';
    return 'unspecified';
}
