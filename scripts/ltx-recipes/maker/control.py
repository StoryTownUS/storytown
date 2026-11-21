#!/usr/bin/env python3
"""Maker recipes, group "control": video-union-control, video-reimagine-combined, video-motion-track.
Brings each graph to Lightricks' official example workflow (owner rule 2026-11-14: "the default is how the
manufacturer says it is") and writes the manifest `settings` rows (contract: src/lib/maker-settings.ts).

Official sources (ComfyUI-LTXVideo example_workflows/2.5, node ids are theirs):
  U = LTX-2.5_ICLoRA_Union_Control_Distilled.json   M = LTX-2.5_ICLoRA_Motion_Track_Distilled.json
  docs: https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control
        https://docs.ltx.io/open-source-model/feature-guides/structural-control/motion-control

Idempotent (dict assignment / pop): re-running gives the same files. Runs BEFORE maker/common.py (modelBuild + cfg).
usage: python3 scripts/ltx-recipes/maker/control.py [workflows-dir]
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # noqa: E402  (same file style as the lead's pass)

ROOT = Path(__file__).resolve().parents[3]
WF = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'workflows'
POD = json.loads((ROOT / 'workflows' / 'ltx-pod-snapshot.json').read_text())['nodes']

U = 'LTX-2.5_ICLoRA_Union_Control_Distilled.json'
M = 'LTX-2.5_ICLoRA_Motion_Track_Distilled.json'
UDOC = 'https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control'
MDOC = 'https://docs.ltx.io/open-source-model/feature-guides/structural-control/motion-control'
VAE, AVAE = ['5004:5571', 0], ['5004:5570', 0]


def node(cls, title, **inputs):
    return {'inputs': inputs, 'class_type': cls, '_meta': {'title': title}}


def enhancer(title, prompt, clip, image=None):
    # U 9004 / 5546, M 5549 / 5546: TextGenerateLTX2Prompt widgets ['', 600, 'on', 0.01, 0, 1, 0, 1.15, seed, 0,
    # False, True]; sampling_mode.seed = the Input Parameters 'seed' widget (457289196), not the noise seed.
    n = node('TextGenerateLTX2Prompt', title, prompt=prompt, max_length=600, sampling_mode='on',
             **{'sampling_mode.temperature': 0.01, 'sampling_mode.top_k': 0, 'sampling_mode.top_p': 1,
                'sampling_mode.min_p': 0, 'sampling_mode.repetition_penalty': 1.15,
                'sampling_mode.seed': 457289196, 'sampling_mode.presence_penalty': 0},
             thinking=False, use_default_template=True, clip=clip)
    if image:
        n['inputs']['image'] = image
    return n


E2B_MODEL = {'file': 'gemma4_e2b_it_bf16.safetensors', 'folder': 'text_encoders',
             'url': 'https://huggingface.co/Comfy-Org/gemma-4/resolve/main/text_encoders/gemma4_e2b_it_bf16.safetensors',
             'sizeGB': 10.3, 'license': 'Gemma license (Google). Prompt Enhance model (docs: "from Comfy-Org/gemma-4, not the LTX-2.5 repo").'}
UPSCALER_MODEL = {'file': 'ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors', 'folder': 'latent_upscale_models',
                  'url': 'https://huggingface.co/Lightricks/LTX-2.5/blob/main/latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors',
                  'sizeGB': 1.0, 'license': 'Lightricks LTX-2.5. Stage 2 (LTXVLatentUpsampler x2).'}
ANNOTATOR_MODELS = [
    {'file': 'video_depth_anything_vits.pth', 'folder': 'videodepthanything',
     'url': 'https://huggingface.co/depth-anything/Video-Depth-Anything-Small/blob/main/video_depth_anything_vits.pth',
     'sizeGB': 0.12, 'license': 'Apache-2.0 (Video-Depth-Anything Small). Depth annotator; LoadVideoDepthAnythingModel downloads it to models/videodepthanything/ on first run if missing.'},
    {'file': 'yolox_l.onnx', 'folder': 'custom_nodes/comfyui_controlnet_aux/ckpts/yzd-v/DWPose',
     'url': 'https://huggingface.co/yzd-v/DWPose/blob/main/yolox_l.onnx',
     'sizeGB': 0.22, 'license': 'Apache-2.0 (DWPose). Pose annotator bbox detector; comfyui_controlnet_aux downloads it on first run if missing.'},
    {'file': 'dw-ll_ucoco_384_bs5.torchscript.pt', 'folder': 'custom_nodes/comfyui_controlnet_aux/ckpts/hr16/DWPose-TorchScript-BatchSize5',
     'url': 'https://huggingface.co/hr16/DWPose-TorchScript-BatchSize5/blob/main/dw-ll_ucoco_384_bs5.torchscript.pt',
     'sizeGB': 0.14, 'license': 'Apache-2.0 (DWPose). Pose estimator; comfyui_controlnet_aux downloads it on first run if missing.'},
]


def add_models(m, extra):
    have = {x['file'] for x in m['models']}
    m['models'] += [x for x in extra if x['file'] not in have]


def drop_models(m, files):
    m['models'] = [x for x in m['models'] if x['file'] not in files]


# ───────────────────────── shared: Union control path (U) ─────────────────────────
def union_path(g, model_src):
    """Control preprocessing, first frame, Prompt Enhance and stage 2 exactly as U. model_src = the IC-LoRA MODEL."""
    # DepthCrafter → official annotators (U "Reference Video" subgraph 8e57a082). All three read 5026 (544 short).
    for k in ('4980', '4990', '3336'):  # 4980/4990 DepthCrafter (not official); 3336 LTXVPreprocess: U has none
        g.pop(k, None)
    g['5060'] = node('LoadVideoDepthAnythingModel', 'Load Video Depth Anything (U 5060)', model='video_depth_anything_vits.pth')
    g['5061'] = node('VideoDepthAnythingProcess', 'Video Depth Anything (U 5061)', vda_model=['5060', 0],
                     images=['5026', 0], input_size=518, max_res=960, precision='fp32')
    g['5062'] = node('VideoDepthAnythingOutput', 'Depth → image, gray (U 5062)', depths=['5061', 0], colormap='gray')
    g['4991'] = node('CannyEdgePreprocessor', 'Canny edges (U 4991)', image=['5026', 0],
                     low_threshold=92, high_threshold=200, resolution=512)
    g['4986'] = node('DWPreprocessor', 'DWPose (U 4986)', image=['5026', 0], detect_hand='enable', detect_body='enable',
                     detect_face='enable', resolution=512, bbox_detector='yolox_l.onnx',
                     pose_estimator='dw-ll_ucoco_384_bs5.torchscript.pt', scale_stick_for_xinsr_cn='disable')
    # U picks the annotator by re-wiring by hand into 5028 (docs step 2); here two lazy ComfySwitchNodes do it
    # (object_info: on_false/on_true lazy:true → the unpicked annotators never run). Setting controlType writes them.
    g['9101'] = node('ComfySwitchNode', 'Control type: canny? (controlType setting)', switch=False,
                     on_false=['5062', 0], on_true=['4991', 0])
    g['9102'] = node('ComfySwitchNode', 'Control type: pose? (controlType setting)', switch=False,
                     on_false=['9101', 0], on_true=['4986', 0])
    g['5028']['inputs']['input'] = ['9102', 0]
    # U 5034: ComfyMathExpression 'a*32', a = LoRA latent_downscale_factor (ref0.5 card: 2 → multiple 64)
    g['5034'] = node('ComfyMathExpression', 'resize multiple (downscale x32) (U 5034)', expression='a*32',
                     **{'values.a': ['5011', 1]})
    g['5028']['inputs']['resize_type.multiple'] = ['5034', 1]

    # use image → bypass (U Input Parameters 5506 PrimitiveBoolean + 5019 ComfyNotNode). The app's image decides:
    # sent = used (official default use image = true); not sent = omitWhenMissing cuts the image nodes.
    g['5506'] = node('PrimitiveBoolean', 'use image input (U 5506; omitWhenMissing sets false)', value=True)
    g['5019'] = node('ComfyNotNode', 'Not (use image > bypass_i2v) (U 5019)', value=['5506', 0])
    # Picture strength routes through a Primitive: 3159 is cut when no image is sent (brief TRAP).
    g['S_imageStrength'] = node('PrimitiveFloat', 'Picture strength (imageStrength setting → 3159)', value=1.0)
    # U Preprocess 3159: LTXVImgToVideoInplace strength 1.0 on the 'resized image' (U 4990 = our 5035, longer 1536)
    g['3159'] = node('LTXVImgToVideoInplace', 'LTXV Img To Video Inplace (stage 1, U 3159)', vae=VAE,
                     image=['5035', 0], latent=['3059', 0], strength=['S_imageStrength', 0], bypass=['5019', 0])

    # Prompt Enhance (U Input Parameters): 9004 t2v / 5546 image enhancer → 5555 (use image) → 5556 (on/off) → 2483
    prompt = g['2483']['inputs']['text']
    g['5508'] = node('PrimitiveStringMultiline', 'Prompt (positive) (U 5508)',
                     value=prompt if isinstance(prompt, str) else g.get('5508', {}).get('inputs', {}).get('value', ''))
    g['5004:5605'] = node('CLIPLoader', 'Load CLIP - Text Enhancer (U 5605)', clip_name='gemma4_e2b_it_bf16.safetensors',
                          type='ltxv', device='default')
    g['9004'] = enhancer('Positive prompt (t2v) enhancer (U 9004)', ['5508', 0], ['5004:5605', 0])
    g['5546'] = enhancer('Positive prompt + image enhancer (U 5546)', ['5508', 0], ['5004:5605', 0], ['5035', 0])
    g['5555'] = node('ComfySwitchNode', 'enhancer: image or text (U 5555)', switch=['5506', 0],
                     on_false=['9004', 0], on_true=['5546', 0])
    g['5556'] = node('ComfySwitchNode', 'Prompt Enhance on/off (U 5556; enhancePrompt setting)', switch=False,
                     on_false=['5508', 0], on_true=['5555', 0])
    g['2483']['inputs']['text'] = ['5556', 0]
    g['5544'] = node('PreviewAny', 'Effective positive prompt (enhanced if enabled) (U 5544)', source=['5556', 0])
    g['2612']['inputs']['text'] = ''  # U 5509 'Prompt (negative)' = ''

    # Stage 2 (U subgraph cf7c664d "Upscale and re-sampler"), fed by LTXVCropGuides 5013 (= U 5549)
    g['5577'] = g.get('5577') or node('LatentUpscaleModelLoader', 'Load Latent Upscale Model (U 5604)',
                                      model_name='ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors')
    g['4975'] = node('LTXVLatentUpsampler', 'LTXV Latent Upsampler x2 (stage 2, U 4975)', samples=['5013', 2],
                     upscale_model=['5577', 0], vae=VAE)
    g['4970'] = node('LTXVImgToVideoInplace', 'LTXV Img To Video Inplace (stage 2, U 4970)', vae=VAE,
                     image=['5035', 0], latent=['4975', 0], strength=1.0, bypass=['5019', 0])
    g['4969'] = node('LTXVConcatAVLatent', 'LTXVConcatAVLatent (stage 2, U 4969: stage-1 audio)',
                     video_latent=['4970', 0], audio_latent=['4845', 1])
    g['4967'] = node('RandomNoise', 'RandomNoise (stage 2, U 4967)', noise_seed=42)
    # U 4976's own widget = euler_ancestral; the U 5517 instance also stores 'euler' (see report / manifest note)
    g['4976'] = node('KSamplerSelect', 'KSamplerSelect (stage 2, U 4976)', sampler_name='euler_ancestral')
    g['4985'] = node('ManualSigmas', 'ManualSigmas (stage 2, U 4985)', sigmas='0.909375, 0.725, 0.421875, 0.0')
    g['4964'] = node('CFGGuider', 'CFG Guider (stage 2, U 4964: cropped conditioning)', cfg=1, model=model_src,
                     positive=['5013', 0], negative=['5013', 1])
    g['4971'] = node('SamplerCustomAdvanced', 'SamplerCustomAdvanced (stage 2, U 4971)', noise=['4967', 0],
                     guider=['4964', 0], sampler=['4976', 0], sigmas=['4985', 0], latent_image=['4969', 0])
    g['4973'] = node('LTXVSeparateAVLatent', 'LTXVSeparateAVLatent (stage 2, U 4973)', av_latent=['4971', 0])
    g['4851']['inputs']['samples'] = ['4973', 0]   # U Decode: video from stage 2
    g['4848']['inputs']['samples'] = ['4973', 1]   # U Decode: audio from stage 2


IMAGE_OMIT = {
    'remove': ['2004', '5035', '3159', '4970', '5546'],
    'rewire': [{'from': ['3159', 0], 'to': ['3059', 0]},    # = 3159 with bypass true
               {'from': ['4970', 0], 'to': ['4975', 0]},    # = 4970 with bypass true
               {'from': ['5546', 0], 'to': ['9004', 0]}],   # no picture → the text enhancer
    'set': [{'nodeId': '5506', 'fieldName': 'value', 'value': False}],
}
NO_IMAGE_TEXT = ('NO IMAGE SENT: the runner deletes 2004/5035/3159/4970/5546, feeds 3059 / 4975 straight on (= both '
                 'LTXVImgToVideoInplace with bypass on) and sets use-image 5506 false (text-only enhancer) - there is no default image file.')

CONTROL_OPTIONS = [
    {'value': 'depth', 'label': 'Depth', 'writes': [{'nodeId': '9101', 'fieldName': 'switch', 'value': False},
                                                    {'nodeId': '9102', 'fieldName': 'switch', 'value': False}]},
    {'value': 'canny', 'label': 'Edges (Canny)', 'writes': [{'nodeId': '9101', 'fieldName': 'switch', 'value': True},
                                                             {'nodeId': '9102', 'fieldName': 'switch', 'value': False}]},
    {'value': 'pose', 'label': 'Pose (DWPose)', 'writes': [{'nodeId': '9101', 'fieldName': 'switch', 'value': False},
                                                            {'nodeId': '9102', 'fieldName': 'switch', 'value': True}]},
]


def union_settings(lora_doc_node):
    return [
        {'key': 'enhancePrompt', 'label': 'Prompt Enhance', 'makerDefault': False,
         'doc': f'{U} Input Parameters (5014) "enhance positive prompt" = off (switch 5556)',
         'targets': [{'nodeId': '5556', 'fieldName': 'switch'}],
         'note': 'Off by the maker. On: Gemma rewrites your words first; you see the exact words used.'},
        {'key': 'controlType', 'label': 'Control type', 'makerDefault': 'depth',
         'doc': f'{UDOC} ("Depth (Video Depth Anything) is wired by default"; Canny 4991 92/200, DWPose 4986)',
         'options': CONTROL_OPTIONS,
         'note': 'Depth for places and layers, Edges for hard shapes, Pose for people moving.'},
        {'key': 'imageStrength', 'label': 'Picture strength', 'makerDefault': 1.0, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{U} Preprocess node 3159 LTXVImgToVideoInplace (strength 1.0)',
         'targets': [{'nodeId': 'S_imageStrength', 'fieldName': 'value'}],
         'note': 'Only when you give a start picture. Stage 2 keeps the maker\'s 1.0.'},
        {'key': 'loraStrength', 'label': 'Control LoRA strength', 'makerDefault': 1.0, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{UDOC} (IC-LoRA strength: "loads at strength 1.0 ... 0.5-0.8 produces a softer guide"); {U} node {lora_doc_node}',
         'targets': [{'nodeId': '5011', 'fieldName': 'strength_model'}],
         'note': 'Lower = looser; the maker says 0.5-0.8 for a soft guide.'},
        {'key': 'guideStrength', 'label': 'Guide strength', 'makerDefault': 1.0, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{U} Preprocess node 5012 LTXAddVideoICLoRAGuide (strength 1)',
         'targets': [{'nodeId': '5012', 'fieldName': 'strength'}]},
        {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': '',
         'doc': f'{U} node 5509 "Prompt (negative)" = empty',
         'targets': [{'nodeId': '2612', 'fieldName': 'text'}]},
    ]


UNION_NOTES_COMMON = [
    'Stage 2 (U subgraph "Upscale and re-sampler"): LTXVCropGuides 5013 → LTXVLatentUpsampler 4975 (x2) → LTXVImgToVideoInplace 4970 (1.0, same picture/bypass as stage 1) → LTXVConcatAVLatent 4969 (stage-1 audio) → CFGGuider 4964 (cfg 1, cropped conditioning) + RandomNoise 4967 (42) + euler_ancestral 4976 + ManualSigmas 4985 "0.909375, 0.725, 0.421875, 0.0" → 4971 → 4973 → decode 4851/4848. The U 5517 instance also stores a sampler widget "euler"; the node itself (4976) says euler_ancestral, used here.',
    'Size: stage 1 = the annotator output scaled to a multiple of 32 x the LoRA downscale factor (ref0.5 = 2 → 64), center cover-crop (U 5028/5034); final = 2x. Depth: 544 short side, then Video Depth Anything caps the long side at 960 (max_res); Canny/Pose: 512 short side (resolution 512).',
    'Control type: U wires Depth by default and switches by re-wiring 5028 by hand; here two lazy switches (9101 canny?, 9102 pose?) pick it, set by the controlType setting. Only the picked annotator runs.',
    'No LTXVPreprocess (img_compression) in U, so none here.',
]


def build_union():
    d = WF / 'video-union-control'
    g = json.loads((d / 'workflow.json').read_text())
    m = json.loads((d / 'manifest.json').read_text())
    union_path(g, ['5011', 0])
    inp = {i['role']: i for i in m['inputs']}
    inp['control_video']['description'] = ('The control/source video. Its structure (depth, edges or pose: controlType setting) guides the render; '
                                           'size, length and fps follow it. Upload via /upload/image (type=input).')
    inp['reference_image']['description'] = ('Optional start picture (first frame, stage 1 and stage 2, strength 1.0 = U 3159/4970). Sent = used. '
                                             'For a different person, pass the control clip\'s first frame edited into the new person (same pose). ' + NO_IMAGE_TEXT)
    inp['reference_image']['omitWhenMissing'] = IMAGE_OMIT
    inp['prompt'].update(nodeId='5508', fieldName='value',
                         description='Positive prompt for the generated look (Prompt Enhance may rewrite it; the exact words are read back from 5544).')
    m['title'] = 'LTX-2.5 Union Control (depth/pose/edges)'
    m['description'] = ('LTX-2.5 IC-LoRA Union Control -- generate video guided by a structural control signal (depth, human pose, or edges) '
                        'extracted from a source clip, two stages (x2 upscale), as Lightricks\' official template. Local, $0.')
    m['outputs'] = [{'nodeId': '4852', 'type': 'video', 'description': 'Generated video (video+audio), stage 2 (2x stage 1), saved to output/storytown/... .mp4.'},
                    {'nodeId': '5544', 'type': 'text', 'description': 'The exact positive prompt the text encoder got (after Prompt Enhance).'}]
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'  # with a picture; no picture → the text enhancer (ltx2-t2v) runs
    m['settings'] = union_settings('5607 (LoRA strength 1)')
    add_models(m, [E2B_MODEL] + ANNOTATOR_MODELS)
    for x in m['models']:
        if x['file'] == UPSCALER_MODEL['file']:
            x['license'] = UPSCALER_MODEL['license']
    m['requiredNodes'] = REQ_UNION
    m['notes'] = [f'Built from Lightricks\' official {U} (ComfyUI-LTXVideo example_workflows/2.5) by scripts/ltx-recipes/maker/control.py.'] + UNION_NOTES_COMMON + [
        'enhancerSystemPrompt is ltx2-i2v when a picture is sent (5546 sees it); without a picture the text enhancer 9004 (ltx2-t2v) runs.',
        'The Union Control IC-LoRA is the LTX-2.3 file, as in the official 2.5 template (no 2.5-native one).']
    return d, g, m


REQ_UNION = [
    {'name': 'ComfyUI-LTXVideo', 'url': 'https://github.com/Lightricks/ComfyUI-LTXVideo'},
    {'name': 'ComfyUI-Video-Depth-Anything', 'url': 'https://github.com/yuvraj108c/ComfyUI-Video-Depth-Anything'},
    {'name': 'comfyui_controlnet_aux', 'url': 'https://github.com/Fannovel16/comfyui_controlnet_aux'},
    {'name': 'ComfyMath', 'url': 'https://github.com/evanspearman/ComfyMath'},
]


def build_reimagine():
    d = WF / 'video-reimagine-combined'
    g = json.loads((d / 'workflow.json').read_text())
    m = json.loads((d / 'manifest.json').read_text())
    # Motion-Track LoRA 6011 + its guide 6012 + tracks 6031: not an official combination (LoRA at 1.0, guide 0).
    for k in ('6011', '6012', '6031'):
        g.pop(k, None)
    # 5012 → the official plain LTXAddVideoICLoRAGuide (U 5012: frame_idx 0, strength 1, no attention_strength)
    g['5012']['class_type'] = 'LTXAddVideoICLoRAGuide'
    g['5012']['inputs'].pop('attention_strength', None)
    g['5012']['_meta']['title'] = 'Add Video IC-LoRA Guide (structure, U 5012)'
    g['4528']['inputs']['video_latent'] = ['5012', 2]
    g['4828']['inputs'].update(model=['5011', 0], positive=['5012', 0], negative=['5012', 1])
    g['5013']['inputs'].update(positive=['5012', 0], negative=['5012', 1])
    union_path(g, ['5011', 0])
    inp = {i['role']: i for i in m['inputs']}
    inp['source_video']['description'] = ('The source performance clip. Its structure (depth, edges or pose: controlType setting) guides the render; '
                                          'size and length follow it. Upload via /upload/image (type=input, mp4 accepted, bare filename).')
    inp['prompt'].update(nodeId='5508', fieldName='value', description='Positive prompt: who/what the performer becomes.')
    inp['reference_image']['description'] = ('Optional reference picture (\'who to become\'), first frame of stage 1 and 2 at strength 1.0 (U 3159/4970). Sent = used. '
                                             'What works: the clip\'s first frame edited into the new person (same pose). ' + NO_IMAGE_TEXT)
    inp['reference_image']['omitWhenMissing'] = IMAGE_OMIT
    inp['structure_strength']['description'] = ('Structure guide strength (5012.strength). SUPERSEDED: the guideStrength setting writes the same input '
                                                'after the roles, so send setting:guideStrength instead.')
    dead = 'DEAD (node {} removed 2026-11-14: the Motion-Track LoRA is not an official combination). submitWorkflowGraph skips a role whose node is missing; the app should stop sending it.'
    inp['motion_strength']['description'] = dead.format('6012')
    inp['motion_tracks']['description'] = dead.format('6031')
    m['title'] = 'LTX-2.5 Reimagine (Union Control structure)'
    m['description'] = ('LTX-2.5 Reimagine -- the official Union Control recipe (depth / edges / pose from the source performance clip, '
                        'optional who-to-become picture, two stages x2) for \'film actors -> reimagine the shot\'. Local, $0. '
                        'The documented look-still + driving-clip tool is Motion Transfer (LTX-2.5_ICLoRA_Motion_Transfer_Distilled.json), not published by Lightricks yet.')
    m['outputs'] = [{'nodeId': '4852', 'type': 'video', 'description': 'Generated video with audio (stage 2, 2x stage 1), saved to output/storytown/video-reimagine-combined_NNNNN_.mp4.'},
                    {'nodeId': '5544', 'type': 'text', 'description': 'The exact positive prompt the text encoder got (after Prompt Enhance).'}]
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    m['settings'] = union_settings('5607 (LoRA strength 1)')
    drop_models(m, {'ltx-2.3-22b-ic-lora-motion-track-control-ref0.5.safetensors'})
    add_models(m, [UPSCALER_MODEL, E2B_MODEL] + ANNOTATOR_MODELS)
    m['requiredNodes'] = REQ_UNION
    m['notes'] = [f'= Lightricks\' official {U} (union path built by scripts/ltx-recipes/maker/control.py, same as video-union-control) on the source performance clip.'] + UNION_NOTES_COMMON + [
        'REMOVED 2026-11-14: the Motion-Track IC-LoRA 6011 (loaded at 1.0 while its guide 6012 was 0 = weights changed for nothing) and its guide/tracks 6012/6031. Not an official combination. Roles motion_strength / motion_tracks are dead (kept so old callers do not break; their node is gone, so they are skipped).',
        'The documented tool for "a look still + a driving clip" is Motion Transfer (LTX-2.5_ICLoRA_Motion_Transfer_Distilled.json, named on https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility). Lightricks has NOT published it (ComfyUI-LTXVideo master tree + HF Lightricks models checked 2026-11-14), so it is not built here.',
        'Lips control is not included (no LTX-2.5 Dub-It IC-LoRA for this path; see video-lipsync-ltx25).']
    m['officialRecipeNote'] = 'Official Union Control template, unchanged in structure; only the app\'s inputs differ (source performance clip + optional who-to-become picture).'
    return d, g, m


def build_motion_track():
    d = WF / 'video-motion-track'
    g = json.loads((d / 'workflow.json').read_text())
    m = json.loads((d / 'manifest.json').read_text())
    for k in ('5018', '3336', '5050'):  # 5018 longer-1536 + 3336 LTXVPreprocess: not in M; 5050 = dup of 5054
        g.pop(k, None)
    # M Input Parameters: LoadImage → 4990 'scale shorter dimension' 544 → 5562 'scale to multiple' (5563 a*32)
    g['5049']['inputs']['input'] = ['2004', 0]
    g['5049']['_meta']['title'] = 'Resize Image/Mask (shorter side 544, M 4990)'
    g['5056'] = node('ComfyMathExpression', 'latent multiple (M 5563: a*32)', expression='a*32', **{'values.a': ['5011', 1]})
    g['5053'] = node('ResizeImageMaskNode', 'round to a latent multiple (M 5562) = the picture + track canvas',
                     input=['5049', 0], scale_method='lanczos',
                     **{'resize_type': 'scale to multiple', 'resize_type.multiple': ['5056', 1]})
    g['5054'] = node('GetImageSize', 'Get Image Size (canvas = render size, M 9011)', image=['5053', 0])
    g['5040'] = node('LTXVSparseTrackEditor', 'LTX Sparse Track Editor (M 9004; app sends points_store)',
                     image=['5053', 0], points_store='[]', coordinates='[]', points_to_sample=['5044', 0])
    g['5034'] = node('LTXVDrawTracks', 'draw the motion tracks (M 9012)', tracks=['5040', 0],
                     width=['5054', 0], height=['5054', 1])
    g['5012']['inputs']['image'] = ['5034', 0]      # M 5012.image ← 9012 directly
    g['3059']['inputs'].update(width=['5054', 0], height=['5054', 1])
    # M Preprocess 3159: LTXVImgToVideoInplace 0.7 on the resized picture (bypass = not use-image = false)
    g['3159'] = node('LTXVImgToVideoInplace', 'LTXV Img To Video Inplace (M 3159)', vae=VAE, image=['5053', 0],
                     latent=['3059', 0], strength=0.7, bypass=False)
    g['5051'] = node('CreateVideo', 'tracks preview (M 9013)', images=['5034', 0], fps=['5045', 0], bit_depth=8, color_space='sRGB')
    g['5052']['_meta']['title'] = 'Save tracks preview (M 9006)'
    # Prompt Enhance (M Input Parameters): use image is always on here (the picture is required), so M 5555 always
    # picks 5546; 5549 (t2v) + 5555 skipped. M's 5546 has NO image link (official file), so it runs the T2V system prompt.
    prompt = g['2483']['inputs']['text']
    g['5508'] = node('PrimitiveStringMultiline', 'Prompt (positive) (M 5508)',
                     value=prompt if isinstance(prompt, str) else g.get('5508', {}).get('inputs', {}).get('value', ''))
    g['5004:5604'] = node('CLIPLoader', 'Load CLIP - Text Enhancer (M 5604)', clip_name='gemma4_e2b_it_bf16.safetensors',
                          type='ltxv', device='default')
    g['5546'] = enhancer('Positive prompt + image enhancer (M 5546; no image link, as the official)', ['5508', 0], ['5004:5604', 0])
    g['5556'] = node('ComfySwitchNode', 'Prompt Enhance on/off (M 5556; enhancePrompt setting)', switch=True,
                     on_false=['5508', 0], on_true=['5546', 0])
    g['2483']['inputs']['text'] = ['5556', 0]
    g['5544'] = node('PreviewAny', 'Effective positive prompt (enhanced if enabled) (M 5544)', source=['5556', 0])
    g['2612']['inputs']['text'] = ''  # M 5509 = ''

    I = lambda nid, f, typ, role, desc, req=False: {'nodeId': nid, 'fieldName': f, 'type': typ, 'role': role, 'description': desc, 'required': req}
    m['inputs'] = [
        I('2004', 'image', 'image', 'source_image', 'The first picture (picture-to-video). Resized like the official: shorter side 544, then cover-cropped to the latent multiple; the tracks are drawn on that canvas.', True),
        I('5508', 'value', 'text', 'prompt', 'Positive prompt: the subject and look (the motion comes from the tracks). Prompt Enhance may rewrite it; exact words read back from 5544.', True),
        I('5040', 'points_store', 'text', 'motion_tracks',
          'Motion tracks as JSON: a list of splines, each a list of control points [[{"x":px,"y":px},...],...] in pixels of the '
          'canvas (the picture after shorter side 544 + cover-crop to the latent multiple; = GetImageSize 5054). The node re-interpolates each '
          'spline (Catmull-Rom; 2 points = straight line) to points_to_sample = frame count. "[]" = no tracks (blank guide).'),
        I('5044', 'value', 'number', 'length', 'Number of frames (8n+1; official = 1 + floor(fps x seconds / 8) x 8). Default 121 (5 s @ 24 fps).'),
        I('4832', 'noise_seed', 'number', 'seed', 'Seed.'),
    ]
    m['outputs'] = [
        {'nodeId': '4852', 'type': 'video', 'description': 'Generated video (video+audio). PRIMARY OUTPUT.'},
        {'nodeId': '5052', 'type': 'video', 'description': 'Tracks preview (the drawn guide video, official "tracks_preview" M 9013/9006): check the motion before a long run.'},
        {'nodeId': '5544', 'type': 'text', 'description': 'The exact positive prompt the text encoder got (after Prompt Enhance).'},
    ]
    m['description'] = ('LTX-2.5 IC-LoRA Motion Track -- picture-to-video whose motion follows sparse tracks drawn on the picture '
                        '(official single-stage distilled template). Provide the first picture + prompt + tracks. Local, $0.')
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'  # M's image enhancer 5546 has no image link → T2V system prompt (nodes_textgen.py)
    m['settings'] = [
        {'key': 'enhancePrompt', 'label': 'Prompt Enhance', 'makerDefault': True,
         'doc': f'{M} Input Parameters (5014) "enhance positive prompt" = on (switch 5556)',
         'targets': [{'nodeId': '5556', 'fieldName': 'switch'}],
         'note': 'On by the maker (the docs call it optional). You see the exact words used.'},
        {'key': 'imageStrength', 'label': 'Picture strength', 'makerDefault': 0.7, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{M} Preprocess node 3159 LTXVImgToVideoInplace (strength 0.7)',
         'targets': [{'nodeId': '3159', 'fieldName': 'strength'}]},
        {'key': 'loraStrength', 'label': 'Motion LoRA strength', 'makerDefault': 1.0, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{MDOC} ("loads the Motion Control IC-LoRA at strength 1.0"); {M} node 5606',
         'targets': [{'nodeId': '5011', 'fieldName': 'strength_model'}],
         'note': 'Lower = more freedom, looser tracks.'},
        {'key': 'guideStrength', 'label': 'Track strength', 'makerDefault': 1.0, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{M} Preprocess node 5012 LTXAddVideoICLoRAGuide (strength 1)',
         'targets': [{'nodeId': '5012', 'fieldName': 'strength'}]},
        {'key': 'fps', 'label': 'Frames per second', 'makerDefault': 24,
         'doc': f'{M} node 9007 "fps (frames per second)" = 24',
         'targets': [{'nodeId': '5045', 'fieldName': 'value'}],
         'note': 'Change the frame count (length) with it: frames = 1 + floor(fps x seconds / 8) x 8.'},
        {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': '',
         'doc': f'{M} node 5509 "Prompt (negative)" = empty',
         'targets': [{'nodeId': '2612', 'fieldName': 'text'}]},
    ]
    add_models(m, [E2B_MODEL])
    for x in m['models']:
        if 'motion-track' in x['file']:
            x['url'] = 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Motion-Track-Control/blob/main/ltx-2.3-22b-ic-lora-motion-track-control-ref0.5.safetensors'
    m['requiredNodes'] = [{'name': 'ComfyUI-LTXVideo', 'url': 'https://github.com/Lightricks/ComfyUI-LTXVideo'},
                          {'name': 'ComfyMath', 'url': 'https://github.com/evanspearman/ComfyMath'}]
    m['notes'] = [
        f'Built from Lightricks\' official {M} by scripts/ltx-recipes/maker/control.py. Picture-to-video, single stage (docs: no spatial upscaler).',
        'Size: the picture\'s shorter side → 544 (round), then "scale to multiple" 32 x the LoRA downscale factor (ref0.5 = 2 → 64), center cover-crop. That canvas is the render size, the track canvas and the first frame (M 4990/5562/9011).',
        'First frame: LTXVImgToVideoInplace 0.7 (M 3159). No LTXVPreprocess in M, so none here.',
        'Prompt Enhance: M\'s image enhancer 5546 has no image link in the official file, so it runs the T2V system prompt (enhancerSystemPrompt ltx2-t2v). Linking 5546.image ← 5053 would make it the I2V one; not done (not official).',
        'fps/frame_rate: LTXVConditioning and CreateVideo take the FLOAT fps (5045); CM_FloatToInt 5024 feeds LTXVEmptyLatentAudio.',
    ]
    return d, g, m


def check(name, g, m):
    bad = []
    for nid, n in g.items():
        if n['class_type'] not in POD:
            bad.append(f'{nid}: class {n["class_type"]} not on the pod')
        for f, v in n['inputs'].items():
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] not in g:
                bad.append(f'{nid}.{f} → missing {v[0]}')
    cuttable = {x for i in m['inputs'] for x in (i.get('omitWhenMissing') or {}).get('remove', [])}
    for s in m.get('settings', []):
        for t in (s.get('targets') or []) + [w for o in s.get('options') or [] for w in o.get('writes') or []]:
            if t['nodeId'] not in g:
                bad.append(f'setting {s["key"]} → missing node {t["nodeId"]}')
            if t['nodeId'] in cuttable:
                bad.append(f'setting {s["key"]} → node {t["nodeId"]} can be cut by omitWhenMissing')
        for t in s.get('targets') or []:
            cur = g.get(t['nodeId'], {}).get('inputs', {}).get(t['fieldName'])
            if cur != s['makerDefault']:
                bad.append(f'setting {s["key"]}: graph {t["nodeId"]}.{t["fieldName"]}={cur!r} != makerDefault {s["makerDefault"]!r}')
    # the no-image cut must leave no dangling link
    for i in m['inputs']:
        om = i.get('omitWhenMissing')
        if not om:
            continue
        h = json.loads(json.dumps(g))
        rw = {(r['from'][0], r['from'][1]): r['to'] for r in om.get('rewire', [])}
        for k in om['remove']:
            h.pop(k, None)
        for nid, n in h.items():
            for f, v in n['inputs'].items():
                if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str):
                    if (v[0], v[1]) in rw:
                        continue
                    if v[0] not in h:
                        bad.append(f'no {i["role"]}: {nid}.{f} → removed {v[0]}')
        for s in om.get('set', []):
            if s['nodeId'] not in h:
                bad.append(f'omit set → missing {s["nodeId"]}')
    if bad:
        raise SystemExit(f'{name}:\n  ' + '\n  '.join(bad))


def main():
    for build in (build_union, build_reimagine, build_motion_track):
        d, g, m = build()
        check(d.name, g, m)
        save(d / 'workflow.json', g)
        save(d / 'manifest.json', m)
        print(f'{d.name:28} {len(g)} nodes, {len(m.get("settings", []))} settings')


if __name__ == '__main__':
    main()
