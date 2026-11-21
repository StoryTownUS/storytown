#!/usr/bin/env python3
"""Build workflows/<id>/{workflow.json,manifest.json} for the LTX GPU tools from Lightricks' OFFICIAL graphs.

Input = the official UI-format graph converted to API format by ComfyUI's own frontend (convert.mjs, graphToPrompt).
This script only SETS VALUES on that graph (the same thing the app does per render) plus, where a tool needs it, a
documented tail (alpha → ProRes 4444, matte preview). It never re-wires the official sampling path.

usage: build.py <api-dir> <workflows-dir> [tool-id ...]
"""
import copy, json, sys
from pathlib import Path

API, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ONLY = set(sys.argv[3:])
OFFICIAL = 'https://github.com/Lightricks/ComfyUI-LTXVideo/tree/master/example_workflows'
HF = 'https://huggingface.co/Lightricks'

L25 = lambda n: f'ltx-2.5-22b-ic-lora-{n}.safetensors'
L23 = lambda n: f'ltx-2.3-22b-ic-lora-{n}.safetensors'
MODEL_FOLDER = {'vae_name': 'vae', 'unet_name': 'diffusion_models', 'clip_name': 'text_encoders', 'lora_name': 'loras',
                'model_name': 'latent_upscale_models', 'ckpt_name': 'checkpoints', 'file_name': 'embeddings'}


def load(name):
    return json.loads((API / f'{name}.api.json').read_text())


def models_of(g):
    """Every model file the graph loads (for the manifest + the pod check). Skips unused API-key branches."""
    seen = []
    for nid, n in g.items():
        if n['class_type'] == 'GemmaAPITextEncode':
            continue  # the LTX API-key branch: never taken without an ltxv_ key (switch false)
        for f, v in n['inputs'].items():
            if f in MODEL_FOLDER and isinstance(v, str) and v.endswith('.safetensors'):
                if (v, MODEL_FOLDER[f]) not in seen:
                    seen.append((v, MODEL_FOLDER[f]))
    return [{'file': f, 'folder': d, 'url': f'{HF}/LTX-2.5' if 'ltx-2.5' in f and 'ic-lora' not in f else HF,
             'sizeGB': 0, 'license': 'Lightricks LTX open-weights license'} for f, d in seen]


def v2v_single(lora, *, use_streaming=None):
    """LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled — 'swap the LoRA for other identity/edit LoRAs' (official README)."""
    g = load('LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled')
    g['5004:5606']['inputs']['lora_name'] = lora
    g['5014:5506']['inputs']['value'] = False          # use image input = off (v2v: the clip is the only guide)
    g['2004']['inputs']['image'] = ''                   # never ComfyUI's stock example.png (cut via omitWhenMissing)
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-tool'
    return g


