/* ═══════════════════════════════════════════════════════════════
   Story Town — ComfyUI serial submit gate (Directive #72 A2)

   One RTX 3090 = one job at a time. The app must never fire
   concurrent renders: parallel submits serialize server-side and
   blow the client's poll timeouts (job B's clock includes job A's
   render time).

   Two layers, one function:
   1. A module-level promise chain serializes submitters in THIS
      runtime (browser or Next server — both import this file).
   2. Before each submit, wait for the server's own /queue to be
      empty — the server is the source of truth, so submits from
      the other runtime are also respected.

   ponytail: per-runtime chain + server /queue check. A tiny race
   remains if two runtimes pass the idle check simultaneously —
   single-user app, ComfyUI still queues correctly, only the wait
   lands in the poll phase. Add a server-side lock route if this
   ever hurts.

   DEADLOCK GUARD (sibling of bridgedev t_d48668d4): the depth-1
   `chain` serializes every submit. If ANY submit never settles —
   a dead box, a hung fetch — the chain would WEDGE and every later
   image job queues behind it forever (chain.catch only clears
   REJECTIONS; a pending promise never rejects). So every await here
   has a hard ceiling and fails LOUD:
   - each /queue poll fetch is AbortSignal.timeout-bounded, and the
     overall idle wait REJECTS on budget expiry instead of looping;
   - doSubmit is raced against SUBMIT_TIMEOUT_MS so a never-settling
     submit REJECTS, which chain.catch then clears — freeing the
     slot for the next job. Depth-1 serial is preserved: the slot is
     released by rejection, never parallelized.
   ═══════════════════════════════════════════════════════════════ */

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Per-request ceiling for the /queue idle poll. A dead box must not hang the
    poll fetch — abort it and let the loop decide (retry within budget, or the
    overall deadline reject below). */
const QUEUE_FETCH_TIMEOUT_MS = 15_000;

/** Hard ceiling on a single ComfyUI submit (POST /prompt). This is the queue
    handshake only — it returns a prompt_id in well under a second on a healthy
    box and does NOT include render time (polling is the caller's job). If it
    doesn't settle by here the box is wedged: reject so the chain slot frees. */
const SUBMIT_TIMEOUT_MS = 60_000;

/** Wait until ComfyUI reports an empty queue (nothing running or pending).
    Unreachable server → return immediately and let the submit surface the
    real connection error. Each poll fetch is abort-bounded so a hung socket
    can't stall the loop. On overall budget expiry we REJECT loudly (house law:
    loud errors) rather than submitting into a box that never went idle. */
async function waitForIdle(baseUrl: string, headers: Record<string, string> = {}, maxWaitMs = 30 * 60 * 1000): Promise<void> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(`${baseUrl}/queue`, {
                headers,
                signal: AbortSignal.timeout(QUEUE_FETCH_TIMEOUT_MS),
            });
            if (!res.ok) return;
            const q = await res.json() as { queue_running?: unknown[]; queue_pending?: unknown[] };
            if (!q.queue_running?.length && !q.queue_pending?.length) return;
        } catch {
            // Connection refused OR this poll fetch timed out — either way the
            // submit that follows will report the real connection error loudly.
            return;
        }
        await sleep(3000);
    }
    throw new Error(`ComfyUI did not become idle within ${Math.round(maxWaitMs / 60_000)}m — the box is still busy or unreachable`);
}

/** Reject if `p` hasn't settled within `ms`. The underlying work (a fetch we
    were only handed as a thunk) can't be aborted from here, but rejecting frees
    the depth-1 chain slot so the next job is never wedged behind a dead one. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const t = setTimeout(
            () => reject(new Error(`${label} did not settle within ${Math.round(ms / 1000)}s — freeing serial queue`)),
            ms,
        );
        p.then(
            v => { clearTimeout(t); resolve(v); },
            e => { clearTimeout(t); reject(e); },
        );
    });
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Serialize a ComfyUI job submission: wait for our turn (in-runtime chain),
 * wait for the GPU to be free (server /queue), then submit.
 * Wrap ONLY the submit — polling for the submitted job stays with the caller.
 *
 * Both the idle wait and the submit are bounded and reject on stall, so a
 * hung job releases the depth-1 slot instead of deadlocking every job behind
 * it. chain.catch swallows the rejection so the chain keeps flowing.
 */
export function submitSerial<T>(baseUrl: string, doSubmit: () => Promise<T>, headers: Record<string, string> = {}): Promise<T> {
    const turn = chain.then(async () => {
        await waitForIdle(baseUrl, headers);
        return withTimeout(doSubmit(), SUBMIT_TIMEOUT_MS, 'ComfyUI submit');
    });
    chain = turn.catch(() => { /* a failed/timed-out submit must not poison the chain */ });
    return turn;
}
