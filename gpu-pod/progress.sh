# progress.sh — sourced by boot.sh, setup-pod.sh and setup-trainer.sh. Writes the boot status file the gate serves at
# /gate/status: phase/ok/detail/ts (as before) + `steps` (the ordered plan, each pending|running|done|failed with
# started/ended unix times) + `now` (the current sub-step in plain words). Read-modify-write, then an atomic rename.
# BOOT_STATUS unset (connect.sh's laptop setup) → every call is a no-op; a failed write is printed, never fatal.
_progress() {   # _progress <op> args...   op: plan id|label... · step <id> <state> · now <text> · phase <phase> <ok> [detail] [free_gb]
    [[ -n "${BOOT_STATUS:-}" ]] || return 0
    python3 - "$BOOT_STATUS" "$@" <<'PY' || echo "progress: could not write $BOOT_STATUS" >&2
import json, os, sys, time
f, op, *a = sys.argv[1:]
try:
    s = json.load(open(f))
except (OSError, ValueError):
    s = {}
t = int(time.time())
steps = s.get("steps") or []
def mark(st, state):
    st["state"] = state
    if state == "running" and not st.get("started"):
        st["started"] = t
    if state in ("done", "failed"):
        st["started"] = st.get("started") or t
        st["ended"] = t
if op == "plan":
    s["steps"] = [{"id": i, "label": l, "state": "pending", "started": None, "ended": None} for i, l in (x.split("|", 1) for x in a)]
elif op == "step":
    for st in steps:
        if st["id"] == a[0] and st["state"] != "done":
            mark(st, a[1])
elif op == "now":
    s["now"] = a[0][:200]
elif op == "phase":
    s.update(phase=a[0], ok=a[1] == "true", detail=(a[2] if len(a) > 2 else "")[-4000:], ts=t)
    if len(a) > 3 and a[3]:
        s["free_gb"] = int(a[3])
    if a[0].startswith("failed"):  # the boot stopped: whatever was running did not finish
        for st in steps:
            if st["state"] == "running":
                mark(st, "failed")
    if a[0] == "ready":
        s.pop("now", None)
tmp = f"{f}.{os.getpid()}.tmp"
with open(tmp, "w") as o:
    json.dump(s, o)
os.replace(tmp, f)
PY
}
progress_step() { _progress step "$1" "$2"; }
progress_now()  { _progress now "$*"; }
