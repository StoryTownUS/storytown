/**
 * Municipality Visual Pack — Keyword Matcher
 *
 * Scans shot fields (subjectDescription, setting, action, emotion) for keywords
 * that match visual pack categories. Returns the top N most relevant reference
 * image paths to attach to the generation request.
 */

import { Shot } from './types';

// ─── Category Definitions ───

export interface VisualPackCategory {
    folder: string;
    keywords: string[];
}

/**
 * Each category has a folder name and a list of trigger keywords.
 * When a keyword appears in a shot field, that category gets scored.
 */
export const VISUAL_PACK_CATEGORIES: VisualPackCategory[] = [
    {
        folder: 'badges',
        keywords: ['badge', 'patch', 'insignia', 'emblem', 'shield', 'credentials'],
    },
    {
        folder: 'branding',
        keywords: ['seal', 'logo', 'emblem', 'flag', 'crest', 'city seal', 'official'],
    },
    {
        folder: 'buildings-civic',
        keywords: ['city hall', 'municipal', 'police station', 'fire station', 'library', 'courthouse', 'government', 'civic center'],
    },
    {
        folder: 'buildings-residential',
        keywords: ['home', 'house', 'apartment', 'condo', 'residential', 'neighborhood', 'dwelling', 'townhouse'],
    },
    {
        folder: 'buildings-commercial',
        keywords: ['store', 'shop', 'restaurant', 'business', 'commercial', 'downtown', 'retail', 'office', 'mall', 'plaza'],
    },
    {
        folder: 'uniforms',
        keywords: ['uniform', 'officer', 'firefighter', 'police', 'enforcement', 'deputy', 'sergeant', 'captain'],
    },
    {
        folder: 'parks',
        keywords: ['park', 'trail', 'playground', 'recreation', 'field', 'garden', 'picnic', 'dog park', 'sports'],
    },
    {
        folder: 'streets',
        keywords: ['street', 'road', 'intersection', 'sidewalk', 'crosswalk', 'bike lane', 'avenue', 'boulevard', 'traffic', 'lane'],
    },
    {
        folder: 'transit',
        keywords: ['trolley', 'bus', 'freebee', 'transit', 'shuttle', 'ride', 'stop', 'station', 'commute', 'transport'],
    },
    {
        folder: 'vehicles',
        keywords: ['cruiser', 'patrol car', 'fire truck', 'ambulance', 'vehicle', 'truck', 'golf cart', 'fleet'],
    },
    {
        folder: 'people',
        keywords: ['resident', 'community', 'family', 'families', 'people', 'crowd', 'group', 'citizen', 'neighbor', 'senior', 'youth', 'children'],
    },
    {
        folder: 'public-art',
        keywords: ['mural', 'sculpture', 'art', 'installation', 'fountain', 'statue', 'mosaic', 'artwork'],
    },
    {
        folder: 'parking',
        keywords: ['parking', 'garage', 'meter', 'parking lot', 'valet'],
    },
    {
        folder: 'events',
        keywords: ['event', 'festival', 'celebration', 'market', 'parade', 'concert', 'ceremony', 'meeting', 'town hall meeting'],
    },
    {
        folder: 'schools',
        keywords: ['school', 'education', 'campus', 'student', 'classroom', 'teacher', 'crossing guard', 'bus stop'],
    },
    {
        folder: 'nature',
        keywords: ['tree', 'canal', 'lake', 'pond', 'nature', 'landscape', 'garden', 'wildlife', 'green space', 'waterway'],
    },
    {
        folder: 'signage',
        keywords: ['sign', 'wayfinding', 'entrance', 'welcome', 'street sign', 'banner', 'directory'],
    },
    {
        folder: 'aerial',
        keywords: ['aerial', 'overview', 'skyline', 'drone', 'bird eye', 'panoramic', 'above', 'layout'],
    },
];

// ─── Matcher Types ───

export interface VisualPackMatch {
    folder: string;
    score: number;
    matchedKeywords: string[];
}

export interface VisualPackAssetIndex {
    [folder: string]: string[];  // folder → array of image URLs
}

// ─── Matching Logic ───

/**
 * Score visual pack categories against a shot's fields.
 * Returns the top N category folders sorted by relevance.
 *
 * Priority tiers:
 *   - subjectDescription matches get score weight 3 (who's on screen)
 *   - setting matches get score weight 2 (where they are)
 *   - action matches get score weight 1 (what they're doing)
 *   - emotion/visualPrompt matches get score weight 0.5 (mood)
 */
export function matchVisualPackCategories(
    shot: Shot,
    maxResults: number = 3,
): VisualPackMatch[] {
    const scoreboard = new Map<string, { score: number; keywords: string[] }>();

    // Fields with priority weights
    const fields: { text: string; weight: number }[] = [
        { text: shot.subjectDescription || '', weight: 3 },
        { text: shot.setting || '', weight: 2 },
        { text: shot.action || '', weight: 1 },
        { text: shot.emotion || '', weight: 0.5 },
        { text: shot.visualPrompt || '', weight: 0.5 },
    ];

    for (const category of VISUAL_PACK_CATEGORIES) {
        let totalScore = 0;
        const matchedKeywords: string[] = [];

        for (const field of fields) {
            if (!field.text) continue;
            const lower = field.text.toLowerCase();

            for (const keyword of category.keywords) {
                if (lower.includes(keyword.toLowerCase())) {
                    totalScore += field.weight;
                    if (!matchedKeywords.includes(keyword)) {
                        matchedKeywords.push(keyword);
                    }
                }
            }
        }

        if (totalScore > 0) {
            scoreboard.set(category.folder, {
                score: totalScore,
                keywords: matchedKeywords,
            });
        }
    }

    // Sort by score descending, take top N
    return Array.from(scoreboard.entries())
        .map(([folder, data]) => ({
            folder,
            score: data.score,
            matchedKeywords: data.keywords,
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, maxResults);
}

/**
 * Given matched categories and the asset index, pick one random image
 * from each matched folder. Returns image paths ready for the API.
 */
export function selectReferenceImages(
    matches: VisualPackMatch[],
    assetIndex: VisualPackAssetIndex,
): string[] {
    const selected: string[] = [];

    for (const match of matches) {
        const images = assetIndex[match.folder];
        if (!images || images.length === 0) continue;

        // Pick a random image from the folder
        const idx = Math.floor(Math.random() * images.length);
        selected.push(images[idx]);
    }

    return selected;
}
