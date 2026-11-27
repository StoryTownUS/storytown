#!/usr/bin/env python3
"""Official-values pass (job maker-official-match, 2026-11-15; owner: "they need to match one-to-one to what this
manufacturer offers"). Sets our graphs to the values in Lightricks' / ComfyUI's official files (vendor/ltx-official/,
pairing in src/lib/maker-official-map.ts), where the lock src/__tests__/maker-official-match.test.ts found a difference
that is not a user setting, app input or documented exception. Each fix names the official file + node.

Idempotent (assignments only). Runs LAST: build.py -> control/core/v2v/post -> common.py -> THIS. Then
`node scripts/ltx-recipes/maker-diff.ts` (the kept differences) and `npm run gen:gpu-kit`.
usage: python3 scripts/ltx-recipes/maker/official.py
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import save  # keeps each file's indent + ascii style

WF = Path(__file__).resolve().parents[3] / 'workflows'
V2V = 'vendor/ltx-official/2.5/LTX-2.5_V2V_ICLoRA_Single_Stage_Distilled.json'
V2V_TOOLS = ['ltx-water', 'ltx-colorize', 'ltx-deblur', 'ltx-decompress', 'ltx-day-to-night', 'ltx-clean-plate', 'ltx-upscale-x2',
             'ltx-instant-shave']  # maker-integrate: the generic V2V file ships use image on for Instant Shave too


def load(folder):
    d = WF / folder
    return json.loads((d / 'workflow.json').read_text()), json.loads((d / 'manifest.json').read_text())


def put(folder, g, m):
    for nid, n in g.items():   # loud: no dangling links
        for k, v in n['inputs'].items():
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int):
                assert v[0] in g, f'{folder}: {nid}.{k} -> {v[0]} dangling'
    save(WF / folder / 'workflow.json', g)
    save(WF / folder / 'manifest.json', m)
    print(f'{folder:28} ok')


def role(m, r):
    hit = [i for i in m['inputs'] if i.get('role') == r]
    assert hit, f'{m["id"]}: no role {r}'
    return hit[0]


def omit_sets(m, r, *writes):
    """The no-<role> cut also writes these (so the graph's own default can stay the maker's)."""
    o = role(m, r).setdefault('omitWhenMissing', {'remove': [], 'rewire': []})
    cur = o.setdefault('set', [])
    for nid, f, v in writes:
        cur[:] = [s for s in cur if not (s['nodeId'] == nid and s['fieldName'] == f)] + [{'nodeId': nid, 'fieldName': f, 'value': v}]


def v2v_use_image():
    """V2V example: Input Parameters "use image" = true (5014:5506; Not 5019 -> bypass, switch 5555 picks the image
    enhancer). No picture sent = the app's cut turns it off, as text-image-to-video does."""
    for f in V2V_TOOLS:
        g, m = load(f)
        g['5014:5506']['inputs']['value'] = True
        omit_sets(m, 'source_image', ('5014:5506', 'value', False))
        put(f, g, m)


def fixes():
    """Value-for-value fixes (official file · node -> what it says)."""
    # the ComfyUI templates decode with VAEDecodeTiled 512 / 64 / 64 / 16 (t2v 405:374, i2v 398:374, flf2v 251:219)
    for f in ('text-image-to-video', 'image-to-video', 'first-last-frame'):
        g, m = load(f)
        g['5518:5538']['inputs'].update(tile_size=512, overlap=64, temporal_size=64, temporal_overlap=16)
        put(f, g, m)
    # 2.5 single-stage example: EmptyLTXVLatentVideo 5514:3059 = 960 x 544 (the app sends the real size)
    for f in ('text-image-to-video-draft', 'image-to-video-draft'):
        g, m = load(f)
        g['5514:3059']['inputs'].update(width=960, height=544)
        put(f, g, m)
    # 2.5 two-stage example: Input Parameters "use image" (5014:5506) = false. The app turns it on when it sends a
    # first frame (role use_image, as text-image-to-video), and the no-picture cut keeps it off.
    g, m = load('video-two-stage-hires')
    g['5014:5506']['inputs']['value'] = False
    if not any(i.get('role') == 'use_image' for i in m['inputs']):
        m['inputs'].insert(1, {'nodeId': '5014:5506', 'fieldName': 'value', 'role': 'use_image', 'type': 'boolean', 'required': False,
                               'description': 'true = image->video (the picture is the first frame). false = text->video. LTX\'s file: false.'})
    put('video-two-stage-hires', g, m)
    # Union Control example (Reimagine runs the same graph): stage 2 KSamplerSelect 5517:4976 = euler; SaveVideo codec auto
    for f in ('video-union-control', 'video-reimagine-combined'):
        g, m = load(f)
        g['4976']['inputs']['sampler_name'] = 'euler'
        g['4852']['inputs']['format.codec'] = 'auto'
        put(f, g, m)
    # Motion Track example: both SaveVideo nodes (4852, tracks preview 9006) format auto / codec auto
    g, m = load('video-motion-track')
    for n in ('4852', '5052'):
        g[n]['inputs']['format.codec'] = 'auto'
    put('video-motion-track', g, m)
    # Upscale 2x = the two-stage example's stage 2 on a finished take: 5517:4985 sigmas, 5517:4976 euler
    g, m = load('ltx-upscale-2x')
    g['4985']['inputs']['sigmas'] = '0.909375, 0.725, 0.421875, 0.0'
    g['4976']['inputs']['sampler_name'] = 'euler'
    put('ltx-upscale-2x', g, m)
    # 2.5 Outpaint example: 5408:5371 "scale to multiple" 64 (we had 1 = keep every pixel; LTX floors to /64)
    g, m = load('ltx-outpaint-25')
    g['5408:5371']['inputs']['resize_type.multiple'] = 64
    put('ltx-outpaint-25', g, m)
    # 2.5 Ingredients example: duration 9008 = 10 s, Input Parameters shorter side 5014:4990 = 544 (the app sends both)
    g, m = load('ltx-ingredients')
    g['9008']['inputs']['value'] = 10
    if not isinstance(g['5014:5561']['inputs'].get('values.b'), list):
        g['5014:5561']['inputs']['values.b'] = 10
    g['5014:4990']['inputs']['resize_type.shorter_size'] = 544
    put('ltx-ingredients', g, m)


if __name__ == '__main__':
    v2v_use_image()
    fixes()
