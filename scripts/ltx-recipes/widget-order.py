#!/usr/bin/env python3
"""Widget-order table for reading Lightricks' UI-format workflows by INPUT NAME (job maker-official-match, 2026-11-15).

A UI workflow stores a node's settings as `widgets_values` — a bare list in the order ComfyUI's frontend builds the
widgets from the node definition. This script reads the node definitions STATICALLY (Python `ast`, nothing is
imported or run) from pinned source checkouts and writes vendor/ltx-official/nodes/widget-order.json:
  { sources: {pack: {repo, revision}}, classes: {Class: {source, widgets: [{n, t, upload?, opts?}]}} }
t = INT | FLOAT | STRING | BOOLEAN | COMBO | DYN (dynamic combo; opts = {option: [sub-widgets]}). `upload` = the
image/video/audio upload button, which also stores a value. control_after_generate extras ("fixed", "randomize" …)
are NOT in the table: the reader skips them when they follow an INT/COMBO.

usage: python3 scripts/ltx-recipes/widget-order.py core=/path/ComfyUI ltxv=/path/ComfyUI-LTXVideo kj=… vda=… cnaux=… sphere=…
Only the classes the vendored official files use are written (a class we can't read fails loudly).
"""
import ast, json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
VENDOR = ROOT / 'vendor' / 'ltx-official'
OUT = VENDOR / 'nodes' / 'widget-order.json'
REPOS = {'core': 'https://github.com/Comfy-Org/ComfyUI', 'ltxv': 'https://github.com/Lightricks/ComfyUI-LTXVideo',
         'kj': 'https://github.com/kijai/ComfyUI-KJNodes', 'vda': 'https://github.com/yuvraj108c/ComfyUI-Video-Depth-Anything',
         'cnaux': 'https://github.com/Fannovel16/comfyui_controlnet_aux',
         'sphere': 'https://github.com/eric-venti-seeds/Sphere-Light-Render-ComfyUI'}
# Old class names in an official file -> the class that defines them today (same widgets, checked by the count test).
ALIASES = {'SphereLightNode': 'SphereLightManualNode'}
# Definitions the static reader can't evaluate (built at import time / mutated after super()), read BY HAND from the
# pinned source. Each line names the file + function it was read from; the widget-count check in the lock proves them.
def _w(n, t, **k):
    return {'n': n, 't': t, **k}
_SAMPLING_ON = [_w('temperature', 'FLOAT'), _w('top_k', 'INT'), _w('top_p', 'FLOAT'), _w('min_p', 'FLOAT'),
                _w('repetition_penalty', 'FLOAT'), _w('seed', 'INT'), _w('presence_penalty', 'FLOAT')]
