#!/usr/bin/env python3
"""Maker recipes, group "core" (job maker-recipes, 2026-11-14): the LTX-2.5 T2V / I2V / FLF / two-stage / A2V / T2A
recipes + the 2.5 LoRA recipes + the new LTX-2.3 T2A Foley recipe, made to run the manufacturer's documented graph and
to expose every documented setting at the maker's default (owner rule, handoffs/OWNER-RULE-maker-recipes.md;
contract src/lib/maker-settings.ts).

Idempotent: only assignments / pops; re-running gives the same files. Order: build.py -> THIS -> common.py (the lead's
modelBuild + cfg pass). build.py rewrites the ltx-* folders from scratch, so re-run this after it.
Official sources (ltxoff = ~/.hermes/profiles/headdev/cache/scratch/ltxoff):
  T2V  = ComfyUI template video_ltx2_5_t2v.json  (docs usage-guides/text-to-video names it; two-stage)
  I2V  = ComfyUI template video_ltx2_5_i2v.json  (docs usage-guides/image-to-video; two-stage)
  FLF  = ComfyUI template video_ltx2_5_flf2v.json (single-stage)
  2ST  = example_workflows/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json ("Advanced two-stage" row of the docs)
  1ST  = example_workflows/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json (the "fast draft" recipes, Cinemagraph)
  A2V  = example_workflows/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json (lip-sync)
  T2A  = example_workflows/2.5/LTX-2.5_T2A_Single_Stage_Distilled.json
  T2A3 = example_workflows/2.3/LTX-2.3_T2A_Single_Stage_Distilled.json + the Foley V2A LoRA (docs: Text-to-Audio Foley)
usage: python3 scripts/ltx-recipes/maker/core.py
"""
import copy, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # the lead's writer: keeps each file's indent + ascii style

ROOT = Path(__file__).resolve().parents[3]
WF = ROOT / 'workflows'
SNAP = set(json.loads((WF / 'ltx-pod-snapshot.json').read_text())['nodes'])

DOCS = 'https://docs.ltx.io/open-source-model'
T2V = f'{DOCS}/usage-guides/text-to-video + ComfyUI template video_ltx2_5_t2v.json'
I2V = f'{DOCS}/usage-guides/image-to-video + ComfyUI template video_ltx2_5_i2v.json'
FLF = f'{DOCS}/usage-guides/image-to-video (First-Frame / Last-Frame) + ComfyUI template video_ltx2_5_flf2v.json'
EX = 'https://github.com/Lightricks/ComfyUI-LTXVideo/blob/master/example_workflows'
ST2 = f'{EX}/2.5/LTX-2.5_T2V_I2V_Two_Stage_Distilled.json'
ST1 = f'{EX}/2.5/LTX-2.5_T2V_I2V_Single_Stage_Distilled.json'
A2V = f'{EX}/2.5/LTX-2.5_A2V_Two_Stage_Distilled.json'
T2A = f'{EX}/2.5/LTX-2.5_T2A_Single_Stage_Distilled.json'
T2A3 = f'{EX}/2.3/LTX-2.3_T2A_Single_Stage_Distilled.json'
HF = 'https://huggingface.co/Lightricks'
CINE, SLOW = f'{HF}/LTX-2.5-22b-LoRA-Cinemagraph', f'{HF}/LTX-2.5-22b-LoRA-Slow-Motion-Control'
INGR, L2R = f'{HF}/LTX-2.5-22b-IC-LoRA-Ingredients', f'{HF}/LTX-2.5-22b-IC-LoRA-Layout-To-Render'
FOLEY = f'{HF}/LTX-2.3-22b-LoRA-Foley-V2A'

TPL_NEG = 'pc game, console game, video game, cartoon, childish, ugly'   # template t2v 373 / i2v 373, T2A3 2612
# flf2v template node 217 (verbatim; it names the template's demo scene)
FLF_NEG = ('blurry, out of focus, overexposed, underexposed, low contrast, washed out colors, excessive noise, grainy texture, poor lighting, flickering, motion blur, distorted proportions, unnatural skin tones, deformed facial features, asymmetrical face, missing facial features, extra limbs, disfigured hands, wrong hand count, artifacts around text, unreadable text on shirt or hat, incorrect lettering on cap (“PNTR”), incorrect t-shirt slogan (“JUST DO IT”), missing microphone, misplaced microphone, inconsistent perspective, camera shake, incorrect depth of field, background too sharp, background clutter, distracting reflections, harsh shadows, inconsistent lighting direction, color banding, cartoonish rendering, 3D CGI look, unrealistic materials, uncanny valley effect, incorrect ethnicity, wrong gender, exaggerated expressions, smiling, laughing, exaggerated sadness, wrong gaze direction, eyes looking at camera, mismatched lip sync, silent or muted audio, distorted voice, robotic voice, echo, background noise, off-sync audio, missing sniff sounds, incorrect dialogue, added dialogue, repetitive speech, jittery movement, awkward pauses, incorrect timing, unnatural transitions, inconsistent framing, tilted camera, missing door or shelves, missing shallow depth of field, flat lighting, inconsistent tone, cinematic oversaturation, stylized filters, or AI artifacts.')
FOLEY_NEG = ('music, melody, song, singing, vocals, score, soundtrack, beat, rhythm bed, instrumental backing, speech, dialogue, '
             'talking, narration, tinny, thin, harsh, clipped, distorted, low bitrate')   # Foley card + docs feature guide
NO_FILE = 'NO_DEFAULT__app_must_send_or_omit.png'

# TextGenerateLTX2Prompt sampling: templates (node 380 / 247: 0.7, 64, 0.95, 0.05, 1.15, seed 0) vs examples (0.01 …)
TPL_SAMPLING = {'sampling_mode': 'on', 'sampling_mode.temperature': 0.7, 'sampling_mode.top_k': 64, 'sampling_mode.top_p': 0.95,
                'sampling_mode.min_p': 0.05, 'sampling_mode.repetition_penalty': 1.15, 'sampling_mode.seed': 0,
                'sampling_mode.presence_penalty': 0}
EX_SAMPLING = {'sampling_mode': 'on', 'sampling_mode.temperature': 0.01, 'sampling_mode.top_k': 0, 'sampling_mode.top_p': 1,
               'sampling_mode.min_p': 0, 'sampling_mode.repetition_penalty': 1.15, 'sampling_mode.seed': 457289196,
               'sampling_mode.presence_penalty': 0}
EX_NOTE = 'the example JSON samples at temperature 0.01 / top_k 0 / top_p 1 / min_p 0'

