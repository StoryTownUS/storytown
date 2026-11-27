#!/usr/bin/env python3
"""DFR DOOR LOCK. A stand-in for `python -m ltx_pipelines.dfr_pipeline` records the exact command; the real gate runs it.
Checks: token first; Lightricks' limits refused before anything runs (64-grid, 3840×2176 not 2160, 8n+1, rounds);
the pod's own model files on the command; never while training; a failed render is loud; stop works.
Run: python3 gpu-pod/gate/test_dfr_api.py   (CI: lab-lock.yml)"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, os.path.dirname(__file__))
import gate  # noqa: E402
import train_api  # noqa: E402
from dfr_api import Dfr  # noqa: E402

TOKEN = "t" * 40
OK = {"Authorization": f"Bearer {TOKEN}"}
FAKE = """import json, os, sys, time
a = sys.argv[1:]
out = a[a.index('--output-path') + 1]
json.dump(a, open(os.path.join(os.path.dirname(out), 'argv.json'), 'w'))
if os.environ.get('DFR_SLOW'): time.sleep(30)
if os.environ.get('DFR_FAIL'): print('CUDA out of memory'); sys.exit(1)
open(out, 'wb').write(b'\\0' * 4096)
"""


async def main():
    fails = []

    def check(name, cond):
        print(("✅ " if cond else "❌ ") + name)
        cond or fails.append(name)

    t = Path(tempfile.mkdtemp())
    (t / "fake_dfr.py").write_text(FAKE)
    p = {**{k: None for k in ("jobs", "trainer", "make_config", "preprocess", "train")}, "models": t / "models", "trainer": t,
         "dfr": [sys.executable, str(t / "fake_dfr.py")], "dfr_jobs": t / "dfr", "allow_http": True, "comfy_free": None}
    trainer = SimpleNamespace(current=None, jobs={}, p=p)
    dfr = Dfr(p, trainer)
    cfg = gate.load_config({"STORYTOWN_GPU_TOKEN": TOKEN, "GATE_ALLOWED_ORIGINS": "http://localhost:3000"})
    real_trainer = train_api.Trainer(p)
    dfr.trainer = trainer
    real_trainer.gpu_busy_other = dfr._dfr_running
    c = TestClient(TestServer(gate.make_app(cfg, trainer=real_trainer, dfr=dfr)))
    await c.start_server()
    good = {"prompt": "a woman waits by the window", "width": 1024, "height": 576, "frames": 49, "seed": 7}

    async def done(job_id):
        for _ in range(400):
            s = await (await c.get(f"/gate/dfr/{job_id}", headers=OK)).json()
            if s["phase"] in ("done", "failed", "stopped"):
                return s
            await asyncio.sleep(0.05)
        return s

    r = await c.post("/gate/dfr", json=good)
    check("no token → 401", r.status == 401)

    for why, body in [("width not on the 64 grid", {**good, "width": 1000}), ("UHD 3840×2160 (not on the grid)", {**good, "width": 3840, "height": 2160}),
                      ("frames not 8n+1", {**good, "frames": 50}), ("temporal 3", {**good, "temporal": 3}),
                      ("spatial 2 needs the 128 grid", {**good, "spatial": 2, "width": 1088, "height": 576}),
                      ("an unknown field", {**good, "lora": "x"}), ("over 4K", {**good, "width": 3840, "height": 3840}),
                      ("image with a path", {**good, "image": {"name": "../a.png", "url": "https://x/a.png"}})]:
        r = await c.post("/gate/dfr", json=body, headers=OK)
        check(f"refused before anything runs: {why}", r.status == 400 and not (t / "dfr").exists())

    r = await c.post("/gate/dfr", json={**good, "temporal": 1, "width": 3840, "height": 2176, "spatial": 2}, headers=OK)
    jid = (await r.json())["jobId"]
    s = await done(jid)
    argv = json.loads((t / "dfr" / jid / "argv.json").read_text())
    m = str(t / "models")
    check("4K 3840×2176 with spatial 2 + temporal 1 renders → done, file served", r.status == 201 and s["phase"] == "done"
          and (await c.get(f"/gate/dfr/{jid}/file", headers=OK)).status == 200)
    check("the command uses the pod's own split files (distilled transformer, Gemma 4, both VAEs, detailing LoRA, upsamplers)",
          argv[argv.index("--transformer-path") + 1] == f"{m}/diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors"
          and argv[argv.index("--detailing-lora") + 1].endswith("ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors")
          and argv[argv.index("--temporal-upsampler-path") + 1].endswith("ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors")
          and argv[argv.index("--temporal-upscalings") + 1] == "1" and argv[argv.index("--spatial-upscalings") + 1] == "2"
          and argv[argv.index("--width") + 1] == "3840" and argv[argv.index("--height") + 1] == "2176" and argv[argv.index("--seed") + 1] == "7")
    r = await c.post("/gate/dfr", json=good, headers=OK)
    s = await done((await r.json())["jobId"])
    argv = json.loads((t / "dfr" / s["jobId"] / "argv.json").read_text())
    check("no temporal rounds → no temporal upsampler on the command", "--temporal-upsampler-path" not in argv)

    trainer.current, trainer.jobs = "train-1", {"train-1": {"phase": "training"}}
    r = await c.post("/gate/dfr", json=good, headers=OK)
    check("never while a training run uses the GPU → 409", r.status == 409 and "training" in (await r.json())["error"])
    trainer.current = None

    os.environ["DFR_FAIL"] = "1"
    r = await c.post("/gate/dfr", json=good, headers=OK)
    s = await done((await r.json())["jobId"])
    del os.environ["DFR_FAIL"]
    check("a failed render is loud: failed + reason + the pipeline's last words, no file", s["phase"] == "failed" and "code 1" in s["error"]
          and "out of memory" in s["log"] and (await c.get(f"/gate/dfr/{s['jobId']}/file", headers=OK)).status == 404)

    os.environ["DFR_SLOW"] = "1"
    r = await c.post("/gate/dfr", json=good, headers=OK)
    jid = (await r.json())["jobId"]
    for _ in range(100):
        if (await (await c.get(f"/gate/dfr/{jid}", headers=OK)).json())["phase"] == "rendering" and dfr.jobs[jid].get("pid"):
            break
        await asyncio.sleep(0.05)
    r2 = await c.post("/gate/dfr", json=good, headers=OK)
    check("a second render while one runs → 409", r2.status == 409)
    st = await (await c.get("/gate/status", headers=OK)).json()
    check("/gate/status says the GPU is busy with the fidelity render (the app's idle clock reads it)",
          st.get("busy") is True and "fidelity render" in st.get("busy_with", []))
    r3 = await c.post("/gate/train", json={"choices": {"preset": "smoke", "trigger": "S_T"}, "clips": [{"name": "a.mp4", "url": "https://x/a.mp4", "caption": "x"}]}, headers=OK)
    check("training can't start while DFR renders → 409", r3.status == 409 and "DFR" in (await r3.json())["error"])
    await c.post(f"/gate/dfr/{jid}/stop", headers=OK)
    s = await done(jid)
    del os.environ["DFR_SLOW"]
    check("stop → stopped", s["phase"] == "stopped")

    st = await (await c.get("/gate/status", headers=OK)).json()
    check("/gate/status: nothing running → not busy (ComfyUI unreachable reads as unknown, not as a render)",
          st.get("busy") is False and st.get("comfy_queue") is None)
    p["dfr"] = [str(t / "no-venv/bin/python"), "-m", "x"]
    r = await c.post("/gate/dfr", json=good, headers=OK)
    check("a pod without the LTX-2 pipelines says so (503), never pretends", r.status == 503)
    await c.close()
    print(f"\n{'DFR DOOR LOCK OK' if not fails else f'DFR DOOR LOCK FAILED: {len(fails)}'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
