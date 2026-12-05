/* app-events — THE one hook on the Studio Bridge (routing.ts: the spot every AI call passes, whatever button or tool
   asked for it). One row per call, ok or error. SERVER ONLY. It never changes the call: same result, same throw.
   Loaded by routing.ts, so the server half is imported only when there is something to record. */

import { noteCloudRecordFailure } from '@/lib/cloud-retry';
import { after } from 'next/server';
import type { GenerationRequest, ProviderManifest } from '@/lib/studio-bridge/types';
import { extractHttpFromMessage } from '@/lib/studio-bridge/fal-content-block';
import { APP_EVENT_HEADER, readAppEventHeader, type AppEventFrom } from './shape';

interface Ctx { from: AppEventFrom; token: string }

/** The request this call runs inside. No request (tests, scripts) or no header (person not recorded) = nothing to record. */
async function requestContext(): Promise<Ctx | { none: string }> {
    let h: Headers;
    try { h = await (await import('next/headers')).headers() as unknown as Headers; } catch (e) { return { none: `not inside a request: ${String(e)}` }; }
    const auth = h.get('authorization');
    const from = readAppEventHeader(h.get(APP_EVENT_HEADER));
    if (!from || !auth?.startsWith('Bearer ')) return { none: 'this person is not recorded' };
    return { from: { ...from, projectId: h.get('x-project-id') || from.projectId }, token: auth.slice(7) };
}

type Made = { cost?: number | null; metadata?: Record<string, unknown> };

/**
 * Run one bridge call and note it. `made(result)` = the finished answer, or null when nothing is finished yet
 * (a job sent, a job still running): no row then, the poll that finishes it writes the row.
 * 'poll': only the maker's own "it failed" is an error row — a blip on a running job is asked again later.
 */
export async function noteBridgeCall<T>(
    manifest: Pick<ProviderManifest, 'id' | 'name' | 'models'>, req: GenerationRequest,
    run: () => Promise<T>, made: (result: T) => Made | null, mode: 'call' | 'poll' = 'call',
): Promise<T> {
    const ctx = requestContext();
    const t0 = Date.now();
    const ms = () => (mode === 'poll' ? null : Date.now() - t0); // one poll's own time is not the job's time
    try {
        const result = await run();
        const done = made(result);
        if (done) note(ctx, manifest, req, { at: t0, ms: ms(), done });
        return result;
    } catch (e) {
        const name = e instanceof Error ? e.name : '';
        const notAnEnd = name === 'JobStillRunningError' || (mode === 'poll' && name !== 'ProviderJobFailedError' && name !== 'PaidJobUnusableError');
        if (!notAnEnd) note(ctx, manifest, req, { at: t0, ms: ms(), error: e });
        throw e;
    }
}

function note(
    ctx: Promise<Ctx | { none: string }>, manifest: Pick<ProviderManifest, 'id' | 'name' | 'models'>, req: GenerationRequest,
    r: { at: number; ms: number | null; done?: Made; error?: unknown },
): void {
    const write = async (c: Ctx) => {
        const { recordServerEvent, toRow } = await import('./server');
        const picked = (req as { providerOptions?: { model?: string } }).providerOptions?.model ?? (req as { model?: string }).model;
        const ran = (r.done?.metadata?.sent as { model?: string } | null | undefined)?.model ?? r.done?.metadata?.model;
        const model = typeof ran === 'string' && ran ? ran : picked ?? manifest.models[0]?.id ?? manifest.id;
        const engine = manifest.models.find((m) => m.id === model)?.name ?? model;
        const said = r.error === undefined ? null : r.error instanceof Error ? r.error.message : String(r.error);
        const charged = (r.error as { charged?: unknown } | undefined)?.charged;
        const cost = r.done ? r.done.cost : charged;
        const row = toRow({
            ...c.from, id: crypto.randomUUID(), kind: 'ai-call', part: 'ai-hub',
            name: `${req.capability.replace(/-/g, ' ')} · ${engine} · ${manifest.name}`.slice(0, 200),
            level: said === null ? 'ok' : 'error', at: new Date(r.at).toISOString(),
            detail: { capability: req.capability, engine: manifest.id, model, ...(said === null ? {} : { error: said.slice(0, 2000) }) },
        }, {
            server: true, codePath: 'src/lib/studio-bridge/routing.ts', ms: r.ms,
            cost: typeof cost === 'number' && Number.isFinite(cost) ? cost : null, // unknown price stays empty, never 0
            status: said === null ? null : extractHttpFromMessage(said)?.status ?? null,
        });
        if ('bad' in row) throw new Error(`an AI call's row has a bad ${row.bad}`);
        await recordServerEvent(c.token, row);
    };
    // After the reply (recordTextUsage's own pattern): the answer is never slowed down. Any failure → the record health.
    void ctx.then((c) => {
        if (!('none' in c)) after(() => write(c).catch((e: unknown) => noteCloudRecordFailure('app-events', String(e))));
    }).catch((e: unknown) => noteCloudRecordFailure('app-events', String(e)));
}