M_E2B = {'file': 'gemma4_e2b_it_bf16.safetensors', 'folder': 'text_encoders', 'url': 'https://huggingface.co/Comfy-Org/gemma-4',
         'sizeGB': 10.3, 'license': 'Gemma license (Google)'}
M_UPS = {'file': 'ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors', 'folder': 'latent_upscale_models',
         'url': 'https://huggingface.co/Lightricks/LTX-2.5', 'sizeGB': 0.5, 'license': 'LTX-2.5 open-weights license (Lightricks)'}


# ---------------------------------------------------------------- helpers
def node(cls, inputs, title):
    return {'class_type': cls, 'inputs': inputs, '_meta': {'title': title}}


def load(folder):
    d = WF / folder
    return json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())


def put(folder, g, m):
    check(folder, g, m)
    save(WF / folder / 'workflow.json', g)
    save(WF / folder / 'manifest.json', m)
    print(f'{folder:30} ok  settings={[s["key"] for s in m.get("settings", [])]}')


def rows(m, *new):
    """Upsert settings rows by key (keeps rows other passes wrote, e.g. the lead's modelBuild / cfg)."""
    cur = m.setdefault('settings', [])
    for r in new:
        r = {k: v for k, v in r.items() if v is not None}
        i = next((i for i, s in enumerate(cur) if s['key'] == r['key']), None)
        if i is None:
            cur.append(r)
        else:
            cur[i] = r


def add_model(m, entry):
    if not any(x['file'] == entry['file'] for x in m.setdefault('models', [])):
        m['models'].append(dict(entry))


def role(m, r):
    return next(i for i in m['inputs'] if i.get('role') == r)


def set_role(m, r, node_id, field, desc, typ='number'):
    """Point role `r` at node_id.field (role name kept; added when the recipe had none)."""
    hit = [i for i in m['inputs'] if i.get('role') == r]
    if hit:
        hit[0].update(nodeId=node_id, fieldName=field, description=desc)
    else:
        m['inputs'].append({'nodeId': node_id, 'fieldName': field, 'role': r, 'type': typ, 'required': False, 'description': desc})


def prim(g, nid, cls, value, title, feeds):
    """A small Primitive that a setting can target and that can never be cut (brief TRAP: settings run after the cut)."""
    g[nid] = node(cls, {'value': value}, title)
    for n, f in feeds:
        g[n]['inputs'][f] = [nid, 0]


def final_size(g, m, latent, w, h, src):
    """Two-stage: the app sends the FINAL W x H; stage 1 = a/2 inside the graph (template t2v/i2v nodes 372/360 ->
    ComfyMathExpression 353/355 "a/2" -> EmptyLTXVLatentVideo). Final must be /64 so stage 1 is /32."""
    g['372'] = node('PrimitiveInt', {'value': w}, 'Width (final output)')
    g['360'] = node('PrimitiveInt', {'value': h}, 'Height (final output)')
    g['353'] = node('ComfyMathExpression', {'expression': 'a/2', 'values.a': ['372', 0]}, 'stage-1 width = a/2')
    g['355'] = node('ComfyMathExpression', {'expression': 'a/2', 'values.a': ['360', 0]}, 'stage-1 height = a/2')
    g[latent]['inputs']['width'], g[latent]['inputs']['height'] = ['353', 1], ['355', 1]
    set_role(m, 'width', '372', 'value', f'FINAL width (what comes out). Multiple of 64: stage 1 = width/2 inside the graph ({src}).')
    set_role(m, 'height', '360', 'value', f'FINAL height (what comes out). Multiple of 64: stage 1 = height/2 inside the graph ({src}).')


def enh_row(target, default, doc, note):
    return {'key': 'enhancePrompt', 'label': 'Prompt Enhance', 'makerDefault': default, 'doc': doc,
            'targets': [{'nodeId': target, 'fieldName': 'switch'}], 'note': note}


def strength_row(targets, default, doc, note=None):
    return {'key': 'imageStrength', 'label': 'Picture strength', 'makerDefault': default, 'min': 0, 'max': 1, 'step': 0.05,
            'doc': doc, 'targets': [{'nodeId': t, 'fieldName': f} for t, f in targets],
            'note': note or 'How tightly the video holds your picture. Lower = more motion, less likeness.'}


def comp_row(targets, doc):
    return {'key': 'imageCompression', 'label': 'Picture compression', 'makerDefault': 18, 'min': 0, 'max': 100, 'step': 1,
            'doc': doc, 'targets': [{'nodeId': t, 'fieldName': f} for t, f in targets],
            'note': 'A little compression on the picture so it moves like video. 0 = none.'}


def fps_row(target, doc, options=(24, 25, 30), note='24 = cinematic, 25 = standard, 30 = smoother motion (docs).'):
    return {'key': 'fps', 'label': 'Frame rate', 'makerDefault': 24, 'doc': doc,
            'options': [{'value': v, 'label': f'{v} fps'} for v in options],
            'targets': [{'nodeId': target, 'fieldName': 'value'}], 'note': note}


def neg_row(target, field, default, doc, note=None):
    return {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': default, 'doc': doc,
            'targets': [{'nodeId': target, 'fieldName': field}], 'note': note}


def lora_row(target, default, doc, lo=None, hi=None, note=None):
    return {'key': 'loraStrength', 'label': 'LoRA strength', 'makerDefault': default, 'min': lo, 'max': hi, 'step': 0.05,
            'doc': doc, 'targets': [{'nodeId': target, 'fieldName': 'strength_model'}], 'note': note}


def check(folder, g, m):
    """Loud: unknown class, dangling link, a setting target missing (also after every omitWhenMissing cut)."""
    for nid, n in g.items():
        assert n['class_type'] in SNAP, f'{folder}: {nid} {n["class_type"]} is not on the pod'
    links(folder, g)
    def targets_ok(h, when):
        for s in m.get('settings', []):
            ws = list(s.get('targets', [])) + [w for o in s.get('options', []) for w in o.get('writes', [])]
            for t in ws:
                assert t['nodeId'] in h, f'{folder}: setting {s["key"]} -> {t["nodeId"]} missing {when}'
                assert t['fieldName'] in h[t['nodeId']]['inputs'], f'{folder}: {s["key"]} -> {t["nodeId"]}.{t["fieldName"]} not an input'
            assert s['makerDefault'] == h[s['targets'][0]['nodeId']]['inputs'][s['targets'][0]['fieldName']] if s.get('targets') else True, \
                f'{folder}: {s["key"]} makerDefault != graph value'
    targets_ok(g, 'in the graph')
    for i in m['inputs']:
        assert i['nodeId'] in g and (i['fieldName'] in g[i['nodeId']]['inputs'] or i['type'] in ('image', 'video', 'audio')), \
            f'{folder}: input {i.get("role")} -> {i["nodeId"]}.{i["fieldName"]} missing'
        o = i.get('omitWhenMissing')
        if not o:
            continue
        h = copy.deepcopy(g)
        for r in o['remove']:
            h.pop(r, None)
        rw = {(a['from'][0], a['from'][1]): a['to'] for a in o.get('rewire', [])}
        for n in h.values():
            for k, v in n['inputs'].items():
                if isinstance(v, list) and len(v) == 2 and tuple(v) in rw:
                    n['inputs'][k] = list(rw[tuple(v)])
        links(f'{folder} (no {i.get("role")})', h)
        targets_ok(h, f'after the {i.get("role")} cut')
    epn = m.get('effectivePromptNode')
    if epn:
        assert g[epn]['class_type'] == 'PreviewAny', f'{folder}: effectivePromptNode {epn} is not a PreviewAny'


