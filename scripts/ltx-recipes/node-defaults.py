#!/usr/bin/env python3
"""Node defaults for the recipes BUILT FROM NODE DOCS (no official LTX file; job maker-integrate, 2026-11-15).

Writes vendor/ltx-official/nodes/node-defaults.json: { sources: {pack: {repo, revision}}, classes: {Class: {source,
defaults: {input: value}}} } — read STATICALLY (widget-order.py's ast reader, nothing imported or run) from the SAME
pinned checkouts as widget-order.json. The lock (maker-official-match.test.ts) checks each node-docs setting's
makerDefault against this table (pairing: MAKER_NODE_DOCS in src/lib/maker-official-map.ts).
usage: python3 scripts/ltx-recipes/node-defaults.py core=/path/ComfyUI ltxv=/path/ComfyUI-LTXVideo
"""
import importlib.util, json, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('widget_order', HERE / 'widget-order.py')
wo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wo)
wo.WITH_DEFAULTS = True
OUT = wo.VENDOR / 'nodes' / 'node-defaults.json'
CLASSES = ['LTXVExtendSampler', 'LTXVLoopingSampler', 'LTXVDurationPredictor']


def main():
    packs = dict(a.split('=', 1) for a in sys.argv[1:])
    if set(packs) != {'core', 'ltxv'}:
        sys.exit('node-defaults: give core=/path ltxv=/path (checkouts at the widget-order.json revisions)')
    pinned = json.loads((wo.VENDOR / 'nodes' / 'widget-order.json').read_text())['sources']
    rev = {k: subprocess.run(['git', '-C', v, 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
           for k, v in packs.items()}
    for k in packs:
        if rev[k] != pinned[k]['revision']:
            sys.exit(f'node-defaults: {k} checkout is at {rev[k]}, widget-order.json pins {pinned[k]["revision"]}')
    world = wo.World(packs)
    out = {}
    for c in CLASSES:
        hit = world.defs.get(c)
        if not hit:
            sys.exit(f'node-defaults: {c}: no definition found')
        m, cd, kind = hit
        ws = wo.v3_widgets(world, m, cd) if kind == 'v3' else wo.v1_widgets(world, m, cd)
        if ws is wo.UNKNOWN:
            sys.exit(f'node-defaults: {c}: {m.path} could not be read statically')
        out[c] = {'source': f'{m.pack}:{m.path.relative_to(packs[m.pack])}', 'defaults': {w['n']: w['d'] for w in ws if 'd' in w}}
    OUT.write_text(json.dumps({'generatedBy': 'scripts/ltx-recipes/node-defaults.py',
                               'sources': {k: pinned[k] for k in sorted(packs)}, 'classes': out}, indent=1) + '\n')
    print(f'wrote {OUT.relative_to(wo.ROOT)}: {len(out)} classes')


if __name__ == '__main__':
    main()
