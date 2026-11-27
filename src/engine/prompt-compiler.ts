/* ─── Story Town — Prompt Compiler ─── */
/* Deterministic compiler that assembles provider-optimized prompts */

import { pipelineStart, pipelineDone, pipelineError } from '@/lib/pipeline-bus';
/* from structured upstream data. Not an LLM — a rules engine.     */

// NOTE: If 'replicate' | 'kling' | 'comfyui' are not yet in the ProviderDialect
// union type, update the type definition in @/lib/agents/types to:
//   type ProviderDialect = 'openai' | 'siliconflow' | 'google' | 'nano-banana' | 'replicate' | 'kling' | 'comfyui';
import type {
    CompileContext,
    CompiledPrompt,
    ProviderDialect,
    ShotSize,
    CameraAngle,
    CameraMovement,
    SubjectScale,
    CompositionRule,
    CompositionTool,
    CameraSource,
    EmotionalState,
    CharacterRef,
    LocationRef,
    CharacterBible,
    LocationBible,
    LocationAngle,
    ProductionBibles,
} from '@/lib/agents/types';

import type { Shot } from '@/lib/types';
// visual-layer-builder removed in v0.2 — inline stub
function deriveVisualIntent(_input: any): { focus: string; tone: string; energy: 'quiet' | 'building' | 'peak' | 'release' } | undefined { return undefined; }
import { buildZoneGraph, matchShotToZone, getNeighborContext } from '@/engine/zone-graph-engine';
import { buildCameraHardwareFragment, buildOpticsFragment } from '@/lib/camera-vocabulary';
import type { CameraBodyId, LensTypeId, FocalLengthId, ApertureId } from '@/lib/camera-vocabulary';

// ══════════════════════════════════════════════════════════════
//  PROVIDER DIALECTS — section ordering + wording style
// ══════════════════════════════════════════════════════════════

type SectionKey = 'camera' | 'composition' | 'subject' | 'action' | 'environment' | 'emotion' | 'technical';

/** Each provider gets different section ordering. Camera first for DALL-E, subject first for others. */
const PROVIDER_SECTION_ORDER: Record<ProviderDialect, SectionKey[]> = {
    openai: ['camera', 'composition', 'subject', 'action', 'environment', 'emotion', 'technical'],
    siliconflow: ['subject', 'action', 'environment', 'camera', 'composition', 'emotion', 'technical'],
    google: ['subject', 'action', 'environment', 'emotion', 'camera', 'composition', 'technical'],
    'nano-banana': ['subject', 'action', 'environment', 'emotion', 'camera', 'composition', 'technical'],
    replicate: ['subject', 'action', 'environment', 'emotion', 'camera', 'composition', 'technical'],
    kling: ['subject', 'environment', 'action', 'camera', 'composition', 'emotion', 'technical'],
    comfyui: ['subject', 'action', 'camera', 'composition', 'environment', 'emotion', 'technical'],
    'ltx-video': ['action', 'subject', 'environment', 'camera', 'composition', 'emotion', 'technical'],
};

/** Provider-specific medium phrasing */
const DIALECT_MEDIUM: Record<ProviderDialect, Record<string, string>> = {
    openai: {
        'film-still': 'cinematic film still, dramatic composition, professional cinematography',
        'photograph': 'photorealistic photograph, professional photography',
        'digital-cinema-frame': 'digital cinema frame, anamorphic lens, cinematic color grade',
        'editorial-photo': 'editorial photograph, magazine quality, clean studio lighting',
    },
    siliconflow: {
        'film-still': 'a cinematic photograph',
        'photograph': 'a professional photograph',
        'digital-cinema-frame': 'a cinematic still frame',
        'editorial-photo': 'an editorial photograph',
    },
    google: {
        'film-still': 'a dramatic scene photographed like a film frame',
        'photograph': 'a professional photograph with natural lighting',
        'digital-cinema-frame': 'a cinematic still from a drama',
        'editorial-photo': 'a polished editorial photograph',
    },
    'nano-banana': {
        'film-still': 'a dramatic scene photographed like a film frame',
        'photograph': 'a professional photograph with natural lighting',
        'digital-cinema-frame': 'a cinematic still from a drama',
        'editorial-photo': 'a polished editorial photograph',
    },
    replicate: {
        'film-still': 'a cinematic photograph',
        'photograph': 'a professional photograph',
        'digital-cinema-frame': 'a cinematic still frame',
        'editorial-photo': 'an editorial photograph',
    },
    kling: {
        'film-still': 'realistic cinematic film still with filmic color grading',
        'photograph': 'realistic professional photograph with natural detail',
        'digital-cinema-frame': 'realistic digital cinema frame with cinematic depth of field',
        'editorial-photo': 'realistic editorial photograph with polished studio lighting',
    },
    comfyui: {
        'film-still': '(cinematic film still:1.3), (dramatic composition:1.1), professional cinematography',
        'photograph': '(photorealistic photograph:1.3), (professional photography:1.1)',
        'digital-cinema-frame': '(digital cinema frame:1.3), (anamorphic lens:1.1), cinematic color grade',
        'editorial-photo': '(editorial photograph:1.3), (magazine quality:1.1), clean studio lighting',
    },
    'ltx-video': {
        'film-still': 'The scene is captured as a cinematic film frame with dramatic natural lighting and rich color depth',
        'photograph': 'The scene appears as a professional photograph with sharp detail and natural lighting',
        'digital-cinema-frame': 'The footage has a digital cinema aesthetic with anamorphic lens characteristics and cinematic color grading',
        'editorial-photo': 'The scene is rendered with polished editorial photography quality and controlled studio lighting',
    },
};