def links(folder, g):
    for nid, n in g.items():
        for k, v in n['inputs'].items():
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int):
                assert v[0] in g, f'{folder}: {nid}.{k} -> {v[0]} dangling'


# ---------------------------------------------------------------- 1. T2V / I2V: two-stage like the templates
def drafts():
    """The current single-stage graphs live on as their own "fast draft" recipes (1ST example graph)."""
    for src, dst, sfx_title in (('text-image-to-video', 'text-image-to-video-draft', 'Text/Image-to-Video'),
                                ('image-to-video', 'image-to-video-draft', 'Image-to-Video')):
        d = WF / dst
        if not d.exists():
            g, m = load(src)
            assert '4975' not in g, f'{src} is already two-stage: restore its single-stage graph before making {dst}'
            d.mkdir()
            for f in ('workflow.json', 'manifest.json'):
                (d / f).write_text((WF / src / f).read_text())
        g, m = load(dst)
        m['id'] = m['id'].removesuffix('-draft') + '-draft'
        m['workflowFile'] = f'{dst}/workflow.json'
        m['title'] = f'LTX-2.5 {sfx_title} — fast draft (single stage)'
        m['officialRecipe'] = ST1
        g['2004']['inputs']['image'] = NO_FILE
        g['4852']['inputs']['filename_prefix'] = f'storytown/{dst}'
        prim(g, 'S_imageStrength', 'PrimitiveFloat', 0.7, 'Picture strength (setting)', [('5514:3159', 'strength')])
        prim(g, 'S_imageCompression', 'PrimitiveInt', 18, 'Picture compression (setting)', [('5514:3336', 'img_compression')])
        g['5014:5556']['inputs']['switch'] = True          # 1ST: Input Parameters "cond" = True (converted API: switch True)
        g['5509']['inputs']['value'] = ''                  # 1ST: negative ''
        m['effectivePromptNode'] = '5544'
        m['enhancerSystemPrompt'] = 'ltx2-i2v' if dst.startswith('image') else 'ltx2-t2v'
        rows(m, enh_row('5014:5556', True, f'{ST1} (Input Parameters: enhance = on, temperature 0.01)',
                        'Rewrites your words into a fuller prompt before the model reads it; you see what it wrote.'),
             strength_row([('S_imageStrength', 'value')], 0.7, f'{ST1} (LTXVImgToVideoInplace 3159, strength 0.7)'),
             comp_row([('S_imageCompression', 'value')], f'{ST1} (LTXVPreprocess 3336, 18)'),
             fps_row('5511', f'{ST1} (fps 24); {DOCS}/usage-guides/text-to-video'),
             neg_row('5509', 'value', '', f'{ST1} (negative prompt "")'))
        put(dst, g, m)


def two_stage_template(folder, doc, sysprompt):
    """video_ltx2_5_t2v / _i2v: stage 1 at final/2 (353/355), 8 steps; LTXVLatentUpsampler (348) x2; image re-injected at
    1.0 (349); 3-step refine, sigmas 0.85/0.7250/0.4219/0 (396), euler_ancestral (341), seed 42 fixed (338)."""
    g, m = load(folder)
    g['5577'] = node('LatentUpscaleModelLoader', {'model_name': M_UPS['file']}, 'x2 spatial upscaler (template 371)')
    g['4975'] = node('LTXVLatentUpsampler', {'samples': ['5516:4845', 0], 'upscale_model': ['5577', 0], 'vae': ['5004:5571', 0]}, 'x2 latent upscale (template 348)')
    g['4970'] = node('LTXVImgToVideoInplace', {'strength': 1, 'bypass': ['5014:5019', 0], 'vae': ['5004:5571', 0],
                     'image': ['5514:3336', 0], 'latent': ['4975', 0]}, 'stage 2: picture re-injected at 1.0 (template 349)')
    g['4969'] = node('LTXVConcatAVLatent', {'video_latent': ['4970', 0], 'audio_latent': ['5516:4845', 1]}, 'stage 2 A/V latent (template 340)')
    g['4985'] = node('ManualSigmas', {'sigmas': '0.85, 0.7250, 0.4219, 0.0'}, 'stage 2 sigmas (template 396)')
    g['4976'] = node('KSamplerSelect', {'sampler_name': 'euler_ancestral'}, 'stage 2 sampler (template 341)')
    # template guider = LTXVDualCFGGuider 1/1; CFGGuider cfg 1 = the same plain pass and what the lead's cfg row targets
    g['4964'] = node('CFGGuider', {'cfg': 1, 'model': ['9500', 0], 'positive': ['5014:5558', 0], 'negative': ['5014:5560', 0]}, 'stage 2 guider')
    g['4967'] = node('RandomNoise', {'noise_seed': 42}, 'stage 2 noise (template 338, fixed 42)')
    g['4971'] = node('SamplerCustomAdvanced', {'noise': ['4967', 0], 'guider': ['4964', 0], 'sampler': ['4976', 0],
                     'sigmas': ['4985', 0], 'latent_image': ['4969', 0]}, 'stage 2 sampler (template 368)')
    g['4973'] = node('LTXVSeparateAVLatent', {'av_latent': ['4971', 0]}, 'stage 2 separate (template 369)')
    g['5518:5538']['inputs']['samples'] = ['4973', 0]
    g['5518:4848']['inputs']['samples'] = ['4973', 1]
    final_size(g, m, '5514:3059', 1280, 704, 'templates: Width/Height 372/360 -> a/2 353/355; template ships 1280x720')
    g['4852']['inputs']['filename_prefix'] = f'storytown/{folder}'   # was 'output': the "lands in your project" reason must be true
    # Prompt Enhance: template 380 sampling; image enhancer reads the PREPROCESSED picture (380.image <- 350 LTXVPreprocess)
    for e in ('5014:5549', '5014:5546'):
        g[e]['inputs'].update(TPL_SAMPLING)
    g['5014:5546']['inputs']['image'] = ['5514:3336', 0]
    g['5014:5556']['inputs']['switch'] = True                      # docs: "The template turns on Prompt Enhance by default"
    g['5509']['inputs']['value'] = TPL_NEG                         # template 373
    g['2004']['inputs']['image'] = NO_FILE                         # i2v held a leftover FluxMachine_00013_.png
    prim(g, 'S_imageStrength', 'PrimitiveFloat', 0.7, 'Picture strength (setting)', [('5514:3159', 'strength')])
    prim(g, 'S_imageCompression', 'PrimitiveInt', 18, 'Picture compression (setting)', [('5514:3336', 'img_compression')])
    img = role(m, 'source_image')
    o = img.get('omitWhenMissing')
    if o:   # text-only: cut the stage-2 re-injection too (its latent comes straight from the upsampler)
        if '4970' not in o['remove']:
            o['remove'].append('4970')
        if not any(r['from'] == ['4970', 0] for r in o['rewire']):
            o['rewire'].append({'from': ['4970', 0], 'to': ['4975', 0]})
    add_model(m, M_UPS)
    add_model(m, M_E2B)
    m['officialRecipe'] = doc.split(' + ')[0]
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = sysprompt
    m['description'] = ('LTX-2.5 two-stage distilled, as the ComfyUI template: stage 1 at half the final size (8 steps), x2 '
                        'latent upscale, picture re-injected at 1.0, 3-step refine. The app sends the FINAL width/height. '
                        'With sound. Local, $0.')
    m['title'] = m['title'].split(' (')[0] + ' (two-stage)'
    tpl_file = 'video_ltx2_5_i2v.json' if 'i2v' in doc else 'video_ltx2_5_t2v.json'
    rows(m, enh_row('5014:5556', True, f'{doc} (node 383 Enable Prompt Enhance = true; docs: "on by default")',
                    'Rewrites your words into a fuller prompt before the model reads it; you see what it wrote. '
                    f'(The template file\'s outer widget ships it off; the docs and its inner node say on. {EX_NOTE}.)'),
         strength_row([('S_imageStrength', 'value')], 0.7, f'{tpl_file} node 357 (stage 1 strength 0.7; stage 2 re-injects at 1.0, node 349)'),
         comp_row([('S_imageCompression', 'value')], f'{tpl_file} node 350 (LTXVPreprocess 18)'),
         fps_row('5511', f'{doc} (Frame Rate 361 = 24)'),
         neg_row('5509', 'value', TPL_NEG, f'{tpl_file} node 373', 'The example JSON leaves it empty.'))
    put(folder, g, m)


