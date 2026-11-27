/* RunPod key check — server-only, read-only, spends nothing.
   GET /v2/account/secrets (REST v2; v1 + GraphQL are deprecated, v1 retires 2026-11-15 —
   see origin/lab/ltx gpu-pod/run/MAP.md). Proves the key works AND that the Secret holding the
   Hugging Face token exists (renting refuses without it). Only secret NAMES are read; the key and
   the response body are never logged or returned. */

export const RUNPOD_REST = 'https://api.runpod.io/v2';

export interface RunpodKeyCheck { ok: boolean; reason?: string }

function providerMessage(body: string): string {
    try {
        const j = JSON.parse(body) as { error?: string | { message?: string }; message?: string };
        const m = typeof j.error === 'string' ? j.error : j.error?.message ?? j.message;
        if (m) return String(m).slice(0, 200);
    } catch { /* not JSON */ }
    return body.slice(0, 200);
}

export async function checkRunpodKey(key: string | undefined, hfSecretName: string): Promise<RunpodKeyCheck> {
    const k = (key ?? '').trim();
    if (!k) return { ok: false, reason: 'Add your RunPod key first (Settings → Run your own server → Cloud GPU).' };
    let res: Response;
    try {
        res = await fetch(`${RUNPOD_REST}/account/secrets`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${k}` },
            signal: AbortSignal.timeout(10_000),
        });
    } catch (err) {
        return { ok: false, reason: `Could not reach RunPod: ${err instanceof Error ? err.message : String(err)}` };
    }
    const body = await res.text().catch(() => '');
    if (res.status === 401) return { ok: false, reason: `RunPod refused this key (401): ${providerMessage(body) || 'invalid key'}` };
    if (res.status === 403) return { ok: false, reason: `RunPod key lacks a permission (403) — it needs Pods read/write, Catalog read, Secrets read, Billing read: ${providerMessage(body)}` };
    if (!res.ok) return { ok: false, reason: `RunPod answered ${res.status}: ${providerMessage(body) || 'no details'}` };
    let names: string[] = [];
    try {
        const j = JSON.parse(body) as { secrets?: { name?: string }[] };
        names = (j.secrets ?? []).map(s => String(s.name ?? ''));
    } catch {
        return { ok: false, reason: 'RunPod answered, but not with a secrets list — could not confirm the key.' };
    }
    const want = hfSecretName.trim();
    if (!names.includes(want)) {
        return { ok: false, reason: `Key works, but there is no RunPod Secret named "${want}". Create it once at runpod.io → Secrets (your Hugging Face token).` };
    }
    return { ok: true };
}
