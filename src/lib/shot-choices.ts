/* ═══════════════════════════════════════════════════════════════
   Shot choices — what a shot's CHOSEN model lets you set, read from the
   capability map + the model's manifest (never guessed). ONE source for
   both doors (owner rule: one action, two doors):
     - the shot's Properties panel (SegmentSettings.tsx) draws its rows from it
     - the AD's setShotSettings tool checks the AD's request against it
   Both then write the SAME store call: useSegments.update(seg.id, patch).
   ═══════════════════════════════════════════════════════════════ */

import { CAPABILITY_MAP } from '@/lib/menu-models'; // the ONE model list (manifests + research numbers)
import { extraSupportFor, promptStrengthFor, takesNegativeAndSeed, plainModelName, LTX_GPU_BASE, type ExtraSupport, type KeyName } from '@/lib/capability-map';
import { rankShotModels } from '@/lib/shot-video-plan';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { isSoundJob, type Segment } from '@/lib/segments';

export type RewriteValue = NonNullable<Segment['promptRewrite']>;
export interface Choice<V extends string> { v: V; label: string }

/** The Prompt rewrite choices for a model's `prompt-rewrite:<kind>` (capability map). */
export function promptRewriteChoices(kind: ExtraSupport['promptRewrite']): Choice<RewriteValue>[] {
    if (kind === 'off-on') return [{ v: 'off', label: 'Off' }, { v: 'on', label: 'On' }];
    if (kind === 'off-balanced-quality') return [{ v: 'off', label: 'Off' }, { v: 'balanced', label: 'Balanced' }, { v: 'quality', label: 'Quality' }];
    if (kind === 'low-high') return [{ v: 'low', label: 'Low' }, { v: 'high', label: 'High' }];
    return [];
}

/** The value the panel shows (and the router sends) when the user never picked one. */
export function promptRewriteDefault(kind: ExtraSupport['promptRewrite']): RewriteValue | undefined {
    if (!kind) return undefined;
    return kind === 'low-high' ? 'low' : 'off';
}

/** LTX's camera moves (docs.ltx.io camera_motion enum), in film words — the Properties panel's Camera ▸ Move
 *  list AND what the AD's setShotSettings accepts (AD-DOOR-1: moved here from SegmentSettings, one list). */
export const CAMERA_MOVES: [string, string][] = [
    ['', 'None — the model decides'], ['static', 'Locked off (static)'], ['dolly_in', 'Dolly in'], ['dolly_out', 'Dolly out'],
    ['dolly_left', 'Dolly left'], ['dolly_right', 'Dolly right'], ['jib_up', 'Jib up'], ['jib_down', 'Jib down'], ['focus_shift', 'Focus pull'],
];

/** The sentence a greyed Properties row speaks — the panel's `cantSay`, shared so the AD refuses with the SAME words. */
export const cantSayFor = (name: string) => (what: string, who?: string) => `${name} can't ${what}${who ? ` — ${who} can` : ''}`;

/** Why each Camera / Drive it / Advanced row is greyed for this model (the panel's own `why=` words). */
export function greyedRowWhy(name: string) {
    const cantSay = cantSayFor(name);
    return {
        cameraMove: cantSay('take a camera move', 'LTX 2.5'),
        referencePictures: cantSay('use reference pictures', 'Veo 3.1'),
        frameRate: `${name} picks its own frame rate`,
        negativePrompt: cantSay('take a negative prompt', `${LTX_GPU_BASE} · your GPU`),
        seed: cantSay('repeat a seed', `${LTX_GPU_BASE} · your GPU`),
    };
}

export interface ShotChoices {
    /** The model this shot will use (same pick as the panel: the user's pick, else the first unlocked). */
    model: { manifestId: string; modelId: string; name: string } | null;
    /** 'toggle' = On/Off; 'forced-on' = always makes sound (Off greyed); 'none' = no sound with the picture. */
    sound: 'toggle' | 'forced-on' | 'none';
    promptRewrite: Choice<RewriteValue>[];
    promptRewriteDefault: RewriteValue | undefined;
    /** Resolutions the model can make ('4k' spelling, as the panel uses); null = the model doesn't say. */
    resolutions: string[] | null;
    /** Prompt strength range in the model's own units (null = the model has no such control). */
    promptStrength: { min: number; max: number; step: number; def: number } | null;
    /** AD-DOOR-1 — the rest of the panel's rows, read from the SAME spec tests the panel uses. */
    /** The model's name as the panel writes it (plainModelName: "… · your GPU" for GPU models). */
    plainName: string;
    /** Camera ▸ Move (spec extra /camera/). */
    camera: boolean;
    /** Drive it ▸ References (extraSupportFor(spec).refs). */
    refs: boolean;
    /** Advanced ▸ Avoid / Seed (the GPU model only). */
    negativePrompt: boolean;
    seed: boolean;
    /** Advanced ▸ Frame rate: the model's own list (null = it picks its own). */
    fps: number[] | null;
    /** H-RUN-38: the frame shapes the model can make (its spec `aspects`, no 'auto'); null = the model doesn't say. */
    aspects: string[] | null;
}

