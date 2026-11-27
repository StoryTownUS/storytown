"""StoryTown render-box batch runner. Runs ON the 3090 PC, never on the laptop.

    python_embeded\\python.exe _runner\\run_batch.py <batch.json> [--task-name NAME]
    python_embeded\\python.exe _runner\\run_batch.py --status <batch.json>

<batch.json> is the RESOLVED batch written by the laptop's submit-batch.sh:

    {
      "name": "smoke-3",
      "comfy": "http://127.0.0.1:8188",          (optional)
      "jobs": [
        {
          "id": "zimage-best",                    unique in the batch
          "graph": "graphs/text-to-image-zimage.json",   API-format workflow, relative to the batch dir
          "set": {"27.text": "...", "3.seed": 42},       node.field -> value (the app's injection contract)
          "uploads": {"12.image": "in/actor.png"},       node.field <- file uploaded to ComfyUI input/
          "out": "zimage",                         output subfolder under <batch dir>/out/
          "filename": "zimage_best",               output base name (+ _1, _2 ... for extra files)
          "save_nodes": ["92", "9"],               optional; default = every output in history
          "timeout_s": 1800                         optional; default 3600
        }
      ]
    }

The runner only INJECTS values into named nodes; it never edits graph structure.
Jobs are submitted ONE AT A TIME (single GPU) and it waits for the ComfyUI queue
to be idle before each submit, so it never races the app.

Files it writes next to the batch:
    <name>.progress.jsonl   one line per job attempt: status done|failed, seconds,
                            vram_peak_mib, outputs, error (ComfyUI's own text)
    <name>.state.json       what it is doing right now (for batch-status.sh)
    <name>.log              human log
    out/<job.out>/<filename>.<ext>

Resumable: on restart it skips every job whose id already has a "done" line.
Failed jobs are retried on the next run. A failed job never stops the batch.
With --task-name it deletes its own Windows scheduled task when the batch ends.
Stdlib only (embedded Python 3.13).
"""
import json
import os
import subprocess
import sys
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid

NO_WINDOW = 0x08000000  # CREATE_NO_WINDOW: no console flashes under pythonw


