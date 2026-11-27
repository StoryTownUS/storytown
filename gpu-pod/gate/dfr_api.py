"""The DFR door on the gate — Lightricks' Diffusion Fidelity Rendering (`python -m ltx_pipelines.dfr_pipeline`, LTX-2
repo, same pinned checkout + venv as the trainer). Not a ComfyUI node, so it gets its own door, like training.
Token-protected by gate.py. One job at a time, and never while a training run uses the GPU.

  POST /gate/dfr                 {prompt, width, height, frames, temporal?, spatial?, seed?, fps?, image?: {name, url}}
                                 → 201 {jobId} · 409 busy · 503 this pod has no LTX-2 pipelines (rent profile both)
  GET  /gate/dfr/<id>            {phase: queued|downloading|rendering|done|failed|stopped, elapsed_s, error, log}
  GET  /gate/dfr/<id>/file       the finished mp4
  POST /gate/dfr/<id>/stop

Rules come from Lightricks' docs (ltx-pipelines docs/pipelines.md "Running DFR"): width/height = FINAL size, multiples
of 64 (128 with spatial 2), 4K = 3840×2176; frames = stage-1 count, 8n+1; temporal 0/1/2 doubles the PLAYBACK fps
per round; spatial 1/2. Lock: test_dfr_api.py (fake pipeline, exact command checked).
"""
import asyncio
import os
import re
import secrets
import signal
import time
from pathlib import Path

from aiohttp import ClientSession, ClientTimeout, web

NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
IMAGE_EXT = (".png", ".jpg", ".jpeg")
MAX_IMAGE = 64 * 1024 ** 2
# The split pack already on every pod (ltx-package.tsv) — DFR downloads nothing.
FILES = {
    "--transformer-path": "diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors",
    "--text-encoder-path": "text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
    "--video-vae-path": "vae/ltx-2.5-video-vae-bf16.safetensors",
    "--audio-vae-path": "vae/ltx-2.5-audio-vae-bf16.safetensors",
    "--detailing-lora": "loras/ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors",
    "--spatial-upsampler-path": "latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors",
}
TEMPORAL = "latent_upscale_models/ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors"


def check(body) -> str | None:
    """The request's problem in plain words, or None. Mirrors Lightricks' own limits; nothing else is sent."""
    allowed = {"prompt", "width", "height", "frames", "temporal", "spatial", "seed", "fps", "image"}
    if not isinstance(body, dict) or not set(body) <= allowed or not {"prompt", "width", "height", "frames"} <= set(body):
        return "body is {prompt, width, height, frames, temporal?, spatial?, seed?, fps?, image?}"
    isint = lambda v: isinstance(v, int) and not isinstance(v, bool)  # noqa: E731
    if not isinstance(body["prompt"], str) or not 1 <= len(body["prompt"]) <= 4000:
        return "prompt: 1–4000 characters"
    spatial, temporal = body.get("spatial", 1), body.get("temporal", 0)
    if spatial not in (1, 2) or isinstance(spatial, bool):
        return "spatial: 1 or 2"
    if temporal not in (0, 1, 2) or isinstance(temporal, bool):
        return "temporal: 0, 1 or 2 (each doubles the playback frame rate)"
    w, h, f = body["width"], body["height"], body["frames"]
    grid = 128 if spatial == 2 else 64
    if not (isint(w) and isint(h)) or w % grid or h % grid or not (256 <= w <= 3840 and 256 <= h <= 3840) or w * h > 3840 * 2176:
        return f"width/height: multiples of {grid}, 256–3840, at most 3840×2176 (4K is 3840×2176, not 2160)"
    if not isint(f) or (f - 1) % 8 or not 9 <= f <= 257:
        return "frames: 8n+1 between 9 and 257 (121 ≈ 5 s at 24 fps)"
    if "seed" in body and not (isint(body["seed"]) and 0 <= body["seed"] <= 2147483647):
        return "seed: integer 0–2147483647"
    if "fps" in body and not (isinstance(body["fps"], (int, float)) and not isinstance(body["fps"], bool) and 8 <= body["fps"] <= 60):
        return "fps: 8–60 (temporal rounds double it on playback)"
    img = body.get("image")
    if img is not None and not (isinstance(img, dict) and set(img) == {"name", "url"} and NAME.match(str(img["name"]))
                                and str(img["name"]).lower().endswith(IMAGE_EXT) and isinstance(img["url"], str)):
        return "image: {name (plain .png/.jpg), url}"
    return None


def command(p, body, job_dir: Path) -> list[str]:
    """The exact Lightricks command (docs: 'Split (Comfy-aligned files)')."""
    m = p["models"]
    cmd = [*p["dfr"]]
    for flag, rel in FILES.items():
        cmd += [flag, str(m / rel)]
    temporal = body.get("temporal", 0)
    if temporal:
        cmd += ["--temporal-upsampler-path", str(m / TEMPORAL), "--temporal-upscalings", str(temporal)]
    cmd += ["--spatial-upscalings", str(body.get("spatial", 1)), "--width", str(body["width"]), "--height", str(body["height"]),
            "--num-frames", str(body["frames"]), "--prompt", body["prompt"], "--output-path", str(job_dir / "out.mp4")]
    if "seed" in body:
        cmd += ["--seed", str(body["seed"])]
    if "fps" in body:
        cmd += ["--frame-rate", str(body["fps"])]
    if body.get("image"):
        cmd += ["--image", str(job_dir / body["image"]["name"]), "0", "1.0"]  # the first frame, full strength
    return cmd


