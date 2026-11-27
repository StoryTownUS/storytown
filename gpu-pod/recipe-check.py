#!/usr/bin/env python3
"""recipe-check.py — READ-ONLY. Is every app GPU recipe runnable on this ComfyUI?

For each <dir>/<recipe>/workflow.json that uses LTX nodes (= the recipes the app sends to the cloud GPU):
  * every node class_type must exist in ComfyUI's /object_info          (missing = a node pack is missing)
  * every dropdown value (model file names, etc.) must be in that list  (missing = ComfyUI's value_not_in_list)
Inputs the app injects (manifest.json `inputs[]`) and user-media loaders are skipped: the app fills those per render.

For EVERY recipe (LTX or not, no ComfyUI needed) — the "no default media" rule (t_e6f186ca):
  * FAIL if the graph contains "example.png" (ComfyUI's stock cartoon girl became frame 0 of IC-LoRA clips)
  * FAIL if a LoadImage/LoadVideo/... loader is not filled by the app (not in manifest inputs[]):
    it would silently render whatever file the graph was saved with
  * FAIL if an OPTIONAL loader has no `omitWhenMissing` (what the runner cuts out when no file is sent)

Usage:  recipe-check.py <recipes-dir> [comfy-url]      (connect.sh check runs it on the pod against 127.0.0.1:8188)
        recipe-check.py --static <recipes-dir>         (only the no-default-media rule; no ComfyUI needed)
Prints one ✅/❌ line per recipe and "N/M recipes ready"; exit 1 if any is not ready.
"""
import json, sys, urllib.request
from pathlib import Path

args = [a for a in sys.argv[1:] if a != "--static"]
static_only = "--static" in sys.argv[1:]
root = Path(args[0])
url = (args[1] if len(args) > 1 else "http://127.0.0.1:8188").rstrip("/")
# COMFY_TOKEN: when checking a pod through its token gate (gpu-run.ts check), send it like the app does.
# User-Agent: RunPod's proxy (Cloudflare) answers 403 to Python's default "Python-urllib/x.y" (found 2026-11-11).
_hdr = {"User-Agent": "storytown-recipe-check/1"}
if __import__('os').environ.get("COMFY_TOKEN"): _hdr["Authorization"] = f"Bearer {__import__('os').environ['COMFY_TOKEN']}"
info = None if static_only else json.load(urllib.request.urlopen(urllib.request.Request(f"{url}/object_info", headers=_hdr), timeout=120))
MEDIA = {"LoadImage", "LoadImageMask", "LoadAudio", "LoadVideo", "VHS_LoadVideo", "VHS_LoadAudio", "VHS_LoadAudioUpload",
         "VHS_LoadVideoPath", "LoadImageOutput"}

def options(spec):
    """Dropdown choices for one input spec, or None if it isn't a dropdown."""
    if not isinstance(spec, (list, tuple)) or not spec:
        return None
    if isinstance(spec[0], list):                       # old format: [[a, b, c], {...}]
        return spec[0]
    if spec[0] == "COMBO" and len(spec) > 1 and isinstance(spec[1], dict):
        return spec[1].get("options")                   # new format: ["COMBO", {"options": [...]}]
    return None

def default_media_problems(raw, nodes, inputs):
    """The no-default-media rule. `inputs` = manifest inputs[]."""
    problems = []
    if '"example.png"' in raw:
        problems.append('contains "example.png" (ComfyUI stock image)')
    by_node = {}
    for i in inputs:
        by_node.setdefault(str(i.get("nodeId")), []).append(i)
    for nid, n in nodes.items():
        if n["class_type"] not in MEDIA:
            continue
        defs = by_node.get(nid, [])
        if not defs:
            problems.append(f"{n['class_type']} {nid} default not filled by the app")
        elif not any(d.get("required") for d in defs) and not any(d.get("omitWhenMissing") for d in defs):
            problems.append(f"optional {n['class_type']} {nid} has no omitWhenMissing")
    return problems

ready = total = 0
for wf in sorted(root.glob("*/workflow.json")):
    raw = wf.read_text()
    graph = json.loads(raw)
    nodes = {k: v for k, v in graph.items() if isinstance(v, dict) and "class_type" in v}
    is_ltx = any("LTX" in n["class_type"] for n in nodes.values())
    man = wf.parent / "manifest.json"
    inputs = json.loads(man.read_text()).get("inputs", []) if man.exists() else []
    # No manifest.json (e.g. manifest.json.retired) = the app never discovers or submits it.
    problems = default_media_problems(raw, nodes, inputs) if man.exists() else []
    if static_only and not man.exists():
        continue
    if not is_ltx and not problems and not static_only:
        continue                                        # not a GPU (LTX) recipe, and clean
    total += 1
    injected = {(str(i.get("nodeId")), i.get("fieldName")) for i in inputs}
    for nid, n in (nodes.items() if is_ltx and info is not None else []):
        ct = n["class_type"]
        if ct not in info:
            problems.append(f"node type {ct}")
            continue
        spec = {**info[ct]["input"].get("required", {}), **info[ct]["input"].get("optional", {})}
        for field, val in n.get("inputs", {}).items():
            if not isinstance(val, str) or (nid, field) in injected or ct in MEDIA:
                continue
            opts = options(spec.get(field))
            if opts is not None and val not in opts:
                problems.append(f"{ct}.{field} = {val}")
    name = wf.parent.name
    if problems:
        uniq = sorted(set(problems))
        print(f"❌ recipe {name:<28} " + "; ".join(uniq[:6]) + (f" (+{len(uniq)-6} more)" if len(uniq) > 6 else ""))
    else:
        ready += 1
        print(f"✅ recipe {name:<28} " + ("no default media" if static_only else "all nodes + files present"))
print(f"{ready}/{total} recipes ready")
sys.exit(0 if ready == total and total > 0 else 1)
