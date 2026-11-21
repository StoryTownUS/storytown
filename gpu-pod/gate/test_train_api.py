#!/usr/bin/env python3
"""THE TRAINING DOOR LOCK. Run: python3 gpu-pod/gate/test_train_api.py   (needs aiohttp; CI: lab-lock.yml)
A fake trainer (same file layout as Lightricks': out/samples/step_*_*.mp4, out/checkpoints/step_*/weights.safetensors,
our progress.json) + fake download/upload servers prove what the gate's training door promises:
token first; bad bodies refused; one job at a time; honest phases/step/loss/previews/checkpoints; no file outside a
job's samples is served; publish uploads exactly the chosen version; /gate/loras installs only real safetensors;
a resume set (weights + state.pt + metadata.json) leaves the pod byte-exact and a continued run gets Lightricks' step dir.
"""
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, os.path.dirname(__file__))
import gate  # noqa: E402
import train_api  # noqa: E402

TOKEN = "t" * 40
OK = {"Authorization": f"Bearer {TOKEN}"}
SAFETENSORS = (len(b'{"a":{}}')).to_bytes(8, "little") + b'{"a":{}}' + b"\0" * 64

FAKE_TRAIN = r'''
import json, os, sys, time
cfg, prog = sys.argv[1], sys.argv[2]
job = os.path.dirname(cfg)
slow = os.path.exists(os.path.join(job, "SLOW"))
out = os.path.join(job, "out"); os.makedirs(out + "/samples", exist_ok=True)
print("downloading https://x.supabase.co/sign/clip.mp4?token=SIGNEDSECRET with hf_abcdefghijklmnop", flush=True)
T0 = int(time.time())
for step in (5, 10):
    time.sleep(2 if slow else 0.05)
    json.dump({"phase": "training", "step": step, "total": 10, "metrics": {"train/loss": 0.5 / step}, "s_per_step": 0.4,
               "stage": "train", "now": f"Making previews 1 of 1 (step {step})", "previews_at": step,
               "stages": {"load": {"started": T0, "ended": T0}, "train": {"started": T0, "ended": None}}}, open(prog, "w"))
    open(f"{out}/samples/step_{step:06d}_1.mp4", "wb").write(b"mp4")
    os.makedirs(f"{out}/checkpoints/step_{step:05d}", exist_ok=True)
    open(f"{out}/checkpoints/step_{step:05d}/weights.safetensors", "wb").write(SAFE)
    open(f"{out}/checkpoints/step_{step:05d}/state.pt", "wb").write(b"state%d" % step)
    open(f"{out}/checkpoints/step_{step:05d}/metadata.json", "w").write(json.dumps({"global_step": step}))
json.dump({"phase": "done", "step": 10, "total": 10, "metrics": {"train/loss": 0.05}, "s_per_step": 0.4,
           "checkpoint": f"{out}/checkpoints/step_00010", "stage": "done", "now": "Done",
           "stages": {"load": {"started": T0, "ended": T0}, "train": {"started": T0, "ended": T0},
                      "finish": {"started": T0, "ended": T0}, "done": {"started": T0, "ended": None}}}, open(prog, "w"))
'''.replace("SAFE", repr(SAFETENSORS))
FAKE_PRE = ("import sys, os, json; json.dump({'now': 'Preparing clips 2 of 2'}, open(sys.argv[2], 'w'))\n"
            "sys.exit(1 if os.environ.get('FAIL_PRE') else 0)\n")
FAKE_CFG = "import json, sys; c = json.load(open(sys.argv[1])); sys.exit(2) if c.get('refuse') else print('ok: yaml')\n"