class Dfr:
    def __init__(self, p, trainer=None):
        self.p, self.trainer = p, trainer
        self.jobs: dict[str, dict] = {}
        self.current: str | None = None
        if trainer is not None and hasattr(trainer, "gpu_busy_other"):
            trainer.gpu_busy_other = self._dfr_running

    def _dfr_running(self) -> str | None:
        if self.current and self.jobs[self.current]["phase"] not in ("done", "failed", "stopped"):
            return f"a DFR render is using the GPU ({self.current})"
        return None

    def _gpu_busy(self) -> str | None:
        if self.current and self.jobs[self.current]["phase"] not in ("done", "failed", "stopped"):
            return f"a DFR render is already running ({self.current})"
        t = self.trainer
        if t and t.current and t.jobs[t.current]["phase"] not in ("done", "failed", "stopped"):
            return f"a training run is using the GPU ({t.current})"
        return None

    def status(self, job_id):
        job = self.jobs[job_id]
        log = job["dir"] / "dfr.log"
        tail = log.read_text(errors="replace")[-1500:] if log.exists() else ""
        end = job.get("ended") or time.time()
        return {"jobId": job_id, "phase": job["phase"], "elapsed_s": round(end - job["started"]), "error": job.get("error"),
                "file": f"/gate/dfr/{job_id}/file" if job["phase"] == "done" else None, "log": tail}

    async def _job(self, job_id, body):
        job = self.jobs[job_id]
        d = job["dir"]
        try:
            if body.get("image"):
                job["phase"] = "downloading"
                ok = self.p["allow_http"] or body["image"]["url"].startswith("https://")
                if not ok:
                    raise RuntimeError("image url must be https")
                async with ClientSession(timeout=ClientTimeout(total=600)) as http:
                    async with http.get(body["image"]["url"]) as r:
                        if r.status != 200:
                            raise RuntimeError(f"image download failed (HTTP {r.status})")
                        data = await r.read()
                        if len(data) > MAX_IMAGE:
                            raise RuntimeError("image larger than 64 MB")
                        (d / body["image"]["name"]).write_bytes(data)
            if self.p.get("comfy_free"):  # profile "both": ComfyUI holds ~60 GB after renders — free it first
                try:
                    async with ClientSession(timeout=ClientTimeout(total=30)) as http:
                        await http.post(self.p["comfy_free"], json={"unload_models": True, "free_memory": True})
                except Exception:  # noqa: BLE001 — a render box without ComfyUI is fine
                    pass
            job["phase"] = "rendering"
            with open(d / "dfr.log", "wb") as log:
                proc = await asyncio.create_subprocess_exec(*command(self.p, body, d), stdout=log, stderr=log,
                                                            cwd=str(self.p["trainer"]), start_new_session=True)
                job["pid"] = proc.pid
                rc = await proc.wait()
            out = d / "out.mp4"
            if job.get("stopped"):
                job["phase"] = "stopped"
            elif rc == 0 and out.is_file() and out.stat().st_size > 1000:
                job["phase"] = "done"
            else:  # loud: the pipeline's own last words, never a silent "done"
                job["phase"], job["error"] = "failed", f"DFR ended with code {rc}" + ("" if out.is_file() else " and no video")
        except Exception as e:  # noqa: BLE001
            job["phase"], job["error"] = "failed", str(e)[:2000]
        job["ended"] = time.time()

    async def handle(self, request, cors):
        def j(data, status=200):
            return web.json_response(data, status=status, headers=cors)

        path = request.path
        if path == "/gate/dfr" and request.method == "POST":
            if not Path(self.p["dfr"][0]).exists():
                return j({"error": "this pod has no LTX-2 pipelines (rent it with profile both or train)"}, 503)
            busy = self._gpu_busy()
            if busy:
                return j({"error": busy}, 409)
            try:
                body = await request.json()
            except ValueError:
                return j({"error": "body must be JSON"}, 400)
            problem = check(body)
            if problem:
                return j({"error": problem}, 400)
            job_id = time.strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3)
            d = self.p["dfr_jobs"] / job_id
            d.mkdir(parents=True)
            self.jobs[job_id] = {"dir": d, "phase": "queued", "started": time.time(), "pid": None}
            self.current = job_id
            self.jobs[job_id]["task"] = asyncio.create_task(self._job(job_id, body))
            return j({"jobId": job_id}, 201)
        m = re.fullmatch(r"/gate/dfr/([A-Za-z0-9-]+)(/file|/stop)?", path)
        if not m or m[1] not in self.jobs:
            return j({"error": "no such DFR job"}, 404)
        job_id, sub = m[1], m[2]
        if sub is None and request.method == "GET":
            return j(self.status(job_id))
        if sub == "/file" and request.method == "GET":
            f = self.jobs[job_id]["dir"] / "out.mp4"
            return web.FileResponse(f, headers=cors) if self.jobs[job_id]["phase"] == "done" and f.is_file() else j({"error": "not there yet"}, 404)
        if sub == "/stop" and request.method == "POST":
            job = self.jobs[job_id]
            job["stopped"] = True
            if job.get("pid"):
                try:
                    os.killpg(job["pid"], signal.SIGTERM)
                except ProcessLookupError:
                    pass
            return j({"jobId": job_id, "stopping": True})
        return j({"error": "method not allowed"}, 405)
