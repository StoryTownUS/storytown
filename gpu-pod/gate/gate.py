#!/usr/bin/env python3
"""gate.py — the token gate in front of ComfyUI on a rented pod.

ComfyUI keeps listening on 127.0.0.1:8188 (pod-local, unchanged). This gate listens on GATE_PORT (default 8888),
which is the ONLY port the pod exposes (RunPod HTTPS proxy). It forwards to ComfyUI only when the caller proves
the token, exactly the way StoryTown already sends it (src/lib/studio-bridge/comfy-auth.ts):
  * header  Authorization: Bearer <token>        (every API call)
  * query   ?access_token=<token>                (/view links the browser loads as <video src>)

Env:
  STORYTOWN_GPU_TOKEN   required, >= 32 chars, else the gate refuses to start (no token = no gate = no pod)
  GATE_ALLOWED_ORIGINS  comma list of browser origins allowed by CORS (e.g. https://storytown.us,http://localhost:3000)
  GATE_PORT             default 8888
  COMFY_URL             default http://127.0.0.1:8188

Token-only: GET /gate/status = boot progress JSON from GATE_STATUS_FILE (written by boot.sh).
Open without a token: CORS preflight (OPTIONS, browsers never send auth on it) and GET /gate/health
(returns only {"ok": true}; it reveals nothing about the box).
Live progress: GET /ws (ComfyUI's websocket) is relayed both ways. A browser can't put an Authorization header on a
websocket, and a token in a websocket URL lands in the console on a failed connect, so the app first asks
POST /gate/ws-ticket (Bearer token) for a ONE-TIME ticket (30 s) and opens /ws?ticket=<it>. A ticket is single-use and
worthless after; an Origin not in GATE_ALLOWED_ORIGINS is refused (403) so another site can't ride the browser.
Runs on aiohttp, which ComfyUI itself depends on, so the pod needs nothing new.
"""
import asyncio
import hmac
import json
import os
import re
import secrets
import sys
import time

from aiohttp import ClientError, ClientSession, ClientTimeout, WSMsgType, web

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_api import Trainer, paths as train_paths  # noqa: E402
from dfr_api import Dfr  # noqa: E402

HOP = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailers",
       "transfer-encoding", "upgrade", "host", "content-length"}


def load_config(env=os.environ):
    token = env.get("STORYTOWN_GPU_TOKEN", "")
    if len(token) < 32:
        raise SystemExit("gate: STORYTOWN_GPU_TOKEN missing or shorter than 32 chars — refusing to start.")
    origins = {o.strip().rstrip("/") for o in env.get("GATE_ALLOWED_ORIGINS", "").split(",") if o.strip()}
    return {
        "token": token,
        "origins": origins,
        "port": int(env.get("GATE_PORT", "8888")),
        "comfy": env.get("COMFY_URL", "http://127.0.0.1:8188").rstrip("/"),
        "status_file": env.get("GATE_STATUS_FILE", "/root/boot-status.json"),
        # Boot progress proof (2026-11-20): the boot logs (colon list) and install-ltx-package.sh's "<path>\t<bytes>" sizes.
        "boot_logs": [p for p in env.get("GATE_BOOT_LOGS", "").split(":") if p],
        "download_sizes": env.get("GATE_DOWNLOAD_SIZES", ""),
        # Lifetime: the pod deletes itself at the deadline (MAX_HOURS after the gate starts); POST /gate/extend moves
        # it, never past HARD_CAP_HOURS after start. 0 = no deadline (tests / manual runs).
        "max_hours": float(env.get("MAX_HOURS", "0") or 0),
        "hard_cap_hours": float(env.get("GATE_HARD_CAP_HOURS", "24")),
        "watch_every_s": float(env.get("GATE_WATCH_EVERY_S", "30")),
    }


