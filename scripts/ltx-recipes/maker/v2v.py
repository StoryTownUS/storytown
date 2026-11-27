#!/usr/bin/env python3
"""Maker recipes for the single-stage V2V IC-LoRA tools + SDR to HDR (job maker-recipes, 2026-11-14).

Runs AFTER build.py (and before common.py, which adds modelBuild + cfg). Idempotent: every change is a dict assignment
on the current workflow.json / manifest.json, so a re-run writes the same files.
usage: python3 scripts/ltx-recipes/maker/v2v.py [workflows-dir]

Sources (read 2026-11-14):
  V2V   = ComfyUI-LTXVideo example_workflows/2.5/LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json (old + new_ copy: same
          widgets). Enhancer switch 5014:5556 (cond) = False, use-image 5014:5506, frame_rate = the source fps.
  HDR   = example_workflows/2.5/HDR_workflows/LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json: Source Video 9124 PadImageNode
          (pad to multiple 32, mirror image) -> 9010 sRGB->ACEScct -> 9118 last frame -> 9119 x7 -> 9120 append ->
          9121 ((a + 6) // 8) * 8 + 1 -> 9122 trim; Decode 9127 size -> 9128/9129 (a - b) // 2 -> 9107 crop -> 9123 trim.
  CARD  = https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-<name> (README "Recommended Settings").
  ALPHA = https://docs.ltx.io/open-source-model/vfx-post-production/alpha-gen ("Requirements").
PadImageNode is NOT on the pod (workflows/ltx-pod-snapshot.json), so its mirror mode is rebuilt from core nodes
(ImageCrop / ImageFlip / ImageStitch) with the same indices as ComfyUI's pad_mirror (reflect, edge pixel not repeated);
`selfcheck()` proves the index math. The 4K HDR graph (V2V_TiledFusion_SDR_to_HDR) has no pad/freeze: left as is.
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # noqa: E402  (writes in each file's own JSON style)

WF = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'workflows')
V2V = 'LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json'
HDR = 'LTX-2.5_ICLoRA_SDR_to_HDR_Distilled.json'
CARD = 'https://huggingface.co/Lightricks/LTX-2.5-22b-IC-LoRA-'
ALPHA_DOC = 'https://docs.ltx.io/open-source-model/vfx-post-production/alpha-gen'
MINE = {'enhancePrompt', 'loraStrength', 'guideStrength', 'triggerPhrase', 'negativePrompt', 'workingShortSide', 'fps'}

# folder: card, trigger, (lora default, min, max), negative default (+ its source), working short side, fps, frame cap
TOOLS = {
    'ltx-deblur': dict(card='Deblur', trigger='DEBLUR', lora=(1.0, 0.5, 1.0),
                       lora_note='The card: sweep 0.5-1.0 if it over-sharpens (haloing, ringing).',
                       neg='worst quality, blurry, out of focus, defocused, soft, hazy, smeared, low detail, jittery, '
                           'distorted, oversharpened, haloing, ringing',
                       neg_doc='"Suggested negative prompt"', wss=544,
                       wss_note='Trained at 960x544; the card says it also generates well at native 1920x1088.'),
    'ltx-colorize': dict(card='Colorization', trigger='COLORIZE', lora=(1.0, 0.8, 1.0),
                         lora_note='The card: drop to 0.8-0.9 if colours bleed or oversaturate.',
                         neg='', neg_doc='"no negative prompt" (distilled recipe)', wss=544,
                         wss_note='Trained at 960x544; far above it can weaken the colour.'),
    'ltx-decompress': dict(card='Decompression', trigger='ENHANCE QUALITY', lora=(1.0, 1.0, 1.0),
                           lora_note='The card publishes 1.0 only (no range).',
                           neg='', neg_doc='"no negative prompt" (distilled recipe)', wss=544,
                           wss_note='Trained at 960x544; far above it can weaken artifact removal.'),
    'ltx-water': dict(card='Water-Simulation', trigger='ADD WATER', lora=(1.0, 0.9, 1.5),
                      lora_note='The card: 0.9 too weak; 1.0-1.05 natural; 1.1-1.5 floods / sea, more face drift.',
                      neg='', neg_doc='"CFG 1.0 (distilled path; no negative prompt)"', wss=1088,
                      wss_note='The card\'s distilled recipe: 1920x1088 native. (The V2V graph default is 544.)',
                      fps=24, frames=185, frames_doc='Frames F: 121, 153, 169, 185 (~7.7 s max), reference 24 fps'),
    'ltx-clean-plate': dict(card='Clean-Plate', trigger=None, lora=(1.0, 1.0, 1.0),
                            lora_note='The card: start at 1.0 (no range given).',
                            neg='person, people, human, figure, limb, arm, hand, leg, body part, backpack, shadow of a '
                                'person, leftover people, leftover figures, ghosting, semi-transparent remnants, blurry, '
                                'soft, distorted, inconsistent motion, jitter, worst quality, cartoon, video game, ugly',
                            neg_doc='"Example negative prompt"', wss=576,
                            wss_note='Trained at 1024x576; also validated at 1920x1088.', fps=25),
    'ltx-day-to-night': dict(card='Day-To-Night', trigger=None, lora=(1.0, 1.0, 1.0),
                             lora_note='The card: 1.0 (no range given).',
                             neg='daytime, bright sunlight, blue sky, overexposed, worst quality, inconsistent motion, '
                                 'blurry, jittery, distorted',
                             neg_doc='"Recommended negative prompt"', wss=448,
                             wss_note='Trained at 768x448 / 448x768.', fps=24, frames=97,
                             frames_doc='97 frames @ 24 fps (~4 s); longer clips may drift'),
    'ltx-upscale-x2': dict(card='Pixel-Spatial-Upscaler', trigger=None, lora=(1.0, 1.0, 1.0),
                           lora_note='The card: weights ship pre-scaled, 1.0 is the intended default.',
                           neg='', neg_doc='official V2V graph node 5509 (empty)', wss=None),
    # The docs' catalog pairs the 2.5 generic V2V workflow with the 2.3 card (card_url): "Recommended Settings".
    'ltx-instant-shave': dict(card='Instant-Shave', card_url='https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Instant-Shave',
                              trigger='REMOVEBEARD', lora=(1.0, 0.0, 1.0),
                              lora_note='The card: start at 1.0 and adjust to taste (it gives no range; 0 = no effect).',
                              neg='beard, mustache, facial hair, stubble, worst quality, inconsistent motion, blurry, jittery, distorted',
                              neg_doc='"Recommended negative prompt"', wss=544,
                              wss_note='Trained at 960x544 / 544x960; quality drops far from these buckets.', fps=25, frames=121,
                              frames_doc='"roughly 33-121 frames"; trained on 49 @ 25 fps, generalizes to ~121'),
    'ltx-alpha-gen': dict(card='Alpha-Gen', trigger=None, lora=(1.0, 1.0, 1.0),
                          lora_note='The card: use LoRA strength 1.0.', alpha=True, frames=121,
                          frames_doc='121 frames or fewer most predictable; 8n+1 up to 145 may work; >145 unsupported'),
}


def link_ok(g):
    bad = [(k, f, v) for k, n in g.items() for f, v in n['inputs'].items()
           if isinstance(v, list) and len(v) == 2 and isinstance(v[1], int) and isinstance(v[0], str) and v[0] not in g]
    assert not bad, f'dangling links: {bad}'


def node(g, nid, cls, title, **inputs):
    g[nid] = {'inputs': inputs, 'class_type': cls, '_meta': {'title': title}}


def mirror_pad32(g, src, P):
    """PadImageNode('pad to multiple' 32, 'mirror image') from core nodes. Pad split like ComfyUI split_padding:
    left = total // 2, right = the rest. Strips are 32 px (pads are <= 16), so the source must be >= 33 px a side.
    ponytail: ~4 full-frame copies in RAM (two stitches per axis); fine for <=1920x1088 x 145 frames."""
    node(g, f'{P}size', 'GetImageSize', 'Source size (pad)', image=src)
    for ax, i, crop_xy, flip, before, after, out_in in (
            ('w', 0, 'x', 'y-axis: horizontally', 'left', 'right', src),
            ('h', 1, 'y', 'x-axis: vertically', 'up', 'down', [f'{P}cw', 0])):
        dim = [f'{P}size', i]
        node(g, f'{P}tot{ax}', 'ComfyMathExpression', f'Pad {ax} total = to next /32',
             **{'expression': '(32 - a % 32) % 32', 'values.a': dim})
        node(g, f'{P}far{ax}', 'ComfyMathExpression', f'Far strip start = {ax} - 33',
             **{'expression': 'a - 33', 'values.a': dim})
        node(g, f'{P}off{ax}', 'ComfyMathExpression', f'Crop offset = 32 - pad before',
             **{'expression': '32 - a // 2', 'values.a': [f'{P}tot{ax}', 1]})
        node(g, f'{P}len{ax}', 'ComfyMathExpression', f'Padded {ax}',
             **{'expression': 'a + b', 'values.a': dim, 'values.b': [f'{P}tot{ax}', 1]})
        img = src if ax == 'w' else [f'{P}cw', 0]
        full = ([f'{P}size', 1] if ax == 'w' else [f'{P}lenw', 1])  # the strip's other side
        # near strip = pixels 1..32 (edge pixel 0 not repeated), far strip = pixels n-33..n-2
        for s, at in (('a', 1), ('b', [f'{P}far{ax}', 1])):
            wh = {'width': 32, 'height': full} if ax == 'w' else {'width': full, 'height': 32}
            xy = {'x': at, 'y': 0} if ax == 'w' else {'x': 0, 'y': at}
            node(g, f'{P}strip{ax}{s}', 'ImageCrop', f'Mirror strip {s} ({ax})', image=img, **wh, **xy)
            node(g, f'{P}flip{ax}{s}', 'ImageFlip', f'Mirror strip {s} flipped ({ax})',
                 image=[f'{P}strip{ax}{s}', 0], flip_method=flip)
        node(g, f'{P}st{ax}1', 'ImageStitch', f'Mirror before ({ax})', image1=img, image2=[f'{P}flip{ax}a', 0],
             direction=before, match_image_size=False, spacing_width=0, spacing_color='white')
        node(g, f'{P}st{ax}2', 'ImageStitch', f'Mirror after ({ax})', image1=[f'{P}st{ax}1', 0],
             image2=[f'{P}flip{ax}b', 0], direction=after, match_image_size=False, spacing_width=0, spacing_color='white')
        wh = ({'width': [f'{P}lenw', 1], 'height': [f'{P}size', 1], 'x': [f'{P}offw', 1], 'y': 0} if ax == 'w' else
              {'width': [f'{P}lenw', 1], 'height': [f'{P}lenh', 1], 'x': 0, 'y': [f'{P}offh', 1]})
        node(g, f'{P}c{ax}', 'ImageCrop', f'Mirror-padded ({ax})', image=[f'{P}st{ax}2', 0], **wh)
    return [f'{P}ch', 0]


def freeze_pad(g, img):
    """HDR official Source Video 9118-9122: append the last frame x7, trim to the next 8k+1 (needs 5548:5029 = size)."""
    node(g, '5548:9118', 'ImageFromBatch', 'Last frame', image=img, batch_index=-1, length=1)
    node(g, '5548:9119', 'RepeatImageBatch', 'Freeze last frame x7', image=['5548:9118', 0], amount=7)
    node(g, '5548:9120', 'BatchImagesNode', 'Append frozen frames',
         **{'images.image0': img, 'images.image1': ['5548:9119', 0]})
    node(g, '5548:9121', 'ComfyMathExpression', 'Frame count -> next 8k+1',
         **{'expression': '((a + 6) // 8) * 8 + 1', 'values.a': ['5548:5029', 2]})
    node(g, '5548:9122', 'ImageFromBatch', 'Trim to 8k+1 frames', image=['5548:9120', 0], batch_index=0,
         length=['5548:9121', 1])
    return ['5548:9122', 0]


def crop_back(g, decoded, size):
    """HDR official Decode 9127/9128/9129/9107/9123: crop the mirror padding off, drop the frozen frames.
    `size` = GetImageSize of the un-padded source (w, h, frames)."""
    node(g, '5518:9127', 'GetImageSize', 'Decoded (padded) size', image=decoded)
    node(g, '5518:9128', 'ComfyMathExpression', 'Crop x = (padded - source) // 2',
         **{'expression': '(a - b) // 2', 'values.a': ['5518:9127', 0], 'values.b': [size, 0]})
    node(g, '5518:9129', 'ComfyMathExpression', 'Crop y = (padded - source) // 2',
         **{'expression': '(a - b) // 2', 'values.a': ['5518:9127', 1], 'values.b': [size, 1]})
    node(g, '5518:9107', 'ImageCrop', 'Crop back to source size', image=decoded, width=[size, 0], height=[size, 1],
         x=['5518:9128', 1], y=['5518:9129', 1])
    node(g, '5518:9123', 'ImageFromBatch', 'Drop frozen frames', image=['5518:9107', 0], batch_index=0,
         length=[size, 2])
    return ['5518:9123', 0]


def frame_cap(g, m, cap, doc):
    """Role `frames` = the most frames the graph reads (ImageFromBatch clamps, so a shorter clip passes whole).
    The app must refuse/say a longer clip loudly — the graph alone would cut it."""
    node(g, '5548:F_cap', 'ImageFromBatch', 'Frame cap (role frames)', image=['5548:9006', 0], batch_index=0, length=cap)
    g['5548:5026']['inputs']['input'] = ['5548:F_cap', 0]
    # the source sound follows the capped picture (else the audio latent is the whole long clip)
    node(g, '5548:F_audio', 'TrimAudioDuration', 'Sound = capped picture length', audio=['5548:9012', 0],
         start_index=0, duration=['5548:9010', 0])
    g['9002:9007']['inputs']['audio'] = ['5548:F_audio', 0]
    add_input(m, {'nodeId': '5548:F_cap', 'fieldName': 'length', 'type': 'number', 'role': 'frames', 'required': False,
                  'description': f'Most frames read from the clip (default {cap}; {doc}). The app sends it and refuses '
                                 f'a longer clip loudly - the graph alone would cut the tail.'})


def vhs_loader(g, m, cap):
    """Recipes with a card fps: LoadVideo + GetVideoComponents -> VHS_LoadVideo (same id 5001, as workflows/ltx-foley
    maps role source_video -> `video`), force_rate <- S_fps, so frames are REALLY resampled (VHS force_rate 0 = the
    clip's own rate, never used here) and its sound stays the loaded span. The frame cap moves to frame_load_cap
    (counted after the resample; 0 = no cap). format 'None' = no VHS frame-count rounding."""
    node(g, '5001', 'VHS_LoadVideo', 'Load clip at the card fps (VHS force_rate)', video='',
         force_rate=['S_fps', 0], custom_width=0, custom_height=0, frame_load_cap=cap or 0, skip_first_frames=0,
         select_every_nth=1, format='None')
    g.pop('5548:9006', None)
    g.pop('5548:F_cap', None)
    g['5548:5026']['inputs']['input'] = ['5001', 0]
    g['5548:9012']['inputs']['audio1'] = ['5001', 2]
    for i in m['inputs']:
        if i.get('role') == 'source_video':
            i.update(fieldName='video', description='The clip (mp4), loaded by VHS_LoadVideo and resampled to the '
                                                    'fps setting. Size + length + sound come from it.')
        if i.get('role') == 'frames':
            i.update(nodeId='5001', fieldName='frame_load_cap')
        for r in i.get('omitWhenMissing', {}).get('rewire', []):
            if r['to'] == ['5548:9006', 0]:
                r['to'] = ['5001', 0]  # the cut image input falls back to the (resampled) clip frames


def add_input(m, row):
    m['inputs'] = [i for i in m['inputs'] if i.get('role') != row['role']] + [row]


def set_desc(m, role, text):
    for i in m['inputs']:
        if i.get('role') == role:
            i['description'] = text


def put_settings(m, rows):
    m['settings'] = [s for s in m.get('settings', []) if s['key'] not in MINE] + rows


def v2v(folder, t):
    d = WF / folder
    g, m = json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())
    card = t.get('card_url') or CARD + t['card']
    rows = []
    prompt_users = [('5014:9004', 'prompt'), ('5014:5546', 'prompt'), ('5014:5556', 'on_false'), ('5014:5504', 'prompt')]
    if t.get('alpha'):
        # Card "Prompt: Always empty" / docs "An empty prompt": the encoder reads this empty string, never role prompt.
        node(g, 'S_emptyPrompt', 'PrimitiveStringMultiline', 'Alpha Gen prompt (always empty)', value='')
        for nid, f in prompt_users:
            g[nid]['inputs'][f] = ['S_emptyPrompt', 0]
        g['5014:5556']['inputs']['switch'] = False  # no enhancer: it would write words into the empty prompt
        set_desc(m, 'prompt', 'Ignored: Alpha Gen\'s prompt is always empty (model card). The encoder reads node '
                              'S_emptyPrompt; 5544 shows the empty words that ran.')
        alpha(g, m)
    else:
        src = ['5508', 0]
        if t['trigger']:
            # triggerPhrase: the app's prompt carries the token {trigger}; StringReplace puts the (editable) phrase in.
            node(g, 'S_trigger', 'PrimitiveString', 'Trigger phrase (setting triggerPhrase)', value=t['trigger'])
            node(g, 'P_trigger', 'StringReplace', 'Prompt with the trigger phrase', string=['5508', 0],
                 find='{trigger}', replace=['S_trigger', 0])
            src = ['P_trigger', 0]
            rows.append({'key': 'triggerPhrase', 'label': 'Trigger phrase', 'makerDefault': t['trigger'],
                         'doc': f'{card} ("How It Works": the trained prompt convention)',
                         'targets': [{'nodeId': 'S_trigger', 'fieldName': 'value'}],
                         'note': f'The LoRA was trained with the word {t["trigger"]} in every prompt; it fills {{trigger}} in the words sent.'})
            if m.get('promptTemplate'):
                m['promptTemplate'] = m['promptTemplate'].replace(t['trigger'], '{trigger}')
        for nid, f in prompt_users:
            g[nid]['inputs'][f] = src
        g['5014:5556']['inputs']['switch'] = False
        rows.append({'key': 'enhancePrompt', 'label': 'Prompt Enhance', 'makerDefault': False,
                     'doc': f'{V2V} node 5014 widget "cond" = False (switch 5014:5556)',
                     'targets': [{'nodeId': '5014:5556', 'fieldName': 'switch'}],
                     'note': 'Off in the maker\'s graph. On = Gemma rewrites your words first (it may drop the trigger phrase); you see what it wrote.'})
        m['effectivePromptNode'] = '5544'
        m['enhancerSystemPrompt'] = 'ltx2-t2v'  # use-image 5014:5506 = off -> 5014:5555 picks the t2v enhancer 9004
        g['5509']['inputs']['value'] = t['neg']
        rows.append({'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': t['neg'],
                     'doc': f'{card} ({t["neg_doc"]})', 'targets': [{'nodeId': '5509', 'fieldName': 'value'}],
                     'note': 'Has no pull at CFG 1 (the distilled default); it matters only if CFG is raised.'})
        if t['wss']:
            g['5548:5026']['inputs']['resize_type.shorter_size'] = t['wss']
            rows.append({'key': 'workingShortSide', 'label': 'Working size (short side)', 'makerDefault': t['wss'],
                         'min': 256, 'max': 1088, 'step': 32,
                         'doc': f'{card} ("Recommended Settings": resolution); {V2V} node 5548:5026 (544)',
                         'targets': [{'nodeId': '5548:5026', 'fieldName': 'resize_type.shorter_size'}],
                         'note': t['wss_note'] + ' The made clip is this size.'})
            set_desc(m, 'short_side', 'Overwritten by the workingShortSide setting (its choice or the maker default '
                                      f'{t["wss"]}) - send the size as setting:workingShortSide.')
        if t.get('frames'):
            frame_cap(g, m, t['frames'], t['frames_doc'])
        if t.get('fps'):
            # fps: one PrimitiveFloat feeds every place the graph used the clip's own fps (conditioning x2, the made
            # video, the sound length). No frame-rate resampler is on the pod: the app must hand in a clip AT this fps.
            node(g, 'S_fps', 'PrimitiveFloat', 'Frame rate (setting fps)', value=float(t['fps']))
            for nid, f in (('5014:1241', 'frame_rate'), ('9002:9005', 'frame_rate'), ('5518:4849', 'fps'),
                           ('5548:9010', 'values.b')):
                g[nid]['inputs'][f] = ['S_fps', 0]
            rows.append({'key': 'fps', 'label': 'Frame rate', 'makerDefault': t['fps'], 'min': t['fps'], 'max': t['fps'],
                         'doc': f'{card} (trained / reference at {t["fps"]} fps; "resample the frame rate if the source differs")',
                         'targets': [{'nodeId': 'S_fps', 'fieldName': 'value'}],
                         'note': f'The clip is resampled to {t["fps"]} fps on load (frames dropped or repeated, the '
                                 'length and sound stay the same) and made at that rate.'})
            vhs_loader(g, m, t.get('frames'))
    lo, mn, mx = t['lora']
    g['5004:5606']['inputs']['strength_model'] = int(lo) if lo == int(lo) else lo
    rows.insert(0, {'key': 'loraStrength', 'label': 'Effect strength', 'makerDefault': lo, 'min': mn, 'max': mx,
                    'step': 0.05, 'doc': f'{card} ("Recommended Settings": LoRA strength)',
                    'targets': [{'nodeId': '5004:5606', 'fieldName': 'strength_model'}], 'note': t['lora_note']})
    g['9002:5012']['inputs']['strength'] = 1
    rows.append({'key': 'guideStrength', 'label': 'Clip guide strength', 'makerDefault': 1, 'min': 0, 'max': 1,
                 'step': 0.05, 'doc': f'{V2V} node 9002:5012 LTXAddVideoICLoRAGuide strength 1',
                 'targets': [{'nodeId': '9002:5012', 'fieldName': 'strength'}],
                 'note': 'How tightly the made clip follows yours. The maker runs 1.0.'})
    if t.get('alpha'):
        m['effectivePromptNode'] = '5544'
    put_settings(m, rows)
    link_ok(g)
    save(d / 'workflow.json', g)
    save(d / 'manifest.json', m)


def alpha(g, m):
    """Alpha Gen: cap -> resize (short_side) -> mirror pad /32 -> freeze to 8k+1 -> model -> crop + trim back; the
    ProRes tail joins the matte to the SAME frames it was made from (5548:5026), same W x H x frames."""
    frame_cap(g, m, 121, TOOLS['ltx-alpha-gen']['frames_doc'])
    padded = mirror_pad32(g, ['5548:5026', 0], '5548:MP_')
    g['5548:5029']['inputs']['image'] = padded            # official: 5029 = padded size, source frame count
    guide = freeze_pad(g, padded)
    g['9002:5012']['inputs']['image'] = guide
    g['9002:3059']['inputs']['length'] = ['5548:9121', 1]
    node(g, '5548:9125', 'GetImageSize', 'Source size', image=['5548:5026', 0])
    out = crop_back(g, ['5518:5538', 0], '5548:9125')
    g['5518:4849']['inputs']['images'] = out
    g['A1']['inputs']['image'] = out
    g['A2']['inputs']['image'] = ['5548:5026', 0]
    set_desc(m, 'short_side', 'Shorter side of the clip the model sees: the app sends the clip\'s OWN short side (no /32 '
                              'rounding), lowered only so the frame fits 1920x1088 (docs). The graph mirror-pads to /32 '
                              'and crops back: the matte and the ProRes master are exactly that size.')
    m['notes'] = [n for n in m['notes'] if not n.startswith('Alpha Gen docs (')] + [
        f'Alpha Gen docs ({ALPHA_DOC}): pad (never stretch) to /32 - mirror pad as the official SDR-to-HDR graph does '
        '(node 9124), cropped back after decode; frames frozen to 8n+1 and trimmed back; prompt always empty; '
        '<=1920x1088; <=121 frames best, <=145 max. The Chunked_Full workflow (dev model, 15 steps, stretches to /32, '
        'StartLoop chunks of 81) is NOT used: the docs name the single-stage V2V graph and say it does not chunk.']


CROSS = 'https://huggingface.co/Lightricks/LTX-2.3-22b-IC-LoRA-Cross-Eyed'
V2V23 = 'LTX-2.3_V2V_ICLoRA_Single_Stage_Distilled.json'


def cross_eyed(folder='ltx-cross-eyed'):
    """2.3 V2V graph + the Cross-Eyed card: LoRA strength, the card's negative, the 960x544 bucket, 8n+1 frames."""
    d = WF / folder
    g, m = json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())
    neg = g['2612']['inputs']['text']
    rows = [
        {'key': 'loraStrength', 'label': 'Effect strength', 'makerDefault': 1, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{V2V23} node 5011 (IC-LoRA strength 1; the card gives none)',
         'targets': [{'nodeId': '5011', 'fieldName': 'strength_model'}], 'note': '0 = no effect.'},
        {'key': 'negativePrompt', 'label': 'Negative prompt', 'makerDefault': neg, 'doc': f'{CROSS} ("Example Prompts": Negative)',
         'targets': [{'nodeId': '2612', 'fieldName': 'text'}], 'note': 'Has little pull at CFG 1 (the distilled graph).'},
        {'key': 'workingShortSide', 'label': 'Working size (short side)', 'makerDefault': 544, 'min': 256, 'max': 1088, 'step': 32,
         'doc': f'{CROSS} (resolution buckets 960x544 / 544x960); {V2V23} node 5101 (544)',
         'targets': [{'nodeId': '5101', 'fieldName': 'resize_type.shorter_size'}], 'note': 'The made clip is this size.'},
        {'key': 'guideStrength', 'label': 'Clip guide strength', 'makerDefault': 1, 'min': 0, 'max': 1, 'step': 0.05,
         'doc': f'{V2V23} node 5012 LTXAddVideoICLoRAGuide strength 1', 'targets': [{'nodeId': '5012', 'fieldName': 'strength'}],
         'note': 'How tightly the made clip follows yours. The maker runs 1.0.'},
    ]
    put_settings(m, rows)
    m['effectivePromptNode'] = '5544'
    link_ok(g)
    save(d / 'workflow.json', g)
    save(d / 'manifest.json', m)