class Batch:
    def __init__(self, path):
        self.path = os.path.abspath(path)
        self.dir = os.path.dirname(self.path)
        with open(self.path, encoding="utf-8") as f:
            self.spec = json.load(f)
        self.name = self.spec.get("name") or os.path.splitext(os.path.basename(path))[0]
        self.comfy = self.spec.get("comfy", "http://127.0.0.1:8188").rstrip("/")
        self.progress = os.path.join(self.dir, self.name + ".progress.jsonl")
        self.state_path = os.path.join(self.dir, self.name + ".state.json")
        self.log_path = os.path.join(self.dir, self.name + ".log")
        self.out_root = os.path.join(self.dir, "out")

    # ---------- bookkeeping ----------
    def log(self, msg):
        line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg
        with open(self.log_path, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if sys.stdout:
            try:
                print(line, flush=True)
            except Exception:
                # No console (pythonw / closed stdout). The line is already in the log file above.
                return

    def record(self, rec):
        rec = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), **rec}
        with open(self.progress, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec) + "\n")

    def state(self, **kw):
        kw["ts"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        kw["pid"] = os.getpid()
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(kw, f, indent=1)
        os.replace(tmp, self.state_path)

    def lines(self):
        if not os.path.exists(self.progress):
            return []
        out = []
        with open(self.progress, encoding="utf-8") as f:
            for ln in f:
                ln = ln.strip()
                if ln:
                    try:
                        out.append(json.loads(ln))
                    except ValueError:
                        # Half-written last line from a crash mid-write: skip it; that job re-runs.
                        continue
        return out

    def done_ids(self):
        return {r["job"] for r in self.lines() if r.get("status") == "done" and "job" in r}

    # ---------- ComfyUI HTTP ----------
    def get(self, p, raw=False, timeout=60):
        b = urllib.request.urlopen(self.comfy + p, timeout=timeout).read()
        return b if raw else json.loads(b)

    def post(self, p, obj, timeout=60):
        req = urllib.request.Request(self.comfy + p, data=json.dumps(obj).encode(),
                                     headers={"Content-Type": "application/json"})
        b = urllib.request.urlopen(req, timeout=timeout).read()
        return json.loads(b) if b.strip() else {}

    def upload(self, path):
        name = os.path.basename(path)
        bnd = "----st" + uuid.uuid4().hex
        with open(path, "rb") as f:
            data = f.read()
        body = (f'--{bnd}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\n'
                f"Content-Type: application/octet-stream\r\n\r\n").encode() + data + \
            (f'\r\n--{bnd}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue'
             f"\r\n--{bnd}--\r\n").encode()
        req = urllib.request.Request(self.comfy + "/upload/image", data=body,
                                     headers={"Content-Type": f"multipart/form-data; boundary={bnd}"})
        r = json.loads(urllib.request.urlopen(req, timeout=300).read())
        return (r.get("subfolder") + "/" if r.get("subfolder") else "") + r["name"]

    def comfy_up(self):
        try:
            self.get("/system_stats", timeout=10)
            return True
        except Exception:
            return False

    def wait_comfy_up(self, max_s=1800):
        t0 = time.time()
        while not self.comfy_up():
            if time.time() - t0 > max_s:
                return False
            self.state(phase="waiting for ComfyUI to answer", comfy=self.comfy)
            time.sleep(15)
        return True

    def wait_queue_idle(self, max_s):
        """Single GPU = serial. Don't submit while anyone else (the app) has a job queued."""
        t0, said = time.time(), False
        while True:
            q = self.get("/queue")
            busy = len(q.get("queue_running", [])) + len(q.get("queue_pending", []))
            if busy == 0:
                return True
            if not said:
                self.log(f"ComfyUI queue busy ({busy} job(s) from someone else) - waiting")
                said = True
            if time.time() - t0 > max_s:
                return False
            time.sleep(5)


def vram_used_mib():
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=15, creationflags=NO_WINDOW).stdout
        return int(out.strip().splitlines()[0])
    except Exception:
        return -1


def http_error_text(e):
    """ComfyUI /prompt 400 body -> readable text (validation errors, e.g. value_not_in_list)."""
    try:
        body = e.read().decode("utf-8", "replace")
    except Exception:
        return f"HTTP {e.code}"
    try:
        j = json.loads(body)
    except ValueError:
        return f"HTTP {e.code}: {body[:2000]}"
    parts = []
    err = j.get("error")
    if isinstance(err, dict):
        parts.append(f"{err.get('type', '')}: {err.get('message', '')} {err.get('details', '')}".strip())
    for nid, ne in (j.get("node_errors") or {}).items():
        for x in ne.get("errors", []):
            parts.append(f"node {nid} ({ne.get('class_type', '?')}): {x.get('type', '')}: "
                         f"{x.get('message', '')} {x.get('details', '')}".strip())
    return f"HTTP {e.code}: " + " | ".join(parts) if parts else f"HTTP {e.code}: {body[:2000]}"


def set_field(graph, key, value):
    nid, _, field = key.partition(".")
    if not field:
        raise ValueError(f"bad set key {key!r}: expected 'nodeId.field'")
    if nid not in graph:
        raise ValueError(f"set {key!r}: node {nid} is not in the graph")
    graph[nid].setdefault("inputs", {})[field] = value


