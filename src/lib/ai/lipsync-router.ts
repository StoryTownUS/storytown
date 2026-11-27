/* ═══════════════════════════════════════════════════════════════
   Story Town — Lip-Sync Router (SOUND-GRID, 2026-11-11)
   Audio + portrait/video → talking head with synchronized mouth.

   ONE decider (studio-bridge/sound-cell.ts `soundCell('lipsync', …)`) picks the grid cell from the
   card's cell id, the voice's REAL length (measured in the browser before the run — never an assumed
   10 s), the size and what it goes onto. That cell runs through the Studio Bridge route() with its own
   manifest (manifests/lipsync.ts) — this router makes NO maker call of its own — or on your GPU
   (ComfyUI). A failure names the cell; there is no try-next.

   Removed with this card (git history has them): the router's own fal queue helper, Hedra Character-3
   (v1 API, no published per-second price → could only ever bill $0) and LivePortrait (driven by a
   face VIDEO, not a voice; fal lists it at "$0 per compute seconds"). Both stay grid cells, not ready.
   ═══════════════════════════════════════════════════════════════ */

import type { MakerChoices } from '@/lib/maker-settings';
import type { MadeWith } from '@/lib/maker-readback';
import { KeyBag, resolveKey } from './key-bag';
import { createComfyUIExecute } from './comfyui-loader';
import { a2vRecipeInputs } from './a2v-recipe-inputs';
import { soundCell, soundOptions, truthFromKeyBag, type SoundCell, type SoundSend } from '@/lib/studio-bridge/sound-cell';
import type { VideoGenerationRequest } from '@/lib/studio-bridge/types';

export type LipsyncCapability =
    | 'audio-to-lipsync'    // audio + portrait image → talking head video
    | 'video-lipsync';      // audio + existing video → lip-synced video (dubbing)

export interface LipsyncRequest {
    capability: LipsyncCapability;
    audioUrl: string;
    imageUrl?: string;
    videoUrl?: string;
    /** The voice's REAL length in seconds (measured before the run). Required — it is what is billed. */
    duration?: number;
    resolution?: string;
    /** The grid cell the card priced ("manifest|model") — runs exactly, else a loud refusal. */
    cellId?: string;
    /** Older engine words ('sync-labs', 'minimax-h3-max-lipsync') — read as the cell they meant. */
    preferredProvider?: string;
    /** GPU lip-sync: the maker-setting choices (makerChoicesOf at the route), run as `setting:<key>`. */
    makerSettings?: MakerChoices;
}

export interface LipsyncResult {
    /** The engine's words ("Sync Lipsync 2.0 · fal"). */
    provider: string;
    capability: LipsyncCapability;
    videoUrl: string;
    durationSec: number;
    /** null = the maker publishes no price (`priceNote`) — never a made-up $0. */
    cost: number | null;
    priceNote?: string;
    cellId: string;
    /** The door manifest + model the ledger records. */
    providerId: string;
    model: string;
    /** The exact send that was priced and run. */
    send: SoundSend;
    /** GPU runs: what really ran (maker-readback) — settings + the words the encoder read. */
    madeWith?: MadeWith;
}

/** LTX lip-sync on your GPU (recipe video-lipsync-ltx25): the manifest's OWN roles — driving_audio + source_image —
 *  and the voice's REAL length (the recipe trims the audio to `duration`; unsent = cut to 5 s). The recipe animates a
 *  PICTURE: a video-only ask is refused loudly, never sent as a picture. */
export function lipsyncRecipeInputs(req: Pick<LipsyncRequest, 'audioUrl' | 'imageUrl' | 'videoUrl' | 'duration'>): Record<string, string | number> {
    if (!req.imageUrl) throw new Error('LTX lip-sync on your GPU animates a picture — give it the portrait (a still), not only a video.');
    return a2vRecipeInputs({ audio: req.audioUrl, image: req.imageUrl, seconds: req.duration }); // the ONE A2V reader (a shot from sound uses it too)
}

const comfyLipsync = createComfyUIExecute<LipsyncRequest, { videoUrl: string }>(
    'video-lipsync', // the LTX recipe's capability (audio + portrait → talking video)
    lipsyncRecipeInputs,
    (outputUrl) => ({ videoUrl: outputUrl }),
);

export async function routeLipsync(req: LipsyncRequest, keyBag?: KeyBag): Promise<LipsyncResult> {
    const onto = req.capability === 'video-lipsync' ? 'video' : 'image';
    const cell = soundCell('lipsync', req.cellId ?? req.preferredProvider, { seconds: req.duration, resolution: req.resolution, onto }, truthFromKeyBag(keyBag));
    if ('error' in cell) throw new Error(cell.error);
    const send = cell.send;
    const done = (videoUrl: string, madeWith?: MadeWith): LipsyncResult => ({ ...(madeWith ? { madeWith } : {}),
        provider: cell.words, capability: req.capability, videoUrl, durationSec: send.seconds ?? 0, cost: cell.usd,
        ...(cell.priceNote ? { priceNote: cell.priceNote } : {}), cellId: cell.cellId, providerId: cell.provider, model: cell.model, send,
    });
    try {
        if (send.local) {
            const out = await comfyLipsync({ ...req, duration: send.seconds ?? req.duration, recipeId: cell.cellId.split('|')[1] } as LipsyncRequest, (keyBag && resolveKey(keyBag, 'COMFYUI_URL')) || '');
            return done(out.videoUrl, out.madeWith);
        }
        if (!keyBag) throw new Error('no key bag was sent');
        const { route } = await import('../studio-bridge/routing');
        const r = await route({
            type: 'video', capability: 'lipsync', prompt: '',
            audioUrl: req.audioUrl, duration: send.seconds,
            ...(onto === 'image' ? { firstFrame: req.imageUrl } : { sourceVideo: req.videoUrl }),
            ...(send.resolution ? { providerOptions: { size: send.resolution } } : {}),
        } as unknown as VideoGenerationRequest, keyBag, { preferredProvider: send.manifestId }); // no request type carries capability "lipsync" yet
        if (r.provider !== send.manifestId) throw new Error(`the answer came from "${r.provider}", not this engine — not kept`);
        if (!r.outputUrl) throw new Error('it returned no video');
        return done(r.outputUrl);
    } catch (err) {
        throw new Error(`${cell.words} failed: ${err instanceof Error ? err.message : String(err)}. StoryTown won't try another lip-sync engine.`);
    }
}

/** The lip-sync kinds the keys can run now — from the decider's ready list (same answer the cards give). */
export function getAvailableLipsyncCapabilities(keyBag?: KeyBag): LipsyncCapability[] {
    const ctx = truthFromKeyBag(keyBag);
    const out: LipsyncCapability[] = [];
    if (soundOptions('lipsync', { seconds: 8, onto: 'image' }, ctx).some((o) => o.ready)) out.push('audio-to-lipsync');
    if (soundOptions('lipsync', { seconds: 8, onto: 'video' }, ctx).some((o) => o.ready)) out.push('video-lipsync');
    return out;
}

export type { SoundCell };