_CODEC = _w('codec', 'COMBO')
OVERRIDES = {
    # core comfy_extras/nodes_textgen.py: TextGenerateLTX2Prompt(TextGenerate) takes TextGenerate's inputs; TextGenerate
    # makes presence_penalty optional "which keeps seed before presence_penalty in saved workflows".
    'TextGenerateLTX2Prompt': ('core:comfy_extras/nodes_textgen.py (TextGenerate.define_schema, by hand)', [
        _w('prompt', 'STRING'), _w('max_length', 'INT'), _w('sampling_mode', 'DYN', opts={'on': _SAMPLING_ON, 'off': []}),
        _w('thinking', 'BOOLEAN'), _w('use_default_template', 'BOOLEAN'), _w('mtp', 'COMBO')]),
    # core comfy_extras/nodes_video.py: SaveVideo.define_schema + _save_video_codec_input (codec sub-combo per format)
    'SaveVideo': ('core:comfy_extras/nodes_video.py (SaveVideo.define_schema, by hand)', [
        _w('filename_prefix', 'STRING'),
        _w('format', 'DYN', opts={k: [_CODEC] for k in ('auto', 'mp4', 'mkv', 'webm', 'mov')}),
        _w('codec', 'COMBO')]),       # the hidden optional top-level codec (_save_video_codec_input(…, optional=True, hidden=True))
    # cnaux node_wrappers/canny.py + dwpose.py: define_preprocessor_inputs(**kwargs) keeps the keyword order
    'CannyEdgePreprocessor': ('cnaux:node_wrappers/canny.py (Canny_Edge_Preprocessor.INPUT_TYPES, by hand)', [
        _w('low_threshold', 'INT'), _w('high_threshold', 'INT'), _w('resolution', 'INT')]),
    'DWPreprocessor': ('cnaux:node_wrappers/dwpose.py (DWPose_Preprocessor.INPUT_TYPES, by hand)', [
        _w('detect_hand', 'COMBO'), _w('detect_body', 'COMBO'), _w('detect_face', 'COMBO'), _w('resolution', 'INT'),
        _w('bbox_detector', 'COMBO'), _w('pose_estimator', 'COMBO'), _w('scale_stick_for_xinsr_cn', 'COMBO')]),
}
# Display-only widgets a pack's web/*.js adds after the definition's own (they save a value; not a node input).
UI_WIDGETS = {
    'LTXVGetTilingSizes': ('ltxv:web/js/tiling_sizes_preview.js addDOMWidget("tiling_preview")', ['tiling_preview']),
    'LTXVSparseTrackEditor': ('ltxv:web/js/sparse_track_editor.js addDOMWidget("track_editor")', ['track_editor']),
}
UI_ONLY = {'Note', 'MarkdownNote', 'Reroute', 'PrimitiveNode', 'GetNode', 'SetNode'}
WIDGET_V1 = {'INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'}
WIDGET_V3 = {'Int': 'INT', 'Float': 'FLOAT', 'String': 'STRING', 'Boolean': 'BOOLEAN', 'Combo': 'COMBO', 'DynamicCombo': 'DYN'}
UNKNOWN = object()
WITH_DEFAULTS = False   # node-defaults.py turns this on: each widget also carries its `d` (the node's default)


class Mod:
    """One parsed .py file: module constants, classes (by name), and a tiny evaluator for literal-ish expressions."""
    def __init__(self, path, pack, world):
        self.path, self.pack, self.world = path, pack, world
        self.tree = ast.parse(path.read_text(encoding='utf-8', errors='replace'))
        self.consts, self.classes = {}, {}
        for st in self.tree.body:
            if isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name):
                self.consts[st.targets[0].id] = st.value
            elif isinstance(st, ast.ClassDef):
                self.classes[st.name] = st

    def ev(self, node, env):
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, (ast.List, ast.Tuple)):
            out = []
            for e in node.elts:
                if isinstance(e, ast.Starred):
                    v = self.ev(e.value, env)
                    out.extend(v if isinstance(v, list) else [UNKNOWN])
                else:
                    out.append(self.ev(e, env))
            return out if isinstance(node, ast.List) else tuple(out)
        if isinstance(node, ast.Dict):
            d = {}
            for k, v in zip(node.keys, node.values):
                if k is None:
                    sub = self.ev(v, env)
                    if isinstance(sub, dict):
                        d.update(sub)
                    continue
                d[self.ev(k, env)] = self.ev(v, env)
            return d
        if isinstance(node, ast.Name):
            if node.id in env:
                return env[node.id]
            if node.id in self.consts:
                return self.ev(self.consts[node.id], {})
            return UNKNOWN
        if isinstance(node, ast.Attribute):
            base = node.value
            # Enum-ish: SomeClass.ATTR = "string" (e.g. ResizeType.SCALE_DIMENSIONS); cls.attr inside a class
            cname = base.id if isinstance(base, ast.Name) else None
            if cname in ('cls', 's', 'self') and env.get('__class__'):
                cname = env['__class__']
            c = self.find_class(cname) if cname else None
            if c:
                m, cd = c
                for st in cd.body:
                    if isinstance(st, ast.Assign) and any(isinstance(t, ast.Name) and t.id == node.attr for t in st.targets):
                        return m.ev(st.value, {'__class__': cd.name})
            if isinstance(base, ast.Name) and base.id == 'io':
                return ('io', node.attr)
            if isinstance(base, ast.Attribute) and isinstance(base.value, ast.Name) and base.value.id == 'io':
                return ('io', base.attr, node.attr)
            return UNKNOWN
        if isinstance(node, ast.Call):
            return ('call', node)
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            a, b = self.ev(node.left, env), self.ev(node.right, env)
            if isinstance(a, list) and isinstance(b, list):
                return a + b
            if isinstance(a, str) and isinstance(b, str):
                return a + b
            return UNKNOWN
        return UNKNOWN

    def find_class(self, name):
        if name in self.classes:
            return self, self.classes[name]
        return self.world.cls_by_name.get(name)