def hdr(folder='ltx-sdr-to-hdr'):
    d = WF / folder
    g, m = json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())
    g.pop('5548:5026', None)  # 'scale to multiple' 32 = a stretch; the official graph pads instead
    padded = mirror_pad32(g, ['5548:9006', 0], '5548:MP_')   # official 9124 PadImageNode (mirror image)
    g['5548:9010']['inputs']['image'] = padded                # official: pad in sRGB, then sRGB -> ACEScct
    g['5548:5029']['inputs']['image'] = ['5548:9010', 0]      # official 5029 'Padded size'
    guide = freeze_pad(g, ['5548:9010', 0])
    g['9002:5012']['inputs']['image'] = guide
    g['9002:3059']['inputs']['length'] = ['5548:9121', 1]
    g['9002:9009']['inputs']['frames_number'] = ['5548:9121', 1]
    node(g, '5548:9125', 'GetImageSize', 'Source size', image=['5548:9006', 0])
    # official 9125 gives w/h, 5029 the source frame count; one size node carries all three here
    out = crop_back(g, ['5518:5538', 0], '5548:9125')
    g['9117']['inputs']['image'] = out
    g['5518:9111']['inputs']['image'] = out
    m['notes'] = [n for n in m['notes'] if not n.startswith('Exact size + length:')] + [
        f'Exact size + length: {HDR} Source Video 9124 mirror-pads to /32 (rebuilt from core nodes - PadImageNode is '
        'not on the pod), 9118-9122 freeze the last frame x7 and trim to 8k+1; Decode 9107/9123 crop back and drop '
        'the frozen frames. EXR frames + HLG = the clip\'s own W x H and frame count.']
    link_ok(g)
    save(d / 'workflow.json', g)
    save(d / 'manifest.json', m)


def selfcheck():
    """The core-node mirror pad gives ComfyUI pad_mirror's indices (nodes_images.py mirror_indices), any size >= 33."""
    def ref(n, b, a):
        p = max(2 * (n - 1), 1)
        return [(abs(i) % p) if abs(i) % p < n else p - abs(i) % p for i in range(-b, n + a)]

    def ours(n):
        tot = (32 - n % 32) % 32
        near, far = list(range(1, 33))[::-1], list(range(n - 33, n - 1))[::-1]   # crop 32 + flip
        row = near + list(range(n)) + far                                        # stitch before + after
        off = 32 - tot // 2
        return row[off:off + n + tot], tot

    for n in range(33, 300):
        got, tot = ours(n)
        assert got == ref(n, tot // 2, tot - tot // 2), n
        assert len(got) % 32 == 0


if __name__ == '__main__':
    selfcheck()
    for folder, t in TOOLS.items():
        v2v(folder, t)
        print('ok', folder)
    hdr()
    print('ok ltx-sdr-to-hdr')
    cross_eyed()
    print('ok ltx-cross-eyed')
