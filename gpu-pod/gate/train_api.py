"""train_api.py — the gate's TRAINING door (token-checked by gate.py before anything here runs).

  POST /gate/train                       {choices, clips: [{name, url, caption, reference?, test?}], resume?} → {jobId}
                                         (test = a held-out clip: tests/<name>, previews only, never in dataset.json)
                                         resume = {step, files: {weights.safetensors, state.pt, metadata.json: url}}
                                         → downloaded to resume/step_NNNNN/ → make_config load_checkpoint (Lightricks)
  GET  /gate/train/<id>                  phase · step/total · metrics (loss) · s_per_step · wall_s_per_step · previews ·
                                         checkpoints · resumable (steps with state.pt + metadata.json) · save_every · error
                                         · LIVE: steps (✓/●/○ rows) · now (plain words) · previews_at · last_output · quiet_s ·
                                         log_tail (15 lines, scrubbed)
  POST /gate/train/<id>/resume-upload    {step, urls: {weights.safetensors, state.pt, metadata.json}} → PUTs that step's
                                         resume set to the (signed) URLs — the run can continue on another GPU
  GET  /gate/train/<id>/file?path=…      a preview clip (only out/samples/*.mp4|png|wav)
  POST /gate/train/<id>/stop             stops it (saved checkpoints stay)
  POST /gate/repair                      every package file into the folder ComfyUI reads it from (links, never moves/downloads)
  POST /gate/train/<id>/publish          {step, uploadUrl} → PUTs that checkpoint's LoRA to the (signed) URL
  POST /gate/train/<id>/install          {step} → that version into THIS pod's ComfyUI loras/storytown/ (profile "both")
  POST /gate/loras                       {name, url} → a trained LoRA into ComfyUI models/loras/storytown/ (render pods)

Rules: one training job at a time (one GPU); clip/LoRA names are plain file names (no paths); URLs must be https
(http only when GATE_ALLOW_HTTP=1, for tests); size caps; nothing outside a job's folder is ever served.
The trainer runs exactly as Lightricks ships it: make_config.py (the Studio's choices → their config) →
scripts/preprocess.py → run_train.py (their trainer + an honest progress.json).
"""
import asyncio
import json
import os
import re
import secrets
import shutil
import signal
import time
from pathlib import Path

from aiohttp import ClientSession, ClientTimeout, web

NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
CLIP_EXT = (".mp4", ".mov", ".webm", ".mkv")
MAX_CLIP = 2 * 1024 ** 3
MAX_DATASET = 20 * 1024 ** 3
MAX_LORA = 4 * 1024 ** 3
SAMPLE = re.compile(r"^samples/step_(\d+)_(\d+)\.(mp4|png|wav)$")
# One Lightricks checkpoint dir (checkpoint_manager.py WEIGHTS_FILE / STATE_FILE / METADATA_FILE, "minimal" state):
# https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/docs/configuration-reference.md (checkpoints)
RESUME_FILES = ("weights.safetensors", "state.pt", "metadata.json")
# The Training page's step list (owner 2026-11-20 "see it as it's happening") — same {id,label,state,started,ended} rows
# as the GPU setup list (gate /gate/status `steps`). The gate owns download + prepare; run_train.py writes load → finish.
STAGES = (("download", "Download clips"), ("prepare", "Prepare clips"), ("load", "Load LTX"), ("train", "Training"),
          ("finish", "Save the last version"))
# Anything token-shaped is cut from the log tail before it leaves the pod (BYOK: a key/token is never shown).
# Copied from the GPU-setup job's gate.py scrub (gpu-setup-steps, 2026-11-20) — same rule, both doors.
SECRET_PATTERNS = [re.compile(p) for p in (
    r"hf_[A-Za-z0-9]{8,}",                                                   # Hugging Face tokens
    # (one change from the copy: "Authorization: Bearer x" hid only the word Bearer — the optional "bearer " is eaten too)
    r"(?i)(bearer|authorization|token|api[_-]?key|secret|password)[\s:=\"']+(bearer\s+)?\S+",  # "Bearer x", "token=x", "key: x"
    r"\?\S+",                                                               # URL query strings (signed links)
    r"\b[A-Za-z0-9_\-]{32,}\b",                                              # any long token-like run
)]