class World:
    def __init__(self, packs):
        self.mods, self.cls_by_name, self.defs = [], {}, {}
        for pack, root in packs.items():
            for p in sorted(Path(root).rglob('*.py')):
                if any(x in p.parts for x in ('tests', 'tests-unit', 'test', 'node_modules', '.git')):
                    continue
                try:
                    m = Mod(p, pack, self)
                except SyntaxError:
                    continue
                self.mods.append(m)
                for n, c in m.classes.items():
                    self.cls_by_name.setdefault(n, (m, c))
        for m in self.mods:     # 1. V3 schemas (node_id=…) win, 2. NODE_CLASS_MAPPINGS keys, 3. a V1 class's own name
            for cd in m.classes.values():
                for nid in self.schema_ids(m, cd):
                    self.defs.setdefault(nid, (m, cd, 'v3'))
        for own in (False, True):
            for m in self.mods:
                for key, cname in (((c, c) for c in m.classes) if own else self.mappings(m)):
                    hit = (m, m.classes[cname]) if cname in m.classes else self.cls_by_name.get(cname)
                    if hit and key not in self.defs and World.method(hit[1], 'INPUT_TYPES'):
                        self.defs[key] = (hit[0], hit[1], 'v1')

    @staticmethod
    def method(cd, name):
        return next((s for s in cd.body if isinstance(s, ast.FunctionDef) and s.name == name), None)

    def schema_ids(self, m, cd):
        f = self.method(cd, 'define_schema')
        if not f:
            return []
        out = []
        for n in ast.walk(f):
            if isinstance(n, ast.Call) and getattr(n.func, 'attr', None) == 'Schema':
                for k in n.keywords:
                    if k.arg == 'node_id' and isinstance(k.value, ast.Constant):
                        out.append(k.value.value)
        return out

    def mappings(self, m):
        """NODE_CLASS_MAPPINGS = {"Key": Class, ...} (and dict(...) / update forms that are plain literals)."""
        for n in ast.walk(m.tree):
            if isinstance(n, ast.Dict):
                for k, v in zip(n.keys, n.values):
                    if isinstance(k, ast.Constant) and isinstance(k.value, str) and isinstance(v, ast.Name):
                        yield k.value, v.id


def env_of(m, fn, cls_name, world, depth=0):
    """Local assignments of a function, evaluated in order (good enough for `opts = [...]` / `x = io.Combo.Input(...)`)."""
    env = {'__class__': cls_name}
    for st in fn.body:
        if isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name):
            v = st.value
            # parent_schema = super().define_schema()
            if isinstance(v, ast.Call) and getattr(v.func, 'attr', None) == 'define_schema':
                env[st.targets[0].id] = ('parent_schema', cls_name)
            else:
                env[st.targets[0].id] = m.ev(v, env)
    return env