/** The MAKER's name for a size the app stores under its shared value — MiniMax H3 Max calls its 720-class tier
 *  "768p" (that is what it really makes: 1344×768). Panel, AD and errors all read sizes through here. */
// Every engine that stores its 768P floor as the shared '720p' (grep "768P" in studio-bridge/manifests). Keyed by
// manifest, or `manifest:model` when one manifest sells several models (OpenRouter).
const MAKER_RES_NAMES: Record<string, Record<string, string>> = {
    'fal-minimax-h3-max': { '720p': '768p' },
    'fal-minimax-h3': { '720p': '768p' },
    'fal-minimax-h3-max-recast': { '720p': '768p' },
    'openrouter-video:minimax/hailuo-3-max': { '720p': '768p' },
};
const makerNames = (manifestId: string | undefined, modelId?: string): Record<string, string> | undefined =>
    manifestId ? (modelId && MAKER_RES_NAMES[`${manifestId}:${modelId}`]) || MAKER_RES_NAMES[manifestId] : undefined;
export function resolutionLabel(manifestId: string | undefined, r: string, modelId?: string): string {
    if (r === '4k' || r === '2160p') return '4K';
    return makerNames(manifestId, modelId)?.[r] || r;
}
/** A size in words (the maker's "768p", "4K", "2160p") → the stored value. */
export function resolutionFromWord(manifestId: string | undefined, word: string, modelId?: string): string {
    const w = word.trim().toLowerCase();
    if (w === '2160p') return '4k';
    const m = makerNames(manifestId, modelId);
    for (const [stored, said] of Object.entries(m ?? {})) if (said === w) return stored;
    return w;
}

/** H-RUN-38: a frame shape in the director's words ("9:16", "vertical", "square") → '9:16'; '' = follow the film. */
export function shapeFromWord(word: string): string {
    const w = word.trim().toLowerCase().replace(/\s+/g, '');
    if (w === 'film' || w === 'auto') return '';
    return ({ vertical: '9:16', portrait: '9:16', square: '1:1', landscape: '16:9', wide: '16:9', widescreen: '16:9' } as Record<string, string>)[w] ?? w;
}

export function shotChoices(seg: Segment, keys: ReadonlySet<KeyName>): ShotChoices {
    const ranked = rankShotModels(CAPABILITY_MAP, seg, keys, seg.duration); // FIX O1: the Start from's engines
    const chosen = ranked.find(r => `${r.model.manifestId}|${r.model.modelId}` === seg.modelPick) ?? ranked.find(r => r.unlocked);
    if (!chosen || isSoundJob(seg.job)) {
        return { model: chosen ? { manifestId: chosen.model.manifestId, modelId: chosen.model.modelId, name: chosen.model.name } : null,
            sound: 'none', promptRewrite: [], promptRewriteDefault: undefined, resolutions: null, promptStrength: null,
            plainName: chosen ? plainModelName(chosen.model) : '', camera: false, refs: false, negativePrompt: false, seed: false, fps: null, aspects: null };
    }
    const spec = chosen.spec;
    const extras = extraSupportFor(spec);
    const ex = spec.extras ?? [];
    const audioMode = getProviderById(chosen.model.manifestId)?.videoControls?.audioMode;
    const canToggle = ex.some(e => /audio-toggle/i.test(e)) || spec.output === 'video+audio';
    return {
        model: { manifestId: chosen.model.manifestId, modelId: chosen.model.modelId, name: chosen.model.name },
        sound: audioMode === 'forced-on' ? 'forced-on' : canToggle ? 'toggle' : 'none',
        promptRewrite: promptRewriteChoices(extras.promptRewrite),
        promptRewriteDefault: promptRewriteDefault(extras.promptRewrite),
        promptStrength: promptStrengthFor(chosen.model.manifestId),
        resolutions: (spec.resolutions ?? null)?.map(r => (r === '2160p' ? '4k' : r)) ?? null,
        plainName: plainModelName(chosen.model),
        camera: ex.some(e => /camera/i.test(e)),
        refs: !!extras.refs,
        negativePrompt: takesNegativeAndSeed(chosen.model.manifestId),
        seed: takesNegativeAndSeed(chosen.model.manifestId),
        fps: spec.fps ?? null,
        aspects: spec.aspects?.filter(a => a !== 'auto') ?? null,
    };
}
