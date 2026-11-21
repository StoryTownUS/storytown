#!/usr/bin/env python3
"""The two maker settings EVERY LTX-2.5 recipe gets, written into workflows/<folder>/manifest.json `settings`
(owner rule 2026-11-14, handoffs/OWNER-RULE-maker-recipes.md; contract src/lib/maker-settings.ts):

- modelBuild: BF16 (the docs' reference stack, DEFAULT) or the docs' lower-VRAM INT8 build — the three file swaps the
  docs name (transformer, Gemma text encoder, video VAE). Only for graphs on the LTX-2.5 DISTILLED transformer.
- cfg: every CFG guider at 1 (the distilled templates: "CFG 1 for both video and audio"), user range 1.0-1.5.
  Skipped where a recipe-specific cfg row exists (e.g. Foley's audio CFG 6) — those are written by the recipe's own script.

Idempotent: rows it wrote before (same `doc`) are replaced. Runs AFTER build.py and the per-group maker/*.py scripts.
usage: python3 scripts/ltx-recipes/maker/common.py [workflows-dir] [folder ...]   (folders: only those; default all)
"""
import json, re, sys
from pathlib import Path

WF = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'workflows')
DOCS = 'https://docs.ltx.io/open-source-model/reference/workflow-asset-compatibility'
MB_DOC = f'{DOCS} ("Standard ComfyUI model files (BF16)" = the reference stack; "Lower-VRAM ComfyUI configuration" = the three INT8/conv files together)'
CFG_DOC = 'https://docs.ltx.io/open-source-model/usage-guides/text-to-video (distilled templates: "CFG 1 for both video and audio")'

# (role, node-input value pattern, bf16 file, int8-build file) — the docs' two tables.
FILES = [
    ('transformer', re.compile(r'^ltx-2\.5-22b-distilled-transformer-.*\.safetensors$'),
     'ltx-2.5-22b-distilled-transformer-bf16.safetensors', 'ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors'),
    ('text encoder', re.compile(r'^gemma4-12b-with-proj-ltx-2\.5-.*\.safetensors$'),
     'gemma4-12b-with-proj-ltx-2.5-bf16.safetensors', 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors'),
    ('video VAE', re.compile(r'^ltx-2\.5-video-vae-.*\.safetensors$'),
     'ltx-2.5-video-vae-bf16.safetensors', 'ltx-2.5-video-vae-conv-bf16.safetensors'),
]
LOADER_FIELDS = {'unet_name', 'clip_name', 'clip_name1', 'clip_name2', 'vae_name', 'text_encoder', 'ckpt_name'}


def model_build(g):
    writes = {'bf16': [], 'int8': []}
    found = set()
    for nid, n in g.items():
        # (GemmaAPITextEncode.ckpt_name — the LTX API-key branch, never taken without an ltxv_ key — is swapped too, so
        # the graph never names a file of the other build.)
        for f, v in n['inputs'].items():
            if f not in LOADER_FIELDS or not isinstance(v, str):
                continue
            for role, pat, bf, i8 in FILES:
                if pat.match(v):
                    found.add(role)
                    writes['bf16'].append({'nodeId': nid, 'fieldName': f, 'value': bf})
                    writes['int8'].append({'nodeId': nid, 'fieldName': f, 'value': i8})
    if 'transformer' not in found:
        return None
    # the graph itself runs the default: BF16
    for w in writes['bf16']:
        g[w['nodeId']]['inputs'][w['fieldName']] = w['value']
    missing = [r for r, *_ in FILES if r not in found]
    return {
        'key': 'modelBuild', 'label': 'Model build', 'makerDefault': 'bf16', 'doc': MB_DOC,
        'options': [
            {'value': 'bf16', 'label': 'Full quality (BF16)', 'writes': writes['bf16']},
            {'value': 'int8', 'label': 'Low memory (INT8)', 'writes': writes['int8']},
        ],
        'note': 'BF16 = the docs\' reference stack. INT8 = their lower-VRAM build: the INT8 transformer and Gemma encoder '
                'plus the lighter conv video VAE, swapped together.'
                + (f' This recipe has no {" / ".join(missing)} (none to swap).' if missing else ''),
    }


def cfg_row(g):
    targets = [{'nodeId': k, 'fieldName': 'cfg'} for k, n in g.items()
               if n['class_type'].endswith(('Guider', 'TiledFusionSampler')) and isinstance(n['inputs'].get('cfg'), (int, float))]
    if not targets:
        return None
    for t in targets:
        g[t['nodeId']]['inputs']['cfg'] = 1
    return {'key': 'cfg', 'label': 'CFG', 'makerDefault': 1, 'min': 1, 'max': 1.5, 'step': 0.05, 'doc': CFG_DOC,
            'targets': targets,
            'note': 'The distilled model is made for CFG 1 (every stage). Up to 1.5 follows the words more, at the cost of a harsher look.'}


def save(p, obj):
    """Write in the file's own style (indent width, escaped or raw non-ASCII) so the diff is only the change."""
    old = p.read_text()
    line2 = old.split('\n', 2)[1] if '\n' in old else ' '
    indent = (len(line2) - len(line2.lstrip(' '))) or 1
    p.write_text(json.dumps(obj, indent=indent, ensure_ascii=old.isascii()) + '\n')


def is_ltx(text):
    return bool(re.search(r'"LTX|LTXV|ltx-2', text))


def main(only=()):
    for d in sorted(WF.iterdir()):
        if only and d.name not in only:
            continue
        wf, mf = d / 'workflow.json', d / 'manifest.json'
        if d.name.startswith('_') or not wf.exists() or not mf.exists() or not is_ltx(wf.read_text()):
            continue
        g, m = json.loads(wf.read_text()), json.loads(mf.read_text())
        rows = [s for s in m.get('settings', []) if s.get('doc') not in (MB_DOC, CFG_DOC)]
        own_cfg = any(s['key'] == 'cfg' for s in rows)
        mb, cf = model_build(g), (None if own_cfg else cfg_row(g))
        m['settings'] = ([mb] if mb else []) + rows + ([cf] if cf else [])
        if mb:  # the manifest's file list = what the DEFAULT (BF16) run loads; the INT8 trio is named in the setting
            swap = {i8: bf for _, _, bf, i8 in FILES}
            seen, models = set(), []
            for x in m.get('models', []):
                f = swap.get(x['file'], x['file'])
                if f in seen: continue
                seen.add(f); models.append({**x, 'file': f})
            m['models'] = models
        if not m['settings']:
            m.pop('settings')
        save(wf, g)
        save(mf, m)
        print(f'{d.name:28} modelBuild={"yes" if mb else "no ":3} cfg={"own" if own_cfg else len(cf["targets"]) if cf else 0}')


if __name__ == '__main__':
    main(set(sys.argv[2:]))
