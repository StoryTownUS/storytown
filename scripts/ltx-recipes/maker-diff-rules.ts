/**
 * The KEPT differences from LTX's official files, as narrow rules with plain reasons (used by maker-diff.ts).
 * A rule names the class + input (and recipe where it is one tool's choice). Never a blanket "anything" rule.
 */
import { fedByRole as fedByRoleG, type ApiGraph, type Diff, type FlatNode, type MakerDiffEntry } from './official-compare.ts';

export interface RuleCtx {
    recipe: string; d: Diff; g: ApiGraph; off: Map<string, FlatNode>; official: string;
    settingAt?: Map<string, { key: string; makerDefault: unknown }>;
    manifest: { inputs?: { nodeId: string; fieldName: string; role?: string }[]; settings?: { key: string; targets?: { nodeId: string }[] }[] };
}
type Hit = { kind: MakerDiffEntry['kind']; reason: string; doc?: string } | null;
export type Rule = (c: RuleCtx) => Hit;

const V041 = 'https://github.com/Comfy-Org/ComfyUI/blob/v0.41.0/comfy_extras/nodes_video.py (CreateVideo, the version on our GPU)';
const SAVE = new Set(['SaveVideo', 'SaveImage', 'SaveImageAdvanced', 'SaveAudio', 'SaveAudioMP3', 'SaveAudioAdvanced', 'VHS_VideoCombine', 'VideoSave_LTX', 'SaveAnimatedWEBP']);
const MEDIA: Record<string, [string, string]> = {
    'LoadImage.image': ['picture', 'image'], 'LoadVideo.file': ['clip', 'clip'], 'VHS_LoadVideo.video': ['clip', 'clip'],
    'LoadAudio.audio': ['sound', 'sound'],
};
const role = (c: RuleCtx, nodeId: string, field?: string) =>
    (c.manifest.inputs ?? []).find((i) => i.nodeId === nodeId && (!field || i.fieldName === field))?.role;
const fedByRole = (c: RuleCtx, wanted: RegExp) => fedByRoleG(c.g, c.manifest.inputs ?? [], wanted, c.d.nodeId, c.d.input);
const quote = (v: unknown) => (typeof v === 'string' ? `"${v.length > 60 ? `${v.slice(0, 57)}…` : v}"` : String(v));

// ---- V2V IC-LoRA tools: LTX's generic V2V graph + the adapter's MODEL CARD (docs: "The model card is the source of
// truth for an adapter's required inputs, prompt wording, loader, and settings").
const ICL = 'https://docs.ltx.io/open-source-model/integration-tools/ic-lo-ra-adapters';
const CARD: Record<string, string> = {
    'ltx-water': 'Water-Simulation', 'ltx-colorize': 'Colorization', 'ltx-deblur': 'Deblur', 'ltx-decompress': 'Decompression',
    'ltx-day-to-night': 'Day-To-Night', 'ltx-clean-plate': 'Clean-Plate', 'ltx-upscale-x2': 'Pixel-Spatial-Upscaler',
    'ltx-alpha-gen': 'Alpha-Gen',
    'ltx-instant-shave': 'Instant-Shave', 'ltx-cross-eyed': 'Cross-Eyed',
};
/** Adapters that exist only as LTX-2.3 cards (maker-length-builds): the docs' catalog links the 2.3 card. */
const CARD_23 = new Set(['ltx-instant-shave', 'ltx-cross-eyed']);
const card = (r: string) => `https://huggingface.co/Lightricks/LTX-${CARD_23.has(r) ? '2.3' : '2.5'}-22b-IC-LoRA-${CARD[r]}`;
const cardDoc = (r: string, what: string) => `${card(r)} (${what}); ${ICL} ("The model card is the source of truth")`;
const V2V_FILES = new Set(['2.5/LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json', '2.3/LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json']);
const isV2V = (c: RuleCtx) => V2V_FILES.has(c.official) && !!CARD[c.recipe];
const NEG_NODES = new Set(['5509.value', '5014:2612.text', '5014:5505.prompt', '2612.text']);
const FPS_NODES = new Set(['5014:1241.frame_rate', '9002:9005.frame_rate', '5518:4849.fps', '5548:9010.values.b']);

