#!/usr/bin/env python3
"""Snapshot what the live GPU pod HAS (node classes + model file dropdowns) from its /object_info, and check every
workflows/ltx-*/ recipe against it (node class exists, every non-injected dropdown value is in its list).
usage: pod-snapshot.py <object_info.json> <workflows-dir>  → writes <workflows-dir>/ltx-pod-snapshot.json, prints ✅/❌"""
import json, sys
from pathlib import Path
info, root = json.load(open(sys.argv[1])), Path(sys.argv[2])
def opts(spec):
    if not isinstance(spec, (list, tuple)) or not spec: return None
    if isinstance(spec[0], list): return spec[0]
    if spec[0] in ('COMBO',) and len(spec) > 1 and isinstance(spec[1], dict): return spec[1].get('options')
    return None
FILES = {'LoraLoaderModelOnly': 'lora_name', 'UNETLoader': 'unet_name', 'CLIPLoader': 'clip_name', 'VAELoader': 'vae_name',
         'LatentUpscaleModelLoader': 'model_name', 'CheckpointLoaderSimple': 'ckpt_name',
         'LTXVLoadConditioning': 'file_name',
         # Union Control's official preprocessors (their loaders list these names; the files are in gpu-pod/ltx-package.tsv)
         'LoadVideoDepthAnythingModel': 'model', 'DWPreprocessor': 'bbox_detector', 'DWPreprocessor.pose': 'pose_estimator'}
snap = {'source': 'GET /object_info on the rented A100 (ComfyUI 0.41) 2026-11-11',
        'nodes': sorted(info), 'models': {k: opts({**info[k.split('.')[0]]['input']['required'], **info[k.split('.')[0]]['input'].get('optional', {})}[f]) for k, f in FILES.items()}}
(root / 'ltx-pod-snapshot.json').write_text(json.dumps(snap, indent=0) + '\n')
for wf in sorted(root.glob('ltx-*/workflow.json')):
    g = json.loads(wf.read_text()); man = json.loads((wf.parent / 'manifest.json').read_text())
    inj = {(i['nodeId'], i['fieldName']) for i in man['inputs']}
    bad = []
    for nid, n in g.items():
        ct = n.get('class_type')
        if ct not in info: bad.append(f'node {ct}'); continue
        spec = {**info[ct]['input'].get('required', {}), **info[ct]['input'].get('optional', {})}
        for f, v in n['inputs'].items():
            if isinstance(v, str) and (nid, f) not in inj and ct not in ('LoadVideo', 'LoadImage'):
                o = opts(spec.get(f))
                if o is not None and v not in o: bad.append(f'{ct}.{f}={v}')
    print(('❌ ' if bad else '✅ ') + wf.parent.name + (' ' + '; '.join(sorted(set(bad))) if bad else ''))