/** Provider-specific shot size phrasing */
const DIALECT_SHOT_SIZE: Record<ProviderDialect, Record<ShotSize, string>> = {
    openai: {
        'extreme-wide': 'extreme wide shot, vast landscape',
        'wide': 'wide shot, full environment visible',
        'medium-wide': 'medium wide shot',
        'medium': 'medium shot, waist up',
        'medium-close': 'medium close-up',
        'close-up': 'close-up shot, face and shoulders',
        'extreme-close': 'extreme close-up, macro detail',
    },
    siliconflow: {
        'extreme-wide': 'a vast wide view',
        'wide': 'a wide shot showing the full scene',
        'medium-wide': 'a medium wide shot',
        'medium': 'a medium shot from the waist up',
        'medium-close': 'a medium close view',
        'close-up': 'a close portrait',
        'extreme-close': 'an extreme close detail shot',
    },
    google: {
        'extreme-wide': 'an extremely wide shot capturing a vast scene',
        'wide': 'a wide shot showing the full environment',
        'medium-wide': 'a medium wide shot',
        'medium': 'a medium shot framed from the waist up',
        'medium-close': 'a medium close-up',
        'close-up': 'a close-up focusing on the face',
        'extreme-close': 'an extreme close-up showing fine detail',
    },
    'nano-banana': {
        'extreme-wide': 'an extremely wide shot capturing a vast scene',
        'wide': 'a wide shot showing the full environment',
        'medium-wide': 'a medium wide shot',
        'medium': 'a medium shot framed from the waist up',
        'medium-close': 'a medium close-up',
        'close-up': 'a close-up focusing on the face',
        'extreme-close': 'an extreme close-up showing fine detail',
    },
    replicate: {
        'extreme-wide': 'a vast wide view',
        'wide': 'a wide shot showing the full scene',
        'medium-wide': 'a medium wide shot',
        'medium': 'a medium shot from the waist up',
        'medium-close': 'a medium close view',
        'close-up': 'a close portrait',
        'extreme-close': 'an extreme close detail shot',
    },
    kling: {
        'extreme-wide': 'extreme wide shot capturing a vast cinematic landscape',
        'wide': 'wide shot showing the full environment',
        'medium-wide': 'medium wide shot with clear subject placement',
        'medium': 'medium shot framed from the waist up',
        'medium-close': 'medium close-up with shallow depth of field',
        'close-up': 'close-up shot focusing on the face and shoulders',
        'extreme-close': 'extreme close-up with macro-level detail',
    },
    comfyui: {
        'extreme-wide': '(extreme wide shot:1.2), vast landscape',
        'wide': '(wide shot:1.2), full environment visible',
        'medium-wide': '(medium wide shot:1.2)',
        'medium': '(medium shot:1.2), waist up',
        'medium-close': '(medium close-up:1.2)',
        'close-up': '(close-up shot:1.2), face and shoulders',
        'extreme-close': '(extreme close-up:1.2), macro detail',
    },
    'ltx-video': {
        'extreme-wide': 'The camera captures an extremely wide panoramic view of the entire scene',
        'wide': 'The camera frames a wide shot showing the full environment and all visible subjects',
        'medium-wide': 'The camera is positioned at a medium-wide distance showing subjects from the knees up',
        'medium': 'The camera frames a medium shot from the waist up',
        'medium-close': 'The camera moves to a medium close-up framing',
        'close-up': 'The camera is close, focusing on the face and shoulders',
        'extreme-close': 'The camera captures an extreme close-up revealing fine texture and detail',
    },
};

/** Angle phrases — shared, small variations */
const DIALECT_ANGLE: Record<ProviderDialect, Record<CameraAngle, string>> = {
    openai: {
        'eye-level': 'eye level',
        'high-angle': 'high angle, looking down',
        'low-angle': 'low angle, looking up, heroic',
        'overhead': 'overhead top-down perspective',
        'birds-eye': 'bird\'s eye view',
        'worms-eye': 'worm\'s eye view, extremely low',
        'dutch': 'dutch angle, tilted frame',
    },
    siliconflow: {
        'eye-level': 'at eye level',
        'high-angle': 'seen from above',
        'low-angle': 'seen from below',
        'overhead': 'from directly overhead',
        'birds-eye': 'from a bird\'s eye view',
        'worms-eye': 'from the ground looking up',
        'dutch': 'with a tilted camera angle',
    },
    google: {
        'eye-level': 'photographed at eye level',
        'high-angle': 'photographed from above looking down',
        'low-angle': 'photographed from below looking up',
        'overhead': 'photographed from directly overhead',
        'birds-eye': 'photographed from a bird\'s eye perspective',
        'worms-eye': 'photographed from ground level looking up',
        'dutch': 'photographed at a Dutch angle',
    },
    'nano-banana': {
        'eye-level': 'photographed at eye level',
        'high-angle': 'photographed from above looking down',
        'low-angle': 'photographed from below looking up',
        'overhead': 'photographed from directly overhead',
        'birds-eye': 'photographed from a bird\'s eye perspective',
        'worms-eye': 'photographed from ground level looking up',
        'dutch': 'photographed at a Dutch angle',
    },
    replicate: {
        'eye-level': 'at eye level',
        'high-angle': 'seen from above',
        'low-angle': 'seen from below',
        'overhead': 'from directly overhead',
        'birds-eye': 'from a bird\'s eye view',
        'worms-eye': 'from the ground looking up',
        'dutch': 'with a tilted camera angle',
    },
    kling: {
        'eye-level': 'camera at eye level',
        'high-angle': 'camera angled downward from above',
        'low-angle': 'camera angled upward from below',
        'overhead': 'camera positioned directly overhead, top-down',
        'birds-eye': 'camera at bird\'s eye perspective, aerial view',
        'worms-eye': 'camera at ground level looking straight up',
        'dutch': 'camera tilted at a Dutch angle',
    },
    comfyui: {
        'eye-level': '(eye level:1.1)',
        'high-angle': '(high angle:1.2), looking down',
        'low-angle': '(low angle:1.2), looking up',
        'overhead': '(overhead shot:1.2), top-down perspective',
        'birds-eye': '(birds eye view:1.2), aerial',
        'worms-eye': '(worms eye view:1.2), extremely low angle',
        'dutch': '(dutch angle:1.2), tilted frame',
    },
    'ltx-video': {
        'eye-level': 'filmed at eye level',
        'high-angle': 'filmed from above looking down at the subject',
        'low-angle': 'filmed from a low angle looking upward, giving a heroic perspective',
        'overhead': 'filmed from directly overhead in a top-down perspective',
        'birds-eye': 'filmed from a high aerial bird\'s eye perspective',
        'worms-eye': 'filmed from ground level looking straight up',
        'dutch': 'filmed at a tilted Dutch angle creating visual unease',
    },
};

/** Composition tool translations */
const COMPOSITION_TOOL_PHRASES: Record<CompositionTool, string> = {
    'imbalance': 'visual weight shifted to one side',
    'negative-space': 'strong negative space around subject',
    'symmetry': 'symmetrical composition',
    'leading-lines': 'leading lines draw eye to subject',
    'frame-within-frame': 'subject framed through doorway or window',
    'foreground-obstruction': 'foreground element partially obscuring view',
    'crowding': 'crowded frame creating tension',
    'layering': 'multiple depth layers: foreground, midground, background',
    'balance': 'visually balanced composition',
    'depth-layers': 'distinct depth layers creating spatial richness',
};


