# StoryTown rented GPU (Prime Intellect): how to use it

**Live state lives in `STATE.md`** (a local, git-ignored file — never commit it: it holds the pod IP) (pod address, what's installed, gaps). Read it first; verify with `./connect.sh check`.
**How to deploy, every installed file, LTX's draft → 4K finish, the traps: [`DEPLOY.md`](DEPLOY.md)** (the one how-to; file list is generated into `DEPLOY-files.md` by `./connect.sh table`).
None of these scripts creates or terminates a pod. You rent and stop the pod yourself with the commands below.

**A fresh pod is ready from ONE command:** `./connect.sh up` (setup + full LTX package + ✅/❌ check, then the tunnel).

| File | Runs on | What it does |
|---|---|---|
| `connect.sh` | laptop | `up` (one command), `check` (read-only ✅/❌ incl. every app recipe), `table` (regenerates DEPLOY-files.md), `tunnel` (the default), `setup`, `package`, `stems`, `pull`, `shell` |
| `recipe-check.py` | pod | checks every app recipe (`workflows/` on origin/main) against the live ComfyUI: nodes + model names. Run by `check` |
| `gen-file-table.py` | laptop | builds DEPLOY-files.md from ltx-package.tsv + the app's recipes + the pod's real sizes. Run by `table` |
| `setup-pod.sh` | pod | pinned ComfyUI + all custom nodes (LTX, KJNodes, essentials, ComfyMath, DepthCrafter, …) + models, then starts ComfyUI on 127.0.0.1:8188 with CORS `http://localhost:3000` |
| `install-ltx-package.sh` + `ltx-package.tsv` | pod | every official LTX file, size-checked, 4 at a time; ends with a present/missing count |
| `pod-check.sh` | pod | read-only readiness table (`./connect.sh check` copies and runs it) |
| `check-hf-access.sh` | laptop | which Hugging Face pages still need "Agree and access" (no download) |
| `stop.sh` | laptop | lists your pods and disks, then **prints** `prime pods terminate <id>` for you to run. It never runs it. |
| `test-plan.md` | n/a | the test order, file names and the cost log |
| `_pod-lib.sh` | laptop | shared helper: finds the pod and its SSH address |
| `_snapshots/` | n/a | raw price and availability JSON from 2026-10-16 18:38 EDT |

## Prices today (snapshot 2026-10-16 18:38 EDT, 1 GPU)

| GPU | Cheapest | id | Other options |
|---|---|---|---|
| **A100 80GB** | **from ~$1.20/h**: massedcompute US, PCIe, Available | `ad4b66` | SXM4 $1.23/h (`b6b010`); runpod $1.81/h, low stock |
| **H100 80GB** | **from ~$2.35/h**: massedcompute US, PCIe, Available | `6bd7c8` | lambdalabs US PCIe $3.29/h (`4258a6`) |

The massedcompute listings only offer the `ubuntu_22_cuda_12` image. setup-pod.sh puts Python 3.12 on top of it with uv.
Prices change, so check again before you rent: `prime availability list --gpu-type A100_80GB`.
Our pick: **A100 80GB at $1.20/h** for the tests. Use the H100 only if render speed itself is what you're measuring.

## Can the downloaded models stay between sessions? (persistent disk) — NO, by decision

**Decision (Alejandro, 2026-10-18): no pay-monthly saved disk.** Each session is a fresh pod plus one `./connect.sh up`.
A network disk bills per GB per hour even with no pod running (~$24/month for 300 GB on Runpod), so the kit never creates one.
- **Terminating a pod deletes everything on it**, including models and renders. Run `./connect.sh pull` first.
- A fresh pod re-downloads the package (~90 GB bf16 core, ~250 GB full). On a datacenter link that takes about 10–30 min for the core, which costs about $0.20–0.60 at $1.20/h.

## Product direction: a kit any StoryTown user runs on their OWN rented GPU

This folder (connect.sh + DEPLOY.md) is becoming a tool StoryTown users run themselves. The rules that keep it generic:
- **The pod is an argument** (`./connect.sh up <pod-id>`). Nothing is hard-coded to one account or pod.
- **The user's own Hugging Face token** (`HF_TOKEN` or `~/.cache/huggingface/token`). It travels over ssh stdin and is never written on the pod.
- **No personal paths.** Every location is an env var with a neutral default: `RESULTS_DIR` (./pod-results/&lt;date&gt;), `STEMS_DIR` (no default), `APP_REPO` (a StoryTown checkout, optional; it enables the recipe check), `PI_KEY` (SSH key).
- **No saved disk** (see above).
- The same pattern comes later for MiniMax H3.

## Step by step

```bash
cd gpu-pod                 # this folder
# 0. once: Prime CLI logged in, SSH key set
prime config set-ssh-key-path ~/.ssh/primeintellect_ed25519
# On huggingface.co, click "Agree and access" on Lightricks/LTX-2.5 (gated).

# 1. rent it yourself (the scripts never do this)
prime availability list --gpu-type A100_80GB      # confirm the price/id (COLUMNS=220 for full prices)
prime pods create --id <id> --name storytown-ltx --disk-size 350   # full install is ~255 GB; 250 is NOT enough

# 2. ONE command: install everything (~30-50 min, mostly downloads), print the ✅/❌ table, open the tunnel.
#    Token: ~/.cache/huggingface/token (or HF_TOKEN in env); it is sent over stdin, never written on the pod.
./connect.sh up <pod-id>
#   Leave that terminal open (it is the tunnel). Then StoryTown (localhost:3000): Settings -> Cloud GPU = http://localhost:8188
#   Re-check any time, read-only:  ./connect.sh check

# 3. copy the music stems (other terminal)
STEMS_DIR=/path/to/your/stems ./connect.sh stems

# 4. run the tests in test-plan.md, then pull results back
./connect.sh pull                 # -> ./pod-results/<date>/ (or RESULTS_DIR=...)

# 5. stop billing
./stop.sh                         # prints: prime pods terminate <id>. Run that yourself.
prime pods list                   # must show 0
```

## Connecting StoryTown

### (a) Laptop dev: works today
`connect.sh tunnel` runs `ssh -N -L 127.0.0.1:8188:127.0.0.1:8188` to the pod. ComfyUI on the pod listens **only on 127.0.0.1** and has `--enable-cors-header http://localhost:3000` set. Nothing on the pod is open to the internet.
In StoryTown, go to **Settings → ComfyUI URL** and enter `http://localhost:8188`. The browser can reach it, and so can the local Next.js server (bridge, readiness, look routes), because both run on the laptop. The CSP already allows `http://localhost:*` (middleware.ts:81).
If the laptop's own ComfyUI already uses 8188, stop it first or run `LOCAL_PORT=8189 ./connect.sh` and enter that port in Settings.

### (b) storytown.us: not possible without a code change
These findings come from the earlier research pass over the StoryTown source. The source is not in this folder.
1. **Most calls go from the browser straight to the box.** See comfyui-client.ts:70-72 and runWorkflow (:73+). These calls refuse plain `http` from an `https` page (mixedContentBlocked, :40-44), so the pod needs an **HTTPS** endpoint.
2. **Some calls come from the server** (Vercel): the Studio Bridge comfyui submit/poll (comfyui.ts:444-513, run from src/app/api/studio-bridge/route.ts:33), plus /api/comfyui-readiness, /api/look/train and /api/look/workflows. Vercel can only reach a **publicly reachable** HTTPS URL.
3. **The CSP** (middleware.ts:81) only allows `https://*.ts.net`, `http://*.ts.net:8188` and `http://localhost:*` in connect-src. A Cloudflare hostname or a raw pod IP gets blocked.
4. **StoryTown can't send an auth header today.** The manifest auth type is `'none'` and injectAuth returns the headers unchanged (comfyui.ts:345-352). comfy-serial.ts:58 (`/queue`), comfyui-run.ts:67 (`/upload/image`), :96/:146/:257 (`/history`) and :233-236 (`/prompt`, Content-Type only) send no auth. `/view` output links (:115, :173, :277) are plain URLs that the browser loads.

**What's needed:** an authenticated HTTPS endpoint. **Never an open ComfyUI.** An unauthenticated ComfyUI on the internet lets anyone run jobs on our card and read every output.
- **Works now, with limits:** put Tailscale on the pod (ephemeral auth key) and run `tailscale serve` to 127.0.0.1:8188. That gives a tailnet-only `https://<pod>.ts.net`, which the CSP already allows. It's the same pattern as the 3090 box. Browser calls from Alejandro's tailnet laptop work. Server-side bridge calls from Vercel fail, the same way they do for the 3090 today.
- **Public, for Vercel:** use Tailscale Funnel or a Cloudflare Tunnel, **with** an auth gate in front (a Caddy bearer token or a Cloudflare Access service token). This needs a StoryTown change: a `comfyToken` field used in injectAuth and in the comfy-serial and comfyui-run fetches, a way to handle `/view` links, and a CSP update. That's bridgedev/renderdev work, not ours. ComfyUI's CORS already allows the `Authorization` header (server.py:158-173), so a token-aware client works once the code is changed.

## Tool add-ons (2026-10-18)
`setup-pod.sh` now also downloads **every** LTX tool add-on (20 files, ~19 GB): SDR→HDR, Alpha Gen, Layout to Render,
Refine, Restore, Upscale x2/x4, Clean Plate, Colorize, Day to Night, Deblur, Decompression, Ingredients, Water,
Inpaint/Outpaint, Union control, Motion track, tiled HDR. `ADDONS=none` skips them. Full tool map:
`~/StoryTown/research/ltx/tool-map-2026-10-18.md`. Relight / Foley / Dub-It still need `ALLOW_LTX23=yes-alejandro-ok`.
Each add-on page needs "Agree and access" once on Hugging Face (same account as the token).

## Not yet verified
- The first real pod ran on 2026-10-18 . The ComfyMath + DepthCrafter node lines and the DepthCrafter
  weight prefetch in setup-pod.sh, and `connect.sh up`, have only been syntax-checked (`bash -n`), not run on a pod yet.
  `connect.sh check` WAS run against the live pod.
- The image's CUDA/driver version, and whether the provider exposes port mappings. setup-pod.sh falls back to cu126 wheels if the driver is older than 570.
- Whether the 2.5 example graphs fail without `ltx-2.3-22b-dev.safetensors`. Their GemmaAPITextEncode widget names that file. Test 0b checks this.
- The exact Gemma 3 text-encoder file for the 2.3 graphs. It only matters if Alejandro OKs the 2.3 tests.
- The git owner of Sphere-Light-Render-ComfyUI (Relight). Pass it in as `RELIGHT_NODE_REPO`.