async def main():
    fails = []

    def check(name, cond):
        print(("✅ " if cond else "❌ ") + name)
        cond or fails.append(name)

    t = Path(tempfile.mkdtemp())
    for name, code in {"train.py": FAKE_TRAIN, "pre.py": FAKE_PRE, "cfg.py": FAKE_CFG}.items():
        (t / name).write_text(code)
    (t / "LTX-2/packages/ltx-trainer").mkdir(parents=True)
    uploads = {}

    freed = []

    async def comfy_free(request):  # fake ComfyUI /free
        freed.append(await request.json())
        return web.json_response({})

    async def files(request):  # fake Supabase: signed GET for clips/LoRAs, signed PUT for uploads
        n = request.match_info["n"]
        if request.method == "PUT":
            uploads[n] = await request.read()
            return web.Response(status=200)
        if n == "missing.mp4":
            return web.Response(status=404)
        body = {"lora.safetensors": SAFETENSORS, "notlora.safetensors": b"<html>hi</html>" * 4,
                "meta10.json": b'{"global_step": 10}', "meta9.json": b'{"global_step": 9}'}.get(n, b"clip-bytes")
        return web.Response(body=body)

    fs_app = web.Application()
    fs_app.router.add_route("*", "/f/{n}", files)
    fs_app.router.add_post("/free", comfy_free)
    fs = TestServer(fs_app)
    await fs.start_server()
    U = lambda n: str(fs.make_url(f"/f/{n}"))  # noqa: E731

    py = sys.executable
    p = {"jobs": t / "jobs", "models": t / "models", "trainer": t / "LTX-2",
         "make_config": [py, str(t / "cfg.py")], "preprocess": [py, str(t / "pre.py")], "train": [py, str(t / "train.py")],
         "allow_http": True, "comfy_free": None, "package": t / "pkg.tsv"}
    cfg = gate.load_config({"STORYTOWN_GPU_TOKEN": TOKEN, "GATE_ALLOWED_ORIGINS": "http://localhost:3000"})
    c = TestClient(TestServer(gate.make_app(cfg, trainer=train_api.Trainer(p))))
    await c.start_server()

    good = {"choices": {"preset": "smoke", "trigger": "SMOKE_T"},
            "clips": [{"name": "take03.mp4", "url": U("take03.mp4"), "caption": "ANA says the line"},
                      {"name": "take07.mp4", "url": U("take07.mp4"), "caption": "ANA listens",
                       "reference": {"name": "ref07.mp4", "url": U("ref07.mp4")}},
                      {"name": "held01.mp4", "url": U("held01.mp4"), "caption": "ANA waits", "test": True}]}

    async def wait_done(job_id, seconds=20):
        seen = set()
        for _ in range(seconds * 20):
            s = await (await c.get(f"/gate/train/{job_id}", headers=OK)).json()
            seen.add(s["phase"])
            if s["phase"] in ("done", "failed", "stopped"):
                return s, seen
            await asyncio.sleep(0.05)
        return s, seen

    # a) token first
    r = await c.post("/gate/train", json=good)
    check("start without token → 401", r.status == 401)
    r = await c.post("/gate/loras", json={"name": "a.safetensors", "url": U("lora.safetensors")})
    check("load LoRA without token → 401", r.status == 401)

    # b) bad bodies refused before anything runs
    bad = {
        "extra key": {**good, "x": 1},
        "path in a clip name": {**good, "clips": [{**good["clips"][0], "name": "../evil.mp4"}]},
        "not a video name": {**good, "clips": [{**good["clips"][0], "name": "notes.txt"}]},
        "duplicate clip names": {**good, "clips": [good["clips"][0], good["clips"][0]]},
        "empty caption": {**good, "clips": [{**good["clips"][0], "caption": ""}]},
        "no clips": {**good, "clips": []},
        "only test clips (nothing to train on)": {**good, "clips": [good["clips"][2]]},
        "test not true/false": {**good, "clips": [good["clips"][0], {**good["clips"][2], "test": "yes"}]},
        "reference with a path": {**good, "clips": [{**good["clips"][1], "reference": {"name": "a/b.mp4", "url": U("x")}}]},
        "resume inside choices (only the gate sets it)": {**good, "choices": {**good["choices"], "resume": "resume/step_00010"}},
        "resume without state.pt": {**good, "resume": {"step": 10, "files": {"weights.safetensors": U("w"), "metadata.json": U("m")}}},
        "resume step not a number": {**good, "resume": {"step": "10", "files": {f: U(f) for f in train_api.RESUME_FILES}}},
    }
    for name, body in bad.items():
        r = await c.post("/gate/train", json=body, headers=OK)
        check(f"refused: {name} → 400", r.status == 400)
    strict = TestClient(TestServer(gate.make_app(cfg, trainer=train_api.Trainer({**p, "allow_http": False}))))
    await strict.start_server()
    r = await strict.post("/gate/train", json=good, headers=OK)
    check("refused: http (not https) clip url on a real pod → 400", r.status == 400)
    await strict.close()
    check("nothing was started by any refused call", not (t / "jobs").exists() or not any((t / "jobs").iterdir()))

    # c) a good job: honest phases, step, loss, previews, versions
    r = await c.post("/gate/train", json=good, headers=OK)
    job = (await r.json()).get("jobId")
    check("good job → 201 with a job id", r.status == 201 and job)
    s, seen = await wait_done(job)
    check("finished: phase done, step 10/10", s["phase"] == "done" and s["step"] == 10 and s["total"] == 10)
    check("loss + seconds per step reported (from the trainer's own numbers)", s["metrics"].get("train/loss") == 0.05 and s["s_per_step"] == 0.4)
    check("previews listed with fetch links", [x["step"] for x in s["previews"]] == [5, 10] and s["previews"][0]["url"].startswith(f"/gate/train/{job}/file?path=samples/"))
    check("saved versions listed (pick any later)", s["checkpoints"] == [5, 10])
    check("resumable steps = the saved dirs with state.pt + metadata.json", s["resumable"] == [5, 10])
    check("live: steps = Download · Prepare · Load · Training · Save the last version, all ✓ when done",
          [x["id"] for x in s["steps"]] == ["download", "prepare", "load", "train", "finish"]
          and all(x["state"] == "done" and x["started"] for x in s["steps"]))
    check("live: now = the trainer's own words ('Done')", s["now"] == "Done")
    check("live: last_output = newest log/progress write, quiet_s small", isinstance(s["last_output"], int) and 0 <= s["quiet_s"] < 30)
    check("live: log tail shows the log, with signed-link queries + tokens hidden",
          "downloading https://x.supabase.co/sign/clip.mp4" in (s["log_tail"] or "") and "SIGNEDSECRET" not in s["log_tail"]
          and "hf_abcdefghijklmnop" not in s["log_tail"] and "[hidden]" in s["log_tail"])
    check("live: previews_at is null once training ended", s["previews_at"] is None)
    ds = json.loads((t / "jobs" / job / "dataset.json").read_text())
    check("a test (held-out) clip is on the pod in tests/ for the previews — never in clips/ or dataset.json",
          (t / "jobs" / job / "tests/held01.mp4").is_file() and not (t / "jobs" / job / "clips/held01.mp4").exists())
    check("dataset.json = the clips + captions (+ reference) the app sent",
          ds == [{"video": "clips/take03.mp4", "caption": "ANA says the line"},
                 {"video": "clips/take07.mp4", "caption": "ANA listens", "reference_video": "refs/ref07.mp4"}])
    r = await c.get(f"/gate/train/{job}/file", params={"path": "samples/step_000010_1.mp4"}, headers=OK)
    check("a preview clip downloads", r.status == 200 and await r.read() == b"mp4")
    for evil in ["../config.yaml", "samples/../../dataset.json", "checkpoints/step_00010/weights.safetensors", "/etc/passwd"]:
        r = await c.get(f"/gate/train/{job}/file", params={"path": evil}, headers=OK)
        check(f"refused to serve {evil!r} → 400", r.status == 400)

    both = TestClient(TestServer(gate.make_app(cfg, trainer=train_api.Trainer({**p, "comfy_free": str(fs.make_url("/free")), "jobs": t / "jobs-both"}))))
    await both.start_server()
    await both.post("/gate/train", json=good, headers=OK)
    for _ in range(200):  # the job frees ComfyUI right before preprocessing
        if freed:
            break
        await asyncio.sleep(0.05)
    check("profile both: ComfyUI asked to unload its models before training", freed == [{"unload_models": True, "free_memory": True}])
    await both.close()

    # d) publish: exactly the chosen version goes to the signed URL
    r = await c.post(f"/gate/train/{job}/publish", json={"step": 10, "uploadUrl": U("ana_v10.safetensors")}, headers=OK)
    jr = await r.json()
    check("publish step 10 → uploaded, byte-exact", r.status == 200 and uploads.get("ana_v10.safetensors") == SAFETENSORS and jr["bytes"] == len(SAFETENSORS))
    r = await c.post(f"/gate/train/{job}/publish", json={"step": 99, "uploadUrl": U("x.safetensors")}, headers=OK)
    check("publish a step that was never saved → 404", r.status == 404)

    # d1) the resume set leaves the GPU: weights + state.pt + metadata.json, each to its own signed URL
    rurls = {f: U(f"r10-{f}") for f in train_api.RESUME_FILES}
    r = await c.post(f"/gate/train/{job}/resume-upload", json={"step": 10, "urls": rurls}, headers=OK)
    jr = await r.json()
    check("resume-upload step 10 → all three files, byte-exact", r.status == 200
          and uploads.get("r10-weights.safetensors") == SAFETENSORS and uploads.get("r10-state.pt") == b"state10"
          and json.loads(uploads.get("r10-metadata.json", b"{}")) == {"global_step": 10} and jr["bytes"]["state.pt"] == 7)
    r = await c.post(f"/gate/train/{job}/resume-upload", json={"step": 99, "urls": rurls}, headers=OK)
    check("resume-upload a step that was never saved → 404", r.status == 404)
    r = await c.post(f"/gate/train/{job}/resume-upload", json={"step": 10, "urls": {"state.pt": U("x")}}, headers=OK)
    check("resume-upload with a file missing from urls → 400", r.status == 400)
    r = await c.post(f"/gate/train/{job}/resume-upload", json={"step": 10, "urls": rurls})
    check("resume-upload without token → 401", r.status == 401)

    # d1b) continue: the resume set comes back into Lightricks' step dir, make_config gets resume/step_NNNNN
    files = {"weights.safetensors": U("lora.safetensors"), "state.pt": U("state"), "metadata.json": U("meta10.json")}
    r = await c.post("/gate/train", json={**good, "resume": {"step": 10, "files": files}}, headers=OK)
    rjob = (await r.json())["jobId"]
    await wait_done(rjob)
    await asyncio.sleep(0.5)  # the job's own phase follows progress.json a moment later (one job at a time)
    rd = t / "jobs" / rjob / "resume" / "step_00010"
    check("continue: resume set downloaded into resume/step_00010/", (rd / "weights.safetensors").read_bytes() == SAFETENSORS
          and (rd / "state.pt").exists() and json.loads((rd / "metadata.json").read_text()) == {"global_step": 10})
    check("continue: the builder is told resume = resume/step_00010",
          json.loads((t / "jobs" / rjob / "choices.json").read_text()).get("resume") == "resume/step_00010")
    r = await c.post("/gate/train", json={**good, "resume": {"step": 10, "files": {**files, "metadata.json": U("meta9.json")}}}, headers=OK)
    s, _ = await wait_done((await r.json())["jobId"])
    check("continue: metadata says another step → failed plainly, nothing trained", s["phase"] == "failed" and "step 9" in (s["error"] or ""))

    # d2) install a fresh version into THIS pod's ComfyUI (profile "both")
    r = await c.post(f"/gate/train/{job}/install", json={"step": 10}, headers=OK)
    jr = await r.json()
    check("install step 10 → in loras/storytown/ under a name ComfyUI lists",
          r.status == 200 and jr["lora_name"] == f"storytown/train-{job}-step10.safetensors"
          and (t / "models/loras/storytown" / f"train-{job}-step10.safetensors").read_bytes() == SAFETENSORS)
    r = await c.post(f"/gate/train/{job}/install", json={"step": 7}, headers=OK)
    check("install a step that was never saved → 404", r.status == 404)
    r = await c.post(f"/gate/train/{job}/install", json={"step": 10})
    check("install without token → 401", r.status == 401)

    # e) failures are loud and typed by phase
    r = await c.post("/gate/train", json={**good, "choices": {"refuse": True}}, headers=OK)
    s, _ = await wait_done((await r.json())["jobId"])
    check("settings the builder refuses → failed: 'settings refused'", s["phase"] == "failed" and "settings refused" in (s["error"] or ""))
    check("failed while preparing → the Prepare row is red, the rows after it never started",
          [x["state"] for x in s["steps"]] == ["done", "failed", "pending", "pending", "pending"])
    r = await c.post("/gate/train", json={**good, "clips": [{**good["clips"][0], "name": "missing.mp4", "url": U("missing.mp4")}]}, headers=OK)
    s, _ = await wait_done((await r.json())["jobId"])
    check("a clip that won't download → failed with the reason", s["phase"] == "failed" and "HTTP 404" in (s["error"] or ""))
    check("failed while downloading → the Download row is red", s["steps"][0]["state"] == "failed")

    # f) one GPU → one job; stop works
    r = await c.post("/gate/train", json=good, headers=OK)
    slow_job = (await r.json())["jobId"]
    (t / "jobs" / slow_job / "SLOW").touch()
    for _ in range(200):
        s = await (await c.get(f"/gate/train/{slow_job}", headers=OK)).json()
        if s["phase"] == "training" and s.get("previews_at"):
            break
        await asyncio.sleep(0.05)
    check("live while training: Training row running, the trainer's now line, previews_at = the round being made",
          [x["state"] for x in s["steps"]] == ["done", "done", "done", "running", "pending"]
          and s["now"] == "Making previews 1 of 1 (step 5)" and s["previews_at"] == 5)
    r = await c.post("/gate/train", json=good, headers=OK)
    check("a second job while one trains → 409", r.status == 409)
    r = await c.post(f"/gate/train/{slow_job}/stop", headers=OK)
    s, _ = await wait_done(slow_job)
    check("stop → phase stopped", r.status == 200 and s["phase"] == "stopped")
    check("stopped: the running row is marked, now = Stopped", s["now"] == "Stopped" and s["steps"][3]["state"] == "failed")

    # g) render pods: install a trained LoRA — only a real safetensors file, only a plain name
    r = await c.post("/gate/loras", json={"name": "ana_v10.safetensors", "url": U("lora.safetensors")}, headers=OK)
    jr = await r.json()
    check("LoRA installed into loras/storytown/", r.status == 200 and jr["lora_name"] == "storytown/ana_v10.safetensors"
          and (t / "models/loras/storytown/ana_v10.safetensors").read_bytes() == SAFETENSORS)
    r = await c.post("/gate/loras", json={"name": "web.safetensors", "url": U("notlora.safetensors")}, headers=OK)
    check("a non-safetensors download is refused and leaves nothing behind",
          r.status == 502 and not (t / "models/loras/storytown/web.safetensors").exists() and not (t / "models/loras/storytown/web.part").exists())
    r = await c.post("/gate/loras", json={"name": "../../evil.safetensors", "url": U("lora.safetensors")}, headers=OK)
    check("a LoRA name with a path → 400", r.status == 400)
    # h) repair: a package file in the wrong folder is put where ComfyUI reads it (live 2026-11-12: HDR scene file in loras/)
    (t / "pkg.tsv").write_text("# comment\nrepo\tx\tembeddings\tscene-emb.safetensors\nrepo\ty\tloras\tgone.safetensors\n"
                               "repo\tz\tloras\tana_v10.safetensors\n")
    (t / "models/loras/scene-emb.safetensors").write_bytes(SAFETENSORS)
    r = await c.post("/gate/repair")
    check("repair without token → 401", r.status == 401)
    r = await c.post("/gate/repair", headers=OK)
    jr = await r.json()
    check("repair puts the misplaced file in embeddings/ (original kept)", r.status == 200
          and (t / "models/embeddings/scene-emb.safetensors").read_bytes() == SAFETENSORS
          and (t / "models/loras/scene-emb.safetensors").exists()
          and {"file": "embeddings/scene-emb.safetensors", "from": "loras/scene-emb.safetensors"} in jr["fixed"])
    check("repair reports a file that is nowhere — never invents it", jr["missing"] == ["loras/gone.safetensors"]
          and not (t / "models/loras/gone.safetensors").exists())
    check("a file found under a sub-folder is placed too (loras/storytown/ana_v10 → loras/ana_v10)",
          {"file": "loras/ana_v10.safetensors", "from": "loras/storytown/ana_v10.safetensors"} in jr["fixed"]
          and (t / "models/loras/ana_v10.safetensors").read_bytes() == SAFETENSORS)
    r = await c.post("/gate/repair", headers=OK)
    check("repair twice: nothing left to fix", (await r.json())["fixed"] == [])
    r = await c.get("/gate/nope", headers=OK)
    check("unknown /gate/ call → 404 (never proxied to ComfyUI)", r.status == 404)

    # i) live words by phase (the trainer's own words once its process runs, the gate's before that)
    tr = train_api.Trainer(p)
    jd = t / "live-job"
    jd.mkdir()
    (jd / "progress.json").write_text(json.dumps({"now": "Preparing clips 30 of 68"}))
    j = {"dir": jd, "phase": "downloading", "stages": {}, "now": None}
    tr._stage(j, "download", "Downloading your clips 12 of 68")
    lv = tr._live(j, tr._progress(j), "downloading")
    check("downloading: now = 'Downloading your clips 12 of 68', Download row running",
          lv["now"] == "Downloading your clips 12 of 68" and lv["steps"][0]["state"] == "running" and lv["steps"][1]["state"] == "pending")
    tr._stage(j, "prepare", "Writing the training settings")
    lv = tr._live(j, tr._progress(j), "preprocessing")
    check("preparing: now = Lightricks' own count ('Preparing clips 30 of 68'), Download ✓",
          lv["now"] == "Preparing clips 30 of 68" and [x["state"] for x in lv["steps"][:2]] == ["done", "running"])
    check("scrub: Bearer / token= / long runs hidden", "abc" not in train_api.scrub("Authorization: Bearer abc")
          and "zz" not in train_api.scrub("url?token=zz") and "[hidden]" in train_api.scrub("x" * 40))

    await c.close()
    await fs.close()
    print(f"\n{'TRAINING DOOR LOCK OK' if not fails else f'TRAINING DOOR LOCK FAILED: {len(fails)}'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