// ══════════════════════════════════════════════════════════════
//  NORMALIZATION — convert raw shot data into CompileContext
// ══════════════════════════════════════════════════════════════

// Map for normalizing freeform framing strings to enums
const FRAMING_NORMALIZE: Record<string, ShotSize> = {
    'extreme-wide': 'extreme-wide', 'extreme wide': 'extreme-wide',
    'wide': 'wide', 'full': 'wide',
    'medium-wide': 'medium-wide', 'medium wide': 'medium-wide',
    'medium': 'medium', 'mid': 'medium', 'ms': 'medium',
    'medium-close': 'medium-close', 'medium close': 'medium-close', 'mcu': 'medium-close',
    'close-up': 'close-up', 'close up': 'close-up', 'cu': 'close-up', 'closeup': 'close-up',
    'extreme-cu': 'extreme-close', 'extreme-close': 'extreme-close', 'ecu': 'extreme-close',
};

const ANGLE_NORMALIZE: Record<string, CameraAngle> = {
    'eye-level': 'eye-level', 'eye level': 'eye-level', 'straight': 'eye-level',
    'high-angle': 'high-angle', 'high angle': 'high-angle', 'high': 'high-angle',
    'low-angle': 'low-angle', 'low angle': 'low-angle', 'low': 'low-angle',
    'overhead': 'overhead', 'top-down': 'overhead', 'birds-eye': 'birds-eye',
    'worms-eye': 'worms-eye', 'dutch': 'dutch', 'tilted': 'dutch',
};

const MOVEMENT_NORMALIZE: Record<string, CameraMovement> = {
    'static': 'static', 'still': 'static', 'locked': 'static',
    'handheld': 'handheld', 'hand-held': 'handheld',
    'slow-push': 'push-in', 'push-in': 'push-in', 'dolly-in': 'push-in', 'push in': 'push-in',
    'pull-back': 'pull-back', 'dolly-out': 'pull-back', 'pull back': 'pull-back',
    'pull-out': 'pull-back',
    'pan-left': 'pan-feel', 'pan-right': 'pan-feel', 'pan': 'pan-feel', 'drift': 'drift',
    'tracking': 'tracking', 'crane-up': 'crane-up',
    // Phase C-1: schema Movement → prompt-compiler translation (intentionally lossy)
    // `crane` defaults to crane-up only. TODO: add `crane-down` as distinct Movement value.
    // `dolly` collapses to push-in (dolly is rail-based; push-in is generic forward motion).
    // Acceptable for gen-AI prompts where physical rig type doesn't affect output.
    'crane': 'crane-up', 'dolly': 'push-in',
};

const SCALE_NORMALIZE: Record<string, SubjectScale> = {
    'full-body': 'full-body', 'full body': 'full-body',
    'three-quarter': 'three-quarter', 'waist-up': 'waist-up', 'waist up': 'waist-up',
    'chest-up': 'chest-up', 'shoulders-up': 'head-and-shoulders', 'head-and-shoulders': 'head-and-shoulders',
    'face': 'head-and-shoulders', 'detail': 'detail',
};

const COMPOSITION_NORMALIZE: Record<string, CompositionRule> = {
    'rule-of-thirds': 'rule-of-thirds', 'thirds': 'rule-of-thirds',
    'centered': 'centered', 'center': 'centered',
    'off-center-left': 'off-center-left', 'off-center-right': 'off-center-right',
    'symmetrical': 'symmetrical', 'symmetry': 'symmetrical',
    'asymmetrical': 'asymmetrical', 'golden-spiral': 'golden-spiral',
};

function normalizeEnum<T extends string>(raw: string | undefined, map: Record<string, T>, fallback: T): T {
    if (!raw) return fallback;
    const lower = raw.toLowerCase().trim();
    return map[lower] ?? fallback;
}

/** Resolve camera source precedence */
function resolveCameraSource(shot: Shot): CameraSource {
    if (shot.grammarLock?.locked) return 'grammarLock';
    if (shot.cinematography) return 'cinematographer';
    if (shot.patternId) return 'pattern';
    return 'default';
}

/**
 * Build a deterministic character anchor string.
 * Always includes name + wardrobe + key distinguishing feature.
 * Reference images are reinforcement, not replacement.
 */
export function buildCharacterAnchor(character: CharacterBible): string {
    const name = character.name;
    const race = character.appearance.raceOrSpecies && character.appearance.raceOrSpecies !== 'Human' ? character.appearance.raceOrSpecies : '';
    const gender = character.appearance.gender && character.appearance.gender !== 'unspecified' ? character.appearance.gender : '';
    const hair = character.appearance.hair && character.appearance.hair !== 'unspecified' ? character.appearance.hair : '';
    const wardrobe = character.currentWardrobe?.summary || character.appearance.clothing;
    const keyFeature = character.appearance.distinguishing;
    return [name, race, gender, hair, wardrobe, keyFeature].filter(Boolean).join(', ');
}

/**
 * Resolve the best-matching location angle for a shot based on framing.
 * Wide/establishing → 'wide' angle, medium → 'medium', close → 'detail'.
 * Falls back to primary imageUrl if no angles exist.
 */
export function resolveLocationAngle(
    location: LocationBible,
    shotFraming?: string,
): LocationAngle | null {
    if (!location.angles || location.angles.length === 0) return null;

    // Map shot framing to angle framingType
    const framingMap: Record<string, LocationAngle['framingType']> = {
        'extreme-wide': 'wide', 'wide': 'wide', 'establishing': 'wide',
        'medium-wide': 'medium', 'medium': 'medium',
        'medium-close': 'detail', 'close-up': 'detail', 'extreme-close': 'detail',
    };

    const normalized = (shotFraming || 'medium').toLowerCase().trim();
    const targetType = framingMap[normalized] || 'medium';

    // Try exact match first, then fallback to any available
    return location.angles.find(a => a.framingType === targetType)
        || location.angles.find(a => a.framingType === 'wide')
        || location.angles[0];
}