def two_stage_example():
    """video-two-stage-hires = the docs' "Advanced two-stage" row = 2ST example. Stage-2 values from its outer widgets
    (5517: strength 1, sampler euler, cfg 1, seed 42) + inner 4985 sigmas 0.909375/0.725/0.421875/0."""
    f = 'video-two-stage-hires'
    g, m = load(f)
    final_size(g, m, '5514:3059', 1920, 1088, 'example ships stage 1 = 960x544 -> 1920x1088')
    g['4985']['inputs']['sigmas'] = '0.909375, 0.725, 0.421875, 0.0'   # 2ST 5517:4985 (was the template's 0.85 …)
    g['4976']['inputs']['sampler_name'] = 'euler'                       # 2ST 5517 outer sampler_name = euler
    g['5544'] = node('PreviewAny', {'source': ['5014:5556', 0]}, 'Effective positive prompt (2ST 5544)')
    g['5014:5556']['inputs']['switch'] = True                           # 2ST 5014 cond = True
    prim(g, 'S_imageStrength', 'PrimitiveFloat', 0.7, 'Picture strength (setting)', [('5514:3159', 'strength')])
    prim(g, 'S_imageCompression', 'PrimitiveInt', 18, 'Picture compression (setting)', [('5514:3336', 'img_compression')])
    m['officialRecipe'] = ST2
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'
    m['description'] = ('LTX-2.5 two-stage (official advanced example): 8-step base at half the final size -> x2 latent '
                        'upscale -> 3-step refine. The app sends the FINAL width/height (stage 1 = /2 in the graph). '
                        'Image->video or text->video, with audio. Local, $0.')
    rows(m, enh_row('5014:5556', True, f'{ST2} (Input Parameters cond = true, temperature 0.01)',
                    'Rewrites your words into a fuller prompt before the model reads it; you see what it wrote.'),
         strength_row([('S_imageStrength', 'value')], 0.7, f'{ST2} node 5514 (Preprocess strength 0.7; stage 2 = 1.0)'),
         comp_row([('S_imageCompression', 'value')], f'{ST2} node 5514 (img_compression 18)'),
         fps_row('5511', f'{ST2} node 5511 (24)'),
         neg_row('5509', 'value', '', f'{ST2} node 5509 (empty)'))
    put(f, g, m)


