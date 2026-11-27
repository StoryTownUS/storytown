#!/usr/bin/env python3
"""THE GATE LOCK. Run: python3 gpu-pod/gate/test_gate.py   (needs aiohttp; CI: .github/workflows/lab-lock.yml)

Proves, against a fake ComfyUI, that the gate never lets a request through without the token, and that it
passes the app's real call shapes (comfy-auth.ts). Any change that weakens this fails the lab's CI.
"""
import asyncio
import os
import sys
import time

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

sys.path.insert(0, os.path.dirname(__file__))
import gate  # noqa: E402

TOKEN = "t" * 40
APP = "https://storytown.us"


async def main():
    seen = []

    async def fake_comfy(request):
        if request.path == "/ws":  # ComfyUI's websocket: says one progress event, then echoes
            seen.append({"path": "/ws", "query": dict(request.query), "headers": dict(request.headers), "body": b""})
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_str('{"type": "progress", "data": {"value": 12, "max": 30, "prompt_id": "p1", "node": "7"}}')
            async for m in ws:
                await ws.send_str("echo:" + m.data)
            return ws
        if request.path == "/queue":
            return web.json_response({"queue_running": [[1, "p1", {}]], "queue_pending": [[2, "p2", {}], [3, "p3", {}]]})
        body = await request.read()
        seen.append({"path": request.path, "query": dict(request.query), "headers": dict(request.headers), "body": body})
        if request.path == "/view":
            return web.Response(body=b"\x00VIDEO" * 50000, content_type="video/mp4")
        return web.json_response({"path": request.path, "len": len(body)},
                                 headers={"Access-Control-Allow-Origin": "*"})  # must NOT leak through the gate

    up = web.Application()
    up.router.add_route("*", "/{tail:.*}", fake_comfy)
    up_srv = TestServer(up)
    await up_srv.start_server()

    import tempfile
    status_file = os.path.join(tempfile.mkdtemp(), "boot-status.json")
    with open(status_file, "w") as f:
        f.write('{"phase": "package", "ok": true}')
    cfg = gate.load_config({"STORYTOWN_GPU_TOKEN": TOKEN, "GATE_ALLOWED_ORIGINS": f"{APP}, http://localhost:3000",
                            "COMFY_URL": str(up_srv.make_url("")).rstrip("/"), "GATE_STATUS_FILE": status_file})
    c = TestClient(TestServer(gate.make_app(cfg)))
    await c.start_server()
    ok = {"Authorization": f"Bearer {TOKEN}"}
    fails = []

    def check(name, cond):
        print(("✅ " if cond else "❌ ") + name)
        cond or fails.append(name)

    # a) no token / wrong token / wrong scheme → 401, nothing reaches ComfyUI
    for name, kw in [("no token", {}), ("wrong token", {"headers": {"Authorization": "Bearer " + "x" * 40}}),
                     ("token without Bearer", {"headers": {"Authorization": TOKEN}}),
                     ("wrong access_token", {"params": {"access_token": "nope"}}),
                     ("empty access_token", {"params": {"access_token": ""}})]:
        r = await c.get("/system_stats", **kw)
        check(f"{name} → 401", r.status == 401)
    for path in ["/prompt", "/upload/image", "/history/x", "/queue", "/object_info", "/view", "/interrupt", "/gate/status"]:
        r = await c.post(path) if path in ("/prompt", "/upload/image", "/interrupt") else await c.get(path)
        check(f"{path} without token → 401", r.status == 401)
    check("nothing unauthorized reached ComfyUI", seen == [])

    # b) right token passes, POST body intact, auth header stripped before ComfyUI
    r = await c.post("/prompt", json={"prompt": {"1": {}}}, headers=ok)
    j = await r.json()
    check("Bearer token → /prompt passes", r.status == 200 and j["path"] == "/prompt" and j["len"] > 0)
    check("Authorization header not forwarded to ComfyUI", "Authorization" not in seen[-1]["headers"])

    # c) /view with ?access_token (how the app loads outputs in <video>) passes; token stripped; big body streams
    r = await c.get("/view", params={"filename": "a.mp4", "type": "output", "access_token": TOKEN})
    data = await r.read()
    check("/view?access_token passes and streams the whole file", r.status == 200 and len(data) == 6 * 50000)
    check("access_token not forwarded to ComfyUI", "access_token" not in seen[-1]["query"]
          and seen[-1]["query"].get("filename") == "a.mp4")

    # d) CORS: allowed origin echoed, unknown origin gets none, ComfyUI's own '*' never leaks
    r = await c.get("/system_stats", headers={**ok, "Origin": APP})
    check("allowed origin echoed", r.headers.get("Access-Control-Allow-Origin") == APP)
    r = await c.get("/system_stats", headers={**ok, "Origin": "https://evil.example"})
    check("unknown origin gets no CORS (and no upstream '*')", "Access-Control-Allow-Origin" not in r.headers)
    r = await c.options("/prompt", headers={"Origin": APP, "Access-Control-Request-Method": "POST",
                                            "Access-Control-Request-Headers": "authorization,content-type"})
    check("preflight answered without token", r.status == 204
          and "Authorization" in r.headers.get("Access-Control-Allow-Headers", ""))
    r = await c.get("/gate/status", headers=ok)
    check("/gate/status with token returns boot progress", r.status == 200 and (await r.json())["phase"] == "package")
    n_before = len(seen)
    r = await c.get("/gate/health")
    check("/gate/health open and reveals nothing", r.status == 200 and await r.json() == {"ok": True})
    check("/gate/* never reaches ComfyUI", len(seen) == n_before)

    # g) live progress: /ws relayed with a ONE-TIME ticket (a websocket can't carry a header; no token in its URL)
    from aiohttp import WSServerHandshakeError

    async def ws_status(path, **kw):
        try:
            ws = await c.ws_connect(path, **kw)
            await ws.close()
            return 101
        except WSServerHandshakeError as e:
            return e.status
    n_before = len(seen)
    check("/ws without a ticket → 401", await ws_status("/ws?clientId=a") == 401)
    check("/ws with a made-up ticket → 401", await ws_status("/ws?clientId=a&ticket=nope") == 401)
    check("unauthorized /ws never reached ComfyUI", len(seen) == n_before)
    r = await c.post("/gate/ws-ticket")
    check("ticket without token → 401", r.status == 401)
    r = await c.post("/gate/ws-ticket", headers=ok)
    t = (await r.json())["ticket"]
    check("ticket with token → a ticket", r.status == 200 and len(t) >= 24 and t != TOKEN)
    check("/ws from another site's page → 403", await ws_status(f"/ws?clientId=a&ticket={t}", headers={"Origin": "https://evil.example"}) == 403)
    ws = await c.ws_connect(f"/ws?clientId=watch1&ticket={t}", headers={"Origin": APP})
    first = await ws.receive_str(timeout=5)
    await ws.send_str("hi")
    echo = await ws.receive_str(timeout=5)
    await ws.close()
    check("/ws relays ComfyUI's progress to the app", '"progress"' in first and '"value": 12' in first)
    check("/ws relays the app's messages to ComfyUI", echo == "echo:hi")
    check("ticket never forwarded; clientId is", seen[-1]["path"] == "/ws" and "ticket" not in seen[-1]["query"]
          and seen[-1]["query"].get("clientId") == "watch1")
    check("a ticket works once only", await ws_status(f"/ws?clientId=b&ticket={t}") == 401)
    s = await (await c.get("/gate/status", headers=ok)).json()
    check("/gate/status carries the LIVE ComfyUI state (not boot text)",
          s["live"] == {"comfy": "answering", "running": 1, "pending": 2} and s["comfy_queue"] == 3)

    # d2) ComfyUI down → an honest 502 "comfyui_unreachable", never a bare 500
    down = TestClient(TestServer(gate.make_app({**cfg, "comfy": "http://127.0.0.1:9"})))
    await down.start_server()
    r = await down.get("/system_stats", headers=ok)
    check("ComfyUI down → 502 comfyui_unreachable", r.status == 502 and (await r.json())["error"] == "comfyui_unreachable")
    s = await (await down.get("/gate/status", headers=ok)).json()
    check("ComfyUI down → status says live 'not answering', never idle", s["live"]["comfy"] == "not answering" and s["comfy_queue"] is None)
    await down.close()

    # f) lifetime: status shows the deadline; /gate/extend needs the token, moves it, never past the hard cap;
    #    at the deadline the gate deletes the pod exactly once (a fake clock + fake delete)
    now = [1000.0]; deleted = []
    async def fake_delete(): deleted.append(now[0])
    lcfg = {**cfg, "max_hours": 2, "hard_cap_hours": 5, "watch_every_s": 0.01}
    lc = TestClient(TestServer(gate.make_app(lcfg, on_expire=fake_delete, clock=lambda: now[0])))
    await lc.start_server()
    s = await (await lc.get("/gate/status", headers=ok)).json()
    check("status carries the deadline (2 h)", s["deadline"] == 1000 + 7200 and s["minutes_left"] == 120 and s["phase"] == "package")
    r = await lc.post("/gate/extend", params={"hours": "2"})
    check("extend without token → 401", r.status == 401)
    r = await lc.post("/gate/extend", params={"hours": "0"}, headers=ok)
    check("extend 0 h → 400", r.status == 400)
    r = await lc.post("/gate/extend", params={"hours": "2"}, headers=ok); j = await r.json()
    check("extend +2 h → deadline 4 h after start", r.status == 200 and j["deadline"] == 1000 + 4 * 3600 and not j["capped"])
    r = await lc.post("/gate/extend", params={"hours": "3"}, headers=ok); j = await r.json()
    check("extend past the hard cap → capped at 5 h, says so", j["deadline"] == 1000 + 5 * 3600 and j["capped"] is True)
    await asyncio.sleep(0.05)
    check("before the deadline → nothing deleted", deleted == [])
    now[0] = 1000 + 5 * 3600 + 1
    await asyncio.sleep(0.1)
    check("at the deadline → the pod deletes itself exactly once", len(deleted) == 1)
    await lc.close()
    nolimit = TestClient(TestServer(gate.make_app(cfg))); await nolimit.start_server()
    r = await nolimit.post("/gate/extend", params={"hours": "1"}, headers=ok)
    check("no lifetime set → extend says 409, not a fake success", r.status == 409)
    await nolimit.close()

    # g) boot progress (2026-11-20): steps pass through, downloads counted from the sizes vs bytes on disk, the log
    #    tail proves it's alive — and never carries a token, key or signed-link query string.
    d = tempfile.mkdtemp()
    with open(os.path.join(d, "a.safetensors"), "wb") as f:
        f.truncate(3_000_000_000)                  # finished (sparse: no real disk used)
    with open(os.path.join(d, "b.safetensors.part"), "wb") as f:
        f.truncate(1_000_000_000)                  # halfway
    with open(os.path.join(d, "sizes"), "w") as f:
        f.write(f"{d}/a.safetensors\t3000000000\n{d}/b.safetensors\t2000000000\n{d}/c.safetensors\t5000000000\n")
    with open(os.path.join(d, "boot.log"), "w") as f:
        f.write("old line\n" * 30 + f"curl -H 'Authorization: Bearer {TOKEN}' https://x.example/kit?X-Amz-Signature=abc\n"
                "HF token hf_abcdefghijklmnopqrstu used\nuv sync: Installed 212 packages\n")
    with open(os.path.join(d, "status.json"), "w") as f:
        f.write('{"phase": "setup", "ok": true, "now": "pip: installing torch", "steps": '
                '[{"id": "comfyui", "label": "Getting ComfyUI", "state": "done", "started": 1, "ended": 61}]}')
    pc = TestClient(TestServer(gate.make_app({**cfg, "status_file": os.path.join(d, "status.json"),
        "boot_logs": [os.path.join(d, "boot.log"), os.path.join(d, "missing.log")], "download_sizes": os.path.join(d, "sizes")})))
    await pc.start_server()
    s = await (await pc.get("/gate/status", headers=ok)).json()
    check("status keeps phase/ok + passes steps and now", s["phase"] == "setup" and s["ok"] is True
          and s["steps"][0]["state"] == "done" and s["now"] == "pip: installing torch")
    check("download counted from bytes on disk (4.0 of 10.0 GB, 1 of 3 files)", s["download"] ==
          {"done_gb": 4.0, "total_gb": 10.0, "files_done": 1, "files_total": 3})
    check("last_output = newest log write, quiet_s small", abs(s["last_output"] - time.time()) < 60 and 0 <= s["quiet_s"] < 60)
    tail = s["log_tail"].split("\n")
    check("log_tail = the last 15 lines", len(tail) == 15 and tail[-1] == "uv sync: Installed 212 packages")
    check("log_tail never carries the token, an hf_ token or a signed query", TOKEN not in s["log_tail"]
          and "shorttok123" not in gate.scrub("Authorization: Bearer shorttok123", env={}) and "hf_abc" not in s["log_tail"] and "X-Amz" not in s["log_tail"] and "[hidden]" in s["log_tail"])
    await pc.close()
    s = await (await c.get("/gate/status", headers=ok)).json()
    check("an old boot (no logs/sizes configured) → no new fields, no crash", "download" not in s and "log_tail" not in s)

    # e) refuses to start without a strong token
    for bad in [{}, {"STORYTOWN_GPU_TOKEN": "short"}]:
        try:
            gate.load_config(bad)
            check(f"refuses weak token {bad}", False)
        except SystemExit:
            check(f"refuses weak token {list(bad) or 'none'}", True)

    await c.close()
    await up_srv.close()
    print(f"\n{'GATE LOCK OK' if not fails else f'GATE LOCK FAILED: {len(fails)}'}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
