#!/usr/bin/env python3
"""Length (Set seconds | Auto) + the Dev model build on the LTX-2.5 text/image-to-video recipes (job maker-length-builds,
2026-11-15). Runs LAST (after common.py, whose modelBuild row it extends with the Dev option). Idempotent.
usage: python3 scripts/ltx-recipes/maker/length.py [workflows-dir]

AUTO DURATION — no official LTX workflow wires it (ComfyUI templates video_ltx2_5_t2v/i2v and every example_workflows
graph @ced6bad9 ship "Duration 5, fps 24"), so Auto is BUILT FROM THE NODE DOCS: ComfyUI core comfy_extras/nodes_lt.py
LTXVDurationPredictor (model, positive, duration_head ← ModelPatchLoader, frame_rate, min_seconds 1, max_seconds 20;
num_frames already on the 8k+1 grid, seconds = the raw prediction). Docs: overview.md "Auto duration", pytorch-api.md
"Omit --num-frames to let the duration head pick". A lazy ComfySwitchNode (L_frames) picks the predictor's frames or the
template's own `1 + floor(fps*sec/8)*8` (5014:5561), so Set seconds never loads the head. Two PreviewAny read back what
ran: L_secondsOut (the predicted seconds on Auto, the set seconds otherwise) and L_framesOut (the frames made).

DEV BUILD — LTX-2.5 dev transformer (ltx-2.5-22b-dev-transformer-bf16). No official LTX-2.5 T2V/I2V "Full" ComfyUI
graph exists (checked: Lightricks example_workflows @ced6bad9, ComfyUI templates). Assembled from official parts:
  - stage-1 sampler chain = LTX-2.5_ICLoRA_AlphaGen_Chunked_Full.json (the one official 2.5 dev graph): ModelSamplingLTXV
    2.05/0.95, LTXVScheduler (steps, 2.05, 0.95, stretch, terminal 0.1), Euler;
  - guidance = ltx-pipelines constants.py LTX_2_4_PARAMS (the 2.4+ generation LTX-2.5 inherits): 30 steps, video CFG 3,
    STG 1 on block 28, rescale 0.7, modality 3; audio CFG 7 — as MultimodalGuider + GuiderParameters (the node pair the
    LTX-2.3 Single_Stage_Distilled_Full "Generate Full" group uses for the same params);
  - stage 2 = dev + ltx-2.5-22b-distilled-lora-450-bf16 at 1.0 (ti2vid_two_stages.py: "Stage 2 upsamples by 2x and refines
    using a distilled LoRA"; args.py DEFAULT_LORA_STRENGTH 1.0) on the template's own stage-2 sigmas, CFG 1;
  - docs pytorch-api.md "Sampling": Full Model steps 20-50, CFG 2.0-5.0 (recommended 3.0-3.5).
Lazy switches (D_swG / D_swS / D_swM ← S_dev) keep the distilled path byte-for-byte the template's when Dev is off.
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # noqa: E402

WF = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'workflows')
LENGTH = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires', 'text-image-to-video-draft', 'image-to-video-draft']
DEV = ['text-image-to-video', 'image-to-video', 'video-two-stage-hires']   # the two-stage graphs (stage 2 = distilled LoRA)
HEAD = 'ltx-2.5-duration-head-bf16.safetensors'
DEV_T = 'ltx-2.5-22b-dev-transformer-bf16.safetensors'
DIST_LORA = 'ltx-2.5-22b-distilled-lora-450-bf16.safetensors'
CORE = 'https://raw.githubusercontent.com/comfyanonymous/ComfyUI/master/comfy_extras/nodes_lt.py'
OVERVIEW = 'https://docs.ltx.io/open-source-model/getting-started/overview'
PIPE = 'https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py'
SAMPLING = 'https://docs.ltx.io/open-source-model/integration-tools/pytorch-api ("Sampling": Full Model)'
GUIDE = 'https://docs.ltx.io/open-source-model/integration-tools/pytorch-api ("Guidance Parameters")'
MINE = {'lengthMode', 'minSeconds', 'maxSeconds', 'steps', 'videoCfg', 'stgScale', 'cfgRescale', 'modalityScale'}
AUTO_LINE = ('Docs (overview, "Auto duration"): the model interprets the event or motion described in the prompt and '
             'predicts the appropriate clip duration before diffusion starts.')
DEV_ONLY = {'key': 'modelBuild', 'value': 'dev'}
AUTO_ONLY = {'key': 'lengthMode', 'value': 'auto'}


def node(g, nid, cls, title, **inputs):
    g[nid] = {'inputs': inputs, 'class_type': cls, '_meta': {'title': title}}


def length(g):
    """Auto duration (built from the core node's docs). The template's frames math stays the Set-seconds path."""
    node(g, 'S_lengthAuto', 'PrimitiveBoolean', 'Length: Auto (setting lengthMode)', value=False)
    node(g, 'S_minSeconds', 'PrimitiveFloat', 'Auto: shortest (setting minSeconds)', value=1.0)
    node(g, 'S_maxSeconds', 'PrimitiveFloat', 'Auto: longest (setting maxSeconds)', value=20.0)
    node(g, 'L_head', 'ModelPatchLoader', 'Duration head (LTX-2.5)', name=HEAD)
    node(g, 'L_pred', 'LTXVDurationPredictor', 'Auto duration (LTX picks from the prompt)',
         model=['5004:5569', 0], positive=['5014:5558', 0], duration_head=['L_head', 0], frame_rate=['5014:5017', 0],
         min_seconds=['S_minSeconds', 0], max_seconds=['S_maxSeconds', 0])
    node(g, 'L_frames', 'ComfySwitchNode', 'Frames: Auto or set seconds', switch=['S_lengthAuto', 0],
         on_false=['5014:5561', 1], on_true=['L_pred', 0])
    node(g, 'L_secs', 'ComfySwitchNode', 'Seconds: predicted or set', switch=['S_lengthAuto', 0],
         on_false=['5014:5507', 0], on_true=['L_pred', 1])
    g['5014:4988']['inputs']['value'] = ['L_frames', 0]
    node(g, 'L_secondsOut', 'PreviewAny', 'Length read-back: seconds (predicted on Auto)', source=['L_secs', 0])
    node(g, 'L_framesOut', 'PreviewAny', 'Length read-back: frames made', source=['L_frames', 0])
    return [
        {'key': 'lengthMode', 'label': 'Length', 'makerDefault': 'set',
         'doc': f'ComfyUI template video_ltx2_5_t2v.json / video_ltx2_5_i2v.json (Duration 5, Frame Rate 24 = set seconds); '
                f'Auto = {OVERVIEW} ("Auto duration") + {CORE} LTXVDurationPredictor — built from the node docs, no official LTX workflow wires it',
         'options': [
             {'value': 'set', 'label': 'Set seconds', 'writes': [{'nodeId': 'S_lengthAuto', 'fieldName': 'value', 'value': False}]},
             {'value': 'auto', 'label': 'Auto (LTX picks from the prompt)', 'writes': [{'nodeId': 'S_lengthAuto', 'fieldName': 'value', 'value': True}]},
         ],
         'note': f'{AUTO_LINE} Set seconds = the shot\'s length, made as 1 + a multiple of 8 frames.'},
        {'key': 'minSeconds', 'label': 'Auto: shortest', 'makerDefault': 1.0, 'min': 0.5, 'max': 120, 'step': 0.5,
         'doc': f'{CORE} LTXVDurationPredictor min_seconds (default 1.0, 0.5-120); ltx-pipelines duration_predictor.py "the defaults are 1s and 20s"',
         'targets': [{'nodeId': 'S_minSeconds', 'fieldName': 'value'}], 'onlyWhen': AUTO_ONLY,
         'note': 'LTX never picks shorter than this.'},
        {'key': 'maxSeconds', 'label': 'Auto: longest', 'makerDefault': 20.0, 'min': 0.5, 'max': 120, 'step': 0.5,
         'doc': f'{CORE} LTXVDurationPredictor max_seconds (default 20.0, 0.5-120)',
         'targets': [{'nodeId': 'S_maxSeconds', 'fieldName': 'value'}], 'onlyWhen': AUTO_ONLY,
         'note': 'LTX never picks longer than this (a guard against an out-of-memory length).'},
    ]


def dev(g, mb):
    """The Dev build: lazy switches put the dev sampler chain on stage 1 and the distilled LoRA on stage 2."""
    s1 = next(k for k, n in g.items() if n['class_type'] == 'SamplerCustomAdvanced'
              and n['inputs']['latent_image'] == ['5514:4528', 0])          # stage 1 (ids differ per recipe)
    if g[s1]['inputs']['guider'][0] == 'D_swG':                             # re-run: read the originals off the switches
        guider0, sig0 = g['D_swG']['inputs']['on_false'], g['D_swS']['inputs']['on_false']
    else:
        guider0, sig0 = g[s1]['inputs']['guider'], g[s1]['inputs']['sigmas']
    smp = g[s1]['inputs']['sampler'][0]
    node(g, 'S_dev', 'PrimitiveBoolean', 'Dev build (setting modelBuild = dev)', value=False)
    node(g, 'D_ms', 'ModelSamplingLTXV', 'Dev: shift sigmas (AlphaGen_Chunked_Full)', model=['9500', 0],
         max_shift=2.05, base_shift=0.95, latent=['5514:4528', 0])
    node(g, 'D_pA', 'GuiderParameters', 'Dev: audio guidance (ltx-pipelines 2.4+)', modality='AUDIO', cfg=7.0, stg=1.0,
         perturb_attn=True, rescale=0.7, modality_scale=3.0, skip_step=0, cross_attn=True)
    node(g, 'D_pV', 'GuiderParameters', 'Dev: video guidance (ltx-pipelines 2.4+)', modality='VIDEO', cfg=3.0, stg=1.0,
         perturb_attn=True, rescale=0.7, modality_scale=3.0, skip_step=0, cross_attn=True, parameters=['D_pA', 0])
    node(g, 'D_guider', 'MultimodalGuider', 'Dev: CFG + STG guider', model=['D_ms', 0], positive=['5014:5558', 0],
         negative=['5014:5560', 0], parameters=['D_pV', 0], skip_blocks='28')
    node(g, 'D_sched', 'LTXVScheduler', 'Dev: steps (LTXVScheduler)', steps=30, max_shift=2.05, base_shift=0.95,
         stretch=True, terminal=0.1, latent=['5514:4528', 0])
    node(g, 'D_lora', 'LoraLoaderModelOnly', 'Dev: stage 2 = dev + distilled LoRA', model=['9500', 0],
         lora_name=DIST_LORA, strength_model=1.0)
    node(g, 'D_swG', 'ComfySwitchNode', 'Stage 1 guider: dev or distilled', switch=['S_dev', 0],
         on_false=guider0, on_true=['D_guider', 0])
    node(g, 'D_swS', 'ComfySwitchNode', 'Stage 1 sigmas: dev or distilled', switch=['S_dev', 0],
         on_false=sig0, on_true=['D_sched', 0])
    node(g, 'D_swM', 'ComfySwitchNode', 'Stage 2 model: dev + distilled LoRA, or distilled', switch=['S_dev', 0],
         on_false=['9500', 0], on_true=['D_lora', 0])
    g[s1]['inputs'].update(guider=['D_swG', 0], sigmas=['D_swS', 0])
    g['4964']['inputs']['model'] = ['D_swM', 0]
    # modelBuild: every option sets the Dev switch + the stage-1 sampler, so a read-back can tell the three apart.
    opts = [o for o in mb['options'] if o['value'] != 'dev']
    for o in opts:
        o['writes'] = [w for w in o['writes'] if w['nodeId'] not in ('S_dev', smp)] + [
            {'nodeId': 'S_dev', 'fieldName': 'value', 'value': False},
            {'nodeId': smp, 'fieldName': 'sampler_name', 'value': 'euler_ancestral'}]
    bf = next(o for o in opts if o['value'] == 'bf16')
    devw = [{**w, 'value': DEV_T} if 'distilled-transformer' in str(w['value']) else w for w in bf['writes']
            if w['nodeId'] not in ('S_dev', smp)]
    devw += [{'nodeId': 'S_dev', 'fieldName': 'value', 'value': True},
             {'nodeId': smp, 'fieldName': 'sampler_name', 'value': 'euler'}]
    mb['options'] = opts + [{'value': 'dev', 'label': 'Dev / full model (BF16)', 'writes': devw}]
    mb['note'] = (mb['note'].split(' Dev =')[0] + ' Dev = the full (non-distilled) LTX-2.5 transformer: stage 1 runs its own '
                  'guided sampler (steps + CFG below), stage 2 refines with the distilled LoRA. Slower, finer detail '
                  '(docs text-to-video "Distilled vs. Full"). NVFP4 is Blackwell-only and not offered.')
    for w in bf['writes'] + [{'nodeId': 'S_dev', 'fieldName': 'value', 'value': False}]:
        g[w['nodeId']]['inputs'][w['fieldName']] = w['value']   # the graph runs the default (BF16 distilled)
    g[smp]['inputs']['sampler_name'] = 'euler_ancestral'
    num = lambda key, label, d, lo, hi, step, node_id, field, doc, note: {
        'key': key, 'label': label, 'makerDefault': d, 'min': lo, 'max': hi, 'step': step, 'doc': doc,
        'targets': [{'nodeId': node_id, 'fieldName': field}], 'onlyWhen': DEV_ONLY, 'note': note}
    stg = num('stgScale', 'Dev: STG', 1.0, 0.0, 1.5, 0.1, 'D_pV', 'stg', f'{GUIDE} stg_scale 0.5-1.5, 0 = off; default 1.0 = {PIPE}',
              'Spatio-temporal guidance: steadier motion. 0 turns it off (picture and sound).')
    # MultimodalGuider runs its STG pass when ANY modality's stg != 0 (ComfyUI-LTXVideo guiders/multimodal_guider.py
    # `any(params.do_perturbed() ...)`), so "0 = off" must write the audio GuiderParameters too (GPU smoke DEV2).
    stg['targets'].append({'nodeId': 'D_pA', 'fieldName': 'stg'})
    return [
        num('steps', 'Dev: steps', 30, 20, 50, 1, 'D_sched', 'steps', f'{SAMPLING} 20-50; default 30 = {PIPE} LTX_2_4_PARAMS',
            'More steps = finer detail, slower. Dev build only (distilled runs its fixed 8 + 3).'),
        num('videoCfg', 'Dev: CFG', 3.0, 2.0, 5.0, 0.1, 'D_pV', 'cfg', f'{SAMPLING} CFG 2.0-5.0, recommended 3.0-3.5; default 3.0 = {PIPE}',
            'How closely it follows your words. The docs recommend 3.0-3.5. (Audio CFG stays at Lightricks\' 7.)'),
        stg,
        num('cfgRescale', 'Dev: CFG rescale', 0.7, 0.0, 1.0, 0.05, 'D_pV', 'rescale', f'{GUIDE} rescale_scale ~0.7; default 0.7 = {PIPE}',
            'Pulls a strong CFG back so colours don\'t over-saturate.'),
        num('modalityScale', 'Dev: sound-picture sync', 3.0, 1.0, 3.0, 0.1, 'D_pV', 'modality_scale', f'{GUIDE} modality_scale 1.0-3.0; default 3.0 = {PIPE}',
            'How strongly picture and sound are kept in sync (above 1 when making sound).'),
    ]


def main():
    for folder in LENGTH:
        d = WF / folder
        g, m = json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())
        rows = [s for s in m.get('settings', []) if s['key'] not in MINE]
        mb = next((s for s in rows if s['key'] == 'modelBuild'), None)
        new = length(g)
        if folder in DEV:
            new += dev(g, mb)
        # length rows right after the fps row (they belong together on screen), the rest at the end
        at = next((i + 1 for i, s in enumerate(rows) if s['key'] == 'fps'), len(rows))
        m['settings'] = rows[:at] + new[:3] + rows[at:] + new[3:]
        m['lengthNodes'] = {'seconds': 'L_secondsOut', 'frames': 'L_framesOut'}
        bad = [(k, f) for k, n in g.items() for f, v in n['inputs'].items()
               if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int) and v[0] not in g]
        assert not bad, f'{folder}: dangling links {bad}'
        save(d / 'workflow.json', g)
        save(d / 'manifest.json', m)
        print(f'{folder:28} length{" + dev" if folder in DEV else ""}')


if __name__ == '__main__':
    main()