# ---------------------------------------------------------------- 2. First + last frame (flf2v template, single stage)
def first_last():
    f = 'first-last-frame'
    g, m = load(f)
    g['2004']['inputs']['image'] = NO_FILE
    g['2005']['inputs']['image'] = NO_FILE
    g['215'] = node('PrimitiveInt', {'value': 1280}, 'Width (template 215)')
    g['216'] = node('PrimitiveInt', {'value': 720}, 'Height (template 216)')
    for rid, src in (('5014:4990', '2004'), ('F1', '2005')):   # template 213/214: scale dimensions W x H, center crop
        g[rid]['inputs'] = {'resize_type': 'scale dimensions', 'resize_type.width': ['215', 0], 'resize_type.height': ['216', 0],
                            'resize_type.crop': 'center', 'scale_method': 'nearest-exact', 'input': [src, 0]}
    g['F5'] = node('GetImageSize', {'image': ['5014:4990', 0]}, 'latent size = resized first frame (template 203)')
    g['5514:3059']['inputs'].update(width=['F5', 0], height=['F5', 1])
    # template 206: LTXVAddGuide frame_idx 0 strength 0.7 (no LTXVImgToVideoInplace); 204: frame_idx -1 strength 0.7
    g['F0'] = node('LTXVAddGuide', {'positive': ['5014:5558', 0], 'negative': ['5014:5560', 0], 'vae': ['5004:5571', 0],
                   'latent': ['5514:3059', 0], 'image': ['5514:3336', 0], 'frame_idx': 0, 'strength': 0.7}, 'first frame guide (template 206)')
    g['F3']['inputs'].update(positive=['F0', 0], negative=['F0', 1], latent=['F0', 2], frame_idx=-1, strength=0.7)
    g.pop('5514:3159', None)
    g.pop('5014:5019', None)          # only fed 3159's bypass
    g['F6'] = node('SamplerEulerAncestral', {'eta': 0, 's_noise': 1}, 'sampler (template 208: eta 0, s_noise 1)')
    g['5516:4829']['inputs']['sampler'] = ['F6', 0]
    g.pop('5516:4831', None)
    for e in ('5014:5549', '5014:5546'):
        g[e]['inputs'].update(TPL_SAMPLING)                       # template 247
    g['5014:5546']['inputs']['image'] = ['5514:3336', 0]           # template 247.image <- 199 LTXVPreprocess(first frame)
    g['5014:5556']['inputs']['switch'] = True                      # docs: "The prompt enhancer is on by default here too"
    g['5509']['inputs']['value'] = FLF_NEG                         # template 217
    set_role(m, 'width', '215', 'value', 'Width: both pictures are scaled + center-cropped to W x H (template 213/214). /32 (template ships 1280x720).')
    set_role(m, 'height', '216', 'value', 'Height (see width).')
    add_model(m, M_E2B)
    m['officialRecipe'] = FLF.split(' + ')[0]
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    m['description'] = ('LTX-2.5 first + last frame, as the ComfyUI template video_ltx2_5_flf2v (single stage): both pictures '
                        'scaled + center-cropped to W x H, first as a guide at frame 0 and last at the final frame (0.7 each), '
                        'euler ancestral (eta 0). With sound. Local, $0.')
    rows(m, enh_row('5014:5556', True, f'{FLF} (node 250 Enable Prompt Enhance = true; docs: "on by default here too")',
                    f'Rewrites your words into a fuller prompt before the model reads it; you see what it wrote. ({EX_NOTE}.)'),
         strength_row([('F0', 'strength'), ('F3', 'strength')], 0.7, 'video_ltx2_5_flf2v.json nodes 206 (frame 0) + 204 (frame -1), strength 0.7',
                      'How tightly the shot starts and ends on your pictures (both). Lower = freer motion.'),
         comp_row([('5514:3336', 'img_compression'), ('F2', 'img_compression')], 'video_ltx2_5_flf2v.json nodes 199 + 195 (LTXVPreprocess 18)'),
         fps_row('5511', f'{FLF} (Frame Rate 205 = 24)'),
         neg_row('5509', 'value', FLF_NEG, 'video_ltx2_5_flf2v.json node 217',
                 'The template\'s own negative (it names its demo scene: a cap, a shirt slogan). Clear it if it doesn\'t fit.'))
    put(f, g, m)


# ---------------------------------------------------------------- 3. Prompt Enhance where the official graph has it
def lipsync():
    """A2V example: two-stage, enhancer on (5014 cond = true, image enhancer 5546), stage 2 sigmas 0.909375… + euler."""
    f = 'video-lipsync-ltx25'
    g, m = load(f)
    final_size(g, m, '5514:3059', 1920, 1088, 'A2V example ships stage 1 = 960x544 -> 1920x1088')
    g['4985']['inputs']['sigmas'] = '0.909375, 0.725, 0.421875, 0.0'   # A2V 5517:4985
    g['4976']['inputs']['sampler_name'] = 'euler'                       # A2V 5517 outer sampler_name = euler
    used = [k for k, n in g.items() for v in n['inputs'].values() if v == ['5004:5545', 0] and k != '5014:5546']
    assert not used, f'5004:5545 is used by {used}'
    g['5004:5545']['inputs']['clip_name'] = M_E2B['file']                # A2V 5575:5572 "Load CLIP - Text Enhancer"
    g['5014:5546'] = node('TextGenerateLTX2Prompt', {'prompt': ['5508', 0], 'max_length': 600, **EX_SAMPLING, 'thinking': False,
                          'use_default_template': True, 'clip': ['5004:5545', 0], 'image': ['5014:4990', 0]},
                          'Positive prompt + image enhancer (A2V 5014:5546)')
    g['5014:5556'] = node('ComfySwitchNode', {'switch': True, 'on_false': ['5508', 0], 'on_true': ['5014:5546', 0]}, 'Prompt Enhance on/off (A2V 5014:5556)')
    g['5014:2483']['inputs']['text'] = ['5014:5556', 0]
    g['5544'] = node('PreviewAny', {'source': ['5014:5556', 0]}, 'Effective positive prompt (A2V 5544)')
    g['2004']['inputs']['image'] = NO_FILE
    # Style LoRA slot (owner 2026-11-19, the Klotho orchestra LoRA): the SAME node 9500 as text/image-to-video, after the
    # model loader, feeding BOTH stage guiders (the A2V graph loads the model once: 5004:5569). Docs: "For a compatible
    # standard LoRA, manually insert ComfyUI's LoraLoaderModelOnly" (usage-guides/text-to-video); an A2V-trained LoRA =
    # https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/configs/a2v_lora.yaml. Blank at 0 = no style.
    g['9500'] = node('LoraLoaderModelOnly', {'model': ['5004:5569', 0], 'lora_name': 'lora_blank.safetensors', 'strength_model': 0.0},
                     'Style LoRA (optional; blank at 0 = off)')
    for k in ('4828', '4964'):
        g[k]['inputs']['model'] = ['9500', 0]
    for r, fld, t, d in (('style_lora', 'lora_name', 'lora', 'Optional style LoRA (a trained Look, e.g. how an orchestra moves to music). Default lora_blank.safetensors = no style.'),
                       ('lora_strength', 'strength_model', 'number', 'Style LoRA strength. 0 = off.')):
        set_role(m, r, '9500', fld, d, t)
    # A2V is music -> picture for any scene, not only lips (docs: "music, speech, or ambience"). Id kept: saved cards.
    role(m, 'prompt')['required'] = False   # unsent = the graph's own talking-head words (the lip-sync door sends none)
    role(m, 'prompt')['description'] = ('What the picture shows and does: for lip-sync the delivery, not the words; for music the scene '
                                       '(a conductor, the horns). Unsent = a talking-head default.')
    role(m, 'source_image')['description'] = ('First frame: the picture the shot opens on (a face to lip-sync, or any scene, e.g. the '
                                              'conductor and musicians for a music shot).')
    role(m, 'driving_audio')['description'] = ('The sound the picture follows and keeps: speech or song for lip-sync, or music / '
                                               'ambience for a scene made to the sound (docs: "music, speech, or ambience"). The app uploads it.')
    m['description'] = ('LTX-2.5 audio-to-video, Lightricks\' official two-stage A2V graph: your sound (music, speech or ambience) '
                        'is held fixed and the picture is made to follow it, opening on your first frame. Lip-sync is one use '
                        '(a face + a voice); a music shot is another (the scene + the music, with an optional style LoRA). '
                        'The original sound is muxed into the output. Local, $0.')
    add_model(m, M_E2B)
    m['officialRecipe'] = A2V
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    rows(m, enh_row('5014:5556', True, f'{A2V} (Input Parameters cond = true, temperature 0.01)',
                    'Rewrites your words into a fuller prompt before the model reads it; you see what it wrote. '
                    '(The image enhancer only: this recipe always has a picture; the example defaults use-image off.)'),
         strength_row([('5514:3159', 'strength')], 0.7, f'{A2V} node 5514 (Preprocess strength 0.7; stage 2 = 1.0)'),
         comp_row([('5514:3336', 'img_compression')], f'{A2V} node 5514 (img_compression 18)'),
         fps_row('5511', f'{A2V} node 5511 (24)'),
         neg_row('5509', 'value', '', f'{A2V} node 5509 (empty)'))
    put(f, g, m)