const V2V_RULES: Rule[] = [
    (c) => (isV2V(c) && ['5004:5606', '5011'].includes(c.d.nodeId) && c.d.input === 'lora_name'
        ? { kind: 'doc', reason: `This tool loads its own adapter (${c.d.ours}); LTX's generic V2V file ships the ${/instant-shave/.test(String(c.d.official)) ? 'Instant Shave' : 'Deblur'} adapter as its example ("swap the LoRA").`, doc: `${card(c.recipe)}; ${ICL} (${CARD[c.recipe]} row)` } : null),
    (c) => (isV2V(c) && NEG_NODES.has(`${c.d.nodeId}.${c.d.input}`)
        ? { kind: 'doc', reason: 'The negative prompt is the one the model card gives (a setting you can change); LTX\'s generic V2V file leaves it empty.', doc: cardDoc(c.recipe, 'negative prompt') } : null),
    (c) => (isV2V(c) && c.d.nodeId === '5548:5026' && c.d.input === 'resize_type.shorter_size'
        ? { kind: 'doc', reason: `The working size is the one the model card trained / recommends (${c.d.ours} short side, a setting you can change); LTX's generic V2V file uses ${c.d.official}.`, doc: cardDoc(c.recipe, 'Recommended Settings: resolution') } : null),
    (c) => (isV2V(c) && c.d.input === '*' && ['S_trigger', 'P_trigger'].includes(c.d.nodeId)
        ? { kind: 'node', reason: 'Puts the adapter\'s trigger word into your prompt, as the model card says it was trained (a setting you can change).', doc: cardDoc(c.recipe, 'How It Works: trigger phrase') } : null),
    // card frame rate: the clip is resampled to the card's fps on load (VHS loader) and made at that rate
    (c) => (isV2V(c) && (FPS_NODES.has(`${c.d.nodeId}.${c.d.input}`) || (c.d.input === '*' && ['5001', '5548:9006', 'S_fps', '5548:F_audio', '5548:F_cap'].includes(c.d.nodeId)))
        ? { kind: 'doc', reason: c.d.input === '*'
            ? (c.d.nodeId === 'S_fps' ? 'Holds the frame rate the model card trained at (a setting).'
                : c.d.nodeId === '5548:F_audio' ? 'Cuts the sound to the same length as the frames read (the card\'s frame limit).'
                    : c.d.nodeId === '5548:F_cap' ? 'Reads at most the frames the model card supports.'
                        : 'Loads your clip resampled to the card\'s frame rate (frames dropped or repeated; length and sound stay); LTX\'s generic file takes the clip\'s own rate.')
            : `Runs at the frame rate the model card trained at (${c.d.ours} fps, a setting); LTX's generic V2V file takes the clip's own rate.`,
            doc: cardDoc(c.recipe, 'trained / reference fps; "resample the frame rate if the source differs"; frames') } : null),
];

// ---- families of structure our builders share (each names its doc)
const DOCS = 'https://docs.ltx.io/open-source-model';
const T2V_DOC = `${DOCS}/usage-guides/text-to-video`;
const I2V_DOC = `${DOCS}/usage-guides/image-to-video`;
const TWO_DOC = `${DOCS}/usage-guides/two-stage-generation`;
const ASSETS = `${DOCS}/reference/workflow-asset-compatibility ("Standard ComfyUI model files (BF16)")`;
const TEMPLATES = new Set(['comfy-templates/video_ltx2_5_t2v.json', 'comfy-templates/video_ltx2_5_i2v.json', 'comfy-templates/video_ltx2_5_flf2v.json']);
const isTpl = (c: RuleCtx) => TEMPLATES.has(c.official);
const tplDoc = (c: RuleCtx) => (c.official.includes('t2v') ? T2V_DOC : I2V_DOC);
const cls = (c: RuleCtx) => (c.d.ours ?? c.d.official) as string;
const ours = (c: RuleCtx) => c.d.official === null;     // a node only we have
const theirs = (c: RuleCtx) => c.d.ours === null;      // a node only LTX's file has
const settingTargets = (c: RuleCtx) => new Set((c.manifest.settings ?? []).flatMap((s) => (s.targets ?? []).map((t) => t.nodeId)));
const settingOf = (c: RuleCtx, id: string) => (c.manifest.settings ?? []).find((s) => (s.targets ?? []).some((t) => t.nodeId === id));
/** The example graphs' Input Parameters nodes that only matter with an LTX API key (StringContains "has ltxv api key?"). */
const API_PATH = new Set(['5014:5557', '5014:5558', '5014:5560', '5014:5504', '5014:5505', '2:5557', '2:5558', '2:5560', '2:5504', '2:5505']);
const SIZE_ROLE = /^(width|height|short_side|duration|length|frames|out_width|out_height)$/;

