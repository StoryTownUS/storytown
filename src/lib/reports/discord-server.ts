/* ═══════════════════════════════════════════════════════════════
   reports/discord-server — server-only: builds + sends the Discord
   webhook calls for /api/report. NEVER imported from client code.

   (No 'server-only' package in this repo's deps — enforced by convention:
   this file reads process.env secrets and makes outbound fetch() calls,
   both of which blow up immediately if bundled into a client component.
   Do not import this from anything under src/components or src/stores.)

   BUG      → DISCORD_BUG_WEBHOOK_URL,   channel #bug-reports
   ERROR    → DISCORD_ERROR_WEBHOOK_URL, channel #app-errors, de-duped by
              fingerprint (src/lib/reports/scrub.ts#errorFingerprint) for
              REPORT_LIMITS.dedupeWindowMs: same fingerprint again → PATCH
              the existing message's title to "App error ×N" instead of a
              new post. Store: Upstash Redis when configured (via
              getRedisOrNull() from rate-limit.ts), else a module-level Map
              — see MAP.md Traps (Map does NOT survive multiple server
              instances / a redeploy).

   Discord failures never throw with the webhook URL in the message — only
   plain words ("Discord didn't take the report (HTTP 400)").
   ═══════════════════════════════════════════════════════════════ */

import { getRedisOrNull } from '@/lib/rate-limit';
import { scrubText, stackTop as stackTopLines, errorFingerprint } from '@/lib/reports/scrub';
import { REPORT_LIMITS, type ReportContext, type ReportScreen } from '@/lib/reports/contract';

interface DedupeRecord {
    messageId: string;
    count: number;
    firstSeen: number;
}

const DEDUPE_PREFIX = 'storytown:reports:err:';
/** In-memory fallback — one server instance only (see MAP.md Traps). */
const memoryDedupe = new Map<string, DedupeRecord>();

async function getDedupeRecord(fingerprint: string): Promise<DedupeRecord | null> {
    const redis = getRedisOrNull();
    if (redis) {
        // An unreachable Redis must not stop the report (the speed-limiter alarm is ABOUT that Redis) → this instance's Map.
        try { return (await redis.get<DedupeRecord>(DEDUPE_PREFIX + fingerprint)) ?? null; }
        catch (e) { console.warn('[reports] the de-dupe store (Upstash) is unreachable — de-duping on this server only:', e instanceof Error ? e.message.replace(/https?:\/\/\S+/g, '[address]') : e); }
    }
    return memoryDedupe.get(fingerprint) ?? null;
}

async function setDedupeRecord(fingerprint: string, record: DedupeRecord): Promise<void> {
    const redis = getRedisOrNull();
    const ttlSeconds = Math.ceil(REPORT_LIMITS.dedupeWindowMs / 1000);
    if (redis) {
        try { await redis.set(DEDUPE_PREFIX + fingerprint, record, { ex: ttlSeconds }); return; }
        catch { /* said once in getDedupeRecord — keep it in this instance's Map below */ }
    }
    memoryDedupe.set(fingerprint, record);
    // Best-effort cleanup for the in-memory fallback so the Map doesn't grow unbounded
    // across the dedupe window on a long-running dev/single-instance server.
    setTimeout(() => {
        const cur = memoryDedupe.get(fingerprint);
        if (cur && cur.firstSeen === record.firstSeen) memoryDedupe.delete(fingerprint);
    }, REPORT_LIMITS.dedupeWindowMs);
}

function throwDiscordFailure(status: number): never {
    throw new Error(`Discord didn't take the report (HTTP ${status})`);
}

function throwDiscordNetworkFailure(): never {
    throw new Error("Discord didn't take the report (network error)");
}