def t2a_25():
    """2.5 T2A example: t2v enhancer 5549 (clip = Load Models enhancer = gemma4_e2b_it_bf16), switch 5556 (inner False;
    docs text-to-audio: "To expand a short prompt, enable the … enhancer"), PreviewAny 13 on the switch."""
    f = 'video-audio-t2a'
    g, m = load(f)
    used = [k for k, n in g.items() for v in n['inputs'].values() if v == ['31', 0] and k != '5549']
    assert not used, f'31 is used by {used}'
    g['31']['inputs']['clip_name'] = M_E2B['file']                          # T2A Load Models 31 "Text Enhancer"
    g['5549'] = node('TextGenerateLTX2Prompt', {'prompt': ['5508', 0], 'max_length': 600, **EX_SAMPLING, 'sampling_mode.seed': 0,
                     'thinking': False, 'use_default_template': True, 'clip': ['31', 0]}, 'Positive prompt (t2v) enhancer (T2A 5549)')
    g['5556'] = node('ComfySwitchNode', {'switch': False, 'on_false': ['5508', 0], 'on_true': ['5549', 0]}, 'Prompt Enhance on/off (T2A 5556)')
    g['2483']['inputs']['text'] = ['5556', 0]
    g['13'] = node('PreviewAny', {'source': ['5556', 0]}, 'Effective positive prompt (T2A 13)')
    add_model(m, M_E2B)
    m['officialRecipe'] = T2A
    m['effectivePromptNode'] = '13'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'
    rows(m, enh_row('5556', False, f'{T2A} (Input Parameters 5556 = false) + {DOCS}/usage-guides/text-to-audio ("enable the enhancer")',
                    'Rewrites your words into a fuller sound description first; you see what it wrote. Off = your words as written.'),
         neg_row('5509', 'value', '', f'{T2A} node 7 (empty)', 'The negative prompt is never enhanced (docs).'))
    put(f, g, m)


def upscale_2x():
    """Stage 2 of the 2ST example applied to a finished take (enhancer already wired; add the read-back)."""
    f = 'ltx-upscale-2x'
    g, m = load(f)
    g['5544'] = node('PreviewAny', {'source': ['5014:5556', 0]}, 'Effective positive prompt (2ST 5544)')
    g['5014:5556']['inputs']['switch'] = True                       # 2ST 5014 cond = True
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    rows(m, enh_row('5014:5556', True, f'{ST2} (Input Parameters cond = true, temperature 0.01)',
                    'Rewrites your words (with the take\'s first frame) into a fuller prompt for the refine pass; you see what it wrote.'),
         strength_row([('4970', 'strength')], 1, f'{ST2} node 5517 (stage-2 LTXVImgToVideoInplace strength 1)',
                      'How tightly the refine holds the take\'s first frame.'),
         comp_row([('5514:3336', 'img_compression')], f'{ST2} node 5514 (img_compression 18)'),
         neg_row('5509', 'value', '', f'{ST2} node 5509 (empty)'))
    put(f, g, m)


# ---------------------------------------------------------------- 5. the 2.5 LoRA recipes
def cinemagraph():
    """1ST + the Cinemagraph LoRA (card). The trigger is its own setting, joined in FRONT of the words AFTER the Prompt
    Enhance switch, so the enhancer can never rewrite it away; 5544 shows the joined words (= what the encoder gets)."""
    f = 'ltx-cinemagraph'
    g, m = load(f)
    g['S_trigger'] = node('PrimitiveString', {'value': 'CINEMAGRAPH_MOTION'}, 'Trigger word (setting; card)')
    g['S_cat'] = node('StringConcatenate', {'string_a': ['S_trigger', 0], 'string_b': ['5014:5556', 0], 'delimiter': ', '},
                      'trigger + words (after Prompt Enhance)')
    g['5014:2483']['inputs']['text'] = ['S_cat', 0]
    g['5544']['inputs']['source'] = ['S_cat', 0]
    g['5014:5556']['inputs']['switch'] = True                       # 1ST cond = True (build.py had it off)
    m['promptTemplate'] = ('tripod locked-off static camera, zero camera movement, only {scene} moves, '
                           'everything else stays perfectly still, seamless natural loop')
    role(m, 'prompt')['description'] = ('What moves + "everything else stays perfectly still, seamless natural loop" '
                                        '(card). NO trigger word: the graph adds CINEMAGRAPH_MOTION itself (Trigger word setting).')
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    rows(m, enh_row('5014:5556', True, f'{ST1} (Input Parameters cond = true) — the graph the card names',
                    'Maker default is ON. It rewrites your words; the trigger word is added after it, so it always stays. '
                    'Off = your words exactly.'),
         {'key': 'triggerPhrase', 'label': 'Trigger word', 'makerDefault': 'CINEMAGRAPH_MOTION', 'doc': f'{CINE} (step 6: include CINEMAGRAPH_MOTION in the positive prompt)',
          'targets': [{'nodeId': 'S_trigger', 'fieldName': 'value'}], 'note': 'Put in front of your words, after Prompt Enhance.'},
         lora_row('C1', 1.0, f'{CINE} (strength 0.5-1.5, sweet spot 1.0-1.2)', 0.5, 1.5, 'Sweet spot 1.0-1.2; higher = the chosen part moves more.'),
         strength_row([('5514:3159', 'strength')], 0.7, f'{ST1} (LTXVImgToVideoInplace 3159, strength 0.7)'),
         comp_row([('5514:3336', 'img_compression')], f'{ST1} (LTXVPreprocess 3336, 18)'),
         fps_row('5511', f'{ST1} (fps 24)'),
         neg_row('5509', 'value', g['5509']['inputs']['value'], f'{CINE} (example negative prompt)'))
    put(f, g, m)


