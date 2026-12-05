/* ═══════════════════════════════════════════════════════════════
   app-events, server side. SERVER ONLY.
   ───────────────────────────────────────────────────────────────
   toRow()            → one checked, scrubbed app_events row.
   saveRows()         → insert with the service role; an id already saved is skipped quietly.
   recordServerEvent()→ a row made on the server (an AI call): who-is-recorded rule, then save.
   Cloud down → the row is HELD here and sent on that person's next visit to /api/app-events
   (their browser asks every 60 s); the failure is noted in the record health, which that
   browser says out loud. Who is recorded = fullRecordFor, the AD record's own rule.
   Held-rows pattern copied from src/lib/usage-recorder.ts.
   ═══════════════════════════════════════════════════════════════ */

import { createClient } from '@supabase/supabase-js';
import { fullRecordFor } from '@/lib/assistant-director/ad-full-record-server';
import { scrubDeep, scrubForRecord } from '@/lib/assistant-director/ad-full-record';
import { redactString } from '@/lib/redact-keys';
import { SECRET_NAME } from '@/lib/xray/secret-name';
import { verifyJWT } from '@/lib/jwt-verify';
import { cloudFetch, isCloudConnectionError, noteCloudRecordFailure, noteCloudRecordOk, withCloudRetry } from '@/lib/cloud-retry';
import { checkFrom, isUuid, type AppEvent } from './shape';

export interface AppEventRow {
    id: string; session_id: string; ad_session_id: string | null; ad_turn: number | null; project_id: string | null;
    page: string | null; kind: string; name: string; part: string | null; code_path: string | null; level: string;
    status: number | null; ms: number | null; cost: number | null; detail: Record<string, unknown>; client_at: string;
}
/** What only the server may say about an event (a browser's values for these are never read). */
export interface ServerFacts { codePath?: string; status?: number | null; ms?: number | null; cost?: number | null }

const BROWSER_KINDS = new Set(['page', 'action', 'error']);
const LEVELS = new Set(['ok', 'question', 'warning', 'error']);
/** The table refuses a detail over 16384 bytes; Postgres re-spaces JSON, so stay well under. */
const DETAIL_MAX = 12_000;

/** A NUL or half an emoji makes Postgres refuse the whole batch: cleaned out first. */
const storable = (s: string): string => s.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
const clean = (s: string | null, max: number): string | null => (s === null ? null : storable(scrubForRecord(s).slice(0, max)));

/** Secret-NAMED fields dropped (X-Ray's SECRET_NAME), then every value through the AD record's scrub (which runs redact-keys). */
function cleanDetail(v: unknown): Record<string, unknown> {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const kept = JSON.parse(JSON.stringify(v, (k, x: unknown) => (k && SECRET_NAME.test(k) ? undefined : x))) as Record<string, unknown>;
    const out = JSON.parse(JSON.stringify(scrubDeep(kept), (_k, x: unknown) => (typeof x === 'string' ? storable(x) : x))) as Record<string, unknown>;
    const bytes = Buffer.byteLength(JSON.stringify(out));
    return bytes <= DETAIL_MAX ? out : { cut: `the details were too big to keep (${bytes} bytes)` };
}

/** One event → one row, or the plain reason it can't be one. */
export function toRow(e: unknown, facts: ServerFacts & { server?: boolean } = {}): AppEventRow | { bad: string } {
    const o = (e && typeof e === 'object' ? e : {}) as Partial<AppEvent>;
    const from = checkFrom(o);
    const bad = !isUuid(o.id) ? 'id' : !from ? 'session id' : !(facts.server ? o.kind === 'ai-call' : BROWSER_KINDS.has(String(o.kind))) ? 'kind'
        : !LEVELS.has(String(o.level)) ? 'level' : typeof o.name !== 'string' || !o.name ? 'name' : Number.isNaN(Date.parse(String(o.at))) ? 'time' : null;
    if (bad || !from) return { bad: bad ?? 'session id' };
    return {
        id: o.id!, session_id: from.sessionId, ad_session_id: from.adSessionId, ad_turn: from.adTurn,
        // Ids stay ids: only key-shaped values are taken out (the card-number rule could hit a number-only id).
        project_id: from.projectId === null ? null : storable(redactString(from.projectId)),
        page: clean(from.page, 60), kind: o.kind!, name: clean(o.name!, 200)!,
        part: clean(typeof o.part === 'string' ? o.part : null, 60), code_path: facts.codePath ?? null, level: o.level!,
        status: facts.status ?? null, ms: facts.ms ?? null, cost: facts.cost ?? null,
        detail: cleanDetail(o.detail), client_at: new Date(String(o.at)).toISOString(),
    };
}

