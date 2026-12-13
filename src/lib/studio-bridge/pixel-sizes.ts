/* REAL PIXELS — public entry point. The table + pixelSize()/sizeText() live in ./pixel-table
   (import-free, so manifests can use them); this file adds what needs the registry: what each live
   model OFFERS, menu rows with real pixels, and the UNKNOWN list Axon measures. */

import { PROVIDERS } from './registry';
import { OPENROUTER_VIDEO_SPECS } from './manifests/openrouter-video';
import { pixelSize, SIZE_NOT_MEASURED, type PixelSize } from './pixel-table';

export * from './pixel-table';

// ─── What each live model OFFERS (from the manifests) ───

/** Capabilities that make a NEW frame size (vs. ones that follow the source picture/clip). */
const MAKES_SIZE_CAPS = new Set([
    'text-to-image', 'character-composite', 'text-to-video', 'image-to-video',
    'keyframed-start-end', 'keyframed-multi', 'audio-to-video',
]);
/** Kept for callers/docs: these follow the source and never get a fixed number. */
export const FOLLOWS_SOURCE_CAPS = [
    'upscale', 'remove-background', 'outpaint', 'inpaint', 'image-edit', 'relight', 'instruct-edit',
    'character-angle', 'video-to-video', 'extend-video', 'performance-transfer', 'video-conditioning',
];
/** Models inside a size-making manifest that are really edits (size follows the source). */
const MODEL_FOLLOWS_SOURCE = new Set([
    'runway:aleph2',
    'wan-replicate:wan-2.2-animate-replace',
    'higgsfield:higgsfield/genjutsu/motion-transfer/v1.0',
    'fal-nano-banana:nano-banana-pro/edit',
]);
/** Shapes that mean "follow the picture" — no fixed size to show. */
const PICTURE_LED = new Set(['auto', 'adaptive']);

/** Picture models whose size setting is the maker's own tier word (what the wire sends). */
const PICTURE_SETTINGS: Record<string, string[]> = {
    'nano-banana': ['1K', '2K', '4K'],
    'google-nano-banana-21': ['1K', '2K', '4K'],
    'fal-nano-banana': ['1K', '2K', '4K'],
    'fal-gpt-image': ['1K', '2K', '4K'],    // internal words for FAL_GPT_TABLE rows (pixel-table.ts); the wire sends pixels
    'openrouter-image': ['1K', '2K', '4K'],   // OpenRouter's `resolution` tier (manifests/openrouter-image.ts)
};
/** Shapes the wire accepts when the manifest doesn't declare any. */
const OFFER_ASPECTS: Record<string, string[]> = {
    'ltx-direct': ['16:9', '9:16', '1:1', '3:2', '2:3'],   // formatLtxResolutionForTier
};

interface LooseModel { id: string; unit?: string; supportedAspectRatios?: string[]; resolutions?: string[] }
interface LooseManifest {
    id: string; comingSoon?: boolean; capabilities?: Array<string | { capability: string }>;
    models?: LooseModel[]; resolutions?: string[]; aspectRatios?: string[];
    videoControls?: { resolutions?: string[]; aspectRatios?: string[]; tiers?: Array<{ id: string; resolutions?: string[] }> };
}

/** `shapesGuessed`: the manifest declares no shape — `aspects` is the 16:9 table key, NOT a fact about the model. */
export interface PixelOffer { manifestId: string; modelId: string; key: string; settings: string[]; aspects: string[]; shapesGuessed?: true }

function tableKey(m: LooseManifest, modelId: string): string {
    return (m.models?.length ?? 0) > 1 ? `${m.id}:${modelId}` : m.id;
}

/** Every live (manifest, model) that makes its own frame size, with the settings + shapes it offers. */
export function pixelOffers(): PixelOffer[] {
    const out: PixelOffer[] = [];
    for (const m of PROVIDERS as unknown as LooseManifest[]) {
        if (m.comingSoon) continue;
        const caps = (m.capabilities ?? []).map(c => (typeof c === 'string' ? c : c.capability));
        if (!caps.some(c => MAKES_SIZE_CAPS.has(c))) continue;
        for (const model of m.models ?? []) {
            if (MODEL_FOLLOWS_SOURCE.has(`${m.id}:${model.id}`)) continue;
            const isPicture = model.unit === 'per-image';
            let settings: string[];
            if (isPicture) settings = PICTURE_SETTINGS[m.id] ?? ['fixed'];
            else if (m.id === 'openrouter-video' && OPENROUTER_VIDEO_SPECS[model.id]) settings = Object.keys(OPENROUTER_VIDEO_SPECS[model.id].resolutions);
            else {
                const tier = m.videoControls?.tiers?.find(t => t.resolutions && model.id.includes(t.id));
                settings = model.resolutions ?? tier?.resolutions ?? m.videoControls?.resolutions ?? m.resolutions ?? [];
            }
            const rawAspects = model.supportedAspectRatios ?? m.videoControls?.aspectRatios ?? OFFER_ASPECTS[m.id] ?? m.aspectRatios ?? [];
            // No shape declared at all → the model makes its default shape; we key that as 16:9.
            const aspects = (rawAspects.length ? rawAspects : ['16:9']).filter(a => !PICTURE_LED.has(a));
            if (!settings.length) continue;
            out.push({ manifestId: m.id, modelId: model.id, key: tableKey(m, model.id), settings, aspects, ...(rawAspects.length ? {} : { shapesGuessed: true as const }) });
        }
    }
    return out;
}

/** For menus: the offered settings for this pick, each with its real pixel text. */
export function settingsWithPixels(manifestId: string, modelId: string | undefined, aspect: string | undefined): Array<{ setting: string; text: string; size: PixelSize | null }> {
    const offer = pixelOffers().find(o => o.manifestId === manifestId && (!modelId || o.modelId === modelId));
    if (!offer) return [];
    return offer.settings.map(setting => {
        const size = pixelSize(manifestId, offer.modelId, setting, aspect);
        return { setting, text: size ? `${size.w}×${size.h}` : SIZE_NOT_MEASURED, size };
    });
}

/** Every offered (manifest, model, setting, shape) with no number yet — Axon's measuring list. */
export function UNKNOWN_SIZES(): Array<{ manifestId: string; modelId: string; setting: string; aspect: string }> {
    const out: Array<{ manifestId: string; modelId: string; setting: string; aspect: string }> = [];
    for (const o of pixelOffers()) {
        for (const setting of o.settings) {
            for (const aspect of o.aspects) {
                if (!pixelSize(o.manifestId, o.modelId, setting, aspect)) out.push({ manifestId: o.manifestId, modelId: o.modelId, setting, aspect });
            }
        }
    }
    return out;
}