async def delete_this_pod():
    """Self-delete: RunPod gives each pod RUNPOD_POD_ID + a pod-scoped RUNPOD_API_KEY. runpodctl first, REST v2 second."""
    pod = os.environ.get("RUNPOD_POD_ID", "")
    for cmd in (["runpodctl", "remove", "pod", pod],
                ["curl", "-sS", "-X", "DELETE", "-H", f"Authorization: Bearer {os.environ.get('RUNPOD_API_KEY', '')}",
                 f"https://api.runpod.io/v2/pods/{pod}"]):
        try:
            p = await asyncio.create_subprocess_exec(*cmd)
            if await p.wait() == 0:
                return
        except OSError:
            continue


# Anything token-shaped is cut from the log tail before it leaves the pod (BYOK: a key/token is never shown).
SECRET_PATTERNS = [re.compile(p) for p in (
    r"hf_[A-Za-z0-9]{8,}",                                                   # Hugging Face tokens
    # "Authorization: Bearer x" hid only the word Bearer before — the optional "bearer " is eaten too (same rule as train_api.py)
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


def download_progress(sizes_file):
    """{done_gb, total_gb, files_done, files_total} from the expected sizes vs bytes on disk (a file is <dest> when
    finished, <dest>.part while downloading) + the newest download write time. None before the sizes file exists."""
    try:
        rows = [l.split("\t") for l in open(sizes_file).read().splitlines() if "\t" in l]
    except OSError:
        return None, 0
    done_b = total_b = files_done = 0
    newest = 0
    for dest, want in rows:
        want = int(want) if want.strip().isdigit() else 0
        total_b += want
        for path, finished in ((dest, True), (dest + ".part", False)):
            try:
                st = os.stat(path)
            except OSError:
                continue
            done_b += min(st.st_size, want) if want else st.st_size
            newest = max(newest, st.st_mtime)
            files_done += finished and (not want or st.st_size == want)
            break
    gb = lambda b: round(b / 1e9, 1)  # noqa: E731
    return {"done_gb": gb(done_b), "total_gb": gb(total_b), "files_done": files_done, "files_total": len(rows)}, newest


def boot_progress(cfg, clock=time.time):
    """Proof the boot is alive vs stuck: last_output (newest write to the boot logs or a download), quiet_s (seconds since,
    by the pod's own clock), log_tail (last 15 lines of the newest log, scrubbed) and download (when known)."""
    out = {}
    dl, newest = download_progress(cfg["download_sizes"]) if cfg["download_sizes"] else (None, 0)
    if dl:
        out["download"] = dl
    logs = []
    for p in cfg["boot_logs"]:
        try:
            logs.append((os.stat(p).st_mtime, p))
        except OSError:
            pass
    if logs:
        mtime, active = max(logs)
        newest = max(newest, mtime)
        try:
            with open(active, "rb") as f:
                f.seek(max(0, os.path.getsize(active) - 65536))
                raw = f.read().decode("utf-8", "replace")
            lines = [l for l in re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", raw).replace("\r", "\n").split("\n") if l.strip()]
            out["log_tail"] = scrub("\n".join(lines[-15:]))
        except OSError:
            pass
    if newest:
        out["last_output"] = int(newest)
        out["quiet_s"] = max(0, int(clock() - newest))
    return out


def cors_headers(cfg, request):
    origin = request.headers.get("Origin", "").rstrip("/")
    if origin and origin in cfg["origins"]:
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Authorization, Content-Type",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        }
    return {"Vary": "Origin"}


def authorized(cfg, request):
    auth = request.headers.get("Authorization", "")
    given = auth[7:] if auth.startswith("Bearer ") else request.query.get("access_token", "")
    return bool(given) and hmac.compare_digest(given.encode(), cfg["token"].encode())


TICKET_S = 30  # a websocket ticket is good for one connect within this many seconds


async def relay_ws(request, comfy, http):
    """Browser <-> ComfyUI /ws, both ways, until either side closes. Ticket/token never forwarded."""
    ws = web.WebSocketResponse(heartbeat=30)
    await ws.prepare(request)
    params = [(k, v) for k, v in request.query.items() if k not in ("ticket", "access_token")]
    try:
        async with http.ws_connect(comfy.replace("http", "ws", 1) + "/ws", params=params, heartbeat=30) as up:
            async def down():
                async for m in up:
                    if m.type == WSMsgType.TEXT:
                        await ws.send_str(m.data)
                    elif m.type == WSMsgType.BINARY:
                        await ws.send_bytes(m.data)
                    else:
                        break
                await ws.close()

            pump = asyncio.ensure_future(down())
            async for m in ws:
                if m.type == WSMsgType.TEXT:
                    await up.send_str(m.data)
                elif m.type == WSMsgType.BINARY:
                    await up.send_bytes(m.data)
                else:
                    break
            pump.cancel()
    except (ClientError, OSError) as e:  # ComfyUI down: close with a reason the app shows ("progress not available")
        await ws.close(code=1011, message=f"comfyui_unreachable: {str(e)[:80]}".encode())
    return ws


def make_app(cfg, on_expire=delete_this_pod, clock=time.time, trainer=None, dfr=None):
    started = clock()
    trainer = trainer or Trainer(train_paths())  # the training door (train_api.py); paths resolve on the pod
    dfr = dfr or Dfr(trainer.p, trainer)  # the DFR door (dfr_api.py): Lightricks' fidelity render, never alongside training
    tickets = {}  # one-time websocket tickets -> expiry (clock time)
    life = {"deadline": started + cfg["max_hours"] * 3600 if cfg["max_hours"] > 0 else None, "expired": False}

    def lifetime():
        if life["deadline"] is None:
            return {"deadline": None, "minutes_left": None}
        return {"deadline": int(life["deadline"]), "minutes_left": max(0, int((life["deadline"] - clock()) / 60))}

    async def watch(app):
        while True:
            if life["deadline"] is not None and not life["expired"] and clock() >= life["deadline"]:
                life["expired"] = True
                print("gate: lifetime reached — deleting this pod", file=sys.stderr)
                await on_expire()
            await asyncio.sleep(cfg["watch_every_s"])

    async def on_startup(app):
        app["http"] = ClientSession(timeout=ClientTimeout(total=None, sock_connect=10), auto_decompress=False)
        app["watch"] = asyncio.create_task(watch(app))

    async def on_cleanup(app):
        app["watch"].cancel()
        await app["http"].close()

    async def handle(request):
        cors = cors_headers(cfg, request)
        if request.method == "OPTIONS":
            return web.Response(status=204, headers=cors)
        if request.path == "/gate/health":
            return web.json_response({"ok": True}, headers=cors)
        if request.path == "/ws":  # ComfyUI's live progress, relayed (ticket or token; never another site's page)
            origin = request.headers.get("Origin", "").rstrip("/")
            if origin and origin not in cfg["origins"]:
                return web.json_response({"error": "origin not allowed"}, status=403, headers=cors)
            for t in [t for t, exp in tickets.items() if exp < clock()]:
                del tickets[t]
            ticket = request.query.get("ticket", "")
            if not (authorized(cfg, request) or (ticket and tickets.pop(ticket, None) is not None)):
                return web.json_response({"error": "unauthorized"}, status=401, headers=cors)
            return await relay_ws(request, cfg["comfy"], request.app["http"])
        if not authorized(cfg, request):
            return web.json_response({"error": "unauthorized"}, status=401, headers=cors)
        if request.path == "/gate/ws-ticket" and request.method == "POST":
            t = secrets.token_urlsafe(24)
            tickets[t] = clock() + TICKET_S
            return web.json_response({"ticket": t, "expires_in": TICKET_S}, headers=cors)
        async def busy():  # what the GPU is doing right now — the app's idle clock reads this (never guesses)
            jobs = [n for n, d in (("training", trainer), ("fidelity render", dfr)) if getattr(d, "current", None)
                    and d.jobs[d.current]["phase"] not in ("done", "failed", "stopped")]
            queue = running = pending = None
            try:
                async with ClientSession(timeout=ClientTimeout(total=5)) as http:
                    async with http.get(cfg["comfy"] + "/queue") as r:
                        q = await r.json()
                        running, pending = len(q.get("queue_running", [])), len(q.get("queue_pending", []))
                        queue = running + pending
            except (ClientError, asyncio.TimeoutError, ValueError, OSError):
                pass  # ComfyUI not up (training-only pod, or booting): say unknown, not "idle"
            if queue:
                jobs.append(f"{queue} render(s) in ComfyUI")
            # LIVE (asked now), unlike "detail" = the boot script's last report
            live = {"comfy": "answering" if queue is not None else "not answering", "running": running, "pending": pending}
            return {"busy": bool(jobs), "busy_with": jobs, "comfy_queue": queue, "live": live}

        if request.path == "/gate/status":  # boot progress by boot.sh (phase/ok/detail/ts) + lifetime + live ComfyUI state
            try:
                with open(cfg["status_file"]) as f:
                    s = json.load(f)
            except (OSError, ValueError):
                s = {"phase": "unknown", "ok": False, "detail": "no status file"}
            return web.json_response({**s, **boot_progress(cfg, clock), **lifetime(), **await busy()}, headers=cors)
        if request.path == "/gate/extend" and request.method == "POST":  # ?hours=N — add N hours to the lifetime
            try:
                hours = float(request.query.get("hours", ""))
            except ValueError:
                hours = 0
            if not 0 < hours <= 12:
                return web.json_response({"error": "hours must be > 0 and <= 12"}, status=400, headers=cors)
            if life["deadline"] is None:
                return web.json_response({"error": "this pod has no lifetime limit to extend"}, status=409, headers=cors)
            cap = started + cfg["hard_cap_hours"] * 3600
            asked = max(life["deadline"], clock()) + hours * 3600
            life["deadline"] = min(asked, cap)
            return web.json_response({**lifetime(), "capped": asked > cap, "hard_cap": int(cap)}, headers=cors)

        if request.path.startswith("/gate/train") or request.path in ("/gate/loras", "/gate/repair"):
            return await trainer.handle(request, cors)
        if request.path.startswith("/gate/dfr"):
            return await dfr.handle(request, cors)
        if request.path.startswith("/gate/"):
            return web.json_response({"error": "no such gate call"}, status=404, headers=cors)

        query = [(k, v) for k, v in request.query.items() if k != "access_token"]  # token never reaches ComfyUI logs
        headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP | {"authorization", "origin"}}
        try:
            up = await request.app["http"].request(
                request.method, cfg["comfy"] + request.path, params=query, headers=headers,
                data=request.content if request.body_exists else None)
        except ClientError as e:  # ComfyUI not started yet / crashed: say so, never a bare 500
            return web.json_response({"error": "comfyui_unreachable", "detail": str(e)[:200]}, status=502, headers=cors)
        try:
            out = {k: v for k, v in up.headers.items() if k.lower() not in HOP and not k.lower().startswith("access-control-")}
            resp = web.StreamResponse(status=up.status, headers={**out, **cors})
            await resp.prepare(request)
            async for chunk in up.content.iter_chunked(1 << 16):
                await resp.write(chunk)
            await resp.write_eof()
            return resp
        finally:
            up.release()

    app = web.Application(client_max_size=4 * 1024 ** 3)  # uploads: datasets/videos up to 4 GB
    app.router.add_route("*", "/{tail:.*}", handle)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app


if __name__ == "__main__":
    cfg = load_config()
    print(f"gate: :{cfg['port']} -> {cfg['comfy']}  origins={sorted(cfg['origins']) or 'none'}", file=sys.stderr)
    web.run_app(make_app(cfg), host="0.0.0.0", port=cfg["port"], print=None)