export type Saved = { ok: true } | { ok: false; offline: boolean; why: string };

/** Insert with the service role. The same id twice = one row, and no error. Never throws; a failure is noted loud. */
export async function saveRows(userId: string, rows: AppEventRow[]): Promise<Saved> {
    if (!rows.length) return { ok: true };
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const role = process.env.SUPABASE_SERVICE_ROLE_KEY;
    try {
        if (!url || !role) throw new Error("the server's Supabase service key is not set (SUPABASE_SERVICE_ROLE_KEY)");
        const { error } = await withCloudRetry('app events', async (attempt) => {
            const fresh = cloudFetch(attempt);
            const sb = createClient(url, role, { auth: { persistSession: false, autoRefreshToken: false }, ...(fresh ? { global: { fetch: fresh } } : {}) });
            const out = await sb.from('app_events').upsert(rows.map((r) => ({ ...r, user_id: userId })), { onConflict: 'id', ignoreDuplicates: true });
            if (out.error && isCloudConnectionError(out.error)) throw out.error; // returned connection error → retry once
            return out;
        });
        if (error) throw error;
        noteCloudRecordOk('app-events');
        return { ok: true };
    } catch (e) {
        const said = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
        const why = /app_events/.test(said) && /(does not exist|schema cache|Could not find)/i.test(said)
            ? 'the app record table is not set up in the StoryTown cloud yet (run supabase/migrations/034_app_events.sql)' : said;
        console.error(`[app-events] ${rows.length} row(s) not saved: ${why}`);
        noteCloudRecordFailure('app-events', why);
        return { ok: false, offline: isCloudConnectionError(e), why };
    }
}

/* ─── Held rows (server-made events the cloud didn't take yet) ───
   ponytail: in memory on globalThis — lost if this server process ends during an outage (said in MAP.md). A durable
   copy would need a file or a second cloud; the browser's own events have theirs in localStorage. */

interface Held { row: AppEventRow; token: string }
const HELD_MAX = 500;
const HELD_DAYS_S = 7 * 86_400;
const KEY = '__storytownAppEventsHeld';
const g = globalThis as unknown as Record<string, Map<string, Held> | undefined>;
const held: Map<string, Held> = g[KEY] ?? (g[KEY] = new Map());

function hold(h: Held, why: string): void {
    held.set(h.row.id, h);
    console.error(`[app-events] an event is kept on the server until the cloud is back: ${why}`);
    if (held.size > HELD_MAX) {
        held.delete(held.keys().next().value as string);
        noteCloudRecordFailure('app-events', `more than ${HELD_MAX} app events are waiting on the server — the oldest were dropped`);
    }
}

/** Save one server-made event. Not recorded → nothing. Could not check / could not save → held. Never throws. */
export async function recordServerEvent(token: string, row: AppEventRow): Promise<void> {
    try {
        const who = await fullRecordFor(token);
        if (who.on === false) return; // a real "not recorded"
        if (who.on === null) {
            noteCloudRecordFailure('app-events', who.why);
            hold({ row, token }, who.why);
            return;
        }
        const saved = await saveRows(who.userId, [row]);
        if (!saved.ok) hold({ row, token }, saved.why);
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        noteCloudRecordFailure('app-events', why);
        hold({ row, token }, why);
    }
}

/** Whose held row is it? The token is checked again here (signature; up to 7 days past its end), never just read. */
async function ownerOf(token: string): Promise<string | null> {
    const r = await verifyJWT(token, { clockToleranceS: HELD_DAYS_S });
    return r.valid ? r.sub : null;
}

/** This person is here and the cloud answered: send (or, when they really are not recorded, drop) what is held for them. */
export async function settleHeld(userId: string, token: string, recorded: boolean): Promise<void> {
    const mine: Held[] = [];
    const owners = new Map<string, string | null>([[token, userId]]);
    for (const h of [...held.values()]) {
        if (!owners.has(h.token)) owners.set(h.token, await ownerOf(h.token));
        if (owners.get(h.token) === userId) mine.push(h);
    }
    if (recorded && !(await saveRows(userId, mine.map((h) => h.row))).ok) return; // still held, noted loud
    for (const h of mine) held.delete(h.row.id);
}

/** Tests only. */
export const __held = held;
