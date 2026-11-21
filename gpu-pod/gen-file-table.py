#!/usr/bin/env python3
"""gen-file-table.py — writes DEPLOY.md's "every file it installs" table. Do not edit that table by hand; re-run this.

Sources (nothing is typed by hand):
  * ltx-package.tsv              -> file name, Hugging Face repo, folder on the pod
  * the app's workflows/*/       -> which recipe uses the file (workflow.json names it; manifest.json gives the recipe id)
  * a size list from the pod     -> real size on disk   (`connect.sh check` does not need this; see DEPLOY.md §3)
  * the pod's symlink list       -> the app-name stand-ins (int8 names -> bf16 files)

Usage: gen-file-table.py <workflows-dir> <pod-sizes.tsv: bytes<TAB>path-under-models> [pod-links.tsv] > table.md
Get the two pod lists with:
  ssh <pod> 'cd /workspace/storytown/ComfyUI/models && find -L . -type f -size +1M -printf "%s\\t%P\\n"' > pod-models.tsv
  ssh <pod> 'cd /workspace/storytown/ComfyUI/models && find . -type l -printf "%P\\t%l\\n"' > pod-links.tsv
"""
import json, os, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
wf_dir = Path(sys.argv[1])
sizes = {}
for line in Path(sys.argv[2]).read_text().splitlines():
    if "\t" in line:
        b, p = line.split("\t", 1)
        sizes[os.path.normpath(p)] = int(b)
links = {}
if len(sys.argv) > 3:
    for line in Path(sys.argv[3]).read_text().splitlines():
        if "\t" in line:
            p, t = line.split("\t", 1)
            links[p] = t

# recipe id (manifest) + LTX-or-not, and the raw text of each graph to search for file names
recipes = {}
for wf in sorted(wf_dir.glob("*/workflow.json")):
    text = wf.read_text()
    graph = json.loads(text)
    if not any("LTX" in str(n.get("class_type", "")) for n in graph.values() if isinstance(n, dict)):
        continue
    man = wf.parent / "manifest.json"
    cap = json.loads(man.read_text()).get("capability", "") if man.exists() else ""
    recipes[wf.parent.name] = (cap, text)

def gb(n):
    return f"{n/1e9:.1f} GB" if n >= 1e8 else f"{n/1e6:.0f} MB"

def users(name):
    return [r for r, (_, t) in recipes.items() if f'"{name}"' in t]

rows, total, missing = [], 0, 0
later = 0
for line in (HERE / "ltx-package.tsv").read_text().splitlines():
    is_later = line.startswith("#later\t")
    if is_later:
        line = line[len("#later\t"):]
        later += 1
    if not line.strip() or line.startswith("#"):
        continue
    repo, path, folder, name = line.split("\t")
    rel = os.path.normpath(f"{folder}/{name}")
    size = sizes.get(rel)
    if size is None and folder.startswith(".."):        # DWPose lives under custom_nodes, outside models/
        size = sizes.get(os.path.normpath(f"../{rel}"))
    total += size or 0
    if size is None and not is_later:
        missing += 1
    u = users(name)
    via = []
    # a recipe that names an app stand-in uses the real file it points to
    for lp, tgt in links.items():
        if os.path.basename(tgt) == name and os.path.dirname(lp) == folder:
            via += users(os.path.basename(lp))
    allu = sorted(set(u + via))
    if len(allu) == len(recipes):
        ustr = f"all {len(recipes)}"
    else:
        ustr = ", ".join(allu) if allu else "—"
    if via:
        ustr += " (via stand-in name †)"
    pod_folder = "models/" + folder if not folder.startswith("..") else folder.replace("../", "")
    if size:
        s = gb(size)
    elif is_later:
        s = "parked (#later)"
    else:
        s = "**MISSING**"
    rows.append((pod_folder, name, repo, s, ustr))

# DepthCrafter weights: fetched by setup-pod.sh step 4c (pinned revisions), not by the package list.
dc = {}
for p, b in sizes.items():
    if p.startswith("depthcrafter/"):
        k = p.split("/")[1]
        dc[k] = dc.get(k, 0) + b
for k, (repo, users_) in {
    "tencent_DepthCrafter": ("tencent/DepthCrafter", "video-reimagine-combined, video-union-control"),
    "stabilityai_stable-video-diffusion-img2vid-xt": ("stabilityai/stable-video-diffusion-img2vid-xt", "video-reimagine-combined, video-union-control"),
}.items():
    total += dc.get(k, 0)
    rows.append(("models/depthcrafter/" + k, "(folder, fp16 files)", repo,
                 gb(dc[k]) if k in dc else "**MISSING**", users_ + " (via DepthCrafter node)"))
    if k not in dc:
        missing += 1

print(f"| # | File | Hugging Face repo | Size on pod | Folder (under `ComfyUI/`) | App recipes that use it |")
print("|---|---|---|---|---|---|")
for i, (fo, n, repo, s, u) in enumerate(sorted(rows, key=lambda r: (r[0], r[1])), 1):
    print(f"| {i} | `{n}` | [{repo}](https://huggingface.co/{repo}) | {s} | `{fo}/` | {u} |")
print()
print(f"**{len(rows) - missing - later} / {len(rows) - later} needed files on the pod, {total/1e9:.0f} GB**"
      + (f" ({later} more parked with #later)." if later else ".") + " "
      f"Recipes checked: {len(recipes)} GPU (LTX) recipes in the app's `workflows/`.")
if links:
    print()
    print("† **App file-name stand-ins** (links `install-ltx-package.sh` makes, so the app's recipes, written for the 3090's int8 files, load the A100's bf16 files):")
    print()
    print("| App asks for | Pod gives it | Used by |")
    print("|---|---|---|")
    for lp, tgt in sorted(links.items()):
        if tgt.startswith("/root/"):
            continue                                   # disk-overflow parking on pod #1, not a stand-in
        print(f"| `{lp}` | `{os.path.basename(tgt)}` | {', '.join(users(os.path.basename(lp))) or '—'} |")