const FAMILY_RULES: Rule[] = [
    // the input follows a user setting whose default IS LTX's value
    (c) => {
        const s = c.settingAt?.get(`${c.d.nodeId}\u0000${c.d.input}`);
        return s && c.d.official === s.makerDefault ? { kind: 'setting', reason: `Follows the "${s.key}" setting, which starts at LTX's value ${quote(c.d.official)}.` } : null;
    },
    // a node that only holds a setting's value (S_*): the setting itself is checked against LTX's value
    (c) => (c.d.input === '*' && ours(c) && (/^S_/.test(c.d.nodeId) || /^Primitive/.test(c.d.cls)) && settingTargets(c).has(c.d.nodeId)
        ? { kind: 'node', reason: `Holds the "${(settingOf(c, c.d.nodeId) as { label?: string } | undefined)?.label ?? settingOf(c, c.d.nodeId)?.key}" setting, so the setting can never be cut out with an optional input.` } : null),
    // the app sends the FINAL size; stage 1 = half, the way the ComfyUI templates do (Width/Height -> a/2)
    (c) => (c.d.input === '*' && ours(c) && ['353', '355', '360', '372'].includes(c.d.nodeId) && !isTpl(c)
        ? { kind: 'node', reason: 'The app sends the FINAL size you asked for; these halve it for stage 1, the way the ComfyUI templates do (Width/Height -> a/2).', doc: `${T2V_DOC} (the template: "the final output is double the width and height you set")` } : null),
    (c) => (['width', 'height', 'values.a', 'values.b', 'value', 'resize_type.shorter_size', 'length', 'frames_number', 'points_to_sample'].includes(c.d.input)
        && (fedByRoleG(c.g, c.manifest.inputs ?? [], SIZE_ROLE, c.d.nodeId, c.d.input) || SIZE_ROLE.test(role(c, c.d.nodeId, c.d.input) ?? '')
            || ['353', '355', '360', '372'].some((n) => JSON.stringify(c.g[c.d.nodeId]?.inputs[c.d.input]) === JSON.stringify([n, 1]) || JSON.stringify(c.g[c.d.nodeId]?.inputs[c.d.input]) === JSON.stringify([n, 0])))
        ? { kind: 'app', reason: `The app sends your shot's size / length; LTX's file has ${quote(c.d.official)} as an example.` } : null),
    // owner rule (full transparency): the PreviewAny that shows the exact words sent to the model
    (c) => (c.d.input === '*' && ours(c) && c.d.cls === 'PreviewAny' && (c.manifest as { effectivePromptNode?: string }).effectivePromptNode === c.d.nodeId
        ? { kind: 'node', reason: 'Shows you the exact words that were sent to the model (an output only: it changes nothing in the run).' } : null),
    (c) => (c.d.input === '*' && ours(c) && /^Primitive/.test(c.d.cls) && role(c, c.d.nodeId, 'value') === 'prompt'
        ? { kind: 'node', reason: 'Holds your prompt, so the same words go to the model and to the "words sent" read-back.' } : null),
    // the optional style LoRA (off at strength 0) — the docs say how to add one
    (c) => (c.d.input === '*' && ours(c) && c.d.cls === 'LoraLoaderModelOnly' && ['9500'].includes(c.d.nodeId)
        ? { kind: 'node', reason: 'An optional style LoRA, off (strength 0) unless you pick one; the docs say to add a LoraLoaderModelOnly after the model for a standard LoRA.', doc: `${T2V_DOC} ("For a compatible standard LoRA, manually insert ComfyUI's LoraLoaderModelOnly")` } : null),
    // LTX's examples can send the text to the LTX API (only with an ltxv_ API key); our GPU always encodes on the machine
    (c) => (c.d.input === '*' && API_PATH.has(c.d.nodeId)
        ? { kind: 'node', reason: ours(c)
            ? 'Part of the LTX-API text path from LTX\'s example graphs (used only with an "ltxv_" API key, which the app never sends). It never runs; the text is encoded on your GPU.'
            : 'LTX\'s optional LTX-API text path (used only with an "ltxv_" API key). The app never sends one, so it is left out; the text is encoded on your GPU, as LTX\'s file does without a key.',
            doc: `${TWO_DOC} ("offload text encoding and enhancement to the LTX API … You'll need an API key")` } : null),
    // output-only nodes (preview / save) — what the app keeps of a run
    (c) => (c.d.input === '*' && ['PreviewAudio', 'PreviewImage', 'SaveAudio', 'SaveAudioMP3', 'SaveAudioAdvanced', 'SaveImageAdvanced', 'VHS_VideoCombine', 'VideoSave_LTX', 'SaveVideo', 'PreviewAny'].includes(cls(c))
        && !(cls(c) === 'PreviewAny' && ours(c))
        ? { kind: 'node', reason: ours(c) ? `Our output node (${cls(c)}): it saves the result where the app picks it up.` : `LTX's output / preview node (${cls(c)}); the app saves the result with its own output node instead.` } : null),
    // the template recipes: the docs' reference model files are BF16; the template JSON ships the INT8 low-VRAM build
    (c) => (isTpl(c) && ['unet_name', 'clip_name'].includes(c.d.input) && typeof c.d.official === 'string' && /int8/.test(c.d.official) && typeof c.d.ours === 'string' && /bf16/.test(c.d.ours)
        ? { kind: 'doc', reason: 'Full-quality BF16 model files by default (a setting: "low VRAM" picks LTX\'s INT8 files). The docs\' file table for this template lists the BF16 files; the template JSON ships the INT8 build.', doc: `${tplDoc(c)} ("The template uses these files": the BF16 table); ${ASSETS}` } : null),
    // the templates' Prompt Enhance: the docs say ON by default; the template JSON's outer widget ships it off
    (c) => (isTpl(c) && c.d.input === 'switch' && c.d.ours === true && c.d.official === false && c.manifest.settings?.some((s) => s.key === 'enhancePrompt' && s.targets?.some((t) => t.nodeId === c.d.nodeId))
        ? { kind: 'doc', reason: 'Prompt Enhance starts ON (a setting; you see the exact words it wrote). The docs say "The template turns on Prompt Enhance by default"; the template JSON\'s outer widget ships it off (its inner switch says on).', doc: `${tplDoc(c)} ("The template turns on Prompt Enhance by default")` } : null),
    (c) => (isTpl(c) && c.d.input === '*' && theirs(c) && c.d.cls === 'PrimitiveBoolean' && /Prompt Enhance|^\d+:(383|250)$/.test(`${c.off.get(c.d.offId)?.title ?? ''}|${c.d.nodeId}`)
        ? { kind: 'node', reason: 'The template\'s "Enable Prompt Enhance" box; ours is the Prompt Enhance setting on the switch itself.', doc: tplDoc(c) } : null),
];