/** Resolve character refs from matched bibles — always builds full anchor */
function resolveCharacterRefs(shot: Shot, shotIndex: number, bibles?: ProductionBibles | null): CharacterRef[] {
    if (!bibles?.characters?.length) return [];
    return bibles.characters
        .filter((c: CharacterBible) =>
            c.shotIds.includes(String(shotIndex)) ||
            c.shotIds.includes(`shot-${shotIndex}`) ||
            // Word-boundary regex prevents false positives where short names
            // (e.g. "Al") match substrings like "also" or "already".
            (shot.subjectDescription && c.name && new RegExp(
                `\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
                'i',
            ).test(shot.subjectDescription))
        )
        .map((c: CharacterBible) => ({
            name: c.name,
            // Always use the full character anchor — never drop wardrobe
            appearanceSummary: buildCharacterAnchor(c),
            hasImage: !!c.imageUrl,
        }));
}

/** Extract keywords from a name for fuzzy matching (strip punctuation, keep words > 2 chars) */
function extractKeywords(name: string): string[] {
    return name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2);
}

/** Resolve location refs from matched bibles — includes angle data + zone context */
function resolveLocationRefs(shot: Shot, shotIndex: number, bibles?: ProductionBibles | null, shotFraming?: string): LocationRef[] {
    if (!bibles?.locations?.length) return [];
    const settingKeywords = extractKeywords(shot.setting || '');
    return bibles.locations
        .filter((l: LocationBible) =>
            l.shotIds.includes(String(shotIndex)) ||
            l.shotIds.includes(`shot-${shotIndex}`) ||
            (shot.setting && l.name && shot.setting.toLowerCase().includes(l.name.toLowerCase())) ||
            (() => {
                // Token-based fuzzy matching: if 2+ keywords from location name appear in setting
                const locKeywords = extractKeywords(l.name || '');
                const overlap = locKeywords.filter(kw => settingKeywords.includes(kw));
                return overlap.length >= 1;
            })()
        )
        .map((l: LocationBible) => {
            const matchedAngle = resolveLocationAngle(l, shotFraming);
            const angleLabel = matchedAngle?.label ? ` (${matchedAngle.label})` : '';

            // ─── Zone Graph: add neighbor context for spatial consistency ───
            let zoneContext = '';
            try {
                const graph = buildZoneGraph(l);
                if (graph.zones.length > 1) {
                    const shotText = `${shot.subjectDescription || ''} ${shot.action || ''} ${shot.setting || ''}`;
                    const activeZone = matchShotToZone(graph, shotText);
                    if (activeZone) {
                        const neighbors = getNeighborContext(graph, activeZone.id);
                        if (neighbors) {
                            zoneContext = `; ${neighbors}`;
                        }
                    }
                }
            } catch {
                // Zone graph inference is best-effort — never block prompt compilation
            }

            return {
                name: l.name + angleLabel,
                environmentSummary: [l.name, l.environment, l.timeOfDay, ...l.keyFeatures].filter(Boolean).join(', ') + zoneContext,
                hasImage: !!(matchedAngle?.imageUrl || l.imageUrl),
            };
        });
}

/** Resolve visible props from ObjectBible entries for this shot */
function resolveVisibleProps(
    shot: Shot,
    shotIndex: number,
    bibles?: ProductionBibles | null,
): string[] {
    if (!bibles?.objects?.length) return [];

    const shotText = [
        shot.subjectDescription,
        shot.setting,
        shot.action,
    ].filter(Boolean).join(' ').toLowerCase();

    return bibles.objects
        .filter(obj => {
            // 1. Is this object associated with this shot?
            const inShot = obj.shotIds?.includes(String(shotIndex)) ||
                obj.shotIds?.includes(`shot-${shotIndex}`);
            // 2. Is this object mentioned in the shot text? (full name OR any significant keyword)
            const nameLower = obj.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const fullNameRegex = new RegExp(`\\b${nameLower}\\b`);
            const keywordMatch = obj.name.toLowerCase()
                .split(/\s+/)
                .filter(w => w.length > 3) // skip short words like "the", "a", "an"
                .some(word => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(shotText));
            const inText = fullNameRegex.test(shotText) || keywordMatch;
            return inShot || inText;
        })
        .slice(0, 3) // Max 3 props per shot — prevents prompt bloat
        .map(obj => {
            const state = obj.currentState;
            const vis = obj.visualDetails || obj.description;
            return `[PROP: ${obj.name}${state ? ` (${state})` : ''} — ${vis}]`;
        });
}

/** Visual tone to medium mapping */
function resolveMedium(visualTone?: string): 'film-still' | 'photograph' | 'digital-cinema-frame' | 'editorial-photo' {
    switch (visualTone) {
        case 'cinematic': return 'film-still';
        case 'documentary': return 'photograph';
        case 'corporate': return 'editorial-photo';
        case 'warm-community': return 'photograph';
        default: return 'film-still';
    }
}

/** Detect motion level from action text */
function detectMotionLevel(action: string): 'still' | 'subtle' | 'active' | 'chaotic' {
    const lower = action.toLowerCase();
    if (/run|chase|crash|explod|fight|scrambl|sprint/i.test(lower)) return 'chaotic';
    if (/walk|reach|turn|open|pour|hand|gesture|lift|carry/i.test(lower)) return 'active';
    if (/stand|sit|lean|watch|listen|breathe|gaze|wait/i.test(lower)) return 'subtle';
    return 'still';
}

/** Detect interaction type from subject/action */
function detectInteractionType(shot: Shot): 'solo' | 'pair' | 'group' | 'subject-object' {
    const text = `${shot.subjectDescription} ${shot.action}`.toLowerCase();
    if (/crowd|team|group|family|community|volunteers|workers/i.test(text)) return 'group';
    if (/both|together|facing each other|holds hands|embrace|couple/i.test(text)) return 'pair';
    if (/holds|grabs|touches|picks up|places|puts/i.test(text)) return 'subject-object';
    return 'solo';
}

/** Build a CompileContext from raw shot data */
export function buildCompileContext(
    shot: Shot,
    shotIndex: number,
    providerId: ProviderDialect,
    options?: {
        bibles?: ProductionBibles | null;
        visualTone?: string;
        timeOfDay?: string;
        locationContext?: string;
        platform?: string;
        hasReferenceImages?: boolean;
        referenceCount?: number;
        modelId?: string;
        framingOverride?: string;  // UI dropdown ShotSize override (highest priority)
        /** C15/C18: the shot size's own words (Master, Full, Big CU, Insert, Macro — the sentences proven by
         *  render-tests/size-proof, blanks already filled). Replaces the per-engine size phrase and goes FIRST. */
        framingWords?: string;
        /** C18 (Macro): the prompt is the object only — drop the people, the action and the room. */
        framingObjectOnly?: boolean;
        angleOverride?: string;    // UI dropdown CameraAngle override (highest priority)
        visualDnaStyle?: string;   // Mood Board Visual DNA — extracted style description
        // Camera hardware DNA (Bible-level)
        cameraBody?: CameraBodyId;
        lensType?: LensTypeId;
        // Per-shot optics (ShotRow-level)
        focalLength?: FocalLengthId;
        aperture?: ApertureId;
    }
): CompileContext {
    const cine = shot.cinematography;
    const lock = shot.grammarLock;
    const source = resolveCameraSource(shot);
    const charRefs = resolveCharacterRefs(shot, shotIndex, options?.bibles);
    const rawFraming = options?.framingOverride || (lock?.locked ? lock.framing : (cine?.framing || lock?.framing));
    const locRefs = resolveLocationRefs(shot, shotIndex, options?.bibles, rawFraming);

    // Camera: precedence UI override > grammarLock > cinematographer > pattern > default
    // (rawFraming already resolved above for location angle matching)
    const rawAngle = options?.angleOverride || (lock?.locked ? lock.angle : (cine?.angle || lock?.angle));
    const rawMovement = lock?.locked ? lock.movement : (cine?.movement || lock?.movement);
    const rawScale = lock?.locked ? lock.subjectScale : (cine?.subjectScale || lock?.subjectScale);
    const rawComposition = lock?.locked ? lock.composition : (cine?.composition || lock?.composition);

    // Time of day → lighting
    const TOD_LIGHTING: Record<string, string> = {
        'morning': 'early morning soft directional sunlight, long shadows',
        'midday': 'bright midday sun, vivid colors, hard shadows',
        'golden-hour': 'golden hour warm amber light, glowing skin tones',
        'evening': 'evening dusk light, blue hour',
        'night': 'nighttime, artificial lighting, dramatic shadows',
    };

    return {
        subject: {
            description: shot.subjectDescription || '',
            characters: charRefs,
        },
        action: {
            primary: shot.action || '',
            motionLevel: detectMotionLevel(shot.action || ''),
            interactionType: detectInteractionType(shot),
        },
        scene: {
            locationSummary: shot.setting || '',
            location: locRefs[0] || undefined,
            timeOfDay: options?.timeOfDay || 'mixed',
            lighting: TOD_LIGHTING[options?.timeOfDay || ''] || undefined,
            atmosphere: shot.emotion ? [shot.emotion] : [],
            keyProps: resolveVisibleProps(shot, shotIndex, options?.bibles),
        },
        camera: {
            shotSize: normalizeEnum(rawFraming, FRAMING_NORMALIZE, 'medium'),
            ...(options?.framingWords ? { sizeWords: options.framingWords } : {}),
            ...(options?.framingWords && options.framingObjectOnly ? { sizeObjectOnly: true } : {}),
            angle: normalizeEnum(rawAngle, ANGLE_NORMALIZE, 'eye-level'),
            movement: normalizeEnum(rawMovement, MOVEMENT_NORMALIZE, 'static'),
            subjectScale: rawScale ? normalizeEnum(rawScale, SCALE_NORMALIZE, 'waist-up') : undefined,
            composition: normalizeEnum(rawComposition, COMPOSITION_NORMALIZE, 'rule-of-thirds'),
            source,
            focalLength: options?.focalLength,
            aperture: options?.aperture,
        },
        emotion: {
            state: (cine?.emotionalState as EmotionalState) || 'stability',
            mood: shot.emotion || undefined,
            compositionTools: (cine?.compositionTools || []).filter((t): t is CompositionTool =>
                Object.keys(COMPOSITION_TOOL_PHRASES).includes(t)
            ),
            directorialIntent: cine?.directorialIntent || undefined,
        },
        visualIntent: deriveVisualIntent({
            subject: shot.subjectDescription,
            action: shot.action,
            emotion: shot.emotion,
            type: shot.beatType,
        }),
        style: {
            visualTone: options?.visualTone,
            medium: resolveMedium(options?.visualTone),
            realismLevel: 'cinematic-real',
            visualDnaStyle: options?.visualDnaStyle,
            cameraBody: options?.cameraBody,
            lensType: options?.lensType,
        },
        continuity: {
            characterAnchors: charRefs.map(c => `[CHARACTER: ${c.appearanceSummary}]`),
            locationAnchors: locRefs.map(l => `[LOCATION: ${l.environmentSummary}]`),
        },
        provider: {
            id: providerId,
            model: options?.modelId,
            hasReferenceImages: options?.hasReferenceImages || false,
            referenceCount: options?.referenceCount || 0,
        },
        constraints: {
            aspectMode: options?.platform === 'vertical' ? 'vertical' : 'landscape',
            promptLength: (options?.hasReferenceImages ? 'short' : 'medium'),
        },
        meta: {
            shotIndex,
            beatType: shot.beatType || '',
            legacyPrompt: shot.visualPrompt || undefined,
        },
    };
}


// ══════════════════════════════════════════════════════════════
//  RULES ENGINE — deterministic prompt rules
// ══════════════════════════════════════════════════════════════

type Sections = CompiledPrompt['sections'];

interface PromptRule {
    id: string;
    applies: (ctx: CompileContext) => boolean;
    run: (ctx: CompileContext, sections: Sections, meta: { applied: string[]; dropped: string[]; warnings: string[] }) => void;
}

const NO_TEXT_SUFFIX = ' DO NOT render any text, words, letters, or typography in the image.';

// ══════════════════════════════════════════════════════════════
//  LTX-VIDEO — Camera LoRA mapping (movement → LoRA filename)
// ══════════════════════════════════════════════════════════════

/** Map camera movement to LTX-2 camera control LoRA filenames */
const LTX_CAMERA_LORA_MAP: Partial<Record<CameraMovement, string>> = {
    'static':    'ltx-2-19b-lora-camera-control-static.safetensors',
    'push-in':   'ltx-2-19b-lora-camera-control-dolly-in.safetensors',
    'pull-back': 'ltx-2-19b-lora-camera-control-dolly-out.safetensors',
    'pan-feel':  'ltx-2-19b-lora-camera-control-dolly-left.safetensors',
    'tracking':  'ltx-2-19b-lora-camera-control-dolly-right.safetensors',
    'crane-up':  'ltx-2-19b-lora-camera-control-jib-up.safetensors',
    // 'handheld' and 'drift' have no dedicated LoRA — stay as prompt text
};

const RULES: PromptRule[] = [
    // ── CAMERA RULES ──
    {
        id: 'camera-shot-size',
        applies: () => true,
        run: (ctx, sections) => {
            const phrase = ctx.camera.sizeWords || DIALECT_SHOT_SIZE[ctx.provider.id]?.[ctx.camera.shotSize]
                || DIALECT_SHOT_SIZE.openai[ctx.camera.shotSize];
            sections.camera.push(phrase);
        },
    },
    {
        id: 'camera-angle',
        applies: (ctx) => ctx.camera.angle !== 'eye-level', // only mention if non-default
        run: (ctx, sections) => {
            const phrase = DIALECT_ANGLE[ctx.provider.id]?.[ctx.camera.angle]
                || DIALECT_ANGLE.openai[ctx.camera.angle];
            sections.camera.push(phrase);
        },
    },
    {
        id: 'camera-movement-still-image',
        applies: (ctx) => ctx.camera.movement !== 'static',
        run: (ctx, sections, meta) => {
            // Anti-rule: still image providers — convert movement to energy/pose hint
            const energyHints: Record<CameraMovement, string> = {
                'static': '', 'handheld': 'slight handheld energy, organic feel',
                'drift': 'gentle compositional drift', 'push-in': 'leaning forward energy',
                'pull-back': 'receding, pulling away', 'pan-feel': 'lateral sweep energy',
                'tracking': 'following motion', 'crane-up': 'ascending perspective',
            };
            const hint = energyHints[ctx.camera.movement];
            if (hint) {
                sections.camera.push(hint);
                meta.applied.push('camera-movement → energy-hint (still image)');
            }
        },
    },

    // ── COMPOSITION RULES ──
    {
        id: 'composition-rule',
        applies: () => true,
        run: (ctx, sections) => {
            // Map composition rule to phrase
            const phrases: Record<CompositionRule, string> = {
                'centered': 'subject centered in frame',
                'rule-of-thirds': 'subject placed on rule of thirds intersection',
                'off-center-left': 'subject positioned left of center',
                'off-center-right': 'subject positioned right of center',
                'symmetrical': 'symmetrical balanced composition',
                'asymmetrical': 'deliberately asymmetrical composition',
                'golden-spiral': 'golden spiral composition',
            };
            sections.composition.push(phrases[ctx.camera.composition]);
        },
    },
    {
        id: 'composition-tools',
        applies: (ctx) => ctx.emotion.compositionTools.length > 0,
        run: (ctx, sections) => {
            for (const tool of ctx.emotion.compositionTools) {
                const phrase = COMPOSITION_TOOL_PHRASES[tool];
                if (phrase) sections.composition.push(phrase);
            }
        },
    },

    // ── SUBJECT RULES ──
    {
        id: 'subject-description',
        applies: (ctx) => !!ctx.subject.description,
        run: (ctx, sections) => {
            sections.subject.push(ctx.subject.description);
        },
    },
    {
        id: 'subject-character-consistency',
        applies: (ctx) => ctx.continuity.characterAnchors.length > 0,
        run: (ctx, sections, meta) => {
            // Always include the full character anchor (name + wardrobe + feature).
            // Reference images are reinforcement, not replacement.
            // This is the "belt and suspenders" approach — text anchors ensure
            // wardrobe/identity even if the model partially ignores ref images.
            for (const anchor of ctx.continuity.characterAnchors) {
                sections.subject.push(anchor);
            }
            if (ctx.provider.hasReferenceImages && ctx.provider.referenceCount > 0) {
                meta.applied.push('character-anchor-with-refs (belt & suspenders)');
            }
        },
    },

    // ── ACTION RULES ──
    {
        id: 'action-primary',
        applies: (ctx) => !!ctx.action.primary,
        run: (ctx, sections) => {
            sections.action.push(ctx.action.primary);
        },
    },

    // ── ENVIRONMENT RULES ──
    {
        id: 'environment-location',
        applies: (ctx) => !!ctx.scene.locationSummary,
        run: (ctx, sections, meta) => {
            // Anti-rule: if location bible exists, suppress redundant setting text
            if (ctx.scene.location && ctx.continuity.locationAnchors.length > 0) {
                sections.environment.push(...ctx.continuity.locationAnchors);
                meta.applied.push('location-bible-replaces-setting');
            } else {
                sections.environment.push(ctx.scene.locationSummary);
            }
        },
    },
    {
        id: 'environment-lighting',
        applies: (ctx) => !!ctx.scene.lighting,
        run: (ctx, sections) => {
            sections.environment.push(ctx.scene.lighting!);
        },
    },
    {
        id: 'environment-props',
        applies: (ctx) => (ctx.scene.keyProps?.length || 0) > 0,
        run: (ctx, sections) => {
            // Inject prop anchors after location anchors
            for (const prop of ctx.scene.keyProps || []) {
                sections.environment.push(prop);
            }
        },
    },

    // ── EMOTION RULES ──
    {
        id: 'emotion-mood',
        applies: (ctx) => !!ctx.emotion.mood,
        run: (ctx, sections) => {
            sections.emotion.push(`${ctx.emotion.mood} atmosphere`);
        },
    },

    // ── VISUAL INTENT RULES (Director layer) ──
    {
        id: 'visual-intent-energy',
        applies: (ctx) => !!ctx.visualIntent?.energy && ctx.visualIntent.energy !== 'quiet',
        run: (ctx, sections) => {
            const energyAtmosphere: Record<string, string> = {
                'building': 'rising tension, sense of anticipation',
                'peak': 'climactic intensity, dramatic weight',
                'release': 'emotional release, cathartic stillness',
            };
            const hint = energyAtmosphere[ctx.visualIntent!.energy];
            if (hint) sections.emotion.push(hint);
        },
    },
    {
        id: 'visual-intent-tone',
        applies: (ctx) => !!ctx.visualIntent?.tone && ctx.visualIntent.tone !== 'neutral',
        run: (ctx, sections) => {
            const toneDirectives: Record<string, string> = {
                'tension': 'uneasy, taut atmosphere',
                'warmth': 'warm, inviting, hopeful light',
                'somber': 'muted, subdued, melancholic tones',
                'conflict': 'stark contrast, confrontational energy',
                'stillness': 'calm, serene, contemplative mood',
                'revelation': 'dramatic, revelatory lighting',
            };
            const directive = toneDirectives[ctx.visualIntent!.tone];
            if (directive) sections.emotion.push(directive);
        },
    },

    // ── STYLE / TECHNICAL RULES ──
    {
        id: 'style-medium',
        applies: (ctx) => !!ctx.style.medium,
        run: (ctx, sections) => {
            const phrase = DIALECT_MEDIUM[ctx.provider.id]?.[ctx.style.medium!]
                || DIALECT_MEDIUM.openai[ctx.style.medium!]
                || 'photorealistic photograph';
            sections.technical.push(phrase);
        },
    },

    // ── CAMERA HARDWARE DNA (Bible-level: body + lens type) ──
    {
        id: 'camera-hardware-dna',
        applies: (ctx) => !!(ctx.style.cameraBody && ctx.style.cameraBody !== 'none') || !!(ctx.style.lensType && ctx.style.lensType !== 'none'),
        run: (ctx, sections, meta) => {
            const fragment = buildCameraHardwareFragment(
                ctx.style.cameraBody,
                ctx.style.lensType,
                ctx.provider.id,
            );
            if (fragment) {
                sections.technical.push(`[CINEMA HARDWARE: ${fragment}]`);
                meta.applied.push(`camera-dna: body=${ctx.style.cameraBody || 'none'}, lens=${ctx.style.lensType || 'none'}`);
            }
        },
    },

    // ── CAMERA OPTICS PER-SHOT (ShotRow-level: focal length + aperture) ──
    {
        id: 'camera-optics-per-shot',
        applies: (ctx) => !!(ctx.camera.focalLength && ctx.camera.focalLength !== 'none') || !!(ctx.camera.aperture && ctx.camera.aperture !== 'none'),
        run: (ctx, sections, meta) => {
            const fragment = buildOpticsFragment(
                ctx.camera.focalLength,
                ctx.camera.aperture,
                ctx.provider.id,
            );
            if (fragment) {
                sections.camera.push(fragment);
                meta.applied.push(`optics: focal=${ctx.camera.focalLength || 'none'}, aperture=${ctx.camera.aperture || 'none'}`);
            }
        },
    },

    // ── ANTI-RULES ──
    {
        id: 'anti-rule-flux-keyword-suppression',
        applies: (ctx) => ctx.provider.id === 'siliconflow' || ctx.provider.id === 'replicate',
        run: (_ctx, sections, meta) => {
            // Flux doesn't respond well to stacked quality keywords
            const suppress = ['8K', 'photorealistic', 'hyper-realistic', 'ultra-detailed'];
            for (const key of ['technical', 'camera', 'emotion'] as const) {
                sections[key] = sections[key].filter(s => {
                    const shouldRemove = suppress.some(kw => s.toLowerCase().includes(kw.toLowerCase()));
                    if (shouldRemove) meta.dropped.push(`anti-flux: removed "${s}"`);
                    return !shouldRemove;
                });
            }
        },
    },
    {
        id: 'anti-rule-reference-compression',
        applies: (ctx) => ctx.provider.hasReferenceImages && ctx.provider.referenceCount >= 2,
        run: (_ctx, sections, meta) => {
            // When strong reference conditioning exists, compress environment
            if (sections.environment.length > 2) {
                const kept = sections.environment.slice(0, 2);
                const removed = sections.environment.slice(2);
                sections.environment = kept;
                meta.dropped.push(`ref-compression: removed ${removed.length} env parts`);
            }
        },
    },

    // ── MUST-INCLUDE / MUST-AVOID ──
    {
        id: 'constraints-must-include',
        applies: (ctx) => (ctx.constraints.mustInclude?.length || 0) > 0,
        run: (ctx, sections) => {
            for (const term of ctx.constraints.mustInclude || []) {
                sections.technical.push(term);
            }
        },
    },
    {
        id: 'constraints-no-text',
        applies: () => true,
        run: (_ctx, sections) => {
            sections.technical.push(NO_TEXT_SUFFIX.trim());
        },
    },

    // ── VISUAL DNA — Mood Board style injection ──
    {
        id: 'visual-dna-style',
        applies: (ctx) => !!ctx.style.visualDnaStyle,
        run: (ctx, sections, meta) => {
            const style = ctx.style.visualDnaStyle!;
            // Context-aware intensity:
            // - Full style injection when no reference images (text must carry the look)
            // - Lighter "maintain" reminder when Bible refs already carry the baked-in look
            if (ctx.provider.hasReferenceImages && ctx.provider.referenceCount >= 1) {
                sections.technical.push(`[VISUAL DNA — maintain this style consistently: ${style}]`);
                meta.applied.push('visual-dna: light (refs already carry look)');
            } else {
                sections.technical.push(`[VISUAL DNA — render in this cinematic style: ${style}]`);
                meta.applied.push('visual-dna: full (no refs, text must carry look)');
            }
        },
    },

    // ── LTX-VIDEO ANTI-RULES ──
    {
        id: 'ltx-camera-to-lora',
        applies: (ctx) => ctx.provider.id === 'ltx-video',
        run: (ctx, sections, meta) => {
            // For LTX-video: strip camera movement from prompt text.
            // Camera movement is handled by LoRA injection, not prompt text.
            // Keep only framing and angle in the camera section.
            const loraFile = LTX_CAMERA_LORA_MAP[ctx.camera.movement];
            if (loraFile) {
                meta.applied.push(`ltx-camera-lora: ${ctx.camera.movement} → ${loraFile}`);
            }
            // Remove movement hints that other rules may have added
            const movementPhrases = ['handheld energy', 'compositional drift', 'leaning forward',
                'receding', 'lateral sweep', 'following motion', 'ascending perspective'];
            sections.camera = sections.camera.filter(s => {
                const isMovement = movementPhrases.some(p => s.toLowerCase().includes(p));
                if (isMovement) meta.dropped.push(`ltx-strip-movement: "${s}"`);
                return !isMovement;
            });
        },
    },
    {
        id: 'ltx-suppress-weight-tokens',
        applies: (ctx) => ctx.provider.id === 'ltx-video',
        run: (_ctx, sections, meta) => {
            // Strip ComfyUI-style weight tokens (e.g. "(text:1.2)") and quality keywords
            const weightRegex = /\(([^)]+):([\d.]+)\)/g;
            const suppress = ['8K', 'photorealistic', 'hyper-realistic', 'ultra-detailed', 'masterpiece', 'best quality'];
            for (const key of Object.keys(sections) as SectionKey[]) {
                sections[key] = sections[key].map(s => s.replace(weightRegex, '$1'));
                sections[key] = sections[key].filter(s => {
                    const shouldRemove = suppress.some(kw => s.toLowerCase().includes(kw.toLowerCase()));
                    if (shouldRemove) meta.dropped.push(`ltx-suppress: "${s}"`);
                    return !shouldRemove;
                });
            }
        },
    },
    {
        id: 'ltx-no-text-suffix-skip',
        applies: (ctx) => ctx.provider.id === 'ltx-video',
        run: (_ctx, sections, meta) => {
            // Video models don't need "DO NOT render text" — remove it
            sections.technical = sections.technical.filter(s => {
                const isNoText = s.includes('DO NOT render any text');
                if (isNoText) meta.dropped.push('ltx-skip-no-text-suffix');
                return !isNoText;
            });
        },
    },
];


// ══════════════════════════════════════════════════════════════
//  DEDUPLICATION — remove repeated phrases
// ══════════════════════════════════════════════════════════════

function deduplicateSections(sections: Sections): void {
    const seen = new Set<string>();
    for (const key of Object.keys(sections) as SectionKey[]) {
        sections[key] = sections[key].filter(phrase => {
            const normalized = phrase.toLowerCase().trim();
            if (seen.has(normalized)) return false;
            seen.add(normalized);
            return true;
        });
    }
}


// ══════════════════════════════════════════════════════════════
//  COMPILE — run all rules and assemble the prompt
// ══════════════════════════════════════════════════════════════

export function compilePrompt(ctx: CompileContext): CompiledPrompt {
    const t0 = performance.now();
    pipelineStart('prompt-compiler', 'Prompt Compiler', {
        provider: ctx.provider.id,
        shotIndex: ctx.meta.shotIndex,
        subject: ctx.subject.description?.slice(0, 100),
        cameraSource: ctx.camera.source,
        characterCount: ctx.subject.characters.length,
        emotionalState: ctx.emotion.state,
    }, ctx.meta.shotIndex, ctx.meta.legacyPrompt);

    try {
        const sections: Sections = {
            camera: [],
            composition: [],
            subject: [],
            action: [],
            environment: [],
            emotion: [],
            technical: [],
        };

        const applied: string[] = [];
        const dropped: string[] = [];
        const warnings: string[] = [];

        // Run all rules
        for (const rule of RULES) {
            if (rule.applies(ctx)) {
                rule.run(ctx, sections, { applied, dropped, warnings });
                applied.push(rule.id);
            } else {
                dropped.push(rule.id);
            }
        }

        // Deduplicate
        deduplicateSections(sections);

        // C18 (size proof): our own size words go FIRST, before the scene text, for every engine
        // (short size labels lose to the scene text). Macro = the object only: no people, no room.
        const sizeWords = ctx.camera.sizeWords?.trim();
        if (sizeWords) {
            sections.camera = sections.camera.filter((s) => s !== ctx.camera.sizeWords);
            if (ctx.camera.sizeObjectOnly) {
                for (const key of ['subject', 'action', 'environment', 'emotion', 'composition'] as const) {
                    for (const s of sections[key]) dropped.push(`size-object-only: "${s}"`);
                    sections[key] = [];
                }
                applied.push('size-object-only');
            }
            applied.push('size-words-first');
        }

        // Assemble in provider-specific order
        const order = PROVIDER_SECTION_ORDER[ctx.provider.id] || PROVIDER_SECTION_ORDER.openai;
        const isLtxVideo = ctx.provider.id === 'ltx-video';
        const parts: string[] = sizeWords ? [sizeWords] : [];
        for (const key of order) {
            const sectionParts = sections[key];
            if (sectionParts.length > 0) {
                // LTX-video: join within sections with spaces for prose flow
                parts.push(sectionParts.join(isLtxVideo ? '. ' : ', '));
            }
        }

        // LTX-video: join sections with '. ' for prose paragraphs, enforce ~200 word limit
        let assembledPrompt = parts.join(isLtxVideo ? '. ' : ', ');
        if (isLtxVideo) {
            // Trim to ~200 words
            const words = assembledPrompt.split(/\s+/);
            if (words.length > 200) {
                assembledPrompt = words.slice(0, 200).join(' ');
                warnings.push(`ltx-word-limit: trimmed from ${words.length} to 200 words`);
            }
        }

        // Resolve camera LoRA for ltx-video
        const cameraLoRA = isLtxVideo ? LTX_CAMERA_LORA_MAP[ctx.camera.movement] : undefined;

        const result: CompiledPrompt = {
            prompt: assembledPrompt,
            provider: ctx.provider.id,
            model: ctx.provider.model,
            sections,
            appliedRules: applied,
            droppedRules: dropped,
            warnings,
            ...(cameraLoRA ? { cameraLoRA } : {}),
        };

        pipelineDone('prompt-compiler', 'Prompt Compiler', {
            output: {
                promptLength: result.prompt.length,
                appliedRulesCount: applied.length,
                droppedRulesCount: dropped.length,
                warningCount: warnings.length,
                sections: Object.fromEntries(
                    Object.entries(sections).map(([k, v]) => [k, (v as string[]).length])
                ),
            },
            added: applied,
            dropped: dropped,
            durationMs: Math.round(performance.now() - t0),
            shotIndex: ctx.meta.shotIndex,
            promptSnapshot: result.prompt,
        });

        return result;
    } catch (err) {
        const msg = err instanceof Error ? err.message : 'Prompt compilation failed';
        pipelineError('prompt-compiler', 'Prompt Compiler', msg);
        throw err;
    }
}


// ══════════════════════════════════════════════════════════════
//  BATCH — compile all shots
// ══════════════════════════════════════════════════════════════

export function compileAllPrompts(
    shots: Shot[],
    providerId: ProviderDialect,
    options?: Parameters<typeof buildCompileContext>[3],
): CompiledPrompt[] {
    return shots.map((shot, i) => {
        const ctx = buildCompileContext(shot, i, providerId, options);
        return compilePrompt(ctx);
    });
}