def scrub(text, env=os.environ):
    for k in ("STORYTOWN_GPU_TOKEN", "HF_TOKEN", "RUNPOD_API_KEY", "KIT_URL"):
        if len(env.get(k, "")) >= 8:
            text = text.replace(env[k], "[hidden]")
    for p in SECRET_PATTERNS:
        text = p.sub("[hidden]", text)
    return text


def log_tail(path: Path, n=15):
    """The last n lines of a log (progress bars' \\r redraws split, colour codes cut), scrubbed."""
    try:
        with open(path, "rb") as f:
            f.seek(max(0, path.stat().st_size - 65536))
            raw = f.read().decode("utf-8", "replace")
    except OSError:
        return None
    lines = [l for l in re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", raw).replace("\r", "\n").split("\n") if l.strip()]
    return scrub("\n".join(lines[-n:]))


def paths(env=os.environ):
    """Where things live on the pod. Tests override every entry through env."""
    marker = Path.home() / ".storytown-pod-root"  # written by setup-pod.sh / setup-trainer.sh
    root = Path(env.get("GATE_POD_ROOT") or (marker.read_text().strip() if marker.exists() else "/workspace/storytown"))
    trainer = Path(env.get("GATE_TRAINER_REPO", root / "LTX-2"))
    py = env.get("GATE_TRAINER_PYTHON", str(trainer / ".venv/bin/python"))
    kit = Path(env.get("GATE_TRAIN_KIT", root / "train-kit"))
    return {
        "jobs": Path(env.get("GATE_TRAIN_JOBS", root / "train-jobs")),
        "models": Path(env.get("GATE_MODELS", root / "ComfyUI/models")),
        # the files this pod is meant to have (boot.sh: the filtered download list, else the full LTX package)
        "package": Path(env.get("GATE_PACKAGE") or next((p for p in (Path.home() / "ltx-package-dl.tsv", Path.home() / "ltx-package.tsv") if p.exists()),
                                                  Path.home() / "ltx-package.tsv")),
        "trainer": trainer,
        "make_config": [py, str(kit / "make_config.py")],
        # Lightricks' preprocess.py run as-is by run_train.py --preprocess (their progress hook → "Preparing clips N of M")
        "preprocess": [py, str(kit / "run_train.py"), "--preprocess", str(trainer / "packages/ltx-trainer/scripts/preprocess.py")],
        "train": [py, str(kit / "run_train.py")],
        "dfr": [py, "-m", "ltx_pipelines.dfr_pipeline"],  # Lightricks' Diffusion Fidelity Rendering (dfr_api.py)
        "dfr_jobs": Path(env.get("GATE_DFR_JOBS", root / "dfr-jobs")),
        "allow_http": env.get("GATE_ALLOW_HTTP") == "1",
        # profile "both": ComfyUI keeps its models in VRAM after renders (~60 GB of 80 seen live) → free them first
        "comfy_free": env.get("COMFY_URL", "http://127.0.0.1:8188").rstrip("/") + "/free",
    }


class Trainer:
    def __init__(self, p):
        self.p = p
        self.jobs: dict[str, dict] = {}
        self.current: str | None = None
        self.gpu_busy_other = None  # dfr_api.Dfr sets this: "a DFR render is running" refuses a training start

    # ---------- helpers ----------
    def _ok_url(self, url):
        return isinstance(url, str) and (url.startswith("https://") or (self.p["allow_http"] and url.startswith("http://")))

    async def _download(self, http, url, dest: Path, cap):
        dest.parent.mkdir(parents=True, exist_ok=True)
        n = 0
        async with http.get(url) as r:
            if r.status != 200:
                raise RuntimeError(f"download {dest.name}: HTTP {r.status}")
            with open(dest, "wb") as f:
                async for chunk in r.content.iter_chunked(1 << 20):
                    n += len(chunk)
                    if n > cap:
                        raise RuntimeError(f"{dest.name} is larger than {cap // 1024 ** 3} GB")
                    f.write(chunk)
        if n == 0:
            raise RuntimeError(f"{dest.name} downloaded empty")
        return n

    async def _run(self, job, cmd, log, cwd=None):
        with open(log, "ab") as lf:
            proc = await asyncio.create_subprocess_exec(*cmd, cwd=cwd, stdout=lf, stderr=lf, start_new_session=True)
            job["pid"] = proc.pid
            rc = await proc.wait()
        job["pid"] = None
        if job.get("stopped"):
            raise asyncio.CancelledError()
        if rc != 0:
            tail = Path(log).read_text(errors="replace")[-1500:]
            raise RuntimeError(f"{Path(cmd[1]).name} exited {rc}: …{tail}")

    def _progress(self, job):
        try:
            return json.loads((job["dir"] / "progress.json").read_text())
        except (OSError, ValueError):
            return {}

    def status(self, job_id):
        job = self.jobs[job_id]
        out = job["dir"] / "out"
        prog = self._progress(job)
        previews = []
        for f in sorted((out / "samples").glob("step_*")) if (out / "samples").exists() else []:
            m = SAMPLE.match(f"samples/{f.name}")
            if m:
                previews.append({"step": int(m[1]), "index": int(m[2]),
                                 "url": f"/gate/train/{job_id}/file?path=samples/{f.name}"})
        # glob("step_*") never matches Lightricks' ".tmp_step_*" (a save still being written)
        dirs = [d for d in (out / "checkpoints").glob("step_*") if (d / "weights.safetensors").exists()] if (out / "checkpoints").exists() else []
        ckpts = sorted(int(d.name.split("_")[1]) for d in dirs)
        resumable = sorted(int(d.name.split("_")[1]) for d in dirs if all((d / f).exists() for f in RESUME_FILES))
        phase = job["phase"]
        if phase == "training" and prog.get("phase") in ("done", "failed"):
            phase = prog["phase"]
        live = self._live(job, prog, phase)
        return {"jobId": job_id, "phase": phase, "step": prog.get("step", 0), "total": prog.get("total"),
                "metrics": prog.get("metrics", {}), "s_per_step": prog.get("s_per_step"),
                "wall_s_per_step": prog.get("wall_s_per_step"), "first_step_ts": prog.get("first_step_ts"),
                "save_every": prog.get("save_every"), "resumed_from": prog.get("resumed_from"),
                "previews": previews, "checkpoints": ckpts, "resumable": resumable,
                "error": job.get("error") or prog.get("error"), "started": job["started"], **live}

    def _live(self, job, prog, phase):
        """What the trainer is doing right now: steps (✓/●/○ rows), now (plain words), previews_at, last_output (unix
        time of the newest log/progress write — or the gate's own last download), quiet_s, log_tail (scrubbed)."""
        d = job["dir"]
        stages = {**job["stages"], **(prog.get("stages") or {})} if phase in ("training", "done", "failed", "stopped") \
            else dict(job["stages"])
        # the trainer's own words once its process runs (preprocess / train), the gate's before that
        now = {"stopped": "Stopped", "failed": "Failed"}.get(phase) or (
            job.get("now") if phase in ("queued", "downloading", "configuring") else prog.get("now") or job.get("now"))
        open_ids = [k for k, _ in STAGES if k in stages and not stages[k].get("ended")]
        steps = []
        for k, label in STAGES:
            st = stages.get(k) or {}
            state = "pending" if not st else "done" if st.get("ended") else "running"
            if state == "running" and phase in ("failed", "stopped"):
                state = "failed"
            if phase == "done":
                state = "done"
            steps.append({"id": k, "label": label, "state": state, "started": st.get("started"), "ended": st.get("ended")})
        if phase in ("failed", "stopped") and not open_ids:  # failed between stages: the next one never started
            nxt = next((s for s in steps if s["state"] == "pending"), None)
            if nxt:
                nxt["state"] = "failed"
        logs = [p for p in (d / "progress.json", d / "train.log", d / "preprocess.log") if p.exists()]
        newest = max([p.stat().st_mtime for p in logs] + [job.get("touched", 0)])
        active = next((p for p in (d / "train.log", d / "preprocess.log") if p.exists()), None)
        return {"steps": steps, "now": now, "previews_at": prog.get("previews_at") if phase == "training" else None,
                "last_output": int(newest) if newest else None, "quiet_s": max(0, int(time.time() - newest)) if newest else None,
                "log_tail": log_tail(active) if active else None}

    @staticmethod
    def _stage(job, key, now):
        """The gate's own stages (download, prepare): the open one ends, `key` starts. key None = only close."""
        t = int(time.time())
        for st in job["stages"].values():
            st["ended"] = st["ended"] or t
        if key:
            job["stages"][key] = {"started": t, "ended": None}
        job["now"], job["touched"] = now, time.time()

    # ---------- the job ----------
    async def _job(self, job_id, body):
        job = self.jobs[job_id]
        d = job["dir"]
        try:
            job["phase"] = "downloading"
            total = 0
            rows = []
            n = len(body["clips"])
            self._stage(job, "download", f"Downloading your clips 0 of {n}")
            async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=20)) as http:
                for i, c in enumerate(body["clips"], 1):
                    # a test clip (held out): tests/<name> for the previews only — never a dataset.json row (not trained on)
                    total += await self._download(http, c["url"], d / ("tests" if c.get("test") else "clips") / c["name"], MAX_CLIP)
                    job["now"], job["touched"] = f"Downloading your clips {i} of {n}", time.time()
                    if total > MAX_DATASET:
                        raise RuntimeError("dataset larger than 20 GB")
                    if c.get("test"):
                        continue
                    row = {"video": f"clips/{c['name']}", "caption": c["caption"]}
                    if c.get("reference"):
                        await self._download(http, c["reference"]["url"], d / "refs" / c["reference"]["name"], MAX_CLIP)
                        row["reference_video"] = f"refs/{c['reference']['name']}"
                    rows.append(row)
                choices = dict(body["choices"])
                if body.get("resume"):  # Lightricks' resume: the saved step dir, exactly as their trainer wrote it
                    step = body["resume"]["step"]
                    job["now"], job["touched"] = f"Downloading the saved run (step {step})", time.time()
                    rd = d / "resume" / f"step_{step:05d}"
                    for name in RESUME_FILES:
                        await self._download(http, body["resume"]["files"][name], rd / name, MAX_LORA)
                    saved = json.loads((rd / "metadata.json").read_text()).get("global_step")
                    if saved != step:
                        raise RuntimeError(f"the saved run is at step {saved}, not {step} — not continued")
                    choices["resume"] = f"resume/step_{step:05d}"
            (d / "dataset.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1))
            (d / "choices.json").write_text(json.dumps(choices))
            job["phase"] = "configuring"
            self._stage(job, "prepare", "Writing the training settings")
            with open(d / "config.yaml", "wb") as cfg_out, open(d / "make_config.log", "wb") as err:
                proc = await asyncio.create_subprocess_exec(
                    *self.p["make_config"], str(d / "choices.json"), str(self.p["trainer"]), str(self.p["models"]), str(d),
                    stdout=cfg_out, stderr=err)
                if await proc.wait() != 0:
                    raise RuntimeError("settings refused: " + (d / "make_config.log").read_text()[-500:])
            if self.p.get("comfy_free"):  # best effort: on a train-only pod there is no ComfyUI to ask
                try:
                    async with ClientSession(timeout=ClientTimeout(total=30)) as http:
                        async with http.post(self.p["comfy_free"], json={"unload_models": True, "free_memory": True}) as r:
                            job["comfy_freed"] = r.status == 200
                except Exception:
                    job["comfy_freed"] = False
            job["phase"] = "preprocessing"
            job["now"], job["touched"] = "Preparing clips", time.time()
            await self._run(job, [*self.p["preprocess"], str(d / "config.yaml"), str(d / "progress.json")], d / "preprocess.log",
                            cwd=str(self.p["trainer"] / "packages/ltx-trainer"))
            job["phase"] = "training"
            self._stage(job, None, "Loading LTX")
            (d / "progress.json").unlink(missing_ok=True)  # the preprocess pass's file: run_train.py starts its own
            await self._run(job, [*self.p["train"], str(d / "config.yaml"), str(d / "progress.json")], d / "train.log",
                            cwd=str(self.p["trainer"] / "packages/ltx-trainer"))
            job["phase"] = "done" if self._progress(job).get("phase") == "done" else "failed"
            if job["phase"] == "failed":
                job["error"] = self._progress(job).get("error") or "trainer ended without a final checkpoint"
        except asyncio.CancelledError:
            job["phase"] = "stopped"
        except Exception as e:  # loud, with the real reason
            job["phase"], job["error"] = "failed", str(e)[:2000]
        finally:
            if self.current == job_id:
                self.current = None

    # ---------- HTTP ----------
    async def handle(self, request, cors):
        def j(data, status=200):
            return web.json_response(data, status=status, headers=cors)

        path = request.path
        if path == "/gate/loras" and request.method == "POST":
            return await self._lora(request, j)
        if path == "/gate/repair" and request.method == "POST":
            return j(await asyncio.to_thread(self.repair))
        if path == "/gate/train" and request.method == "POST":
            if self.current and self.jobs[self.current]["phase"] not in ("done", "failed", "stopped"):
                return j({"error": f"a training job is already running ({self.current})"}, 409)
            other = self.gpu_busy_other() if self.gpu_busy_other else None  # set by dfr_api.Dfr: one GPU, one big job
            if other:
                return j({"error": other}, 409)
            try:
                body = await request.json()
            except ValueError:
                return j({"error": "body must be JSON"}, 400)
            problem = self._check_body(body)
            if problem:
                return j({"error": problem}, 400)
            job_id = time.strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3)
            d = self.p["jobs"] / job_id
            d.mkdir(parents=True)
            self.jobs[job_id] = {"dir": d, "phase": "queued", "started": int(time.time()), "pid": None, "stages": {}, "now": "Waiting to start"}
            self.current = job_id
            self.jobs[job_id]["task"] = asyncio.create_task(self._job(job_id, body))
            return j({"jobId": job_id}, 201)
        m = re.fullmatch(r"/gate/train/([A-Za-z0-9-]+)(/file|/stop|/publish|/install|/resume-upload)?", path)
        if not m or m[1] not in self.jobs:
            return j({"error": "no such training job"}, 404)
        job_id, sub = m[1], m[2]
        if sub is None and request.method == "GET":
            return j(self.status(job_id))
        if sub == "/file" and request.method == "GET":
            rel = request.query.get("path", "")
            if not SAMPLE.match(rel):
                return j({"error": "only out/samples/step_<n>_<i>.mp4|png|wav can be fetched"}, 400)
            f = self.jobs[job_id]["dir"] / "out" / rel
            return web.FileResponse(f, headers=cors) if f.is_file() else j({"error": "not there yet"}, 404)
        if sub == "/stop" and request.method == "POST":
            job = self.jobs[job_id]
            job["stopped"] = True
            if job.get("pid"):
                try:
                    os.killpg(job["pid"], signal.SIGTERM)
                except ProcessLookupError:
                    pass
            return j({"jobId": job_id, "stopping": True})
        if sub == "/publish" and request.method == "POST":
            return await self._publish(request, job_id, j)
        if sub == "/resume-upload" and request.method == "POST":
            return await self._resume_upload(request, job_id, j)
        if sub == "/install" and request.method == "POST":  # profile "both": test-render a fresh version right here
            try:
                step = int((await request.json())["step"])
            except (ValueError, KeyError, TypeError):
                return j({"error": "body must be {step}"}, 400)
            src = self.jobs[job_id]["dir"] / "out" / "checkpoints" / f"step_{step:05d}" / "weights.safetensors"
            if not src.is_file():
                return j({"error": f"no saved version at step {step}"}, 404)
            dest = self.p["models"] / "loras" / "storytown" / f"train-{job_id}-step{step}.safetensors"
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(src.read_bytes())
            tmp.replace(dest)
            return j({"lora_name": f"storytown/{dest.name}", "bytes": dest.stat().st_size})
        return j({"error": "method not allowed"}, 405)

    def _check_body(self, body):
        if not isinstance(body, dict) or not {"choices", "clips"} <= set(body) <= {"choices", "clips", "resume"}:
            return "body must be exactly {choices, clips, resume?}"
        if not isinstance(body["choices"], dict) or "resume" in body["choices"]:
            return "choices must be an object (resume is set by the gate)"
        r = body.get("resume")
        if r is not None and not (isinstance(r, dict) and set(r) == {"step", "files"} and isinstance(r["step"], int)
                                  and not isinstance(r["step"], bool) and 0 < r["step"] <= 99999
                                  and isinstance(r["files"], dict) and set(r["files"]) == set(RESUME_FILES)
                                  and all(self._ok_url(u) for u in r["files"].values())):
            return "resume must be {step, files: {weights.safetensors, state.pt, metadata.json}} with https urls"
        clips = body["clips"]
        if not isinstance(clips, list) or not 1 <= len(clips) <= 1000:
            return "clips: 1–1000 items"
        seen = set()
        for c in clips:
            if not isinstance(c, dict) or not set(c) <= {"name", "url", "caption", "reference", "test"} or not {"name", "url", "caption"} <= set(c):
                return "each clip is {name, url, caption, reference?, test?}"
            if not isinstance(c.get("test", False), bool):
                return f"clip {str(c['name'])[:80]}: test must be true/false"
            if not NAME.match(str(c["name"])) or not c["name"].lower().endswith(CLIP_EXT) or c["name"] in seen:
                return f"bad or duplicate clip name: {str(c['name'])[:80]}"
            seen.add(c["name"])
            if not self._ok_url(c["url"]):
                return f"clip {c['name']}: url must be https"
            if not isinstance(c["caption"], str) or not 1 <= len(c["caption"]) <= 4000:
                return f"clip {c['name']}: caption must be 1–4000 characters"
            ref = c.get("reference")
            if ref is not None and not (isinstance(ref, dict) and set(ref) == {"name", "url"} and NAME.match(str(ref["name"]))
                                        and ref["name"].lower().endswith(CLIP_EXT) and self._ok_url(ref["url"])):
                return f"clip {c['name']}: reference must be {{name, url}} with a plain name and an https url"
        if all(c.get("test") for c in clips):
            return "clips: at least one clip to train on (not a test clip)"
        return None

    def repair(self):
        """Every package file in the folder ComfyUI reads it from (2026-11-12: the HDR scene files sat in loras/, the
        loader reads embeddings/). A file found elsewhere under models/ is linked (or copied) into place — never moved,
        never deleted, never downloaded. Missing files are reported, not invented. Read-back: each placed file exists."""
        m, tsv = self.p["models"], self.p["package"]
        if not tsv.is_file():
            return {"ok": 0, "fixed": [], "missing": [], "error": f"no package list on this pod ({tsv})"}
        ok, fixed, missing = 0, [], []
        for line in tsv.read_text().splitlines():
            parts = line.split("\t")
            if line.startswith("#") or len(parts) < 4:
                continue
            folder, name = parts[2], parts[3]
            want = m / folder / name
            if want.is_file():
                ok += 1
                continue
            found = next((f for f in sorted(m.rglob(name)) if f.is_file() and f != want), None)
            if not found:
                missing.append(f"{folder}/{name}")
                continue
            want.parent.mkdir(parents=True, exist_ok=True)
            try:
                os.link(found, want)  # same disk: instant, no extra space
            except OSError:
                tmp = want.with_name(want.name + ".part")
                shutil.copyfile(found, tmp)
                tmp.replace(want)
            if want.is_file():
                fixed.append({"file": f"{folder}/{name}", "from": str(found.relative_to(m))})
            else:
                missing.append(f"{folder}/{name}")
        return {"ok": ok, "fixed": fixed, "missing": missing}

    async def _publish(self, request, job_id, j):
        try:
            body = await request.json()
            step, url = int(body["step"]), body["uploadUrl"]
        except (ValueError, KeyError, TypeError):
            return j({"error": "body must be {step, uploadUrl}"}, 400)
        if not self._ok_url(url):
            return j({"error": "uploadUrl must be https"}, 400)
        f = self.jobs[job_id]["dir"] / "out" / "checkpoints" / f"step_{step:05d}" / "weights.safetensors"
        if not f.is_file():
            return j({"error": f"no saved version at step {step}"}, 404)
        async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=20)) as http:
            problem = await self._put(http, f, url)
        return j({"error": problem}, 502) if problem else j({"step": step, "bytes": f.stat().st_size, "uploaded": True})

    async def _put(self, http, f: Path, url):
        """PUT one file to a signed URL → None, or the plain reason it was refused."""
        size = f.stat().st_size
        with open(f, "rb") as fh:
            async with http.put(url, data=fh, headers={"Content-Type": "application/octet-stream",
                                                        "Content-Length": str(size)}) as r:
                if not 200 <= r.status < 300:
                    return f"upload of {f.name} refused: HTTP {r.status} {(await r.text())[:300]}"
        return None

    async def _resume_upload(self, request, job_id, j):
        """The newest saved step's resume set leaves the GPU (owner 2026-11-19): weights + state.pt + metadata.json,
        each to its own signed URL (the pod never holds storage credentials)."""
        try:
            body = await request.json()
            step, urls = int(body["step"]), body["urls"]
        except (ValueError, KeyError, TypeError):
            return j({"error": "body must be {step, urls}"}, 400)
        if not (isinstance(urls, dict) and set(urls) == set(RESUME_FILES) and all(self._ok_url(u) for u in urls.values())):
            return j({"error": "urls must be {weights.safetensors, state.pt, metadata.json} with https urls"}, 400)
        d = self.jobs[job_id]["dir"] / "out" / "checkpoints" / f"step_{step:05d}"
        missing = [f for f in RESUME_FILES if not (d / f).is_file()]
        if missing:
            return j({"error": f"step {step} has no resume set ({', '.join(missing)} missing)"}, 404)
        sizes = {}
        async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=20)) as http:
            for name in RESUME_FILES:
                problem = await self._put(http, d / name, urls[name])
                if problem:
                    return j({"error": problem}, 502)
                sizes[name] = (d / name).stat().st_size
        return j({"step": step, "bytes": sizes, "uploaded": True})

    async def _lora(self, request, j):
        try:
            body = await request.json()
            name, url = body["name"], body["url"]
        except (ValueError, KeyError, TypeError):
            return j({"error": "body must be {name, url}"}, 400)
        if not (isinstance(name, str) and NAME.match(name) and name.endswith(".safetensors")):
            return j({"error": "name must be a plain file name ending in .safetensors"}, 400)
        if not self._ok_url(url):
            return j({"error": "url must be https"}, 400)
        dest = self.p["models"] / "loras" / "storytown" / name
        tmp = dest.with_suffix(".part")
        try:
            async with ClientSession(timeout=ClientTimeout(total=None, sock_connect=20)) as http:
                n = await self._download(http, url, tmp, MAX_LORA)
            with open(tmp, "rb") as fh:  # a real safetensors file: 8-byte header length, then a JSON object
                head = fh.read(9)
            hlen = int.from_bytes(head[:8], "little") if len(head) == 9 else 0
            if not (0 < hlen < 100 * 1024 ** 2 and head[8:9] == b"{"):
                raise RuntimeError("not a safetensors file")
            tmp.replace(dest)
        except Exception as e:
            tmp.unlink(missing_ok=True)
            return j({"error": f"LoRA not installed: {str(e)[:300]}"}, 502)
        return j({"lora_name": f"storytown/{name}", "bytes": n})