// ---- per-recipe kept differences: [recipe | '*' , node id (or /pattern/), input ('*' = whole node), kind, reason, doc?]
const FOLEY = 'https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A';
const A2V_DOC = `${DOCS}/usage-guides/audio-to-video`;
const TPL_PICTURE = 'This one recipe also makes image-to-video: the picture branch of the Image-to-Video template. With no picture the app cuts it out, which leaves the Text-to-Video template\'s path.';
const FPS_LEN = 'Frame rate and length arrive as decimal numbers (the LTX-2.5 examples\' Input Parameters): frames = 1 + 8 × floor(fps × seconds / 8), always a count the model accepts (8k+1). The template counts whole fps × seconds + 1.';
type Row = [string | string[], string | RegExp, string, MakerDiffEntry['kind'], string, string?];
const TPL = ['text-image-to-video', 'image-to-video', 'first-last-frame'];
const TWO_STAGE = ['video-two-stage-hires', 'video-lipsync-ltx25', 'ltx-upscale-2x'];
// maker-length-builds: Auto length + the Dev build add nodes LTX's files don't have. Both are OFF at the maker default,
// so LTX's own path runs unchanged (lock: maker-official-match.test.ts "the maker defaults route to LTX's own nodes").
const LENGTH = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires', 'text-image-to-video-draft', 'image-to-video-draft'];
const DEV = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires'];
const AUTO_DOC = `${DOCS}/getting-started/overview ("Auto duration") + https://github.com/Comfy-Org/ComfyUI/blob/c844cb672186f187bf9455e2808821417a10d296/comfy_extras/nodes_lt.py LTXVDurationPredictor`;
const DEV_DOC = `${DOCS}/integration-tools/pytorch-api ("Sampling": Full Model 20-50 steps, CFG 2.0-5.0) + vendor/ltx-official/2.5/LTX-2.5_ICLoRA_AlphaGen_Chunked_Full.json (the dev sampler chain)`;
const ROWS: Row[] = [
    [LENGTH, 'S_lengthAuto', '*', 'node', 'Holds the Length setting (Set seconds / Auto). Off by default, so LTX\'s set length runs unchanged.', AUTO_DOC],
    [LENGTH, /^L_(head|pred|frames|secs)$/, '*', 'node', 'Auto length (LTX\'s duration head, overview "Auto duration"): off by default, so LTX\'s set seconds run unchanged. Only when you pick Auto does LTX choose the length from your prompt.', AUTO_DOC],
    [LENGTH, /^L_(secondsOut|framesOut)$/, '*', 'node', 'Reads back the length that really ran (seconds and frames), so the app can show it. An output only: it changes nothing in the run.'],
    [DEV, /^(S_dev|D_ms|D_pA|D_pV|D_guider|D_sched|D_lora|D_swG|D_swS|D_swM)$/, '*', 'node', 'Dev model option (docs sampling table): only runs when you pick Dev. The default build runs LTX\'s own distilled sampler.', DEV_DOC],
    // the template recipes: built on the 2.5 examples' Input Parameters + the templates' stage 2
    [['text-image-to-video'], /^(2004|5014:4990|5014:5546|5014:5555|5014:5019|5014:5506|5514:3336|5514:3159|4970)$/, '*', 'node', TPL_PICTURE, I2V_DOC],
    [['image-to-video', 'first-last-frame'], /^(5014:5546|5014:5555|5014:5019|5014:5506)$/, '*', 'node', 'Our prompt enhancer picks its picture-aware version from a "use picture" switch (on here), from the LTX-2.5 examples\' Input Parameters; the template has only that one enhancer.', I2V_DOC],
    [TPL, /^(5511|5512|5014:5017|5014:5507|5014:5561|5014:4988|5514:5000|405:361|405:362|405:378|405:359|398:361|398:362|398:378|398:359|251:198|251:205|251:212|251:226)$/, '*', 'node', FPS_LEN, `${TWO_DOC} (Input Parameters: frame rate + duration)`],
    [TPL, /^(5516:4828|4964|405:391|405:388|398:391|398:388|251:235)$/, '*', 'doc', 'A plain CFG guider at CFG 1 (a setting). The template\'s dual guider at 1 / 1 does the same pass: CFG 1 adds no push for video or sound.', `${T2V_DOC} ("a dual-CFG guider (CFG 1 for both video and audio)")`],
    [TPL, /^(409|403)$/, '*', 'node', 'The app sends your shot\'s size; the template picks it from an aspect / megapixel box.'],
    [TPL, /^(372|360|353|355)$/, 'values.a', 'app', 'The app sends your shot\'s size; the template wires it from its aspect / megapixel box.'],
    [TPL, /^(372|360)$/, 'value', 'app', 'The app sends your shot\'s size; the template wires it from its aspect / megapixel box.'],
    [['image-to-video', 'first-last-frame'], /^(5514:3159|4970)$/, 'bypass', 'doc', 'Wired from our "use picture" switch (on in this recipe) = the template\'s fixed "not bypassed".', `${I2V_DOC} (the template always uses your picture)`],
    [['image-to-video'], /^398:363$/, '*', 'node', 'The template\'s image on/off box; ours is the "use picture" switch (on in this recipe).', I2V_DOC],
    [['image-to-video'], /^398:383$/, '*', 'node', 'The template\'s "Enable Prompt Enhance" box; ours is the Prompt Enhance setting on the switch itself.', I2V_DOC],
    // two-stage families
    [['video-lipsync-ltx25'], /^(5014:5019|5014:5506|5014:5549|5014:5555)$/, '*', 'doc', 'This tool always opens on your picture (the docs: "load it in the LoadImage node and enable the image input"); LTX\'s file ships the image input off, with a text-only enhancer for that case.', `${A2V_DOC} ("To open on a specific image … enable the image input")`],
    [['video-lipsync-ltx25'], /^(5514:3159|4970)$/, 'bypass', 'doc', 'The picture is always used (the docs\' "enable the image input"); LTX\'s file wires this from its image on/off box.', `${A2V_DOC} ("enable the image input")`],
    // ltx-upscale-2x: the two-stage example's stage 2 on a finished take
    [['ltx-upscale-2x'], /^(5514:3059|5514:3980|5514:3159|5514:4528|5516:4832|5516:4828|5516:4831|5516:4984|5516:4829|5516:4845|2004)$/, '*', 'node', 'Stage 1 of LTX\'s two-stage file. This tool starts from your finished LTX take instead (encoded back to LTX\'s latent), so only the upscale + 3-step refine stage runs.', `${TWO_DOC} (stage 2: "Upscale … refine")`],
    [['ltx-upscale-2x'], /^U[1-5]$/, '*', 'node', 'Loads your finished LTX take and encodes its picture and sound back into LTX\'s latent, so stage 2 can refine it.', `${TWO_DOC} (stage 2 input = the stage-1 latent)`],
    // dub-it: the size comes from your clip
    [['ltx-dub-it'], /^D_(src|W|H|s2|W1|H1)$/, '*', 'node', 'Works out the size from your clip (its own shape, rounded to /64 for stage 2 and half that for stage 1); LTX\'s file fixes 1920×1088 / 960×544.'],
    [['ltx-dub-it'], /^(5003|5009|3059)$/, /^(resize_type\.width|resize_type\.height|width|height)$/.source, 'app', 'The size comes from your clip; LTX\'s file has a fixed example size.'],
    // Foley (LTX-2.3 T2A + the Foley LoRA; and the card's V2A graph)
    [['audio-t2a-foley-23'], '2612', 'text', 'doc', 'The negative prompt the Foley card gives (no music, no speech; a setting); the standard Text-to-Audio file has a general one.', `${FOLEY} (negative prompt); ${DOCS}/feature-guides/audio/video-to-audio-foley`],
    [['audio-t2a-foley-23'], '5006', '*', 'doc', 'The Foley LoRA in the file\'s own (switched-off) LoRA slot: the docs say add the Foley LoRA to the standard Text-to-Audio workflow.', `${DOCS}/feature-guides/audio/video-to-audio-foley ("add the Foley LoRA to the standard Text-to-Audio workflow")`],
    [['audio-t2a-foley-23'], /^(D1|D2)$/, '*', 'node', 'The app sends the length in seconds; these turn it into frames (1 + 8k), as the LTX-2.5 Text-to-Audio file does.'],
    [['audio-t2a-foley-23'], /^(9004|4988)$/, /^(frames_number|value)$/.source, 'app', 'The length comes from the seconds the app sends; LTX\'s file has 161 frames as an example.'],
    [['ltx-foley'], '2', 'lora_name', 'doc', 'The Foley LoRA file the card publishes; the card\'s JSON names an internal file ("ltx-2.3-foley-v4-best").', `${FOLEY} (Files: ltx-2.3-22b-lora-foley-v2a-1.0.safetensors)`],
    [['ltx-foley'], /^(3|7|8)$/, '*', 'doc', 'The card\'s JSON uses nodes that are not in ComfyUI-LTXVideo (LTXVGemmaCLIPModelLoader, ArbitraryCode); ours uses the public nodes that do the same job.', `${FOLEY} (the JSON's node list) + vendor/ltx-official/nodes/widget-order.json (no such public node)`],
    // Cinemagraph: the single-stage graph + the Cinemagraph LoRA card
    [['ltx-cinemagraph'], /^(5509|5014:2612|5014:5505)$/, /^(value|text|prompt)$/.source, 'doc', 'The negative prompt the Cinemagraph card gives (no camera move, no whole-image motion; a setting).', 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (example negative prompt)'],
    [['ltx-cinemagraph'], 'C1', '*', 'doc', 'The Cinemagraph LoRA, added to LTX\'s single-stage image-to-video graph as its card says.', 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph ("Use the T2V/I2V workflow")'],
    [['ltx-cinemagraph'], 'S_cat', '*', 'doc', 'Puts the card\'s trigger word CINEMAGRAPH_MOTION into your prompt (a setting).', 'https://huggingface.co/Lightricks/LTX-2.5-22b-LoRA-Cinemagraph (step 6: include CINEMAGRAPH_MOTION)'],
    // Union Control / Reimagine (the same 2.5 graph) and Motion Track
    [['video-union-control', 'video-reimagine-combined', 'video-motion-track'], '5509', '*', 'node', 'Ours keeps the negative prompt on the text encoder itself (the Negative prompt setting, empty as in LTX\'s file); LTX\'s file feeds it from a text box.'],
    [['video-union-control', 'video-reimagine-combined', 'video-motion-track'], /^(9002:9005|9002:5066)$/, '*', 'node', 'LTX conditions the words twice (once at 24 fps, again with the clip\'s own fps before the guide); ours conditions once, with the clip\'s own fps.'],
    [['video-union-control', 'video-reimagine-combined', 'video-motion-track'], '5024', '*', 'node', 'Turns the frame rate into a whole number for the sound latent (LTX\'s file uses its own Float-to-Int node).'],
    [['video-union-control', 'video-reimagine-combined'], /^(9101|9102)$/, '*', 'doc', 'Picks the control picture: depth, canny edges or pose (the "Control type" setting). LTX\'s file wires the depth map and leaves the others as options to swap in by hand.', `${DOCS}/feature-guides/structural-control/union-control (depth, canny, pose: one adapter)`],
    [['video-reimagine-combined'], '6001', '*', 'node', 'Reimagine: works out the clip length the guide uses (our Reimagine tool on the Union Control graph).'],
    [['video-motion-track'], /^(9008|5014:5019|5014:5506|5014:5555|5014:5561|5014:5549)$/, '*', 'node', 'Ours always starts from your picture with the picture-aware enhancer, and the app sends the frame count; LTX\'s file has a picture on/off box, a text-only enhancer and a duration-to-frames box.', `${DOCS}/feature-guides/structural-control/motion-control`],
    [['video-motion-track'], '3159', 'bypass', 'doc', 'The picture is always used (this tool moves the things in your picture); LTX\'s file wires this from its picture on/off box.', `${DOCS}/feature-guides/structural-control/motion-control`],
    [['video-motion-track'], '5040', /^(points_store|coordinates)$/.source, 'app', 'The paths you draw in the app; LTX\'s file holds its example paths.'],
    // Ingredients: the 2.5 card's checkpoint (the docs: follow the workflow OR the card exactly)
    [['ltx-ingredients'], /^(5509|5014:2612|5014:5505)$/, /^(value|text|prompt)$/.source, 'doc', 'The negative prompt the Ingredients card gives (a setting).', 'https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Ingredients (README negative)'],
    [['ltx-ingredients'], '5004:5606', /^(lora_name|strength_model)$/.source, 'doc', 'The LTX-2.5 Ingredients adapter at the card\'s strength 1.0. LTX\'s file still loads the LTX-2.3 adapter at 1.3; the docs say follow either the workflow\'s or the card\'s checkpoint exactly, never mix.', `${ICL} (Ingredients: "Follow the exact checkpoint required by the workflow or adapter card you are using")`],
    [['ltx-ingredients'], /^(R2|R3|S1|S2|P)$/, '*', 'node', 'Builds the one reference sheet from up to three of your pictures (Story Bible characters / places), sized to your shot; LTX\'s file loads one ready-made sheet.'],
    // Outpaint 2.5: LTX's optional first-frame picture branch is switched off in its file
    [['ltx-outpaint-25'], /^(5409:3159|5409:5388|5413:5213|2004|5408:5188|5408:5609|5408:5406)$/, '*', 'node', 'LTX\'s optional first-frame picture branch, switched off in its file ("use image" = false). This tool has no picture input, so the off branch is left out; the text-only enhancer it would pick is the one we run.'],
    // Relight
    [['ltx-relight'], /^(9906|9905|9907)$/, '*', 'node', 'LTX\'s side-by-side preview videos (source | relit, with the light ball); the app keeps only the relit clip.'],
    [['ltx-relight'], '7001', '*', 'doc', 'The light-direction ball: the same Sphere-Light-Render node; our GPU has its current name (SphereLightManualNode, rotation / elevation / intensity).', 'https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI (the card\'s node)'],
    // Layout to Render: the app sends the FINAL short side
    [['ltx-layout-to-render'], /^(SS|SS2)$/, '*', 'node', 'The app sends the FINAL short side; these halve it for stage 1 (the card: 544 -> 1088).', 'https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-Layout-To-Render (960x544 -> 1920x1088)'],
    // Alpha Gen: the docs' rules (pad, never stretch; empty prompt; a matte + a ProRes master with alpha)
    [['ltx-alpha-gen'], /^(5548:MP_\w+|5548:91(18|19|20|21|22|25)|5518:91(27|28|29|07|23))$/, '*', 'doc', 'Pads your clip to the /32 size the model needs by mirroring its edges (never stretching) and freezes the last frame to a valid length, then crops the matte back to your exact size and length — as the docs say, and as LTX\'s SDR-to-HDR file does.', `${DOCS}/vfx-post-production/alpha-gen (pad, never stretch) + 2.5/HDR_workflows/LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json nodes 9124, 9118-9122, 9107/9123`],
    [['ltx-alpha-gen'], 'S_emptyPrompt', '*', 'doc', 'The prompt is always empty (the docs: "Use an empty prompt").', `${DOCS}/vfx-post-production/alpha-gen ("Use an empty prompt")`],
    [['ltx-alpha-gen'], /^A[1-4]$/, '*', 'doc', 'Joins the matte to your clip as its alpha channel and saves a ProRes 4444 master with transparency (the docs\' compositing step).', `${DOCS}/vfx-post-production/alpha-gen (using the matte as an alpha channel)`],
    [['ltx-alpha-gen'], /^(5014:5506|5014:5019|5014:5555)$/, /^(value|switch)$/.source, 'doc', 'No first-frame picture: Alpha Gen reads only your clip (the docs: the source video, an empty prompt).', `${DOCS}/vfx-post-production/alpha-gen`],
    // Tiled Fusion family (Refine & Restore, Native 4K): the decoder row LTX's own note offers for big GPUs
    [['ltx-tiled-fusion-4k', 'ltx-refine-details', 'ltx-restore', 'ltx-sdr-to-hdr-4k'], '5518:5538', /^(tile_size|overlap|temporal_overlap|temporal_size)$/.source, 'doc', 'Decodes in bigger tiles (1024 / 256 / 128 / 48): a row of the "Recommended settings" table in LTX\'s own Decode note, for a GPU with room for it (ours has 80 GB). LTX\'s file ships 512 / 64 / 128 / 32.', 'vendor/ltx-official/2.5/LTX-2.5_V2V_TiledFusion_Upscale.json note 5531 ("Make sure to adjust the number of tiles and overlap to fit your hardware")'],
    [['ltx-tiled-fusion-4k', 'ltx-refine-details', 'ltx-restore', 'ltx-sdr-to-hdr-4k'], 'T1', '*', 'node', 'Scales the result to the exact size you asked for: LTX\'s /32 canvas stretches the picture slightly (1920×1080 -> 3840×2176), this undoes it.'],
    [['ltx-tiled-fusion-4k'], '5004:5606', 'lora_name', 'doc', 'Refine Details on both passes (the docs\' "make it 4K" path); LTX\'s file ships the Day-to-Night adapter as its example.', `${DOCS}/vfx-post-production/native-resolution + ${DOCS}/vfx-post-production/refine-and-restore`],
    [['ltx-refine-details', 'ltx-restore'], /^(S_tileW|S_tileH|R_tileW|R_tileH)$/, '*', 'doc', 'The fixed sampling tile the card names (Refine 1024×576, Restore 960×544; the Tile size setting), turned to your clip\'s shape; LTX\'s tile ladder only offers qHD / HD / Full HD at the clip\'s aspect.', `${DOCS}/vfx-post-production/refine-and-restore ("trained for a 1024 × 576 working tile" / "using a 960 × 544 sampling tile")`],
    [['ltx-restore'], /^(S_boxW|S_boxH|R_canvasW|R_canvasH)$/, '*', 'doc', 'The Restore canvas the docs give (1440×1056 / 1440×1088 for 4:3, 1920×1088 for 16:9; the Output size setting).', `${DOCS}/vfx-post-production/refine-and-restore (Restore archive footage, step 3)`],
    [['ltx-restore'], '9002:9200', /^(tile_size|output_size)$/.source, 'doc', 'Restore\'s own tile and output (the docs: a 960×544 tile, restore at Full HD, then Refine Details for 4K); LTX\'s file is set up for Refine Details (HD tile, 4K).', `${DOCS}/vfx-post-production/refine-and-restore (Restore)`],
    [['ltx-restore'], '5004:5606', 'lora_name', 'doc', 'The Restore adapter on the same Tiled Fusion graph (the docs\' Restore path); LTX\'s file selects Refine Details.', `${DOCS}/vfx-post-production/refine-and-restore ("Both adapters use" the Tiled Fusion Upscale workflow)`],
    // Upscale 2x: re-injects the take's own first frame (the two-stage file's image-to-video mode)
    [['ltx-upscale-2x'], /^(5014:5506|5014:5019|5014:5555)$/, /^(value|switch)$/.source, 'doc', 'Runs the two-stage file\'s image-to-video mode: stage 2 re-injects the first frame of your take, so the shot stays exact. LTX\'s file ships text-to-video mode.', `${TWO_DOC} (Image-to-Video: "the image supplies the visual context")`],
    // SDR -> HDR: our tail is LTX's PREVIOUS version of these files (moving needs a GPU test)
    [['ltx-sdr-to-hdr', 'ltx-sdr-to-hdr-4k'], /^(5518:9111|5518:9326)$/, 'source', 'doc', 'NOT YET MATCHED: our HDR tail is LTX\'s previous version of this file (decode in ACEScct, LTXVHDRDecodePostprocess writes the EXRs + HLG master). The current file converts to linear ACEScg and saves with Save Image Advanced. Moving needs a GPU test.', `${DOCS}/vfx-post-production/sdr-to-hdr ("Both surfaces use ACEScct internally. The current ComfyUI workflow saves scene-linear ACEScg EXR by default")`],
    [['ltx-sdr-to-hdr', 'ltx-sdr-to-hdr-4k'], /^(5518:9130|5518:9332|9117|9327|5004:5600|9002:4528|9002:9009|9002:9322|5516:4845|5516:9104|9018:9323|9019:9313)$/, '*', 'doc', 'NOT YET MATCHED: part of LTX\'s previous version of this file (its HDR post-process tail and a silent sound latent); the current file dropped them. Moving needs a GPU test.', `${DOCS}/vfx-post-production/sdr-to-hdr`],
    [['ltx-sdr-to-hdr', 'ltx-sdr-to-hdr-4k'], /^(5004:9112|5004:9324)$/, '*', 'doc', 'Keeps the video decoder in full 32-bit precision, as LTX\'s node does; our GPU\'s node set has LTXVVAEForceFloat32, not the newer VAEComputeDtype.', 'workflows/ltx-pod-snapshot.json (no VAEComputeDtype on our GPU)'],
    [['ltx-sdr-to-hdr'], /^(5548:9124|5548:MP_\w+)$/, '*', 'doc', 'LTX\'s mirror pad to /32 (PadImageNode, not on our GPU) rebuilt from core crop / flip / stitch nodes: the same pixels.', 'workflows/ltx-pod-snapshot.json (no PadImageNode on our GPU) + scripts/ltx-recipes/maker/v2v.py selfcheck() (same indices as ComfyUI pad_mirror)'],
];
const ROW_RULES: Rule[] = ROWS.map(([recipes, id, input, kind, reason, doc]) => (c) => {
    const rs = Array.isArray(recipes) ? recipes : [recipes];
    if (!rs.includes(c.recipe) && !rs.includes('*')) return null;
    if (!(typeof id === 'string' ? c.d.nodeId === id : id.test(c.d.nodeId))) return null;
    if (!(input === c.d.input || (input !== '*' && /[\\^$|]/.test(input) && new RegExp(`^(?:${input})$`).test(c.d.input)))) return null;
    return { kind, reason, ...(doc ? { doc } : {}) };
});

export const RULES: Rule[] = [
    ...V2V_RULES,
    ...ROW_RULES,
    ...FAMILY_RULES,
    // ---- output / save names: the app names the file so it lands in your project
    (c) => (SAVE.has(c.d.cls) && c.d.input === 'filename_prefix'
        ? { kind: 'app', reason: `The app names the saved file so it lands in your project; LTX's file saves it as ${quote(c.d.official)}.` } : null),

    // ---- media the app sends (your picture / clip / sound); LTX's file names its example file
    (c) => {
        const m = MEDIA[`${c.d.cls}.${c.d.input}`];
        return m ? { kind: 'app', reason: `The app sends your own ${m[0]}; LTX's file ${c.d.official === '' || c.d.official === null ? `leaves the ${m[1]} box empty` : `names its example ${m[1]} ${quote(c.d.official)}`}.` } : null;
    },

    // ---- the prompt the app sends (LTX's file has its own example words or an empty box)
    (c) => {
        const promptRole = role(c, c.d.nodeId, c.d.input);
        if (promptRole === 'prompt' || promptRole === 'motion_prompt') return { kind: 'app', reason: `The app sends your prompt; LTX's file has ${c.d.official === '' ? 'an empty box' : 'its own example words'}.` };
        if (['prompt', 'text', 'on_false', 'string', 'source'].includes(c.d.input) && fedByRole(c, /^(motion_)?prompt$/)) {
            return { kind: 'app', reason: `Your prompt is wired in here; LTX's file has ${c.d.official === '' ? 'an empty box' : 'its own example words'} typed into this node.` };
        }
        return null;
    },

    // ---- the seed the app sends (so a take can be repeated)
    (c) => ((c.d.input === 'noise_seed' || c.d.input === 'seed') && role(c, c.d.nodeId, c.d.input) === 'seed'
        ? { kind: 'app', reason: `The app sends the seed (so you can repeat a take); LTX's file has ${quote(c.d.official)}.` } : null),

    // ---- our GPU's ComfyUI (0.41) Create Video has no chroma_subsampling input yet
    (c) => (c.d.cls === 'CreateVideo' && c.d.input === 'chroma_subsampling' && c.d.ours === null
        ? { kind: 'doc', reason: 'Our GPU runs ComfyUI 0.41, whose Create Video has no "chroma subsampling" choice yet; it keeps the node\'s own colour sampling.', doc: V041 } : null),
];
