#!/usr/bin/env python3
"""Laptop side: turn a friendly batch file into the self-contained bundle the PC runs.

    python3 scripts/render-box/resolve_batch.py <batch.json> <stage_dir>

Friendly batch (what you write; see scripts/render-box/examples/):
  {
    "name": "smoke-3",
    "jobs": [
      {"id": "zimage-best",
       "workflow": "text-to-image-zimage",        a /workflows/<folder> name OR a path to an API-format .json
       "preset": "best",                          optional: manifest.presets[<preset>].values
       "set": {"27.text": "...", "3.seed": 7},    node.field overrides (applied after the preset)
       "uploads": {"12.image": "/path/on/laptop.png"},
       "out": "zimage", "filename": "zimage_best",
       "save_nodes": ["92"], "timeout_s": 1800}
    ]
  }

Writes <stage_dir>/batch.json (resolved: graph paths are relative), graphs/*.json,
in/* (uploads). Checks every 'set' key names a node that exists in the graph, so
typos fail here and not 40 minutes into a batch.
"""
import json
import os
import re
import shutil
import sys

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def die(msg):
    print("resolve_batch: " + msg, file=sys.stderr)
    sys.exit(2)


def main(src, stage):
    with open(src, encoding="utf-8") as f:
        spec = json.load(f)
    name = spec.get("name") or ""
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,60}", name):
        die(f"batch 'name' must be 1-60 chars of [A-Za-z0-9._-], got {name!r}")
    os.makedirs(os.path.join(stage, "graphs"), exist_ok=True)
    os.makedirs(os.path.join(stage, "in"), exist_ok=True)
    src_dir = os.path.dirname(os.path.abspath(src))
    out_jobs, seen = [], set()
    for j in spec.get("jobs", []):
        jid = j.get("id")
        if not jid or not re.fullmatch(r"[A-Za-z0-9._-]+", jid) or jid in seen:
            die(f"job id {jid!r} missing, not [A-Za-z0-9._-], or duplicated")
        seen.add(jid)
        wf = j.get("workflow") or die(f"job {jid}: 'workflow' is required")
        manifest = None
        folder = os.path.join(REPO, "workflows", wf)
        if os.path.isdir(folder):
            gpath = os.path.join(folder, "workflow.json")
            mpath = os.path.join(folder, "manifest.json")
            if os.path.exists(mpath):
                with open(mpath, encoding="utf-8") as f:
                    manifest = json.load(f)
            gname = wf + ".json"
        else:
            gpath = wf if os.path.isabs(wf) else os.path.join(src_dir, wf)
            if not os.path.exists(gpath):
                die(f"job {jid}: workflow {wf!r} is neither a /workflows folder nor a file")
            gname = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.basename(os.path.dirname(gpath)) + "_" + os.path.basename(gpath))
        with open(gpath, encoding="utf-8") as f:
            graph = json.load(f)
        if "nodes" in graph and "links" in graph:
            die(f"job {jid}: {gpath} is a UI-format graph; export it with 'Save (API Format)'")
        shutil.copyfile(gpath, os.path.join(stage, "graphs", gname))
        values = {}
        if j.get("preset"):
            presets = (manifest or {}).get("presets", {})
            if j["preset"] not in presets:
                die(f"job {jid}: preset {j['preset']!r} not in {wf} manifest (has {list(presets)})")
            values.update(presets[j["preset"]]["values"])
        values.update(j.get("set") or {})
        for k in list(values) + list((j.get("uploads") or {})):
            nid = k.partition(".")[0]
            if nid not in graph:
                die(f"job {jid}: key {k!r} -> node {nid} is not in {gname}")
        uploads = {}
        for k, p in (j.get("uploads") or {}).items():
            p = p if os.path.isabs(p) else os.path.join(src_dir, p)
            if not os.path.exists(p):
                die(f"job {jid}: upload {p} not found")
            dst = os.path.join("in", os.path.basename(p))
            shutil.copyfile(p, os.path.join(stage, dst))
            uploads[k] = dst.replace("\\", "/")
        r = {"id": jid, "graph": "graphs/" + gname, "set": values, "uploads": uploads,
             "out": j.get("out", jid), "filename": j.get("filename", jid)}
        for opt in ("save_nodes", "timeout_s"):
            if opt in j:
                r[opt] = j[opt]
        out_jobs.append(r)
    if not out_jobs:
        die("batch has no jobs")
    resolved = {"name": name, "jobs": out_jobs}
    if spec.get("comfy"):
        resolved["comfy"] = spec["comfy"]
    with open(os.path.join(stage, "batch.json"), "w", encoding="utf-8") as f:
        json.dump(resolved, f, indent=1)
    print(name)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    main(sys.argv[1], sys.argv[2])