V2V_INPUTS = [
    {'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True,
     'description': 'The clip (mp4). Uploaded via /upload/image. Size + length + fps + sound come from it.'},
    {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False,
     'description': 'Prompt (optional; some tools want it empty).'},
    {'nodeId': '5509', 'fieldName': 'value', 'type': 'text', 'role': 'negative_prompt', 'required': False,
     'description': 'Negative prompt (optional).'},
    {'nodeId': '5548:5026', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False,
     'description': 'Shorter side of the made clip in px (official default 544). The app sends the clip\'s own, /32, ≤1088.'},
    {'nodeId': '5516:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
    {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': False,
     'description': 'Never sent by the tools (use image = off). Cut out of the graph.',
     'omitWhenMissing': {'remove': ['2004', '5014:4990'], 'rewire': [{'from': ['5014:4990', 0], 'to': ['5548:9006', 0]}]}},
]


def tiled_fusion_native():
    g = load('LTX-2.5_V2V_TiledFusion_Native_4K_8K')
    # "Make it 4K": stage 1 keeps the shot (Refine-Details), stage 2 = Refine-Details (official default). Pluggable.
    g['5004:5606']['inputs']['lora_name'] = L25('refine-details-1.0')
    g['5518:5538']['inputs'].update(tile_size=1024, overlap=256, temporal_size=128, temporal_overlap=48)  # graph note: 80 GB
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-tiled-fusion'
    # LTX-4 tail: LTXVGetTilingSizes renders a /32 canvas (the source is STRETCHED to it by the graph's own ImageScale,
    # crop disabled): 1920x1080 -> 3840x2176. Scale the decoded frames back to the exact asked size (the app sends
    # out_width/out_height: 3840x2160 / 7680x4320) — undoes the stretch, cuts nothing.
    g['T1'] = {'class_type': 'ImageScale', 'inputs': {'upscale_method': 'lanczos', 'width': 3840, 'height': 2160, 'crop': 'disabled',
               'image': ['5518:5538', 0]}, '_meta': {'title': 'exact output size'}}
    g['5518:4849']['inputs']['images'] = ['T1', 0]
    return g


TOOLS = {}


def tool(id, **kw):
    TOOLS[id] = kw


tool('ltx-tiled-fusion-4k', title='LTX-2.5 Tiled Fusion — Make it 4K / 8K', capability='video-upscale-tiled-fusion',
     official=f'{OFFICIAL}/2.5/LTX-2.5_V2V_TiledFusion_Native_4K_8K.json', build=tiled_fusion_native,
     description='Two-stage v2v: stage 1 at FullHD on the whole canvas, latent x2 (x4 for 8K), stage 2 = 3 fused steps '
                 'with spatial tiles guided by the source resized to the output size (Refine-Details IC-LoRA). Real '
                 '3840x2160 (4K) or 7680x4320 (8K) out for a 16:9 clip: the /32 tiling canvas (3840x2176) is scaled back '
                 'to the exact size by a lanczos tail (T1).',
     inputs=[
         {'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True,
          'description': 'The clip (mp4). Its size, length, fps and sound drive the canvas.'},
         {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False,
          'description': 'Stage-1 prompt: the CHANGE to make (empty = keep the shot).'},
         {'nodeId': '9011', 'fieldName': 'value', 'type': 'text', 'role': 'look_prompt', 'required': False,
          'description': 'Stage-2 prompt: look/style only (no objects/people — they stamp into every tile).'},
         {'nodeId': '5509', 'fieldName': 'value', 'type': 'text', 'role': 'negative_prompt', 'required': False, 'description': 'Negative prompt.'},
         {'nodeId': '9002:9200', 'fieldName': 'output_size', 'type': 'text', 'role': 'output_size', 'required': False,
          'description': 'FullHD | 4K | 8K (default 4K).'},
         {'nodeId': 'T1', 'fieldName': 'width', 'type': 'number', 'role': 'out_width', 'required': False,
          'description': 'Exact delivered width (the app: tiledOutputSize, e.g. 3840). The /32 canvas is scaled back to it.'},
         {'nodeId': 'T1', 'fieldName': 'height', 'type': 'number', 'role': 'out_height', 'required': False,
          'description': 'Exact delivered height (e.g. 2160, not the canvas 2176).'},
         {'nodeId': '5004:5606', 'fieldName': 'lora_name', 'type': 'lora', 'role': 'stage1_lora', 'required': False,
          'description': 'Stage-1 IC-LoRA (default Refine-Details; Day-To-Night etc. pluggable).'},
         {'nodeId': '5004:5607', 'fieldName': 'lora_name', 'type': 'lora', 'role': 'stage2_lora', 'required': False,
          'description': 'Stage-2 IC-LoRA (default Refine-Details).'},
         {'nodeId': '5516:9100', 'fieldName': 'seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Stage-1 seed.'},
         {'nodeId': '9019:9312', 'fieldName': 'seed', 'type': 'number', 'role': 'seed_stage2', 'required': False, 'description': 'Stage-2 seed.'},
     ],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at the output size with the source sound.'}],
     notes=['Text enhancer (gemma4_e2b) is OFF (official switch false); stage-2 prompt = look/style only.',
            'Decode tiles 1024/256/128/48 (the graph note\'s 80 GB recommendation).'])



# ---------- the V2V IC-LoRA family (official README of each LoRA: "Use the IC-LoRA (video-to-video) workflow") ----------
SCENE = '{scene}'
V2V = {
    # id: (lora, title, capability, description, promptTemplate, negative, extra)
    'ltx-alpha-gen': (L25('alpha-gen-0.9'), 'LTX-2.5 Alpha-Gen (transparent matte)', 'video-alpha-matte',
                      'RGB clip in -> grayscale alpha matte (white = keep), frame-aligned; tail joins it to the source as '
                      'ProRes 4444 with alpha (the professional file) + the matte mp4 (the preview). No prompt (official).',
                      '', '', {'alpha': True}),
    'ltx-clean-plate': (L25('clean-plate-1.0'), 'LTX-2.5 Clean Plate (remove the people)', 'video-clean-plate',
                        'Removes moving subjects (people, figures) and keeps the static background.',
                        'An empty clean plate of the exact same location: identical background, environment, structures and '
                        'lighting as the source video, with no people, no humans, no figures, and no body parts such as arms, '
                        'hands or legs anywhere in the frame. Static photorealistic footage, natural light, high detail. {scene}',
                        'people, humans, person, figures, arms, hands, legs', {}),
    'ltx-day-to-night': (L25('day-to-night-0.9'), 'LTX-2.5 Day to Night', 'video-day-to-night',
                         'Relights a daytime clip to night; same framing, motion, camera.',
                         'A realistic nighttime scene, photorealistic moonlight, deep natural shadows. {scene} Only the lighting '
                         'changes from day to night; identical composition, framing, camera movement and motion.',
                         'daytime, bright sunlight, blue sky, overexposed, worst quality, inconsistent motion, blurry, jittery, distorted', {}),
    'ltx-colorize': (L25('colorization-0.9'), 'LTX-2.5 Colorize', 'video-colorize',
                     'Grayscale / monochrome clip -> natural colour.',
                     'Reference shows {scene}, rendered in monochrome. Edited shows the same scene with natural colors restored. '
                     'COLORIZE {scene}, in vivid natural colors. Subject identity, framing, and background geometry are identical '
                     'to the reference; only color information differs between reference and edited.', '', {}),
    'ltx-deblur': (L25('deblur-0.9'), 'LTX-2.5 Deblur', 'video-deblur', 'Out-of-focus clip -> sharp focus.',
                   'Reference shows {scene}, heavily out of focus with soft defocused blur and no fine detail. Edited shows the '
                   'same scene in sharp focus with crisp detail and clean edges. DEBLUR {scene} Subject identity, framing, and '
                   'background geometry are identical to the reference; only focus and sharpness differ between reference and edited.',
                   'worst quality, blurry, out of focus, defocused, soft, hazy, smeared, low detail, jittery, distorted, oversharpened, haloing, ringing', {}),
    'ltx-decompress': (L25('decompression-0.9'), 'LTX-2.5 Decompression', 'video-decompress',
                       'Heavily compressed clip (blocks, bleed, ringing) -> clean.',
                       'Reference shows {scene}, heavily compressed with visible macroblocking, chroma bleed, and ringing '
                       'artifacts. Edited shows the same scene restored to high quality with sharp detail, clean edges, and no '
                       'compression artifacts. ENHANCE QUALITY {scene}. Subject identity, framing, and background geometry are '
                       'identical to the reference; only compression artifacts and image quality differ between reference and edited.', '', {}),
    'ltx-water': (L25('water-simulation-0.9'), 'LTX-2.5 Water', 'video-water', 'A dry clip re-rendered with water added.',
                  'Reference shows {scene}. Edited shows the same scene with water added. ADD WATER {change}. Subject identity, '
                  'clothing, framing, and background geometry are identical to the reference; only water-related elements differ '
                  'between reference and edited.', '', {}),
    # Instant Shave: the docs' IC-LoRA catalog ("Available with LTX-2.5") pairs the LTX-2.5 generic V2V workflow with the
    # LTX-2.3 adapter card — the same pairing the official 2.5 V2V graph ships (it loads a 2.3 IC-LoRA on the 2.5 base).
    'ltx-instant-shave': (L23('instant-shave-0.9'), 'LTX Instant Shave (remove beards)', 'video-instant-shave',
                          'Removes beards, mustaches and stubble; identity, expression, motion, light and scene kept.',
                          'REMOVEBEARD {scene}, completely smooth and clean-shaven, bare skin, no beard, no stubble, no facial hair.',
                          'beard, mustache, facial hair, stubble, worst quality, inconsistent motion, blurry, jittery, distorted', {}),
    'ltx-upscale-x2': (L25('pixel-spatial-upscaler-x2-1.0'), 'LTX-2.5 Pixel Upscaler x2', 'video-upscale-ltx-pixel',
                       'Low-res clip -> 2x (reference downscale factor 2: the app sends short_side = 2x the clip).', '', '', {}),
}


def v2v_tool(id, lora, title, cap, desc, tmpl, neg, extra):
    def build():
        g = v2v_single(lora)
        if neg:
            g['5509']['inputs']['value'] = neg
        if extra.get('alpha'):
            # Documented tail (README: "Combine it with your original clip as its alpha channel … export RGBA / ProRes 4444"):
            # matte (decoded frames) -> mask -> joined to the SAME resized source frames -> ProRes 4444 .mov with alpha.
            g['A1'] = {'class_type': 'ImageToMask', 'inputs': {'image': ['5518:5538', 0], 'channel': 'red'}, '_meta': {'title': 'matte -> alpha'}}
            # ComfyUI masks mean 1 = cut away: JoinImageWithAlpha writes alpha = 1 - mask, so the matte (white = keep)
            # is inverted first. Without this the subject came out transparent (smoke 1, 2026-11-11).
            g['A4'] = {'class_type': 'InvertMask', 'inputs': {'mask': ['A1', 0]}, '_meta': {'title': 'white = keep'}}
            g['A2'] = {'class_type': 'JoinImageWithAlpha', 'inputs': {'image': ['5548:5026', 0], 'alpha': ['A4', 0]}, '_meta': {'title': 'source + alpha'}}
            g['A3'] = {'class_type': 'VHS_VideoCombine', 'inputs': {
                'images': ['A2', 0], 'frame_rate': ['5548:9006', 2], 'loop_count': 0, 'filename_prefix': 'storytown/ltx-alpha',
                'format': 'video/ProRes', 'profile': '4444', 'pingpong': False, 'save_output': True}, '_meta': {'title': 'ProRes 4444 + alpha'}}
        return g
    outs = [{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at the clip size with the clip sound' + (' (the matte = preview)' if extra.get('alpha') else '') + '.'}]
    if extra.get('alpha'):
        outs.insert(0, {'nodeId': 'A3', 'type': 'video', 'description': 'ProRes 4444 .mov with alpha (yuva444p) — the professional file.'})
    tool(id, title=title, capability=cap, official=f'{OFFICIAL}/2.5/LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json',
         build=build, description=desc, inputs=V2V_INPUTS, outputs=outs, promptTemplate=tmpl,
         extraNodes=[{'name': 'ComfyUI-VideoHelperSuite', 'url': 'https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite'}] if extra.get('alpha') else [],
         notes=[f'LoRA {lora} at 1.0 on the distilled 2.5 base, 8 distilled steps (official graph); use image input = off.'])


for _id, _v in V2V.items():
    v2v_tool(_id, *_v)


# ---------- 2.3 Cross-Eyed (LTX-2.3-only adapter: its card names the 2.3 IC-LoRA V2V workflow) ----------
CROSS_EYED_CARD = f'{HF}/LTX-2.3-22b-IC-LoRA-Cross-Eyed'


def cross_eyed():
    """LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled (ships with Instant Shave) with the Cross-Eyed IC-LoRA swapped in (its card,
    "ComfyUI" step 3). The literal prompt moves to a primitive so a PreviewAny can show the exact words the encoder read."""
    g = flat23(load('LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled'))
    g['5011']['inputs']['lora_name'] = L23('cross-eyed-0.9')
    g['5102']['inputs']['file'] = ''
    g['2004']['inputs']['image'] = ''
    g['5508'] = {'class_type': 'PrimitiveStringMultiline', 'inputs': {'value': ''}, '_meta': {'title': 'Prompt'}}
    g['2483']['inputs']['text'] = ['5508', 0]
    g['5544'] = {'class_type': 'PreviewAny', 'inputs': {'source': ['5508', 0]}, '_meta': {'title': 'Words sent to the model'}}
    g['2612']['inputs']['text'] = ('worst quality, inconsistent motion, blurry, jittery, distorted, normal eyes, straight eyes, '
                                   'corrected eyes, gaze correction')
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-cross-eyed'
    return g


tool('ltx-cross-eyed', title='LTX-2.3 Cross-Eyed', capability='video-cross-eyed',
     official=f'{OFFICIAL}/2.3/LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json', build=cross_eyed,
     description='Close-up portrait clip -> the same clip with crossed eyes (convergent strabismus); expression, head '
                 'movement, light and framing kept. LTX-2.3 stack (the adapter is LTX-2.3-only).',
     inputs=[{'nodeId': '5102', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip.'},
             {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False, 'description': 'The card\'s prompt with your scene.'},
             {'nodeId': '4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
             {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': False,
              'description': 'Never sent (bypass_i2v = true in the official graph). Cut out of the graph.',
              'omitWhenMissing': {'remove': ['2004', '5107'], 'rewire': [{'from': ['5107', 0], 'to': ['5101', 0]}]}}],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at the clip size (544 short side) with the clip sound.'}],
     promptTemplate='A close-up portrait video of {scene} with permanent severe convergent strabismus. Both eyes are continuously '
                    'turned inward toward the nose throughout the shot. The subject maintains natural facial expression, head '
                    'movement, lighting, and camera framing.',
     notes=[f'Card {CROSS_EYED_CARD}: trainer inference 30 steps / guidance 4 / STG — the card\'s ComfyUI path is the 2.3 '
            'IC-LoRA V2V graph, which runs the distilled 8 sigmas at CFG 1 (kept). LoRA 1.0 (the graph\'s; the card gives none). '
            'Buckets 960x544 / 544x960, frames 8n+1.'])


# ---------- Tiled Fusion Upscale family (Restore / Refine-Details READMEs: "use the tiled workflow at every size") ----------
def tf_upscale(lora, tile_hint):
    def build():
        g = load('LTX-2.5_V2V_TiledFusion_Upscale')
        g['5004:5606']['inputs']['lora_name'] = lora
        g['9002:9200']['inputs']['output_size'] = 'FullHD'
        g['5518:5538']['inputs'].update(tile_size=1024, overlap=256, temporal_size=128, temporal_overlap=48)
        g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-tool'
        return g
    return build


TFU_INPUTS = [
    {'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip (mp4).'},
    {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False,
     'description': 'Look/period prompt, generic across the frame (every tile gets it).'},
    {'nodeId': '5509', 'fieldName': 'value', 'type': 'text', 'role': 'negative_prompt', 'required': False, 'description': 'Negative prompt.'},
    {'nodeId': '9002:9200', 'fieldName': 'output_size', 'type': 'text', 'role': 'output_size', 'required': False,
     'description': 'FullHD | 4K | 8K (default FullHD).'},
    {'nodeId': '5516:9100', 'fieldName': 'seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
]
tool('ltx-restore', title='LTX-2.5 Restore (archive film)', capability='video-restore',
     official=f'{OFFICIAL}/2.5/LTX-2.5_V2V_TiledFusion_Upscale.json', build=tf_upscale(L25('restore-1.0'), '960x544'),
     description='Archive / damaged footage restored (Restore IC-LoRA on the official Tiled Fusion Upscale graph, as its README says).',
     inputs=TFU_INPUTS, outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at output_size with the clip sound.'}],
     promptTemplate='{scene}. Restored archival film footage, clean, stable, natural period colours and light.',
     notes=['README: swap the LoRA to restore-1.0, output_size FullHD.'])
tool('ltx-refine-details', title='LTX-2.5 Refine Details', capability='video-refine-details',
     official=f'{OFFICIAL}/2.5/LTX-2.5_V2V_TiledFusion_Upscale.json', build=tf_upscale(L25('refine-details-1.0'), '1024x576'),
     description='Sharper, more detailed rendering of the same shot (official Tiled Fusion Upscale graph default LoRA).',
     inputs=TFU_INPUTS, outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at output_size with the clip sound.'}],
     promptTemplate='The same scene, sharper and more detailed, fine textures, clean edges.')


# ---------- SDR -> HDR (official HDR_workflows/LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json) ----------
# Official settings kept: ACEScct IDT, scene embedding (no prompt), 8 distilled steps, EXR = scene-linear ACEScg
# half_precision TRUE (16-bit half, the graph's own value), HLG BT.2020 10-bit preview. Only SET: the EXR folder (one
# per run, the app's `exr_dir` input — the node overwrites frame_00000… in a shared folder) and the preview prefix.
# LTXVHDRDecodePostprocess reports no UI output: the app fetches frame_00000.exr … via /view by name.
HDR_EXR_ROOT = 'storytown_hdr_exr'


def sdr_hdr():
    g = load('LTX-2.5_ICLoRA_SDR_to_HDR_Distilled')
    g['9117']['inputs']['output_dir'] = HDR_EXR_ROOT
    g['9109']['inputs']['filename_prefix'] = 'storytown/hdr_hlg'
    return g


def sdr_hdr_4k():
    g = load('LTX-2.5_V2V_TiledFusion_SDR_to_HDR')
    g['5001']['inputs']['file'] = ''
    g['9327']['inputs']['output_dir'] = HDR_EXR_ROOT
    g['9329']['inputs']['filename_prefix'] = 'storytown/hdr_hlg_4k'
    g.pop('9101')  # PreviewAny of the tiling sizes (a debug print in the official graph; no output)
    # LTX-4 exact size (as Tiled Fusion): the /32 canvas (1920×1080 → 3840×2176) is scaled back to out_width×out_height
    # on the decoded ACEScct frames, BEFORE both the EXR writer and the HLG preview — so EXR and preview share one W×H.
    g['T1'] = {'class_type': 'ImageScale', 'inputs': {'upscale_method': 'lanczos', 'width': 3840, 'height': 2160, 'crop': 'disabled',
                                                      'image': ['5518:9316', 0]}, '_meta': {'title': 'exact output size'}}
    g['9327']['inputs']['image'] = ['T1', 0]
    g['5518:9326']['inputs']['image'] = ['T1', 0]
    return g


HDR_NOTES = ['EXR frames: LTXVHDRDecodePostprocess save_exr=true, exr_color_space=acescg, half_precision=true (official: '
             '16-bit half, scene-linear ACEScg). Written to output/<exr_dir>/frame_00000.exr …; the app fetches them via '
             '/view by name, zips them (one take) and keeps the HLG mp4 as the viewable take.',
             'Scene embedding from models/embeddings/ (LTXVLoadConditioning).']
tool('ltx-sdr-to-hdr', title='LTX-2.5 SDR to HDR (EXR + HLG)', capability='video-sdr-to-hdr',
     official=f'{OFFICIAL}/2.5/HDR_workflows/LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json', build=sdr_hdr,
     description='SDR clip -> ACEScct IDT -> HDR IC-LoRA (scene embedding, no prompt) -> 16-bit half scene-linear ACEScg EXR '
                 'frames (the VFX deliverable) + an HLG BT.2020 10-bit preview.',
     inputs=[{'nodeId': '9102', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The SDR clip.'},
             {'nodeId': '5516:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
             {'nodeId': '9117', 'fieldName': 'output_dir', 'type': 'text', 'role': 'exr_dir', 'required': True,
              'description': 'EXR folder under ComfyUI output/ — one per run (storytown_hdr_exr/<run id>).'}],
     outputs=[{'nodeId': '9109', 'type': 'video', 'description': 'HLG BT.2020 10-bit preview (mp4).'}],
     exrDir=HDR_EXR_ROOT, notes=HDR_NOTES)

tool('ltx-sdr-to-hdr-4k', title='LTX-2.5 SDR to HDR 4K (Tiled Fusion, EXR + HLG)', capability='video-sdr-to-hdr',
     official=f'{OFFICIAL}/2.5/HDR_workflows/LTX-2.5_V2V_TiledFusion_SDR_to_HDR.json', build=sdr_hdr_4k,
     description='SDR clip -> HDR at FullHD on the whole canvas, latent x2, fused tiles at 4K (official Tiled Fusion SDR->HDR) '
                 '-> 16-bit half ACEScg EXR frames + HLG preview.',
     inputs=[{'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The SDR clip.'},
             {'nodeId': '9327', 'fieldName': 'output_dir', 'type': 'text', 'role': 'exr_dir', 'required': True,
              'description': 'EXR folder under ComfyUI output/ — one per run.'},
             {'nodeId': '5516:9100', 'fieldName': 'seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Stage-1 seed.'},
             {'nodeId': '9019:9312', 'fieldName': 'seed', 'type': 'number', 'role': 'seed_stage2', 'required': False, 'description': 'Stage-2 seed.'},
             {'nodeId': 'T1', 'fieldName': 'width', 'type': 'number', 'role': 'out_width', 'required': False,
              'description': 'Exact delivered width (the app: tiledOutputSize 4K, e.g. 3840).'},
             {'nodeId': 'T1', 'fieldName': 'height', 'type': 'number', 'role': 'out_height', 'required': False,
              'description': 'Exact delivered height (e.g. 2160, not the canvas 2176).'}],
     outputs=[{'nodeId': '9329', 'type': 'video', 'description': 'HLG BT.2020 10-bit preview at 4K.'}],
     exrDir=HDR_EXR_ROOT, notes=HDR_NOTES + ['Exact size: tail T1 (lanczos) scales the /32 canvas to out_width×out_height before the EXR writer and the preview.'])


def flat23(g):
    """The 2.3 official graphs name LoRAs `ltxv/ltx2/<file>`; the pod keeps loras flat. Returns g."""
    for n in g.values():
        for f, v in n['inputs'].items():
            if isinstance(v, str) and v.startswith('ltxv/ltx2/'):
                n['inputs'][f] = v[len('ltxv/ltx2/'):]
    return g


# ---------- 2.3 Pixel Spatial Upscaler x4 (official 2.3 graph) ----------
def up_x4():
    g = flat23(load('LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled'))
    g['5022']['inputs']['file'] = ''
    g['2483']['inputs']['text'] = ''
    g['5014']['inputs']['filename_prefix'] = 'storytown/ltx-upscale-x4'
    return g


tool('ltx-upscale-x4', title='LTX-2.3 Pixel Upscaler x4 ("4K")', capability='video-upscale-ltx-pixel',
     official=f'{OFFICIAL}/2.3/LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json', build=up_x4,
     description='Low-res clip -> 4x (x4 IC-LoRA, reference downscale 4). 540p in -> 2160p out.',
     inputs=[{'nodeId': '5022', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip.'},
             {'nodeId': '2483', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': False, 'description': 'Describe the shot.'},
             {'nodeId': '5007', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False,
              'description': 'Output shorter side (official 1088; the app sends 4x the clip, /32).'},
             {'nodeId': '4967', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '5014', 'type': 'video', 'description': 'MP4 at 4x with the clip sound.'}])


# ---------- Layout to Render (official graph on the LoRA's HF page) ----------
def layout():
    g = load('layout')
    g['5001']['inputs']['file'] = ''
    g['9009']['inputs']['image'] = ''
    g['5508']['inputs']['value'] = ''
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-layout'
    return g


tool('ltx-layout-to-render', title='LTX-2.5 Layout to Render', capability='video-layout-to-render',
     official=f'{HF}/LTX-2.5-22b-IC-LoRA-Layout-To-Render/blob/main/LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json',
     build=layout, description='3D viewport / playblast / clay clip + a look still -> finished shot (two-stage).',
     inputs=[{'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The layout clip.'},
             {'nodeId': '9009', 'fieldName': 'image', 'type': 'image', 'role': 'reference_image', 'required': True, 'description': 'The look: the finished first frame.'},
             {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': True, 'description': 'One or two sentences of the finished shot.'},
             {'nodeId': '5548:5026', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False, 'description': 'Stage-1 shorter side (official 544).'},
             {'nodeId': '5516:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4, 2x the stage-1 size.'}])


# ---------- Slow-Motion Control (official graph on the LoRA's HF page; image -> slow-motion video) ----------
def slowmo():
    g = load('slowmo')
    g['2004']['inputs']['image'] = ''
    g['5508']['inputs']['value'] = ''
    g['5014:5556']['inputs']['switch'] = False   # prompt enhancer OFF (keeps the director's words; no gemma4_e2b dependency)
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-slowmo'
    return g


tool('ltx-slow-motion', title='LTX-2.5 Slow Motion (speed control)', capability='video-slow-motion',
     official=f'{HF}/LTX-2.5-22b-LoRA-Slow-Motion-Control/blob/main/LTX-2.5_I2V_Speed_Control_flow.json', build=slowmo,
     description='A still (the clip\'s first frame) -> a slow-motion take: speed < 1 = slower motion at the same playback fps.',
     inputs=[{'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': True, 'description': 'First frame.'},
             {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': True, 'description': 'Regular caption (no trigger).'},
             {'nodeId': '5585', 'fieldName': 'value', 'type': 'number', 'role': 'speed', 'required': False, 'description': 'Speed (official 0.2 = 5x slower).'},
             {'nodeId': '5512', 'fieldName': 'value', 'type': 'number', 'role': 'duration', 'required': False, 'description': 'Seconds (official 5).'},
             {'nodeId': '5511', 'fieldName': 'value', 'type': 'number', 'role': 'fps', 'required': False, 'description': 'Playback fps (24).'},
             {'nodeId': '5516:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 (two-stage, 2x the 960x544 base).'}])


# ---------- Ingredients (owner: "bring the characters into the location and make it a video") ----------
INGR = f'{HF}/LTX-2.5-22b-IC-LoRA-Ingredients'


def ingredients():
    """LTX-2.5_ICLoRA_Ingredients_Single_Stage_Distilled. Values set per the 2.5 LoRA README (the example graph names
    the 2.3 LoRA at 1.3; the README for the 2.5 model says ltx-2.5-22b-ic-lora-ingredients-0.9 at 1.0, 768x448,
    121 frames). Added tail in FRONT of the official resize: the reference SHEET is built from 1-3 Story Bible
    pictures side by side on black (README: "one clean panel per element … on a black background with no text"):
    ImageStitch x2 -> ResizeAndPadImage (W x H, black) -> the official CreateVideo/resize/RepeatImageBatch guide."""
    g = load('LTX-2.5_ICLoRA_Ingredients_Single_Stage_Distilled')
    g['5004:5606']['inputs'].update(lora_name=L25('ingredients-0.9'), strength_model=1.0)
    g['2004']['inputs']['image'] = ''                     # never ComfyUI's stock example.png
    g['5509']['inputs']['value'] = 'worst quality, inconsistent motion, blurry, jittery, distorted'  # README
    g['9008']['inputs']['value'] = 5                      # README bucket: 121 frames at 24 fps
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-ingredients'
    for nid, n in (('R2', 2), ('R3', 3)):
        g[nid] = {'class_type': 'LoadImage', 'inputs': {'image': ''}, '_meta': {'title': f'reference picture {n}'}}
    # Grid like the trained sheets (README widget examples: rows of panels filling the frame): pictures 1 | 2 on the
    # top row, picture 3 as the full-width bottom row.
    stitch = lambda a, b, d: {'class_type': 'ImageStitch', 'inputs': {'image1': [a, 0], 'image2': [b, 0], 'direction': d,
                           'match_image_size': True, 'spacing_width': 16, 'spacing_color': 'black'}, '_meta': {'title': 'sheet panel'}}
    g['S1'], g['S2'] = stitch('2004', 'R2', 'right'), stitch('S1', 'R3', 'down')
    g['P'] = {'class_type': 'ResizeAndPadImage', 'inputs': {'image': ['S2', 0], 'target_width': 768, 'target_height': 448,
              'padding_color': 'black', 'interpolation': 'lanczos'}, '_meta': {'title': 'reference sheet at the output size'}}
    g['5014:9015']['inputs']['images'] = ['P', 0]
    g['5014:4990']['inputs']['resize_type.shorter_size'] = 448
    return g


tool('ltx-ingredients', title='LTX-2.5 Ingredients (characters + place → video)', capability='text-to-video',
     official=f'{OFFICIAL}/2.5/LTX-2.5_ICLoRA_Ingredients_Single_Stage_Distilled.json', build=ingredients,
     description='Characters and a location from the Story Bible (1-3 pictures) laid out as one reference sheet on black, '
                 'held on every frame as the IC-LoRA guide; the words say what happens. Not the first frame (official bypass).',
     experimental=True,
     referenceImages={'field': 'reference_image', 'max': 3, 'jobs': ['text-to-video'], 'sourceUrl': INGR},
     promptTemplate='### Reference Sheet Description {sheet} ### Target Description {scene}',
     inputs=[
         # R3 BEFORE R2: omitWhenMissing rewires in one pass, a later entry wins — 1 picture = both rewires to 2004.
         {'nodeId': 'R3', 'fieldName': 'image', 'type': 'image', 'role': 'reference_image_3', 'required': False,
          'description': 'Third sheet panel (e.g. the location).',
          'omitWhenMissing': {'remove': ['R3', 'S2'], 'rewire': [{'from': ['S2', 0], 'to': ['S1', 0]}]}},
         {'nodeId': 'R2', 'fieldName': 'image', 'type': 'image', 'role': 'reference_image_2', 'required': False,
          'description': 'Second sheet panel.',
          'omitWhenMissing': {'remove': ['R2', 'S1', 'R3', 'S2'], 'rewire': [{'from': ['S1', 0], 'to': ['2004', 0]}, {'from': ['S2', 0], 'to': ['2004', 0]}]}},
         {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'reference_image', 'required': True,
          'description': 'First sheet panel: a Story Bible picture (name characters / places with @ in the shot words).'},
         {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': True,
          'description': 'The LoRA card\'s format: "### Reference Sheet Description **Top Row Left:** … ### Target Description <the shot>".'},
         {'nodeId': '5509', 'fieldName': 'value', 'type': 'text', 'role': 'negative_prompt', 'required': False, 'description': 'Negative prompt.'},
         {'nodeId': 'P', 'fieldName': 'target_width', 'type': 'number', 'role': 'width', 'required': False,
          'description': 'Output width = the sheet width (README: reference at the output resolution). Default 768.'},
         {'nodeId': 'P', 'fieldName': 'target_height', 'type': 'number', 'role': 'height', 'required': False, 'description': 'Output height. Default 448.'},
         {'nodeId': '5014:4990', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False,
          'description': 'The official resize: = min(width, height) so it keeps the sheet size.'},
         {'nodeId': '9008', 'fieldName': 'value', 'type': 'number', 'role': 'duration', 'required': False, 'description': 'Seconds (frames = 1 + 8k).'},
         {'nodeId': '9007', 'fieldName': 'value', 'type': 'number', 'role': 'fps', 'required': False, 'description': 'fps (24).'},
         {'nodeId': '5516:9017', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
     ],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 (H.264 + AAC) at the sheet size.'}],
     notes=['LoRA = the 2.5 file at 1.0 per its HF README (the example graph names the 2.3 LoRA at 1.3).',
            'README: trained at 768x448, 121 frames; shorter clips are outside its bucket.'])


# ---------- Cinemagraph (LoRA card: "Use the T2V/I2V workflow", LoRA 1.0-1.2, trigger CINEMAGRAPH_MOTION) ----------
def cinemagraph():
    """LTX-2.5_T2V_I2V_Single_Stage_Distilled + ltx-2.5-22b-lora-cinemagraph-0.9 (the card's steps 2-6). Values set:
    the LoRA (one LoraLoaderModelOnly between the official UNET loader and the guider — the card's "add the LoRA"),
    the prompt enhancer OFF (it would rewrite away the trigger word), use image = on (a still → cinemagraph)."""
    g = load('LTX-2.5_T2V_I2V_Single_Stage_Distilled')
    g['C1'] = {'class_type': 'LoraLoaderModelOnly', 'inputs': {'lora_name': 'ltx-2.5-22b-lora-cinemagraph-0.9.safetensors',
               'strength_model': 1.0, 'model': ['5004:5569', 0]}, '_meta': {'title': 'Cinemagraph LoRA'}}
    g['5516:4828']['inputs']['model'] = ['C1', 0]
    g['5014:5556']['inputs']['switch'] = False            # prompt as written (keeps CINEMAGRAPH_MOTION)
    g['5014:5506']['inputs']['value'] = True              # image → video
    g['2004']['inputs']['image'] = ''
    g['5509']['inputs']['value'] = ('cars moving, camera movement, pan, tilt, zoom, parallax, whole image moving, background sliding, '
                                    'person moving, flicker on entire image, noisy texture, crawling texture, distorted, blurry, low quality')
    g['5512']['inputs']['value'] = 2
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-cinemagraph'
    return g


LORA_CARD = f'{HF}/LTX-2.5-22b-LoRA-Cinemagraph'
tool('ltx-cinemagraph', title='LTX-2.5 Cinemagraph (still → living picture)', capability='video-cinemagraph',
     official=f'{OFFICIAL}/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json', build=cinemagraph,
     description='A still (the clip\'s first frame) becomes a looping cinemagraph: only the named element moves, the rest '
                 'stays frozen, locked-off camera (Cinemagraph LoRA card, ' + LORA_CARD + ').',
     promptTemplate='CINEMAGRAPH_MOTION, tripod locked-off static camera, zero camera movement, only {scene} moves, '
                    'everything else stays perfectly still, seamless natural loop',
     inputs=[
         {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': True,
          'description': 'The still (the clip\'s first frame).'},
         {'nodeId': '5508', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': True,
          'description': 'Card format: CINEMAGRAPH_MOTION + what moves + "everything else stays perfectly still, seamless natural loop".'},
         {'nodeId': '5509', 'fieldName': 'value', 'type': 'text', 'role': 'negative_prompt', 'required': False, 'description': 'Negative (card example).'},
         {'nodeId': '5514:3059', 'fieldName': 'width', 'type': 'number', 'role': 'width', 'required': False,
          'description': 'Made width (/32). The app sends the clip\'s shape at 768 long side (card: best at 512x704).'},
         {'nodeId': '5514:3059', 'fieldName': 'height', 'type': 'number', 'role': 'height', 'required': False, 'description': 'Made height (/32).'},
         {'nodeId': '5512', 'fieldName': 'value', 'type': 'number', 'role': 'duration', 'required': False, 'description': 'Seconds.'},
         {'nodeId': '5516:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
     ],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 (H.264 + AAC) at width x height.'}],
     notes=['Card settings not in the distilled graph (30 steps, guidance 4, STG) are not applied: the official T2V/I2V '
            'distilled graph the card names runs 8 steps at cfg 1.'])
# ---------- 2.3 Relight (official graph on the LoRA's HF page) ----------
# The graph's sphere node was saved as `SphereLightNode` (Sphere-Light-Render 0.16.4); the pod's pack names it
# `SphereLightManualNode` (same widgets: rotation, elevation, intensity, render_b64). Its server side ONLY decodes
# render_b64 (the browser bakes the ball), so the official graph's values AND its baked ball are set by hand here:
# the light direction is the official one ("hard low-angle sunlight from the right"); the words set the look.
def relight():
    g = flat23(load('relight'))
    ui = json.loads((API.parent / 'relight.ui.json').read_text())
    w = next(n for n in ui['nodes'] if n['id'] == 7001)['widgets_values']
    g['7001'] = {'class_type': 'SphereLightManualNode', '_meta': {'title': 'light-direction ball (official values)'},
                 'inputs': {'rotation': w[0], 'elevation': w[1], 'intensity': w[2], 'render_b64': w[3]}}
    g['5001']['inputs']['file'] = ''
    for k in ('9903', '9905', '9906', '9907', '9908'):
        g.pop(k)  # the graph's two preview saves (control clip + side-by-side): not the take
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-relight'
    return g


tool('ltx-relight', title='LTX-2.3 Relight (sun direction)', capability='video-relight',
     official=f'{HF}/LTX-2.3-22b-IC-LoRA-Relight/blob/main/LTX-2.3_Relight_ICLoRA_SingleStage_Distilled.json', build=relight,
     description='Exterior clip -> the same clip relit to the light-direction ball in the corner (official ball: hard '
                 'low-angle sun from the right) + the caption\'s look. Single stage at the clip size.',
     inputs=[{'nodeId': '5001', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip.'},
             {'nodeId': '2483', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': False, 'description': 'README caption + the look.'},
             {'nodeId': '7003', 'fieldName': 'width', 'type': 'number', 'role': 'width', 'required': False, 'description': 'Frame width (official 1280).'},
             {'nodeId': '7003', 'fieldName': 'height', 'type': 'number', 'role': 'height', 'required': False, 'description': 'Frame height (official 704).'},
             {'nodeId': '5069', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False, 'description': 'Shorter side (= frame height).'},
             {'nodeId': '7002', 'fieldName': 'width', 'type': 'number', 'role': 'ball', 'required': False, 'description': 'Ball px (143 at 1280).'},
             {'nodeId': '7002', 'fieldName': 'height', 'type': 'number', 'role': 'ball_h', 'required': False, 'description': 'Ball px.'},
             {'nodeId': '7004', 'fieldName': 'x', 'type': 'number', 'role': 'ball_x', 'required': False, 'description': 'Ball x (top-right, 22 px margin at 1280).'},
             {'nodeId': '7004', 'fieldName': 'y', 'type': 'number', 'role': 'ball_y', 'required': False, 'description': 'Ball y.'},
             {'nodeId': '5072', 'fieldName': 'value', 'type': 'number', 'role': 'frames', 'required': False, 'description': 'Frames (1+8k; official 121).'},
             {'nodeId': '9925', 'fieldName': 'duration', 'type': 'number', 'role': 'seconds', 'required': False, 'description': 'Seconds read from the clip (official 5).'},
             {'nodeId': '4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at the frame size with the clip sound.'}],
     extraNodes=[{'name': 'Sphere-Light-Render-ComfyUI', 'url': 'https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI'}],
     notes=['LTX-2.3 dev checkpoint + distilled LoRA 384 at 0.5 + Relight IC-LoRA 1.0, 8 distilled sigmas (official).'])


# ---------- 2.3 Dub-It (official 2.3 graph): the person speaks NEW words, lips + voice re-made ----------
def dubit():
    g = flat23(load('dubit23'))
    g['5002']['inputs']['file'] = ''
    g['4852']['inputs']['filename_prefix'] = 'storytown/ltx-dubit'
    return g


tool('ltx-dub-it', title='LTX-2.3 Dub-It (new lines)', capability='video-dub',
     official=f'{OFFICIAL}/2.3/LTX-2.3_ICLoRA_DubIt_Two_Stage_Distilled.json', build=dubit,
     description='A talking clip -> the same clip saying NEW words (the caption\'s quoted line), voice from the clip\'s own '
                 'sound (audio ref tokens), lips re-made. Two stages: half size, then x2 latent upscale at the full size.',
     inputs=[{'nodeId': '5002', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The talking clip (with its sound).'},
             {'nodeId': '2483', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': True,
              'description': 'Official form: "<who/what>, speaking in <language> saying: \\"<the new line>\\""'},
             {'nodeId': '5009', 'fieldName': 'resize_type.width', 'type': 'number', 'role': 'width1', 'required': False, 'description': 'Stage-1 width (official 960).'},
             {'nodeId': '5009', 'fieldName': 'resize_type.height', 'type': 'number', 'role': 'height1', 'required': False, 'description': 'Stage-1 height (544).'},
             {'nodeId': '3059', 'fieldName': 'width', 'type': 'number', 'role': 'latent_w', 'required': False, 'description': 'Stage-1 latent width (= width1).'},
             {'nodeId': '3059', 'fieldName': 'height', 'type': 'number', 'role': 'latent_h', 'required': False, 'description': 'Stage-1 latent height.'},
             {'nodeId': '5003', 'fieldName': 'resize_type.width', 'type': 'number', 'role': 'width', 'required': False, 'description': 'Made width (official 1920).'},
             {'nodeId': '5003', 'fieldName': 'resize_type.height', 'type': 'number', 'role': 'height', 'required': False, 'description': 'Made height (1088).'},
             {'nodeId': '4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '4852', 'type': 'video', 'description': 'MP4 at width x height with the NEW voice.'}],
     notes=['Stage 1 = width/2 x height/2, stage 2 = x2 latent upscale (ltx-2.3-spatial-upscaler-x2-1.1) guided at full size.'])


# ---------- 2.3 Outpaint (official 2.3 graph) = "Reframe": the shot widened/heightened to a new frame ----------
def outpaint():
    g = flat23(load('outpaint23'))
    g['5368']['inputs']['file'] = ''
    g['2004']['inputs']['image'] = ''
    g['5228']['inputs']['filename_prefix'] = 'storytown/ltx-reframe'
    return g


tool('ltx-outpaint', title='LTX-2.3 Outpaint (Reframe)', capability='video-outpaint',
     official=f'{OFFICIAL}/2.3/LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json', build=outpaint,
     description='The clip padded to a new frame (target W x H) and the new area painted in (In/Outpaint IC-LoRA), two '
                 'stages, the original pixels blended back (Laplacian pyramid).',
     inputs=[{'nodeId': '5368', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip.'},
             {'nodeId': '2483', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': False, 'description': 'What the wider frame shows (official empty).'},
             {'nodeId': '5393', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False,
              'description': 'The clip scaled to this shorter side first (official 1024).'},
             {'nodeId': '5363', 'fieldName': 'target_width', 'type': 'number', 'role': 'width', 'required': False, 'description': 'New frame width (official 1920).'},
             {'nodeId': '5363', 'fieldName': 'target_height', 'type': 'number', 'role': 'height', 'required': False, 'description': 'New frame height (1088).'},
             {'nodeId': '4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'},
             {'nodeId': '2004', 'fieldName': 'image', 'type': 'image', 'role': 'source_image', 'required': False,
              'description': 'First-frame image (official bypass = true: unused). Cut out of the graph.',
              'omitWhenMissing': {'remove': ['2004', '5188', '5381', '3159', '5213'],
                                  'rewire': [{'from': ['3159', 0], 'to': ['3059', 0]}, {'from': ['5213', 0], 'to': ['5267', 0]}]}}],
     outputs=[{'nodeId': '5228', 'type': 'video', 'description': 'MP4 at width x height with the clip sound.'}],
     notes=['Image conditioning bypass = true in the official graph (PrimitiveBoolean 5088), so the LoadImage branch is cut.'])


# ---------- 2.3 Foley V2A (the LoRA's own API-format graph on HF) -> a sound take ----------
# Official file names: the HF graph says `ltx-2.3-foley-v4-best` (its README: the published file = step 500 =
# ltx-2.3-22b-lora-foley-v2a-1.0) and loads Gemma with the internal loader + a raw folder path; the pod has the
# 2.3 encoder the other 2.3 official graphs load with LTXAVTextEncoderLoader. Two `ArbitraryCode` nodes (round
# frames to 1+8k, trim) are replaced by the pod's ComfyMathExpression (same formula the official Dub-It graph uses)
# + the loader's frame cap the app sets; `VideoSave_LTX` (internal) by core SaveAudioMP3: the take is the SOUND.
def foley():
    g = json.loads((API.parent / 'foley.json').read_text())
    g['2']['inputs']['lora_name'] = 'ltx-2.3-22b-lora-foley-v2a-1.0.safetensors'
    g['3'] = {'class_type': 'LTXAVTextEncoderLoader', '_meta': {'title': 'Gemma (LTX-2.3)'},
              'inputs': {'text_encoder': 'comfy_gemma_3_12B_it.safetensors', 'ckpt_name': 'ltx-2.3-22b-dev.safetensors', 'device': 'default'}}
    g['6']['inputs']['video'] = ''
    g['7'] = {'class_type': 'ComfyMathExpression', '_meta': {'title': 'N = frames rounded down to 1+8k'},
              'inputs': {'expression': '(int((a - 1) / 8)) * 8 + 1', 'values.a': ['6', 1]}}
    del g['8']
    g['9']['inputs']['pixels'] = ['6', 0]
    g['11']['inputs']['frames_number'] = ['7', 1]
    # STG off (stg 0 on both guider parameter sets): the official STG 1.0 / block 29 perturbed pass crashes on this pod
    # (`'AttentionTensorContainer' object has no attribute 'shape'` — ComfyUI core vs the LTXVideo STG wrapper, smoke 1).
    # CFG 6 (audio) / 1 (video) and modality 3 stay official.
    g['14']['inputs']['stg'] = 0.0
    g['15']['inputs']['stg'] = 0.0
    del g['23']
    g['24'] = {'class_type': 'SaveAudioMP3', '_meta': {'title': 'the made sound (the take)'},
               'inputs': {'audio': ['22', 0], 'filename_prefix': 'storytown/ltx-foley', 'quality': 'V0'}}
    return g


tool('ltx-foley', title='LTX-2.3 Foley V2A (sound effects)', capability='video-to-sound-effects',
     official=f'{HF}/LTX-2.3-22b-LoRA-Foley-V2A/blob/main/ltx-2.3-foley-v2a.json', build=foley,
     description='A clip -> synchronized sound effects for what it shows (video frozen, only the audio latent denoised); '
                 'no speech, no music. Output = an MP3 (the sound take).',
     inputs=[{'nodeId': '6', 'fieldName': 'video', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip (its sound is ignored).'},
             {'nodeId': '6', 'fieldName': 'frame_load_cap', 'type': 'number', 'role': 'frames', 'required': False, 'description': 'Frames 1+8k (official 169 max).'},
             {'nodeId': '4', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': True, 'description': 'The visible sound sources (README: end with "No speech is present. No music is present.").'},
             {'nodeId': '19', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '24', 'type': 'audio', 'description': 'MP3 of the made sound, the clip\'s length.'}],
     promptTemplate='{scene}. No speech is present. No music is present.',
     notes=['30 steps, audio CFG 6, modality 3 (official). STG OFF (official 1.0, block 29): its pass crashes on the pod\'s ComfyUI core.',
            '24 fps load (force_rate).'])


# ---------- 2.5 Outpaint (official 2.5 graph: the 2.3 In/Outpaint IC-LoRA on the 2.5 distilled base) = "Reframe" ----------
# The 2.3 graph's smoke (768 px) left coloured seam bands where the new edges meet the shot; the 2.5 graph is the other
# official route. Prompt enhancer OFF (its switch's off path wired straight: the director's words reach the model, no
# gemma4_e2b rewrite; its PreviewAny goes too); the first-frame image branch is bypassed in the official graph (bypass = true) and is cut.
def outpaint25():
    g = load('outpaint25')
    g['5368']['inputs']['file'] = ''
    g['5408:2483']['inputs']['text'] = ['5404', 0]
    for k in ('5429', '5408:5610', '5408:5609', '5408:5608', '5408:5406', '2004', '5408:5188', '5409:5388', '5409:3159', '5413:5213'):
        g.pop(k)
    for n in g.values():
        for f, v in n['inputs'].items():
            if v == ['5409:3159', 0]: n['inputs'][f] = ['5409:3059', 0]
            if v == ['5413:5213', 0]: n['inputs'][f] = ['5413:5267', 0]
    dangling = [(k, f, v) for k, n in g.items() for f, v in n['inputs'].items() if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] not in g]
    assert not dangling, dangling
    g['5228']['inputs']['filename_prefix'] = 'storytown/ltx-reframe'
    return g


tool('ltx-outpaint-25', title='LTX-2.5 Outpaint (Reframe)', capability='video-outpaint',
     official=f'{OFFICIAL}/2.5/LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json', build=outpaint25,
     description='The clip padded to a new frame (target W x H) and the new area painted in: In/Outpaint IC-LoRA on the 2.5 '
                 'distilled base, two stages, the original pixels blended back.',
     inputs=[{'nodeId': '5368', 'fieldName': 'file', 'type': 'video', 'role': 'source_video', 'required': True, 'description': 'The clip.'},
             {'nodeId': '5404', 'fieldName': 'value', 'type': 'text', 'role': 'prompt', 'required': False, 'description': 'What the wider frame shows.'},
             {'nodeId': '5408:5399', 'fieldName': 'resize_type.shorter_size', 'type': 'number', 'role': 'short_side', 'required': False,
              'description': 'The clip scaled to this shorter side first (official 1024).'},
             {'nodeId': '9009', 'fieldName': 'value', 'type': 'number', 'role': 'width', 'required': False, 'description': 'New frame width (official 1920).'},
             {'nodeId': '9010', 'fieldName': 'value', 'type': 'number', 'role': 'height', 'required': False, 'description': 'New frame height (1088).'},
             {'nodeId': '5410:4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False, 'description': 'Seed.'}],
     outputs=[{'nodeId': '5228', 'type': 'video', 'description': 'MP4 at width x height with the clip sound.'}],
     notes=['Prompt enhancer off; image conditioning bypassed (official default).'])


def write(id, spec):
    g = spec['build']()
    d = OUT / id
    d.mkdir(parents=True, exist_ok=True)
    (d / 'workflow.json').write_text(json.dumps(g, indent=1) + '\n')
    man = {
        'id': id, 'capability': spec['capability'], 'title': spec['title'], 'workflowFile': f'{id}/workflow.json',
        'version': '1.0.0', 'description': spec['description'], 'officialRecipe': spec['official'],
        'inputs': spec['inputs'], 'outputs': spec['outputs'], 'notes': spec.get('notes', []),
        'models': models_of(g),
        **({'promptTemplate': spec['promptTemplate']} if spec.get('promptTemplate') else {}),
        **({'exrDir': spec['exrDir']} if spec.get('exrDir') else {}),
        **({'referenceImages': spec['referenceImages']} if spec.get('referenceImages') else {}),
        **({'experimental': True} if spec.get('experimental') else {}),
        'requiredNodes': [{'name': 'ComfyUI-LTXVideo', 'url': 'https://github.com/Lightricks/ComfyUI-LTXVideo'}]
                         + spec.get('extraNodes', []),
    }
    (d / 'manifest.json').write_text(json.dumps(man, indent=1, ensure_ascii=False) + '\n')
    print('built', id, len(g), 'nodes')


for id, spec in TOOLS.items():
    if not ONLY or id in ONLY:
        write(id, spec)