def run_job(b, job):
    jid = job["id"]
    timeout_s = int(job.get("timeout_s", 3600))
    with open(os.path.join(b.dir, job["graph"]), encoding="utf-8") as f:
        graph = json.load(f)
    for k, v in (job.get("set") or {}).items():
        set_field(graph, k, v)
    for k, rel in (job.get("uploads") or {}).items():
        set_field(graph, k, b.upload(os.path.join(b.dir, rel)))

    if not b.wait_queue_idle(max_s=timeout_s):
        return {"status": "failed", "error": "ComfyUI queue stayed busy (someone else's jobs) past timeout_s"}

    base = vram_used_mib()
    t0 = time.time()
    try:
        r = b.post("/prompt", {"prompt": graph, "client_id": "storytown-batch-" + b.name})
    except urllib.error.HTTPError as e:
        return {"status": "failed", "error": http_error_text(e), "vram_baseline_mib": base}
    pid = r["prompt_id"]
    b.state(phase="rendering", job=jid, prompt_id=pid, started=time.strftime("%Y-%m-%dT%H:%M:%S"))
    peak, h, down_since = base, None, None
    while True:
        time.sleep(2)
        peak = max(peak, vram_used_mib())
        try:
            hist = b.get("/history/" + pid)
            down_since = None
        except Exception as e:
            down_since = down_since or time.time()
            if time.time() - down_since > 120:
                return {"status": "failed", "prompt_id": pid, "vram_peak_mib": peak,
                        "error": f"ComfyUI stopped answering mid-job ({e}); it probably crashed (OOM?)"}
            continue
        if pid in hist:
            st = hist[pid].get("status", {})
            if st.get("completed") or st.get("status_str") in ("success", "error"):
                h = hist[pid]
                break
        if time.time() - t0 > timeout_s:
            cleanup = "job interrupted"
            try:
                q = b.get("/queue")
                if any(item[1] == pid for item in q.get("queue_running", [])):
                    b.post("/interrupt", {})
                else:
                    b.post("/queue", {"delete": [pid]})
            except Exception as e:
                # Say so loudly: the job may still be running on the GPU.
                cleanup = f"could NOT interrupt the job ({e}); it may still be running"
            return {"status": "failed", "prompt_id": pid, "vram_peak_mib": peak,
                    "error": f"timeout after {timeout_s}s ({cleanup})"}
    wall = round(time.time() - t0, 1)
    st = h.get("status", {})
    msgs = st.get("messages", [])
    ts = {m[0]: m[1].get("timestamp") for m in msgs if isinstance(m, list) and len(m) == 2}
    secs = wall
    end = ts.get("execution_success") or ts.get("execution_error") or ts.get("execution_interrupted")
    if ts.get("execution_start") and end:
        secs = round((end - ts["execution_start"]) / 1000, 1)
    res = {"prompt_id": pid, "seconds": secs, "wall_seconds": wall,
           "vram_baseline_mib": base, "vram_peak_mib": peak}
    if st.get("status_str") == "error":
        errs = [m[1] for m in msgs if m[0] == "execution_error"]
        if errs:
            e = errs[0]
            res["error"] = (f"node {e.get('node_id')} ({e.get('node_type')}): "
                            f"{e.get('exception_type')}: {str(e.get('exception_message', '')).strip()}")
        else:
            res["error"] = "ComfyUI reported status error: " + json.dumps(msgs)[:2000]
        return {"status": "failed", **res}

    # download outputs
    save_nodes = job.get("save_nodes")
    out_dir = os.path.join(b.out_root, job.get("out", "."))
    os.makedirs(out_dir, exist_ok=True)
    stem = job.get("filename", jid)
    files, n = [], 0
    outputs = h.get("outputs", {})
    order = [x for x in (save_nodes or list(outputs.keys())) if x in outputs]
    for nid in order:
        for key, items in outputs[nid].items():
            if not isinstance(items, list):
                continue
            for it in items:
                if not (isinstance(it, dict) and "filename" in it):
                    continue
                if it.get("type") == "temp" and not save_nodes:
                    continue  # previews; only kept when the job names the node explicitly
                q = urllib.parse.urlencode({"filename": it["filename"], "subfolder": it.get("subfolder", ""),
                                            "type": it.get("type", "output")})
                data = b.get("/view?" + q, raw=True, timeout=600)
                ext = os.path.splitext(it["filename"])[1] or ".bin"
                fn = os.path.join(out_dir, f"{stem}{'' if n == 0 else '_' + str(n)}{ext}")
                with open(fn, "wb") as f:
                    f.write(data)
                files.append(os.path.relpath(fn, b.dir).replace("\\", "/"))
                n += 1
    if save_nodes:
        missing = [x for x in save_nodes if x not in outputs]
        if missing:
            res["warning"] = f"save_nodes {missing} produced no output"
    if not files:
        return {"status": "failed", **res, "error": "finished but produced no output files"}
    return {"status": "done", **res, "outputs": files}


