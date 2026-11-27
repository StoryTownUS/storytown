#!/usr/bin/env python3
"""Maker settings + graph fixes for the post / sound / reframe LTX recipes (job maker-recipes, owner rule 2026-11-14:
"the default is how the manufacturer (Lightricks) says it is"). Applied ON TOP of the workflow.json build.py wrote
(build.py's inputs are partial — never re-run it for these). Idempotent: every change is a dict assignment, so
re-running gives the same files. Runs BEFORE maker/common.py (which adds modelBuild + the plain cfg row).

Recipes: ltx-restore, ltx-refine-details, ltx-tiled-fusion-4k, ltx-upscale-x4, ltx-foley, ltx-dub-it, ltx-outpaint,
ltx-outpaint-25, ltx-relight.

Sources (OFF = ~/.hermes/profiles/headdev/cache/scratch/ltxoff/):
  RR   = https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore
  TFU  = OFF/LTX-2.5_V2V_TiledFusion_Upscale.json        TFN = OFF/new_LTX-2.5_V2V_TiledFusion_Native_4K_8K.json
  FOL  = OFF/foley.json + OFF/LTX-2.3-22b-LoRA-Foley-V2A.README.md
  DUB  = OFF/LTX-2.3_ICLoRA_DubIt_Two_Stage_Distilled.json + docs .../feature-guides/audio/dub-it-beta + LTX-2 dubit.py
  OP25 = OFF/new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json   OP23 = OFF/LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json

usage: python3 scripts/ltx-recipes/maker/post.py [workflows-dir]
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # noqa: E402  (same file style: indent + ascii as the file already has)

WF = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'workflows')
RR = 'https://docs.ltx.io/open-source-model/vfx-post-production/refine-and-restore'
TFU = 'LTX-2.5_V2V_TiledFusion_Upscale.json'
TFN = 'LTX-2.5_V2V_TiledFusion_Native_4K_8K.json'
FOLEY_CARD = 'https://huggingface.co/Lightricks/LTX-2.3-22b-LoRA-Foley-V2A (Recommended Settings)'
DUB_DOC = 'https://docs.ltx.io/open-source-model/feature-guides/audio/dub-it-beta'

# Foley STG: the maker runs STG 1.0 on block 29 (FOL nodes 14/15 + card). On our pod it crashes with
# "'AttentionTensorContainer' object has no attribute 'shape'": the pod's ComfyUI-LTXVideo pin 44c8a36b (2026-10-14,
# gpu-pod/setup-pod.sh) has stg.py PatchAttention returning `v` (ComfyUI 0.41 now wraps q/k/v in an
# AttentionTensorContainer) — upstream commit 339ecc13 (2026-10-20, "Automated PR") adds _unwrap_attention_tensor(v)
# (v.take()) in stg_attention/stg_attention_masked. MultimodalGuider uses that same STGBlockWrapper/PatchAttention.
# Flip to True once the pod pin is >= 339ecc13 (then the graph + default run the maker's 1.0).
STG_PIN_FIXED = False


def mexpr(expr, **vals):
    """ComfyUI core ComfyMathExpression (simpleeval: min/max/floor/round, `x if c else y`). Output 1 = INT."""
    return {'class_type': 'ComfyMathExpression', '_meta': {'title': expr},
            'inputs': {'expression': expr, **{f'values.{k}': v for k, v in vals.items()}}}


def prim_int(v, title):
    return {'class_type': 'PrimitiveInt', '_meta': {'title': title}, 'inputs': {'value': v}}


def check_links(name, g):
    bad = [(k, f, v) for k, n in g.items() for f, v in n['inputs'].items()
           if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and v[0] not in g]
    assert not bad, f'{name}: dangling links {bad}'


def set_input(m, row):
    """Add or replace a manifest input by role (roles are never renamed/removed)."""
    m['inputs'] = [i for i in m['inputs'] if i.get('role') != row['role']] + [row]


def safe_targets(name, m, g):
    """Brief TRAP: settings run AFTER the omitWhenMissing cut and a missing target throws — no setting may target a
    node an omit can remove, and every target must exist."""
    cut = {r for i in m['inputs'] for r in (i.get('omitWhenMissing') or {}).get('remove', [])}
    for s in m.get('settings', []):
        ws = list(s.get('targets', [])) + [w for o in s.get('options', []) for w in o.get('writes', [])]
        for w in ws:
            assert w['nodeId'] in g, f'{name}: {s["key"]} -> missing node {w["nodeId"]}'
            assert w['nodeId'] not in cut, f'{name}: {s["key"]} -> cuttable node {w["nodeId"]}'


def neg_row(node, default, doc, note=None):
    field = 'value' if node in ('5509', '9008') else 'text'  # PrimitiveStringMultiline vs CLIPTextEncode
    r = {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': default, 'doc': doc,
         'targets': [{'nodeId': node, 'fieldName': field}]}
    if note:
        r['note'] = note
    return r


def lora_row(node, default, lo, hi, doc, note=None):
    r = {'key': 'loraStrength', 'label': 'LoRA strength', 'makerDefault': default, 'min': lo, 'max': hi, 'step': 0.05,
         'doc': doc, 'targets': [{'nodeId': node, 'fieldName': 'strength_model'}]}
    if note:
        r['note'] = note
    return r


def short_row(node, default, lo, hi, doc, what):
    return {'key': 'workingShortSide', 'label': 'Working short side', 'makerDefault': default, 'min': lo, 'max': hi,
            'step': 32, 'doc': doc, 'targets': [{'nodeId': node, 'fieldName': 'resize_type.shorter_size'}],
            'note': f'{what} The app sends the clip\'s own value as this setting.'}


def put_settings(m, rows):
    """Our rows first; keep rows other scripts own (modelBuild / plain cfg from common.py) after them."""
    mine = {r['key'] for r in rows}
    m['settings'] = rows + [s for s in m.get('settings', []) if s['key'] not in mine]


# ---------- Tiled Fusion Upscale family: Restore + Refine Details (RR: "Both adapters use TFU") ----------
# Sampling tile: the cards name a FIXED landscape tile (Restore 960x544, Refine 1024x576), not the graph ladder's
# aspect tile. LTXVGetTilingSizes (OFF/node/tiled_fusion_sizes.py) only offers qHD/HD/FullHD at the clip's aspect
# (4:3 qHD = 960x720), so the tile comes from two PrimitiveInts the tileSize setting writes, turned to the clip
# (portrait swaps W/H) and clamped to the canvas exactly as the node clamps its own tile (min(tile, canvas)).
TILES = [('qHD', '960×544 (Restore card)', 960, 544), ('1024x576', '1024×576 (Refine Details card)', 1024, 576),
         ('HD', '1280×736 (the graph\'s HD tile)', 1280, 736), ('FullHD', '1920×1088 (FullHD)', 1920, 1088)]


def tile_nodes(g, tw, th, canvas_w, canvas_h):
    g['S_tileW'] = prim_int(tw, 'tile width (tileSize setting)')
    g['S_tileH'] = prim_int(th, 'tile height (tileSize setting)')
    src_w, src_h = ['5548:5029', 0], ['5548:5029', 1]
    g['R_tileW'] = mexpr('min(e, a if c >= d else b)', a=['S_tileW', 0], b=['S_tileH', 0], c=src_w, d=src_h, e=canvas_w)
    g['R_tileH'] = mexpr('min(e, b if c >= d else a)', a=['S_tileW', 0], b=['S_tileH', 0], c=src_w, d=src_h, e=canvas_h)
    g['5516:9100']['inputs']['tile_width'] = ['R_tileW', 1]
    g['5516:9100']['inputs']['tile_height'] = ['R_tileH', 1]


def tile_row(default, doc, note):
    return {'key': 'tileSize', 'label': 'Tile size', 'makerDefault': default, 'doc': doc, 'note': note,
            'options': [{'value': v, 'label': lab, 'writes': [{'nodeId': 'S_tileW', 'fieldName': 'value', 'value': w},
                                                              {'nodeId': 'S_tileH', 'fieldName': 'value', 'value': h}]}
                        for v, lab, w, h in TILES]}


def exact_tail(g, w_link, h_link):
    """LTX-4 tail (as ltx-tiled-fusion-4k's T1): lanczos ImageScale of the decoded frames to the exact asked size
    before CreateVideo. Default = the canvas itself (a no-op) until the app sends out_width/out_height."""
    g['T1'] = {'class_type': 'ImageScale', '_meta': {'title': 'exact output size'},
               'inputs': {'upscale_method': 'lanczos', 'width': w_link, 'height': h_link, 'crop': 'disabled',
                          'image': ['5518:5538', 0]}}
    g['5518:4849']['inputs']['images'] = ['T1', 0]


TAIL_INPUTS = [
    {'nodeId': 'T1', 'fieldName': 'width', 'type': 'number', 'role': 'out_width', 'required': False,
     'description': 'Exact delivered width (even). The canvas is lanczos-scaled to it (never cropped). Not sent = the canvas.'},
    {'nodeId': 'T1', 'fieldName': 'height', 'type': 'number', 'role': 'out_height', 'required': False,
     'description': 'Exact delivered height (even). Not sent = the canvas.'},
]


def enhance_row(switch_node, default, doc):
    return {'key': 'enhancePrompt', 'label': 'Prompt Enhance', 'makerDefault': default, 'doc': doc,
            'targets': [{'nodeId': switch_node, 'fieldName': 'switch'}],
            'note': 'On = a small Gemma rewrites your words first; the words that really reached the model are shown after the run.'}


def restore(g, m):
    # Canvas (RR "Restore archive footage" step 3): "1440 × 1056 or 1440 × 1088 for 4:3 material and 1920 × 1088 for
    # 16:9 material" = the clip's aspect fitted into a 1920x1088 box (turned for portrait), /32 (nearest). The ladder's
    # FullHD step would give 4:3 -> 1920x1440 (not the card), so EmptyLTXVLatentVideo 9002:3059 + the guide resize
    # 9002:9201 take R_canvasW/H instead of 9002:9200 outputs 4/5. outputSize scales the box (4K = 2x, 8K = 4x).
    g['S_boxW'] = prim_int(1920, 'canvas box long side (outputSize setting)')
    g['S_boxH'] = prim_int(1088, 'canvas box short side (outputSize setting)')
    w, h = ['5548:5029', 0], ['5548:5029', 1]
    k = 'min(c / max(a, b), d / min(a, b))'
    g['R_canvasW'] = mexpr(f'floor(a * {k} / 32 + 0.5) * 32', a=w, b=h, c=['S_boxW', 0], d=['S_boxH', 0])
    g['R_canvasH'] = mexpr(f'floor(b * {k} / 32 + 0.5) * 32', a=w, b=h, c=['S_boxW', 0], d=['S_boxH', 0])
    for n in ('9002:3059', '9002:9201'):
        g[n]['inputs']['width'], g[n]['inputs']['height'] = ['R_canvasW', 1], ['R_canvasH', 1]
    g['9002:9200']['inputs'].update(tile_size='qHD', output_size='FullHD')  # only its summary (9101) + tile_frames/overlap are used
    tile_nodes(g, 960, 544, ['R_canvasW', 1], ['R_canvasH', 1])
    exact_tail(g, ['R_canvasW', 1], ['R_canvasH', 1])
    g['5004:5606']['inputs']['strength_model'] = 1
    g['5014:5556']['inputs']['switch'] = False
    g['5509']['inputs']['value'] = ''
    for i in TAIL_INPUTS:
        set_input(m, i)
    for i in m['inputs']:
        if i.get('role') == 'output_size':
            i['description'] = 'Unused by the run (the outputSize setting sets the canvas box); only the tiling summary node 9101 reads it.'
    boxes = [('FullHD', 'Full HD (fits 1920×1088)', 1920, 1088), ('4K', '4K (fits 3840×2176)', 3840, 2176),
             ('8K', '8K (fits 7680×4352)', 7680, 4352)]
    put_settings(m, [
        tile_row('qHD', f'{RR} (Restore: "using a 960 × 544 sampling tile")',
                 'The square the model paints at a time. The Restore card: 960×544.'),
        {'key': 'outputSize', 'label': 'Working size', 'makerDefault': 'FullHD',
         'doc': f'{RR} (Restore: "1440 × 1056 or 1440 × 1088 for 4:3 material and 1920 × 1088 for 16:9")',
         'note': 'Your clip\'s shape fitted in this box (/32). The maker restores at Full HD, then runs Refine Details for 4K.',
         'options': [{'value': v, 'label': lab, 'writes': [{'nodeId': 'S_boxW', 'fieldName': 'value', 'value': bw},
                                                           {'nodeId': 'S_boxH', 'fieldName': 'value', 'value': bh}]}
                     for v, lab, bw, bh in boxes]},
        lora_row('5004:5606', 1, 1, 1, f'{TFU} node 5004:5606 (strength 1) + Restore card (1.0 only, per the 2026-11-14 audit)',
                 'The Restore LoRA is used at full strength only.'),
        neg_row('5509', '', f'{TFU} node 5509 (empty); {RR} step 4',
                'The maker: put modern objects, logos, signage or lettering the model must not invent here.'),
        enhance_row('5014:5556', False, f'{TFU} node 5014:5556 (switch false = off)'),
    ])
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'
    m['notes'] = ['Restore LoRA on the official Tiled Fusion Upscale graph (docs Refine & Restore). Canvas = the clip\'s shape '
                  'fitted in 1920×1088 (turned for portrait), /32 nearest (R_canvasW/H): 4:3 -> 1440×1088, 16:9 -> 1920×1088.',
                  'Tile 960×544 (card), turned to the clip, never bigger than the canvas (R_tileW/H). Exact output: tail T1 '
                  '(lanczos) to out_width×out_height; not sent = the canvas. Node 9101\'s tiling summary shows the graph ladder, not this canvas.']


def refine(g, m):
    # Canvas = the graph's own ladder (9002:9200 outputs 4/5, RR: "choose the output size"); default 4K (RR:
    # "a 1024 × 576 sampling tile, and the 4K output size"; TFU's selector says FullHD — in the note).
    g['9002:9200']['inputs']['output_size'] = '4K'
    tile_nodes(g, 1024, 576, ['9002:9200', 4], ['9002:9200', 5])
    exact_tail(g, ['9002:9200', 4], ['9002:9200', 5])
    g['5004:5606']['inputs']['strength_model'] = 1
    g['5014:5556']['inputs']['switch'] = False
    g['5509']['inputs']['value'] = ''
    for i in TAIL_INPUTS:
        set_input(m, i)
    for i in m['inputs']:
        if i.get('role') == 'output_size':
            i['description'] = 'Overwritten by the outputSize setting (settings run after inputs): send setting:outputSize.'
    put_settings(m, [
        tile_row('1024x576', f'{RR} (Refine Details: "trained for a 1024 × 576 working tile")',
                 'The square the model paints at a time. The Refine Details card: 1024×576 (the graph file\'s own tile is HD).'),
        {'key': 'outputSize', 'label': 'Output size', 'makerDefault': '4K', 'targets': [{'nodeId': '9002:9200', 'fieldName': 'output_size'}],
         'doc': f'{RR} ("a 1024 × 576 sampling tile, and the 4K output size"; 8K: "refine to 4K first, resize that result to 8K with Lanczos")',
         'note': 'Long side 1920 / 3840 / 7680 at your clip\'s shape. The graph file\'s own pick is Full HD; the maker\'s sweet spot is 4K.',
         'options': [{'value': 'FullHD', 'label': 'Full HD'}, {'value': '4K', 'label': '4K'}, {'value': '8K', 'label': '8K'}]},
        lora_row('5004:5606', 1, 0, 1, f'{TFU} node 5004:5606 (strength 1)',
                 'Full strength is the maker\'s setting; lower keeps more of the source look.'),
        neg_row('5509', '', f'{TFU} node 5509 (empty)'),
        enhance_row('5014:5556', False, f'{TFU} node 5014:5556 (switch false = off)'),
    ])
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'
    m['notes'] = ['Refine Details LoRA on the official Tiled Fusion Upscale graph. Canvas = the graph ladder (9002:9200 outputs 4/5) '
                  'at outputSize (default 4K, the docs\' sweet spot).',
                  'Tile 1024×576 (card), turned to the clip, never bigger than the canvas (R_tileW/H). Exact output: tail T1 '
                  '(lanczos) to out_width×out_height; not sent = the canvas.']


def tiled4k(g, m):
    # Official defaults TFN node 9002:9200: tile FullHD, canvas FullHD, output 4K. T1's default follows the plan's
    # output (outputs 4/5) instead of a fixed 3840x2160, so an 8K pick without out_width/out_height is not squashed.
    g['9002:9200']['inputs'].update(tile_size='FullHD', output_size='4K')
    g['T1']['inputs']['width'], g['T1']['inputs']['height'] = ['9002:9200', 4], ['9002:9200', 5]
    g['5014:5556']['inputs']['switch'] = False
    for i in m['inputs']:
        if i.get('role') == 'output_size':
            i['description'] = 'Overwritten by the outputSize setting (settings run after inputs): send setting:outputSize.'
        if i.get('role') in ('out_width', 'out_height'):
            i['description'] = i['description'].split(' Not sent')[0] + ' Not sent = the /32 canvas of the plan.'
    put_settings(m, [
        {'key': 'tileSize', 'label': 'Tile size', 'makerDefault': 'FullHD', 'targets': [{'nodeId': '9002:9200', 'fieldName': 'tile_size'}],
         'doc': f'{TFN} node 9002:9200 (tile FullHD, canvas FullHD, output 4K)',
         'note': 'Long side 960 / 1280 / 1920 at your clip\'s shape, never bigger than the Full HD stage-1 canvas.',
         'options': [{'value': 'qHD', 'label': 'qHD (960)'}, {'value': 'HD', 'label': 'HD (1280)'}, {'value': 'FullHD', 'label': 'Full HD (1920)'}]},
        {'key': 'outputSize', 'label': 'Output size', 'makerDefault': '4K', 'targets': [{'nodeId': '9002:9200', 'fieldName': 'output_size'}],
         'doc': f'{TFN} node 9002:9200 (output 4K)',
         'note': 'Long side 1920 / 3840 / 7680 at your clip\'s shape; 8K adds a second latent x2 (needs the 80 GB card).',
         'options': [{'value': 'FullHD', 'label': 'Full HD'}, {'value': '4K', 'label': '4K'}, {'value': '8K', 'label': '8K'}]},
        enhance_row('5014:5556', False, f'{TFN} node 5014:5556 (switch false = off)'),
    ])
    m['effectivePromptNode'] = '5544'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'


# ---------- Foley V2A ----------
FOLEY_NEG = ('music, melody, song, singing, vocals, score, soundtrack, beat, instrumental backing, speech, dialogue, '
             'talking, narration, tinny, thin, harsh, clipped, distorted, low bitrate, static, noise, room tone')


def foley(g, m):
    # FOL nodes 7+8: n = 1+8k frames, then a[:n] BEFORE VAEEncode 9 (ours fed 9 the untrimmed loader frames).
    # ArbitraryCode 8 (internal) -> core ImageFromBatch(batch_index 0, length n) = the same slice.
    g['8'] = {'class_type': 'ImageFromBatch', '_meta': {'title': 'frames[:N] (official node 8: trim to 1+8k before encode)'},
              'inputs': {'image': ['6', 0], 'batch_index': 0, 'length': ['7', 1]}}
    g['9']['inputs']['pixels'] = ['8', 0]
    stg = 1.0 if STG_PIN_FIXED else 0.0
    g['14']['inputs']['stg'] = stg
    g['15']['inputs']['stg'] = stg
    g['14']['inputs']['cfg'] = 6.0
    g['2']['inputs']['strength_model'] = 1.0
    for n, f in (('6', 'force_rate'), ('11', 'frame_rate'), ('13', 'video_fps')):
        g[n]['inputs'][f] = 24
    g['5']['inputs']['text'] = FOLEY_NEG
    for i in m['inputs']:
        if i.get('role') == 'load_width':
            i['description'] = ('The clip is read at this width (the sound only needs the movement): the card\'s training size is '
                                '960×544, so the app sends a 544-short-side proxy at the clip\'s shape, /32.')
    stg_note = ('The maker\'s 1.0 (block 29) is on.' if STG_PIN_FIXED else
                'Off: the maker runs 1.0 (block 29), but the GPU\'s LTX node pack (44c8a36b) crashes on it; fixed upstream in '
                '339ecc13 — on once the pod is updated.')
    put_settings(m, [
        lora_row('2', 1.0, 0.8, 1.0, f'{FOLEY_CARD}: "LoRA strength 0.8–1.0 (demos used full strength)"'),
        {'key': 'cfg', 'label': 'Sound CFG', 'makerDefault': 6, 'min': 4, 'max': 8, 'step': 0.5,
         'doc': f'{FOLEY_CARD}: "Guidance scale 6.0 (prefer 6–8 over 4)"; foley.json node 14 (AUDIO cfg 6)',
         'targets': [{'nodeId': '14', 'fieldName': 'cfg'}],
         'note': 'How hard the sound follows your words. Near 4 it often goes almost silent. (The picture is frozen; its CFG stays 1.)'},
        {'key': 'attentionStrength', 'label': 'STG (sound guidance)', 'makerDefault': stg, 'min': 0, 'max': 1 if STG_PIN_FIXED else 0,
         'step': 0.1, 'doc': f'{FOLEY_CARD}: "STG: scale 1.0, block [29], mode stg_av"; foley.json nodes 14/15 (stg 1.0)',
         'targets': [{'nodeId': '14', 'fieldName': 'stg'}, {'nodeId': '15', 'fieldName': 'stg'}], 'note': stg_note},
        {'key': 'fps', 'label': 'Frame rate', 'makerDefault': 24, 'min': 12, 'max': 30, 'step': 1,
         'doc': f'{FOLEY_CARD}: "Use 960×544 video at 24 fps"; foley.json node 6 (force_rate 24)',
         'targets': [{'nodeId': '6', 'fieldName': 'force_rate'}, {'nodeId': '11', 'fieldName': 'frame_rate'},
                     {'nodeId': '13', 'fieldName': 'video_fps'}],
         'note': 'The clip is read at this rate. Trained at 24; the frame count the app sends is seconds × this rate.'},
        neg_row('5', FOLEY_NEG, 'foley.json node 5 (the card\'s music/speech negative)',
                'Keeps music and speech out (the card: keep this list).'),
    ])
    m['notes'] = ['30 steps, audio CFG 6, modality 3 (official). Frames trimmed to 1+8k before the encode (official node 8).',
                  'STG: official 1.0 on block 29; ' + ('on.' if STG_PIN_FIXED else
                  'OFF until the pod\'s ComfyUI-LTXVideo pin >= 339ecc13 (stg.py AttentionTensorContainer fix).'),
                  '24 fps load (force_rate); the card\'s training size is 960×544 (the app\'s proxy: 544 short side).']


# ---------- Dub-It: stage sizes from the clip ----------
def dubit(g, m):
    # DUB's ComfyUI file stretches every clip to 960x544 -> 1920x1088 (crop disabled). The maker's own pipeline
    # (LTX-2 packages/ltx-pipelines/src/ltx_pipelines/dubit.py: stage_1 = width // 2, height // 2 of the asked size)
    # makes stage 1 = half the made size. So: made size = the clip's shape, short side <= 1088 (DUB 1920x1088),
    # /64 (same formula as the app's frameInputs); stage 1 = half of what 5003 really made (D_s2), so an app-sent
    # width/height alone keeps both stages in step.
    g['D_src'] = {'class_type': 'GetImageSize', '_meta': {'title': 'clip size'}, 'inputs': {'image': ['5010', 0]}}
    w, h = ['D_src', 0], ['D_src', 1]
    g['D_W'] = mexpr('max(256, floor(a * min(1, 1088 / min(a, b)) / 64 + 0.5) * 64)', a=w, b=h)
    g['D_H'] = mexpr('max(256, floor(b * min(1, 1088 / min(a, b)) / 64 + 0.5) * 64)', a=w, b=h)
    g['5003']['inputs']['resize_type.width'] = ['D_W', 1]
    g['5003']['inputs']['resize_type.height'] = ['D_H', 1]
    g['D_s2'] = {'class_type': 'GetImageSize', '_meta': {'title': 'stage-2 size'}, 'inputs': {'image': ['5003', 0]}}
    g['D_W1'] = mexpr('floor(a / 2)', a=['D_s2', 0])
    g['D_H1'] = mexpr('floor(a / 2)', a=['D_s2', 1])
    g['5009']['inputs']['resize_type.width'] = ['D_W1', 1]
    g['5009']['inputs']['resize_type.height'] = ['D_H1', 1]
    g['3059']['inputs']['width'] = ['D_W1', 1]
    g['3059']['inputs']['height'] = ['D_H1', 1]
    g['5012']['inputs']['strength_model'] = 1
    for n in ('5004', '5014'):
        g[n]['inputs']['strength'] = 1
    g['2612']['inputs']['text'] = 'pc game, console game, video game, cartoon, childish, ugly'
    desc = {'width': 'Made width. Not sent = the clip\'s shape, short side <= 1088, /64 (graph D_W).',
            'height': 'Made height. Not sent = the clip\'s shape (graph D_H).',
            'width1': 'Not needed any more: stage 1 = half of the made size (graph D_W1). If sent it overrides that.',
            'height1': 'Not needed any more (graph D_H1). If sent it overrides that.',
            'latent_w': 'Not needed any more (graph D_W1). If sent it overrides that.',
            'latent_h': 'Not needed any more (graph D_H1). If sent it overrides that.'}
    for i in m['inputs']:
        if i.get('role') in desc:
            i['description'] = desc[i['role']]
    put_settings(m, [
        lora_row('5012', 1, 0, 1, 'LTX-2.3_ICLoRA_DubIt_Two_Stage_Distilled.json node 5012 (strength 1)',
                 'The Dub-It card gives no range; the maker\'s graph runs 1.0.'),
        {'key': 'guideStrength', 'label': 'Clip guide strength', 'makerDefault': 1, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{DUB_DOC} (--reference-strength default 1.0); DubIt graph nodes 5004/5014 (strength 1)',
         'targets': [{'nodeId': '5004', 'fieldName': 'strength'}, {'nodeId': '5014', 'fieldName': 'strength'}],
         'note': 'How closely both stages follow your clip.'},
        neg_row('2612', 'pc game, console game, video game, cartoon, childish, ugly', f'{DUB_DOC} (Workflow Details: Negative prompt)'),
    ])
    m['notes'] = ['Made size = the clip\'s shape (short side <= 1088, /64); stage 1 = half, then x2 latent upscale '
                  '(ltx-2.3-spatial-upscaler-x2-1.1) guided at the made size — the maker\'s dubit.py rule.']


# ---------- Outpaint / Reframe ----------
def outpaint25(g, m):
    # Reframe shrink, graph side: 5408:5371 "scale to multiple" 64 = core scale_to_multiple_cover: FLOORS both sides to
    # /64 and centre-crops (a 1422x800 clip loses 25 rows and 14 columns of picture). The pad (5408:5363) puts the
    # clip in a /64 target anyway (5408:5360 then checks /64), so multiple 1 keeps every pixel (scale_to_multiple_cover
    # returns its input for multiple <= 1). Deviation from OP25, on purpose: the shot must stay whole.
    g['5408:5371']['inputs']['resize_type.multiple'] = 1
    # Prompt Enhance (OP25 5408:5608 t2v enhancer + 5408:5610 on/off switch true + PreviewAny 5429), cut by build.py,
    # restored at the official default. OP25's image enhancer 5408:5406 + its picker 5408:5609 need the first-frame
    # image (2004), which is bypassed in OP25 (use-image false -> 5609 always picks 5608), so 5610 reads 5608 directly.
    g['5408:5608'] = {'class_type': 'TextGenerateLTX2Prompt', '_meta': {'title': 'Positive prompt (t2v) enhancer - TextGenerateLTX2Prompt'},
                      'inputs': {'prompt': ['5404', 0], 'max_length': 600, 'sampling_mode': 'on', 'sampling_mode.temperature': 0.01,
                                 'sampling_mode.top_k': 0, 'sampling_mode.top_p': 1, 'sampling_mode.min_p': 0,
                                 'sampling_mode.repetition_penalty': 1.15, 'sampling_mode.seed': 0, 'sampling_mode.presence_penalty': 0,
                                 'thinking': False, 'use_default_template': True, 'mtp': 'auto', 'clip': ['5407:5605', 0]}}
    g['5408:5610'] = {'class_type': 'ComfySwitchNode', '_meta': {'title': 'prompt source (enhanced or raw) - If/Else Switch'},
                      'inputs': {'switch': True, 'on_false': ['5404', 0], 'on_true': ['5408:5608', 0]}}
    g['5408:2483']['inputs']['text'] = ['5408:5610', 0]
    g['5429'] = {'class_type': 'PreviewAny', '_meta': {'title': 'Effective positive prompt (enhanced)'}, 'inputs': {'source': ['5408:5610', 0]}}
    g['5407:5607']['inputs']['strength_model'] = 1
    g['9008']['inputs']['value'] = ''
    g['5408:5399']['inputs']['resize_type.shorter_size'] = 1024
    put_settings(m, [
        enhance_row('5408:5610', True, 'new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5408:5610 (switch true = on)'),
        lora_row('5407:5607', 1, 0, 1, 'new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5407:5607 (strength 1)',
                 'The In/Outpaint card gives no range; the maker\'s graph runs 1.0.'),
        neg_row('9008', '', 'new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 9008 (empty)'),
        short_row('5408:5399', 1024, 256, 1088, 'new_LTX-2.5_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5408:5399 (shorter side 1024)',
                  'Your clip is scaled to this short side before the new frame is painted around it.'),
    ])
    m['effectivePromptNode'] = '5429'
    m['enhancerSystemPrompt'] = 'ltx2-t2v'
    m['notes'] = ['Prompt Enhance ON (official default, t2v enhancer gemma4_e2b); the words that reached the model = PreviewAny 5429. '
                  'The card: prompt only the NEW area (or nothing) — with an empty prompt the enhancer still writes one.',
                  'The clip is never cropped: 5408:5371 multiple 1 (official 64 floors to /64 and cuts up to 63 px); the target W×H must be /64.',
                  'Image conditioning bypassed (official default).']


def outpaint23(g, m):
    put_settings(m, [
        lora_row('5011', 1, 0, 1, 'LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5011 (strength 1)',
                 'The In/Outpaint card gives no range; the maker\'s graph runs 1.0.'),
        neg_row('2612', g['2612']['inputs']['text'], 'LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 2612'),
        short_row('5393', 1024, 256, 1088, 'LTX-2.3_ICLoRA_Outpaint_Two_Stage_Distilled.json node 5393 (shorter side 1024)',
                  'Your clip is scaled to this short side before the new frame is painted around it.'),
    ])


def upscale_x4(g, m):
    put_settings(m, [
        lora_row('5016', 1, 0, 1, 'LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 5016 (strength 1); '
                 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Pixel-Spatial-Upscaler ("Lower strength keeps the output closer to the reference")',
                 'Lower keeps closer to your clip; higher invents more detail.'),
        neg_row('2612', g['2612']['inputs']['text'], 'LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 2612'),
        short_row('5007', 1088, 256, 2176, 'LTX-2.3_ICLoRA_Pixel_Spatial_Upscaler_Distilled.json node 5007 (shorter side 1088)',
                  'The made clip\'s short side (4× your clip, /32).'),
    ])


def relight(g, m):
    # No workingShortSide: the frame size is width×height (7003) and 5069 must stay a no-op AFTER the ball composite
    # (Relight card: "Composite the ball last, after every scaling step"); a separate short side would rescale the ball.
    put_settings(m, [
        lora_row('5011', 1, 1, 1, 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Relight ("LoRA strength / weight: 1.0")',
                 'The Relight LoRA is used at full strength only.'),
        neg_row('2612', g['2612']['inputs']['text'], 'HF LTX-2.3_Relight_ICLoRA_SingleStage_Distilled.json node 2612'),
    ])


JOBS = {'ltx-restore': restore, 'ltx-refine-details': refine, 'ltx-tiled-fusion-4k': tiled4k, 'ltx-foley': foley,
        'ltx-dub-it': dubit, 'ltx-outpaint-25': outpaint25, 'ltx-outpaint': outpaint23, 'ltx-upscale-x4': upscale_x4,
        'ltx-relight': relight}

if __name__ == '__main__':
    for name, fn in JOBS.items():
        wf, mf = WF / name / 'workflow.json', WF / name / 'manifest.json'
        g, m = json.loads(wf.read_text()), json.loads(mf.read_text())
        fn(g, m)
        check_links(name, g)
        safe_targets(name, m, g)
        save(wf, g)
        save(mf, m)
        print(f'{name:22} {len(g):3} nodes  settings: {", ".join(s["key"] for s in m["settings"])}')