def slow_motion():
    """HF LTX-2.5_I2V_Speed_Control_flow.json (two-stage, enhancer ON in the official flow) + card (speed 0.2, fps 24)."""
    f = 'ltx-slow-motion'
    g, m = load(f)
    final_size(g, m, '5514:3059', 1920, 1088, 'official flow ships stage 1 = 960x544; card: /64, 1920x1088 tested')
    g['5014:5556']['inputs']['switch'] = True                       # official flow: switch = true (build.py had it off)
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-i2v'
    rows(m, enh_row('5014:5556', True, f'{SLOW}/blob/main/LTX-2.5_I2V_Speed_Control_flow.json (Prompt Enhance on)',
                    'Maker default is ON. The card says: a normal caption, no speed words — the speed value alone slows it.'),
         {'key': 'speed', 'label': 'Speed', 'makerDefault': 0.2, 'min': 0.025, 'max': 1, 'step': 0.025,
          'doc': f'{SLOW} (speed node ships at 0.2; table 1.0 real time … 0.025 = 40x slow)',
          'targets': [{'nodeId': '5585', 'fieldName': 'value'}], 'note': '1 = real time, 0.5 = 2x slower, 0.2 = 5x, 0.05 = 20x.'},
         lora_row('5575:5584', 1, f'{SLOW} (LoRA strength 1.0)', note='The card gives 1.0 only (no range).'),
         strength_row([('5514:3159', 'strength')], 0.7, f'{SLOW} flow node 5514:3159 (strength 0.7; stage 2 = 1.0)'),
         comp_row([('5514:3336', 'img_compression')], f'{SLOW} flow node 5514:3336 (18)'),
         fps_row('5511', f'{SLOW} (playback fps "always 24")', options=(24,), note='The card keeps playback at 24; speed does the slowing.'))
    put(f, g, m)


def ingredients():
    f = 'ltx-ingredients'
    g, m = load(f)
    rows(m, lora_row('5004:5606', 1.0, f'{INGR} (start at strength 1.0, adjust to taste)', note='The card gives no range: start at 1.0.'),
         fps_row('9007', f'{INGR} (trained at 24 fps)', note='Trained at 24 fps.'),
         neg_row('5509', 'value', g['5509']['inputs']['value'], f'{INGR} (README negative)'))
    put(f, g, m)


def layout():
    """Card: stage 1 960x544, stage 2 1920x1088, /64. The app's short_side is now the FINAL short side; stage 1 = a/2."""
    f = 'ltx-layout-to-render'
    g, m = load(f)
    g['SS'] = node('PrimitiveInt', {'value': 1088}, 'Short side (final output)')
    g['SS2'] = node('ComfyMathExpression', {'expression': 'a/2', 'values.a': ['SS', 0]}, 'stage-1 short side = a/2')
    g['5548:5026']['inputs']['resize_type.shorter_size'] = ['SS2', 1]
    set_role(m, 'short_side', 'SS', 'value', 'FINAL shorter side (what comes out), /64; stage 1 = /2 in the graph (card: 544 -> 1088).')
    rows(m, lora_row('5004:5606', 1, f'{L2R} (strength 1.0, "full strength is the intended default")', note='Full strength is the maker\'s default.'),
         neg_row('5509', 'value', '', f'{L2R}/blob/main/LTX-2.5_ICLoRA_Layout_To_Render_Two_Stage_Distilled.json (empty)'))
    put(f, g, m)