def delete_task(b, task_name):
    if not task_name:
        return
    r = subprocess.run(["schtasks", "/Delete", "/TN", task_name, "/F"], capture_output=True, text=True,
                       creationflags=NO_WINDOW)
    msg = (r.stdout + r.stderr).strip()
    if r.returncode == 0:
        b.log(f"deleted scheduled task '{task_name}': {msg}")
    else:
        b.log(f"COULD NOT delete scheduled task '{task_name}' (rc {r.returncode}): {msg} "
              f"- batch-status.sh removes finished batch tasks on its next run")


def main_run(path, task_name):
    b = Batch(path)
    jobs = b.spec.get("jobs", [])
    ids = [j.get("id") for j in jobs]
    if len(set(ids)) != len(ids) or None in ids:
        b.log("FATAL: every job needs a unique id")
        b.state(phase="finished", fatal="every job needs a unique id")
        delete_task(b, task_name)
        return 2
    done = b.done_ids()
    b.log(f"=== batch {b.name}: {len(jobs)} jobs, {len(done & set(ids))} already done, pid {os.getpid()}")
    b.record({"event": "batch_start", "jobs": len(jobs), "already_done": len(done & set(ids)), "pid": os.getpid()})
    n_done = n_fail = n_skip = 0
    for i, job in enumerate(jobs, 1):
        jid = job["id"]
        if jid in done:
            n_skip += 1
            continue
        b.state(phase="starting", job=jid, index=i, total=len(jobs))
        if not b.wait_comfy_up():
            res = {"status": "failed", "error": f"ComfyUI not answering at {b.comfy} for 30 min"}
        else:
            b.log(f"[{i}/{len(jobs)}] {jid} ...")
            try:
                res = run_job(b, job)
            except Exception as e:
                res = {"status": "failed", "error": f"runner exception: {type(e).__name__}: {e}",
                       "trace": traceback.format_exc()[-1500:]}
        b.record({"job": jid, **res})
        if res["status"] == "done":
            n_done += 1
            b.log(f"[{i}/{len(jobs)}] {jid} DONE {res.get('seconds')}s peak {res.get('vram_peak_mib')} MiB -> {res['outputs']}")
        else:
            n_fail += 1
            b.log(f"[{i}/{len(jobs)}] {jid} FAILED: {res.get('error')}")
    summary = {"event": "batch_end", "done": n_done, "failed": n_fail, "skipped_already_done": n_skip}
    b.record(summary)
    b.log(f"=== batch {b.name} finished: {json.dumps(summary)}")
    b.state(phase="finished", **{k: v for k, v in summary.items() if k != "event"})
    delete_task(b, task_name)
    return 1 if n_fail else 0


def main_status(path):
    b = Batch(path)
    jobs = [j["id"] for j in b.spec.get("jobs", [])]
    last = {}
    for r in b.lines():
        if "job" in r:
            last[r["job"]] = r
    st = {}
    if os.path.exists(b.state_path):
        with open(b.state_path, encoding="utf-8") as f:
            st = json.load(f)
    print(f"batch {b.name}: {sum(1 for j in jobs if last.get(j, {}).get('status') == 'done')}/{len(jobs)} done")
    print("now: " + json.dumps(st))
    for j in jobs:
        r = last.get(j)
        if not r:
            print(f"  {j:<28} pending")
        elif r["status"] == "done":
            print(f"  {j:<28} done    {r.get('seconds')}s  peak {r.get('vram_peak_mib')} MiB  {', '.join(r.get('outputs', []))}")
        else:
            print(f"  {j:<28} FAILED  {r.get('error')}")
    return 0


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["--status"] and len(a) == 2:
        sys.exit(main_status(a[1]))
    task = None
    if "--task-name" in a:
        k = a.index("--task-name")
        task = a[k + 1]
        del a[k:k + 2]
    if len(a) != 1:
        print(__doc__)
        sys.exit(2)
    sys.exit(main_run(a[0], task))