/** POST a JSON webhook body, `?wait=true` so we get the created message id back. */
async function postWebhookJson(url: string, body: unknown): Promise<{ id: string }> {
    let res: Response;
    try {
        res = await fetch(`${url}?wait=true`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throwDiscordNetworkFailure();
    }
    if (!res.ok) throwDiscordFailure(res.status);
    const json = await res.json();
    return { id: String(json.id) };
}

/** POST a multipart webhook body (embed + file attachment), `?wait=true`. */
async function postWebhookMultipart(url: string, payload: unknown, file: { name: string; type: string; data: Buffer }): Promise<{ id: string }> {
    const form = new FormData();
    form.set('payload_json', JSON.stringify(payload));
    form.set('files[0]', new Blob([new Uint8Array(file.data)], { type: file.type }), file.name);

    let res: Response;
    try {
        res = await fetch(`${url}?wait=true`, { method: 'POST', body: form });
    } catch {
        throwDiscordNetworkFailure();
    }
    if (!res.ok) throwDiscordFailure(res.status);
    const json = await res.json();
    return { id: String(json.id) };
}

/** PATCH an existing webhook message. Returns false on 404 (message deleted — caller should re-post). */
async function patchWebhookMessage(url: string, messageId: string, body: unknown): Promise<boolean> {
    let res: Response;
    try {
        res = await fetch(`${url}/messages/${messageId}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    } catch {
        throwDiscordNetworkFailure();
    }
    if (res.status === 404) return false;
    if (!res.ok) throwDiscordFailure(res.status);
    return true;
}

function contextFields(context: ReportContext, host: string): Array<{ name: string; value: string; inline?: boolean }> {
    return [
        { name: 'Version', value: context.version || '(unknown)', inline: true },
        { name: 'Screen', value: context.screen || 'other', inline: true },
        { name: 'Browser', value: scrubText(context.browser || '(unknown)', REPORT_LIMITS.userAgentChars), inline: true },
        { name: 'Time (UTC)', value: context.timeUtc || '(unknown)', inline: true },
        { name: 'Time (their clock)', value: context.timeLocal || '(unknown)', inline: true },
        { name: 'Site', value: host || '(unknown)', inline: true },
    ];
}

function decodeScreenshot(dataUrl: string): { name: string; type: string; data: Buffer } {
    const m = dataUrl.match(/^data:image\/(jpeg|png);base64,(.+)$/);
    if (!m) throw new Error('Screenshot is not a valid JPEG/PNG data URL.');
    const ext = m[1] === 'jpeg' ? 'jpg' : 'png';
    return { name: `screenshot.${ext}`, type: `image/${m[1]}`, data: Buffer.from(m[2], 'base64') };
}

export interface SendBugReportParams {
    text: string;
    screenshot?: string;
    via: 'menu' | 'ad';
    context: ReportContext;
    host: string;
}

export interface SendBugReportResult {
    messageId?: string;
}

/** BUG → #bug-reports. */
export async function sendBugReport(params: SendBugReportParams): Promise<SendBugReportResult> {
    const webhookUrl = process.env.DISCORD_BUG_WEBHOOK_URL;
    if (!webhookUrl) throw new Error('Bug reports are not set up on this server yet.');

    const title = params.via === 'ad' ? 'Bug report · sent through the AD' : 'Bug report';
    const embed: Record<string, unknown> = {
        title,
        description: params.text,
        fields: contextFields(params.context, params.host),
        timestamp: new Date().toISOString(),
    };

    const basePayload = { allowed_mentions: { parse: [] } };

    if (params.screenshot) {
        const file = decodeScreenshot(params.screenshot);
        embed.image = { url: `attachment://${file.name}` };
        const { id } = await postWebhookMultipart(webhookUrl, { ...basePayload, embeds: [embed] }, file);
        return { messageId: id };
    }

    const { id } = await postWebhookJson(webhookUrl, { ...basePayload, embeds: [embed] });
    return { messageId: id };
}

export interface SendErrorReportParams {
    message: string;
    stackTop?: string;
    source?: string;
    context: ReportContext;
    host: string;
}

export interface SendErrorReportResult {
    result: 'posted' | 'counted';
    count?: number;
    messageId?: string;
}

function errorEmbed(message: string, stackTopStr: string | undefined, source: string | undefined, context: ReportContext, host: string, title: string): Record<string, unknown> {
    const codeBlock = stackTopStr ? `\n\`\`\`\n${stackTopStr}\n\`\`\`` : '';
    const fields = contextFields(context, host);
    if (source) fields.unshift({ name: 'Source', value: source, inline: true });
    return {
        title,
        description: `${message}${codeBlock}`,
        fields,
        timestamp: new Date().toISOString(),
    };
}

/** ERROR → #app-errors, de-duped by fingerprint for REPORT_LIMITS.dedupeWindowMs. */
export async function sendErrorReport(params: SendErrorReportParams): Promise<SendErrorReportResult> {
    const webhookUrl = process.env.DISCORD_ERROR_WEBHOOK_URL;
    if (!webhookUrl) throw new Error('Bug reports are not set up on this server yet.');

    const fingerprint = errorFingerprint(params.message, params.stackTop, params.context.screen);
    const basePayload = { allowed_mentions: { parse: [] } };
    const now = Date.now();

    const existing = await getDedupeRecord(fingerprint);
    if (existing) {
        const nextCount = existing.count + 1;
        const embed = errorEmbed(params.message, params.stackTop, params.source, params.context, params.host, `App error ×${nextCount}`);
        const ok = await patchWebhookMessage(webhookUrl, existing.messageId, { ...basePayload, embeds: [embed] });
        if (ok) {
            await setDedupeRecord(fingerprint, { messageId: existing.messageId, count: nextCount, firstSeen: existing.firstSeen });
            return { result: 'counted', count: nextCount, messageId: existing.messageId };
        }
        // 404 — the message was deleted on Discord's side; fall through and post a fresh one.
    }

    const embed = errorEmbed(params.message, params.stackTop, params.source, params.context, params.host, 'App error');
    const { id } = await postWebhookJson(webhookUrl, { ...basePayload, embeds: [embed] });
    await setDedupeRecord(fingerprint, { messageId: id, count: 1, firstSeen: now });
    return { result: 'posted', count: 1, messageId: id };
}

/** Re-exported for tests / the route that needs the fingerprint shape independent of sending. */
export type { ReportScreen };