def v3_input(m, call_node, env, world):
    """io.X.Input("name", ...) -> widget dict | None (not a widget) | UNKNOWN."""
    f = call_node.func
    if not (isinstance(f, ast.Attribute) and f.attr == 'Input'):
        return UNKNOWN
    kind = f.value.attr if isinstance(f.value, ast.Attribute) else None
    if kind == 'MultiType' and call_node.args and isinstance(call_node.args[0], ast.Call):
        return v3_input(m, call_node.args[0], env, world)     # MultiType.Input(io.Float.Input("frame_rate"), …) = that widget
    args = [m.ev(a, env) for a in call_node.args]
    kw = {k.arg: k.value for k in call_node.keywords}
    name = args[0] if args and isinstance(args[0], str) else (m.ev(kw['id'], env) if 'id' in kw else None)
    if kind not in WIDGET_V3:
        return None
    if 'force_input' in kw and m.ev(kw['force_input'], env) is True:
        return None
    w = {'n': name, 't': WIDGET_V3[kind]}
    up = kw.get('upload')
    if up is not None:
        w['upload'] = True
    if WITH_DEFAULTS and 'default' in kw:
        d = m.ev(kw['default'], env)
        if d is not UNKNOWN and not isinstance(d, tuple):
            w['d'] = d
    if kind == 'DynamicCombo':
        opts = m.ev(kw['options'], env) if 'options' in kw else (args[1] if len(args) > 1 else UNKNOWN)
        if not isinstance(opts, list):
            return UNKNOWN
        w['opts'] = {}
        for o in opts:
            if not (isinstance(o, tuple) and o[0] == 'call'):
                return UNKNOWN
            oc = o[1]
            okw = {k.arg: k.value for k in oc.keywords}
            key = m.ev(okw['key'], env) if 'key' in okw else m.ev(oc.args[0], env)
            ins = m.ev(okw['inputs'], env) if 'inputs' in okw else (m.ev(oc.args[1], env) if len(oc.args) > 1 else [])
            if not isinstance(key, str) or not isinstance(ins, list):
                return UNKNOWN
            subs = []
            for i in ins:
                sw = v3_input(m, i[1], env, world) if isinstance(i, tuple) and i[0] == 'call' else (i if isinstance(i, dict) else UNKNOWN)
                if sw is UNKNOWN:
                    return UNKNOWN
                if sw:
                    subs.append(sw)
            w['opts'][key] = subs
    return w


def v3_widgets(world, m, cd, depth=0):
    f = World.method(cd, 'define_schema')
    env = env_of(m, f, cd.name, world)
    for n in ast.walk(f):
        if isinstance(n, ast.Call) and getattr(n.func, 'attr', None) == 'Schema':
            kw = {k.arg: k.value for k in n.keywords}
            ins = kw.get('inputs')
            if ins is None:
                return []
            # inputs=parent_schema.inputs
            if isinstance(ins, ast.Attribute) and isinstance(ins.value, ast.Name) and isinstance(env.get(ins.value.id), tuple) \
                    and env[ins.value.id][0] == 'parent_schema':
                base = cd.bases[0]
                bname = base.id if isinstance(base, ast.Name) else getattr(base, 'attr', None)
                hit = m.find_class(bname)
                if not hit or depth > 3:
                    return UNKNOWN
                return v3_widgets(world, hit[0], hit[1], depth + 1)
            items = m.ev(ins, env)
            if not isinstance(items, list):
                return UNKNOWN
            out = []
            for it in items:
                w = v3_input(m, it[1], env, world) if isinstance(it, tuple) and it[0] == 'call' else (it if isinstance(it, dict) else UNKNOWN)
                if w is UNKNOWN:
                    return UNKNOWN
                if w:
                    out.append(w)
            return out
    return UNKNOWN


