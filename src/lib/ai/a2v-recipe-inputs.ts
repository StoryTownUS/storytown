/* LTX-2.5 audio-to-video on your GPU (recipe workflows/video-lipsync-ltx25): sound + first frame + length → the
   recipe's roles. ONE function for both doors (docs/ad/a2v-music-shot.md): the lip-sync door (lipsync-router) and a
   Muybridge shot made from sound (studio-bridge/manifests/comfyui.ts buildRecipeInputs, which also maps the shot's
   prompt and Style LoRA). Lightricks: "You supply an audio clip — music, speech, or ambience — and the workflow holds it
   fixed while generating video whose motion and pacing follow the sound"
   (https://docs.ltx.io/open-source-model/usage-guides/audio-to-video). Pure: no fetch, runs in browser and server. */
import { ltxSeconds } from './ltx-length';

export function a2vRecipeInputs(a: { audio?: string; image?: string; seconds?: number }): { driving_audio: string; source_image: string; duration: number } {
    if (!a.audio) throw new Error('LTX audio-to-video on your GPU needs the sound it is made to — nothing was sent.');
    // The docs make the first frame optional; this recipe always opens on a picture (its makerDifferences).
    if (!a.image) throw new Error('LTX audio-to-video on your GPU opens on a picture — give the shot a First frame (a still, not only a video). Nothing was sent.');
    if (!(Number(a.seconds) > 0)) throw new Error('the sound\'s length could not be measured — nothing was sent');
    return { driving_audio: a.audio, source_image: a.image, duration: ltxSeconds(Number(a.seconds)) };
}
