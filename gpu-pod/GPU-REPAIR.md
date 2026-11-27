# Fixing a GPU pod that is "almost right"

Owner rule (2026-11-12): files must land in the right place every time — AND when something is wrong, anyone (the user,
the AD, an agent) can fix it without renting a new pod. This page is the fix list. The AD reads the same steps
(app playbook `pod-fix`, `src/lib/assistant-director/ad-skills.ts`).

## How we keep it right in the first place
- `ltx-package.tsv` says, for every file, the exact ComfyUI folder it must be in. The installer puts it there.
- `pod-check.sh` runs at the end of every boot. A file not in its folder fails the boot (`failed:check`) and the line
  says **WRONG FOLDER: it is at …** when the file exists somewhere else. Locked: `test-pod-check-pkgs.sh`.

## Symptom → fix
| What you see | Why | Fix |
|---|---|---|
| A tool (e.g. SDR→HDR) is grayed "file not on the GPU", or a loader's list is empty | A model file is in the wrong folder (2026-11-12: HDR scene files in `loras/`, Lightricks' loader reads `embeddings/`) | 1. `POST /gate/repair` (below) · 2. or the web terminal command |
| pod-check: `missing: <folder>/<file> (https://huggingface.co/…)` | The download failed or the Hugging Face license isn't accepted | Accept the license on that Hugging Face page, then a new pod (downloads only run at boot) |
| GPU status "unreachable" in the app | Wrong address/token, or the pod is gone | Settings → Cloud GPU: address `https://<pod>-8888.proxy.runpod.net` (no slash at the end), token = the pod's `STORYTOWN_GPU_TOKEN` |

## Fix 1 — the gate's repair call (no terminal)
`POST https://<pod>-8888.proxy.runpod.net/gate/repair` with `Authorization: Bearer <STORYTOWN_GPU_TOKEN>`.
For every file in the package list: already in place → counted; found elsewhere under `models/` → linked (or copied)
into place, the original stays; nowhere → reported as missing (never downloaded or invented). Answer:
`{"ok": 54, "fixed": [{"file": "embeddings/…", "from": "loras/…"}], "missing": []}`. Safe to run twice.
Only pods booted from the kit after 2026-11-12 have this call. Locked: `gate/test_train_api.py` (h).

## Fix 2 — RunPod web terminal (any pod; proven live 2026-11-12)
runpod.io → Pods → the pod → **Connect** → switch on **Enable web terminal** (no restart) → **Open Web Terminal** → paste:
```bash
cd "$(cat ~/.storytown-pod-root)/ComfyUI/models" && mkdir -p embeddings && cp loras/*scene-emb* embeddings/ && ls embeddings
```
(That line is the HDR case; for another file: `cp <where it is> <folder it should be in>/`.) ComfyUI sees the file on the
next run — no restart. Never click **Save** in "Edit Pod": that restarts the pod and wipes it.

## Check it worked (from anywhere)
`GET /models/<folder>` through the gate (with the token) lists the file, and the tool's loader offers it
(`GET /object_info`).