# ---------------------------------------------------------------- 4. NEW: LTX-2.3 Text-to-Audio Foley (sound effects)
def t2a_foley_23():
    """T2A3 graph by hand (ltxoff deep.py of the UI graph), with the official bypassed LoraLoaderModelOnly 5006 slot
    enabled = the Foley LoRA (docs: "add the Foley LoRA to the standard Text-to-Audio workflow"). Pod file names flat."""
    f = 'audio-t2a-foley-23'
    (WF / f).mkdir(exist_ok=True)
    g = {
        '3940': node('CheckpointLoaderSimple', {'ckpt_name': 'ltx-2.3-22b-dev.safetensors'}, 'LTX-2.3 checkpoint (T2A3 3940)'),
        '4922': node('LoraLoaderModelOnly', {'model': ['3940', 0], 'lora_name': 'ltx-2.3-22b-distilled-lora-384-1.1.safetensors',
                     'strength_model': 0.5}, 'distilled LoRA 0.5 (T2A3 4922)'),
        '5006': node('LoraLoaderModelOnly', {'model': ['4922', 0], 'lora_name': 'ltx-2.3-22b-lora-foley-v2a-1.0.safetensors',
                     'strength_model': 1.0}, 'Foley LoRA (T2A3 5006 slot; card 0.8-1.0)'),
        '9014': node('LTXVAudioOnlyModel', {'model': ['5006', 0]}, 'audio-only model (T2A3 9014)'),
        '4982': node('LTXAVTextEncoderLoader', {'text_encoder': 'comfy_gemma_3_12B_it.safetensors', 'ckpt_name': 'ltx-2.3-22b-dev.safetensors',
                     'device': 'default'}, 'Gemma 3 text encoder (T2A3 4982)'),
        '4010': node('LTXVAudioVAELoader', {'ckpt_name': 'ltx-2.3-22b-dev.safetensors'}, 'audio VAE (T2A3 4010)'),
        '2483': node('CLIPTextEncode', {'text': '', 'clip': ['4982', 0]}, 'positive (T2A3 2483)'),
        '2612': node('CLIPTextEncode', {'text': FOLEY_NEG, 'clip': ['4982', 0]}, 'negative (Foley card; T2A3 2612 ships the pc-game one)'),
        '4989': node('PrimitiveFloat', {'value': 24}, 'fps (T2A3 4989)'),
        'D1': node('PrimitiveFloat', {'value': 6.7}, 'duration in seconds (6.7 -> 161 frames = T2A3 4988)'),
        'D2': node('ComfyMathExpression', {'expression': '1 + floor(a*b/8)*8', 'values.a': ['4989', 0], 'values.b': ['D1', 0]},
                   'frames = 1 + 8k (as the 2.5 T2A 5561)'),
        '4988': node('PrimitiveInt', {'value': ['D2', 1]}, 'number of frames (T2A3 4988)'),
        '5000': node('LTXFloatToInt', {'a': ['4989', 0]}, 'fps -> int (T2A3 5000)'),
        '1241': node('LTXVConditioning', {'positive': ['2483', 0], 'negative': ['2612', 0], 'frame_rate': ['4989', 0]}, 'T2A3 1241'),
        '9015': node('LTXVAudioOnlyEmptyVideoLatent', {}, 'dummy video latent (T2A3 9015)'),
        '9004': node('LTXVEmptyLatentAudio', {'frames_number': ['4988', 0], 'frame_rate': ['5000', 0], 'batch_size': 1,
                     'audio_vae': ['4010', 0]}, 'empty audio latent (T2A3 9004)'),
        '9006': node('LTXVConcatAVLatent', {'video_latent': ['9015', 0], 'audio_latent': ['9004', 0]}, 'T2A3 9006'),
        '4832': node('RandomNoise', {'noise_seed': 42}, 'noise (T2A3 4832, fixed 42)'),
        '4828': node('CFGGuider', {'cfg': 1, 'model': ['9014', 0], 'positive': ['1241', 0], 'negative': ['1241', 1]}, 'T2A3 4828 (cfg 1)'),
        '4831': node('KSamplerSelect', {'sampler_name': 'euler_ancestral_cfg_pp'}, 'T2A3 4831'),
        '4984': node('ManualSigmas', {'sigmas': '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0'}, 'T2A3 4984 (8 steps)'),
        '4829': node('SamplerCustomAdvanced', {'noise': ['4832', 0], 'guider': ['4828', 0], 'sampler': ['4831', 0], 'sigmas': ['4984', 0],
                     'latent_image': ['9006', 0]}, 'T2A3 4829'),
        '4845': node('LTXVSeparateAVLatent', {'av_latent': ['4829', 0]}, 'T2A3 4845'),
        '5008': node('LTXVAudioVAEDecode', {'samples': ['4845', 1], 'audio_vae': ['4010', 0]}, 'T2A3 5008'),
        '24': node('SaveAudioMP3', {'audio': ['5008', 0], 'filename_prefix': 'storytown/ltx-t2a-foley', 'quality': 'V0'},
                   'MP3 (as ltx-foley; T2A3 ends in PreviewAudio)'),
    }
    lic = 'Lightricks LTX open-weights license'
    m = {
        'id': 'ltx-2.3-t2a-foley',
        'capability': 'text-to-sound-effects',
        'title': 'LTX-2.3 Text-to-Audio Foley (sound effects)',
        'workflowFile': f'{f}/workflow.json',
        'version': '1.0.0',
        'description': ('Words -> sound effects (no speech, no music): the official LTX-2.3 Text-to-Audio graph + the Foley LoRA, '
                        'as the docs say for text-to-audio Foley ("do not use the LTX-2.5 Text-to-Audio workflow as a substitute"). '
                        'Output = an MP3. For voices / general audio use LTX-2.5 Text-to-Audio. Local, $0.'),
        'officialRecipe': T2A3,
        'inputs': [
            {'nodeId': '2483', 'fieldName': 'text', 'type': 'text', 'role': 'prompt', 'required': True,
             'description': 'The sound: source, action, material, timing (card: end with "No speech is present. No music is present.").'},
            {'nodeId': 'D1', 'fieldName': 'value', 'type': 'number', 'role': 'duration', 'required': False,
             'description': 'Seconds (frames = 1 + 8k at 24; official 161 frames = 6.7 s; card: trained ~3.7 s, up to ~7 s).'},
            {'nodeId': '4832', 'fieldName': 'noise_seed', 'type': 'number', 'role': 'seed', 'required': False,
             'description': 'Seed (card: quiet sounds are seed-sensitive; try a few).'},
        ],
        'outputs': [{'nodeId': '24', 'type': 'audio', 'description': 'MP3 of the made sound.'}],
        'notes': ['T2A3 is the distilled graph (8 steps, cfg 1, distilled LoRA 0.5). The card\'s 30 steps / guidance 6 are for '
                  'the full (non-distilled) V2A path and are not applied here.',
                  'No Prompt Enhance: the official T2A3 graph has none (its Gemma API node is bypassed).'],
        'promptTemplate': '{scene}. No speech is present. No music is present.',
        'models': [
            {'file': 'ltx-2.3-22b-dev.safetensors', 'folder': 'checkpoints', 'url': f'{HF}/LTX-2.3', 'sizeGB': 0, 'license': lic},
            {'file': 'ltx-2.3-22b-distilled-lora-384-1.1.safetensors', 'folder': 'loras', 'url': f'{HF}/LTX-2.3', 'sizeGB': 0, 'license': lic},
            {'file': 'ltx-2.3-22b-lora-foley-v2a-1.0.safetensors', 'folder': 'loras', 'url': FOLEY, 'sizeGB': 0, 'license': lic},
            {'file': 'comfy_gemma_3_12B_it.safetensors', 'folder': 'text_encoders', 'url': 'https://huggingface.co/Comfy-Org/ltx-2',
             'sizeGB': 24.4, 'license': 'Gemma license (Google)'},
        ],
        'requiredNodes': [{'name': 'ComfyUI-LTXVideo', 'url': 'https://github.com/Lightricks/ComfyUI-LTXVideo'}],
    }
    for p in ('workflow.json', 'manifest.json'):   # first run: give save() a style to copy (indent 1, like ltx-foley)
        if not (WF / f / p).exists():
            (WF / f / p).write_text('{\n "x": 0\n}\n')
    rows(m, lora_row('5006', 1.0, f'{FOLEY} (LoRA strength 0.8-1.0, demos at full strength)', 0.8, 1.0, 'Lower = subtler sound effects.'),
         neg_row('2612', 'text', FOLEY_NEG, f'{FOLEY} (example negative prompt; docs feature-guides/audio/video-to-audio-foley)',
                 'Keeps music and speech out. The plain T2A graph ships "pc game, console game, video game, cartoon, childish, ugly".'))
    put(f, g, m)


if __name__ == '__main__':
    drafts()                                     # FIRST: the single-stage graphs become the fast-draft recipes
    two_stage_template('text-image-to-video', T2V, 'ltx2-t2v')
    two_stage_template('image-to-video', I2V, 'ltx2-i2v')
    two_stage_example()
    first_last()
    lipsync()
    t2a_25()
    upscale_2x()
    cinemagraph()
    slow_motion()
    ingredients()
    layout()
    t2a_foley_23()