def v1_widgets(world, m, cd):
    f = World.method(cd, 'INPUT_TYPES')
    if not f:
        return UNKNOWN
    env = env_of(m, f, cd.name, world)
    ret = next((s.value for s in ast.walk(f) if isinstance(s, ast.Return)), None)
    d = m.ev(ret, env) if ret is not None else UNKNOWN
    if not isinstance(d, dict):
        return UNKNOWN
    out = []
    for sect in ('required', 'optional'):
        for name, spec in (d.get(sect) or {}).items():
            if not isinstance(spec, tuple) or not spec:
                return UNKNOWN
            typ, opts = spec[0], (spec[1] if len(spec) > 1 and isinstance(spec[1], dict) else {})
            if opts.get('forceInput') is True:
                continue
            if isinstance(typ, str) and typ not in WIDGET_V1:
                continue      # MODEL, IMAGE, LATENT … = sockets, not widgets
            t = typ if isinstance(typ, str) else 'COMBO'   # list / call / variable = a drop-down
            w = {'n': name, 't': t}
            if any(opts.get(k) for k in ('image_upload', 'video_upload', 'audio_upload', 'upload')):
                w['upload'] = True
            if WITH_DEFAULTS and 'default' in opts and opts['default'] is not UNKNOWN and not isinstance(opts['default'], tuple):
                w['d'] = opts['default']
            out.append(w)
    return out


def paired_files():
    """The official files src/lib/maker-official-map.ts pairs with a recipe (only those need a table)."""
    src = (ROOT / 'src' / 'lib' / 'maker-official-map.ts').read_text()
    return sorted(set(re.findall(r"'([^'\s]+\.json)'", src)))


def used_classes():
    cls = set()
    for f in paired_files():
        p = VENDOR / f
        w = json.loads(p.read_text())
        if 'nodes' not in w:
            continue          # API-format files name their inputs already
        subs = {s['id'] for s in w.get('definitions', {}).get('subgraphs', [])}
        for g in [w] + w.get('definitions', {}).get('subgraphs', []):
            for n in g['nodes']:
                if n.get('mode', 0) == 0 and n['type'] not in subs and n['type'] not in UI_ONLY:
                    cls.add(n['type'])
    return cls


def main():
    packs = dict(a.split('=', 1) for a in sys.argv[1:])
    missing = set(REPOS) - set(packs)
    if missing:
        sys.exit(f'widget-order: give a checkout for {sorted(missing)} (pack=/path)')
    world = World(packs)
    rev = {k: subprocess.run(['git', '-C', v, 'rev-parse', 'HEAD'], capture_output=True, text=True, check=True).stdout.strip()
           for k, v in packs.items()}
    classes, bad = {}, []
    for c in sorted(used_classes()):
        real = ALIASES.get(c, c)
        if c in OVERRIDES:
            classes[c] = {'source': OVERRIDES[c][0], 'widgets': OVERRIDES[c][1]}
            continue
        hit = world.defs.get(real)
        if not hit:
            bad.append(f'{c}: no definition found in {sorted(packs)}')
            continue
        m, cd, kind = hit
        ws = v3_widgets(world, m, cd) if kind == 'v3' else v1_widgets(world, m, cd)
        if ws is UNKNOWN:
            bad.append(f'{c}: definition in {m.path} could not be read statically')
            continue
        if c in UI_WIDGETS:
            ws = ws + [{'n': n, 't': 'UI'} for n in UI_WIDGETS[c][1]]
        e = {'source': f'{m.pack}:{m.path.relative_to(packs[m.pack])}' + (f' + {UI_WIDGETS[c][0]}' if c in UI_WIDGETS else ''), 'widgets': ws}
        if real != c:
            e['aliasOf'] = real
        classes[c] = e
    if bad:
        sys.exit('widget-order: cannot build the table:\n  ' + '\n  '.join(bad))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'generatedBy': 'scripts/ltx-recipes/widget-order.py',
                               'sources': {k: {'repo': REPOS[k], 'revision': rev[k]} for k in sorted(packs)},
                               'classes': classes}, indent=1) + '\n')
    print(f'wrote {OUT.relative_to(ROOT)}: {len(classes)} classes')


if __name__ == '__main__':
    main()
