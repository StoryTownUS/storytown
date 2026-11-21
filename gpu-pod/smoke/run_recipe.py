#!/usr/bin/env python3
"""Submit a StoryTown recipe (API-format workflow.json) to ComfyUI via the tunnel, one job at a time.
Usage: run_recipe.py <workflow.json> <out_name> [--image path] [--set node.field=json ...] [--swap old=new ...]
Saves the output file(s) to the folder of out_name, named exactly out_name (+ index if several).
"""
import json, sys, time, urllib.request, urllib.parse, uuid, os, argparse, mimetypes

HOST = os.environ.get("COMFY", "http://127.0.0.1:8188")

def req(path, data=None, ctype="application/json"):
    r = urllib.request.Request(HOST + path, data=data, headers={"Content-Type": ctype} if data else {})
    try:
        with urllib.request.urlopen(r, timeout=600) as f:
            return f.read()
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, e.read().decode()[:4000]); sys.exit(3)

def upload(path):
    b = uuid.uuid4().hex
    name = os.path.basename(path)
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{name}\"\r\n"
            f"Content-Type: {mimetypes.guess_type(path)[0] or 'application/octet-stream'}\r\n\r\n").encode()
    body += open(path, "rb").read() + f"\r\n--{b}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n--{b}--\r\n".encode()
    return json.loads(req("/upload/image", body, f"multipart/form-data; boundary={b}"))["name"]

ap = argparse.ArgumentParser()
ap.add_argument("workflow"); ap.add_argument("out")
ap.add_argument("--image", action="append", default=[], help="node=path")
ap.add_argument("--set", action="append", default=[])
ap.add_argument("--swap", action="append", default=[])
a = ap.parse_args()

txt = open(a.workflow).read()
for s in a.swap:
    old, new = s.split("=", 1); txt = txt.replace(old, new)
wf = json.loads(txt)
wf = {k: v for k, v in wf.items() if isinstance(v, dict) and "class_type" in v}
for im in a.image:
    node, path = im.split("=", 1)
    wf[node]["inputs"]["image"] = upload(path)
for s in a.set:
    key, val = s.split("=", 1); node, field = key.rsplit(".", 1)
    wf[node]["inputs"][field] = json.loads(val)

t0 = time.time()
res = json.loads(req("/prompt", json.dumps({"prompt": wf, "client_id": "axon"}).encode()))
if res.get("node_errors"):
    print("NODE ERRORS", json.dumps(res["node_errors"], indent=1)); sys.exit(1)
pid = res["prompt_id"]; print("queued", pid, flush=True)
while True:
    time.sleep(5)
    h = json.loads(req(f"/history/{pid}"))
    if pid in h:
        st = h[pid].get("status", {})
        if st.get("status_str") == "error":
            for m in st.get("messages", []):
                if m[0] == "execution_error": print("ERROR", json.dumps(m[1])[:3000])
            sys.exit(2)
        if st.get("completed"):
            break
secs = round(time.time() - t0)
outs = []
for node, o in h[pid]["outputs"].items():
    for kind in ("images", "videos", "gifs", "audio"):
        for f in o.get(kind, []):
            outs.append(f)
os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
for i, f in enumerate(outs):
    q = urllib.parse.urlencode({"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")})
    ext = os.path.splitext(f["filename"])[1]
    base, oext = os.path.splitext(a.out)
    dest = (base if not oext else base) + f"_{secs}s" + ("" if len(outs) == 1 else f"_{i}") + (ext or oext)
    open(dest, "wb").write(req(f"/view?{q}"))
    print("saved", dest)
print("seconds", secs)
