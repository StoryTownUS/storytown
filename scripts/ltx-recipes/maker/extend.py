#!/usr/bin/env python3
"""Extend + Long shot (job maker-length-builds, 2026-11-15) — BUILT FROM NODE DOCS: no official LTX example.

Searched first (2026-11-15): ComfyUI-LTXVideo example_workflows @ced6bad9 (2.5 / 2.3 / 2.0), the LTX-2.5 HF card, the
Lightricks/LTX-2 repo (packages/ltx-pipelines: retake.py, chunked windowing flags on the Python pipelines — no ComfyUI
graph). The only official graph with these nodes is 2.0 LTX-2_V2V_Detailer.json (looping sampler as a detailer, LTX-2.0
assets — version rule: not reused). So both graphs are the smallest ones the node docs describe, on the LTX-2.5
distilled stack (the docs' reference BF16 files; common.py's modelBuild row adds the INT8 build):
  - ltx-extend   = ComfyUI-LTXVideo easy_samplers.py LTXVExtendSampler: num_new_frames 80, frame_overlap 16, strength 0.5,
                   guider STGGuiderAdvanced ("must be a STGGuiderAdvanced"). The clip is encoded whole (VAEEncodeTiled,
                   as our ltx-upscale-2x encodes a take), trimmed to 8k+1 first; the sampler re-makes the last `overlap`
                   frames inside its window and blends them, so frames out = old + window − overlap = old + 8·ceil(N/8).
  - ltx-long-shot = looping_sampler.md LTXVLoopingSampler (temporal_tile_size 80, temporal_overlap 24,
                   temporal_overlap_cond_strength 0.5, guiding_strength 1, cond_image_strength 1, tiles 1×1, spatial_overlap
                   1, adain_factor 0, optional_cond_image_indices "0") + MultiPromptProvider ("prompt1|prompt2|…", one per
                   temporal tile, the last repeats).
Guider values: STGGuiderAdvanced's widget defaults (cfg 8…1, STG 4…0) are LTXV-0.9 numbers; on the LTX-2.5 DISTILLED model
the docs' rule is CFG 1 with no STG (usage-guides/text-to-video: "CFG 1 for both video and audio"), so the guider runs
sigmas "1.0" / cfg "1" / stg "0" — its other inputs at the node defaults. Sampler + sigmas = the distilled template's
(euler_ancestral, the 8 distilled sigmas). Both nodes make VIDEO latents only: no new sound is made (Extend keeps the
clip's own sound under the old part).
usage: python3 scripts/ltx-recipes/maker/extend.py [workflows-dir]   (then length.py is not needed for these)
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import model_build  # noqa: E402

WF = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'workflows')
SRC = 'built from node docs — no official LTX example'
# manifest.source = the ONE shape (src/lib/maker-settings.ts MakerSource); maker-diff.ts rewrites it from MAKER_NODE_DOCS
LTXV_REV = 'ced6bad92b82f90028e1e1fd5a37527302550fc5'
PINNED = f'https://github.com/Lightricks/ComfyUI-LTXVideo/blob/{LTXV_REV}'
SOURCE = {'ltx-extend': f'{PINNED}/easy_samplers.py LTXVExtendSampler', 'ltx-long-shot': f'{PINNED}/looping_sampler.md LTXVLoopingSampler'}
NODE = 'https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master'
EXT_DOC = f'{NODE}/easy_samplers.py LTXVExtendSampler'
LOOP_DOC = f'{NODE}/looping_sampler.md LTXVLoopingSampler'
STG_DOC = f'{NODE}/stg.py STGGuiderAdvancedNode'
CFG_DOC = ('https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled: "CFG 1 for both video and audio"); '
           'up to 1.5: usage-guides/two-stage-generation ("stay in the 1.0–1.5 range")')
DISTILLED = '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0'
NEG = 'pc game, console game, video game, cartoon, childish, ugly'  # the ComfyUI LTX-2.5 templates' negative (node 373)
MODELS = [
    ('ltx-2.5-22b-distilled-transformer-bf16.safetensors', 'diffusion_models', 42.0),
    ('gemma4-12b-with-proj-ltx-2.5-bf16.safetensors', 'text_encoders', 26.3),
    ('ltx-2.5-video-vae-bf16.safetensors', 'vae', 1.5),
]


def node(g, nid, cls, title, **inputs):
    g[nid] = {'inputs': inputs, 'class_type': cls, '_meta': {'title': title}}


def stack(g):
    """The LTX-2.5 distilled stack, text encode, the distilled sampler parts, the STG guider (shared by both)."""
    node(g, 'M_unet', 'UNETLoader', 'LTX-2.5 transformer', unet_name=MODELS[0][0], weight_dtype='default')
    node(g, 'M_clip', 'CLIPLoader', 'LTX-2.5 text encoder', clip_name=MODELS[1][0], type='ltxv', device='default')
    node(g, 'M_vae', 'VAELoader', 'LTX-2.5 video VAE', vae_name=MODELS[2][0])
    node(g, '5508', 'PrimitiveStringMultiline', 'Prompt', value='')
    node(g, '5509', 'PrimitiveStringMultiline', 'Negative prompt (setting negativePrompt)', value=NEG)
    node(g, 'T_pos', 'CLIPTextEncode', 'Encode prompt', text=['5508', 0], clip=['M_clip', 0])
    node(g, 'T_neg', 'CLIPTextEncode', 'Encode negative', text=['5509', 0], clip=['M_clip', 0])
    node(g, '5544', 'PreviewAny', 'Words sent to the model (no enhancer in this graph)', source=['5508', 0])
    node(g, 'S_cfg', 'PrimitiveString', 'CFG (setting cfg)', value='1')
    node(g, 'K_noise', 'RandomNoise', 'Seed', noise_seed=42)
    node(g, 'K_sampler', 'KSamplerSelect', 'Sampler (distilled template)', sampler_name='euler_ancestral')
    node(g, 'K_sigmas', 'ManualSigmas', 'Distilled sigmas (template stage 1)', sigmas=DISTILLED)


def guider(g, pos, neg):
    node(g, 'K_guider', 'STGGuiderAdvanced', 'STG guider (the node docs require it) at the distilled rule',
         model=['M_unet', 0], positive=pos, negative=neg, skip_steps_sigma_threshold=0.998, cfg_star_rescale=True,
         sigmas='1.0', cfg_values=['S_cfg', 0], stg_scale_values='0', stg_rescale_values='1', stg_layers_indices='[28]')


def cfg_row():
    return {'key': 'cfg', 'label': 'CFG', 'makerDefault': '1', 'doc': CFG_DOC,
            'options': [{'value': v, 'label': v} for v in ('1', '1.25', '1.5')],
            'targets': [{'nodeId': 'S_cfg', 'fieldName': 'value'}],
            'note': 'The distilled model is made for CFG 1. Up to 1.5 follows the words more, with a harsher look.'}


def neg_row():
    return {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': NEG,
            'doc': 'ComfyUI template video_ltx2_5_t2v.json node 373', 'targets': [{'nodeId': '5509', 'fieldName': 'value'}],
            'note': 'Has little pull at CFG 1.'}


def extend():
    g = {}
    stack(g)
    node(g, '5001', 'LoadVideo', 'The clip', file='')
    node(g, 'X_comp', 'GetVideoComponents', 'Clip frames, sound, fps', video=['5001', 0])
    node(g, 'X_fit', 'ResizeImageMaskNode', 'Fit to /32 (LTX needs it)', resize_type='scale to multiple',
         **{'resize_type.multiple': 32}, scale_method='lanczos', input=['X_comp', 0])
    node(g, 'X_size', 'GetImageSize', 'Clip size + frames', image=['X_fit', 0])
    node(g, 'X_n', 'ComfyMathExpression', 'Old frames used = 1 + 8k (VAE grid)',
         **{'expression': '1 + floor((a - 1) / 8) * 8', 'values.a': ['X_size', 2]})
    node(g, 'X_trim', 'ImageFromBatch', 'Trim to 1 + 8k frames', image=['X_fit', 0], batch_index=0, length=['X_n', 1])
    node(g, 'X_enc', 'VAEEncodeTiled', 'Encode the clip (as ltx-upscale-2x)', pixels=['X_trim', 0], vae=['M_vae', 0],
         tile_size=512, overlap=64, temporal_size=128, temporal_overlap=32)
    node(g, 'T_cond', 'LTXVConditioning', 'Frame rate = the clip', positive=['T_pos', 0], negative=['T_neg', 0],
         frame_rate=['X_comp', 2])
    guider(g, ['T_cond', 0], ['T_cond', 1])
    node(g, 'S_extendSeconds', 'PrimitiveFloat', 'Seconds to add (setting extendSeconds)', value=3.33)
    node(g, 'X_new', 'ComfyMathExpression', 'New frames = 8·ceil(seconds·fps / 8)',
         **{'expression': '8 * ceil(a * b / 8)', 'values.a': ['S_extendSeconds', 0], 'values.b': ['X_comp', 2]})
    node(g, 'S_frameOverlap', 'PrimitiveInt', 'Overlap frames (setting frameOverlap)', value=16)
    node(g, 'X_ext', 'LTXVExtendSampler', 'Extend (node docs defaults)', model=['M_unet', 0], vae=['M_vae', 0],
         latents=['X_enc', 0], num_new_frames=['X_new', 1], frame_overlap=['S_frameOverlap', 0], guider=['K_guider', 0],
         sampler=['K_sampler', 0], sigmas=['K_sigmas', 0], noise=['K_noise', 0], strength=0.5)
    node(g, 'X_dec', 'VAEDecodeTiled', 'Decode', samples=['X_ext', 0], vae=['M_vae', 0], tile_size=512, overlap=64,
         temporal_size=128, temporal_overlap=32)
    node(g, 'X_video', 'CreateVideo', 'Old + new frames, the clip\'s sound', images=['X_dec', 0], audio=['X_comp', 1],
         fps=['X_comp', 2], bit_depth=8, color_space='sRGB')
    node(g, '4852', 'SaveVideo', 'Save', video=['X_video', 0], filename_prefix='storytown/ltx-extend', format='auto',
         codec='auto', **{'format.codec': 'auto'})
    node(g, 'X_tot', 'ComfyMathExpression', 'Frames made = old + window - overlap = old + new',
         **{'expression': 'a + b', 'values.a': ['X_n', 1], 'values.b': ['X_new', 1]})
    node(g, 'L_framesOut', 'PreviewAny', 'Length read-back: frames made (the whole clip)', source=['X_tot', 1])
    settings = [
        {'key': 'extendSeconds', 'label': 'Seconds to add', 'makerDefault': 3.33, 'min': 0.5, 'max': 20, 'step': 0.01,
         'doc': f'{EXT_DOC} num_new_frames default 80 (= 3.33 s at 24 fps)', 'targets': [{'nodeId': 'S_extendSeconds', 'fieldName': 'value'}],
         'note': 'Made as whole groups of 8 frames at the clip\'s frame rate; the take shows the exact length.'},
        {'key': 'frameOverlap', 'label': 'Overlap frames', 'makerDefault': 16, 'min': 16, 'max': 128, 'step': 8,
         'doc': f'{EXT_DOC} frame_overlap default 16 (16–128, step 8)', 'targets': [{'nodeId': 'S_frameOverlap', 'fieldName': 'value'}],
         'note': 'How many of the clip\'s last frames the new part is joined to (re-made and blended, not added).'},
        {'key': 'overlapStrength', 'label': 'Overlap strength', 'makerDefault': 0.5, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{EXT_DOC} strength default 0.5 (0–1)', 'targets': [{'nodeId': 'X_ext', 'fieldName': 'strength'}],
         'note': 'How tightly the new part holds the clip\'s last frames.'},
        neg_row(), cfg_row()]
    inputs = [
        {'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True,
         'description': 'The clip to continue (mp4). Size, fps and sound come from it.'},
        {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False,
         'description': 'What happens in the new seconds (may differ per extension).'},
        {'nodeId': 'K_noise', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
    ]
    man = base('ltx-extend', 'LTX-2.5 Extend (add seconds after a clip)', 'video-extend',
               'Continues a clip: N new seconds after its last frame, same shot and look, conditioned on its last frames '
               '(LTXVExtendSampler). Frames out = old (trimmed to 1 + 8k) + 8·ceil(N·fps/8). The new seconds have no sound.',
               EXT_DOC, inputs, settings, [{'nodeId': '4852', 'type': 'video', 'description': 'MP4: the whole clip, old + new frames.'}])
    man['lengthNodes'] = {'frames': 'L_framesOut'}
    return g, man


def long_shot():
    g = {}
    stack(g)
    g['5508']['_meta']['title'] = 'Prompts, one per part: "part 1 | part 2 | …"'
    node(g, 'P_multi', 'MultiPromptProvider', 'One prompt per temporal tile', prompts=['5508', 0], clip=['M_clip', 0])
    node(g, 'T_cond', 'LTXVConditioning', 'Frame rate', positive=['T_pos', 0], negative=['T_neg', 0], frame_rate=['S_fps', 0])
    node(g, 'S_fps', 'PrimitiveFloat', 'Frame rate (setting fps)', value=24.0)
    node(g, 'S_seconds', 'PrimitiveFloat', 'Seconds (setting seconds)', value=20.0)
    node(g, 'W', 'PrimitiveInt', 'Width', value=1280)
    node(g, 'H', 'PrimitiveInt', 'Height', value=704)
    node(g, 'L_n', 'ComfyMathExpression', 'Frames = 1 + floor(fps·sec/8)·8 (as the templates)',
         **{'expression': '1 + floor(a*b/8)*8', 'values.a': ['S_fps', 0], 'values.b': ['S_seconds', 0]})
    node(g, 'L_lat', 'EmptyLTXVLatentVideo', 'The whole long latent', width=['W', 0], height=['H', 0], length=['L_n', 1], batch_size=1)
    guider(g, ['T_cond', 0], ['T_cond', 1])
    node(g, '2004', 'LoadImage', 'Opening frame (optional)', image='NO_DEFAULT__app_must_send_or_omit.png')
    node(g, 'L_loop', 'LTXVLoopingSampler', 'Long shot (node docs defaults)', model=['M_unet', 0], vae=['M_vae', 0],
         noise=['K_noise', 0], sampler=['K_sampler', 0], sigmas=['K_sigmas', 0], guider=['K_guider', 0], latents=['L_lat', 0],
         temporal_tile_size=80, temporal_overlap=24, guiding_strength=1.0, temporal_overlap_cond_strength=0.5,
         cond_image_strength=1.0, horizontal_tiles=1, vertical_tiles=1, spatial_overlap=1, adain_factor=0.0,
         optional_cond_images=['2004', 0], optional_positive_conditionings=['P_multi', 0], guiding_start_step=0,
         guiding_end_step=1000, optional_cond_image_indices='0')
    node(g, 'L_dec', 'VAEDecodeTiled', 'Decode', samples=['L_loop', 0], vae=['M_vae', 0], tile_size=512, overlap=64,
         temporal_size=128, temporal_overlap=32)
    node(g, 'L_video', 'CreateVideo', 'Long shot (no sound)', images=['L_dec', 0], fps=['S_fps', 0], bit_depth=8, color_space='sRGB')
    node(g, '4852', 'SaveVideo', 'Save', video=['L_video', 0], filename_prefix='storytown/ltx-long-shot', format='auto',
         codec='auto', **{'format.codec': 'auto'})
    node(g, 'L_framesOut', 'PreviewAny', 'Length read-back: frames made', source=['L_n', 1])
    num = lambda key, label, d, lo, hi, step, field, note: {
        'key': key, 'label': label, 'makerDefault': d, 'min': lo, 'max': hi, 'step': step,
        'doc': f'{LOOP_DOC} {field} default {d}', 'targets': [{'nodeId': 'L_loop', 'fieldName': field}], 'note': note}
    settings = [
        {'key': 'seconds', 'label': 'Length (seconds)', 'makerDefault': 20.0, 'min': 1, 'max': 120, 'step': 0.5,
         'doc': f'{LOOP_DOC} ("Long Videos (> 15 seconds)"); 20 s = one run\'s ceiling (core LTXVDurationPredictor max_seconds default)',
         'targets': [{'nodeId': 'S_seconds', 'fieldName': 'value'}],
         'note': 'Made as 1 + a multiple of 8 frames; the first part is (tile + 1) frames, each next part adds tile − overlap.'},
        {'key': 'fps', 'label': 'Frame rate', 'makerDefault': 24, 'options': [{'value': v, 'label': f'{v} fps'} for v in (24, 25, 30)],
         'doc': 'https://docs.ltx.io/open-source-model/usage-guides/text-to-video (24 / 25 / 30)', 'targets': [{'nodeId': 'S_fps', 'fieldName': 'value'}],
         'note': '24 = cinematic, 25 = standard, 30 = smoother motion (docs).'},
        num('temporalTileSize', 'Part length (frames)', 80, 24, 1000, 8, 'temporal_tile_size',
            'Frames per part. The docs: 80–120 for 5–15 s, 120–200 above 15 s.'),
        num('temporalOverlap', 'Part overlap (frames)', 24, 16, 80, 8, 'temporal_overlap',
            'Frames each part shares with the one before. The docs: about 1/3 of the part length.'),
        num('overlapCondStrength', 'Overlap strength', 0.5, 0, 1, 0.05, 'temporal_overlap_cond_strength',
            'How strongly the end of a part steers the next. Higher = steadier.'),
        num('condImageStrength', 'Opening frame strength', 1.0, 0, 1, 0.05, 'cond_image_strength',
            'How tightly the first frame holds the picture you start from.'),
        num('adainFactor', 'Colour hold (AdaIN)', 0.0, 0, 1, 0.05, 'adain_factor',
            'The docs: 0.1–0.3 on long shots stops colours drifting / over-saturating.'),
        num('horizontalTiles', 'Tiles across', 1, 1, 6, 1, 'horizontal_tiles', 'Split each frame into tiles for big sizes (docs: 2 for 2K).'),
        num('verticalTiles', 'Tiles down', 1, 1, 6, 1, 'vertical_tiles', 'Split each frame into tiles for big sizes.'),
        num('spatialOverlap', 'Tile overlap', 1, 1, 8, 1, 'spatial_overlap', 'Latent pixels shared between tiles; more = fewer seams.'),
        neg_row(), cfg_row()]
    inputs = [
        {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': True,
         'description': 'Prompts over time, separated by "|": one per part (the last repeats if there are fewer parts).'},
        {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': False,
         'description': 'Opening frame (frame 0). Not sent = text to video: the image input is cut.',
         'omitWhenMissing': {'remove': ['2004'],
                             'unset': [{'nodeId': 'L_loop', 'fieldName': 'optional_cond_images'}]}},
        {'nodeId': 'W', 'fieldName': 'value', 'type': 'number', 'role': 'width', 'required': False, 'description': 'Width (/32).'},
        {'nodeId': 'H', 'fieldName': 'value', 'type': 'number', 'role': 'height', 'required': False, 'description': 'Height (/32).'},
        {'nodeId': 'K_noise', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
    ]
    man = base('ltx-long-shot', 'LTX-2.5 Long shot (several prompts over time)', 'video-long-shot',
               'One long shot past the single-run limit: the looping sampler makes it in overlapping parts, each part '
               'conditioned on the end of the one before, one prompt per part (MultiPromptProvider). No sound.',
               LOOP_DOC, inputs, settings, [{'nodeId': '4852', 'type': 'video', 'description': 'MP4 (no sound).'}])
    man['lengthNodes'] = {'frames': 'L_framesOut'}
    man['notes'].append('MultiPromptProvider encodes each part without LTXVConditioning, so the parts carry no frame-rate '
                        'tag (the node\'s own behaviour).')
    return g, man


def base(id, title, cap, desc, official, inputs, settings, outputs):
    return {'id': id, 'capability': cap, 'title': title, 'workflowFile': f'{id}/workflow.json', 'version': '1.0.0',
            'description': desc, 'officialRecipe': official,
            'source': {'file': 'vendor/ltx-official/nodes/node-defaults.json', 'revision': LTXV_REV, 'doc': SOURCE[id],
                       'basis': 'node-docs', 'note': SRC}, 'inputs': inputs, 'outputs': outputs,
            'notes': [f'Source: {SRC}. Node: {official}. Guider: {STG_DOC} at the distilled rule (CFG 1, no STG).'],
            'models': [{'file': f, 'folder': d, 'url': 'https://huggingface.co/Lightricks/LTX-2.5', 'sizeGB': s,
                        'license': 'LTX-2.5 open-weights license (Lightricks)'} for f, d, s in MODELS],
            'requiredNodes': [{'name': 'ComfyUI-LTXVideo', 'url': 'https://github.com/Lightricks/ComfyUI-LTXVideo'}],
            'effectivePromptNode': '5544', 'settings': settings}


def main():
    for build in (extend, long_shot):
        g, m = build()
        mb = model_build(g)
        m['settings'] = [mb] + m['settings']
        bad = [(k, f) for k, n in g.items() for f, v in n['inputs'].items()
               if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int) and v[0] not in g]
        assert not bad, f'{m["id"]}: dangling links {bad}'
        d = WF / m['id']
        d.mkdir(exist_ok=True)
        (d / 'workflow.json').write_text(json.dumps(g, indent=1) + '\n')
        (d / 'manifest.json').write_text(json.dumps(m, indent=1, ensure_ascii=False) + '\n')
        print('built', m['id'], len(g), 'nodes')


if __name__ == '__main__':
    main()
