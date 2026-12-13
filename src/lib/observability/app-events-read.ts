/* ═══════════════════════════════════════════════════════════════
   App records per X-Ray part (xray-app-events, X-Ray step 2b).
   SERVER ONLY (service-role read of public.app_events, migration 034).
   The X-Ray tab imports its TYPES only. The writing side = src/lib/app-events/.
   ═══════════════════════════════════════════════════════════════ */

import { SECTIONS } from '@/lib/app-events/shape';
import SYSTEMS from '../../../xray/systems.json';
import { whoLabel } from './conversations';
import { NAME_NOT_SAVED, NO_PROJECT } from './people-shape';
import { ownerServiceClient } from './owner';
import { readProjectNames, readResearch } from './people-reads';
import { READ_MAX, TURN_WORDS_HIDDEN, readAll } from './run-map';

export interface AppEventReadRow {
    id: string; user_id: string; session_id: string; ad_session_id: string | null; ad_turn: number | null; project_id: string | null;
    page: string | null; kind: string; name: string; part: string | null; level: string; client_at: string;
    /** detail.error (an AI call) / detail.more (a Bell error): the only detail fields read. */
    error: string | null; more: string | null;
    /** detail.check (a shot warning's A1–A6): A2 = a camera move that SAID its ends — a note, never a warning (owner 2026-12-03). */
    check?: string | null;
    /** detail.import: set on a timeline-import line (noteTimelineImport) — counted as other, never a shot warning. */
    imported?: string | null;
    /** detail.repair: the take file repair line (noteTakeFileRepair) — counted as other, never a shot warning. */
    repaired?: string | null;
}
/** One failed AI call, error or shot warning, as the page lists it. */
export interface AppTroubleLine {
    id: string; kind: 'ai-call' | 'error' | 'action'; at: string; who: string; project: string; text: string;
    /** An action row's level (a shot warning, one that was fixed, one the director paid with). */
    level?: string;
    /** Set when it happened inside an AD turn: the click opens that Run map turn. */
    turn: { sessionId: string; turn: number } | null;
}
export interface AppPartUse {
    /** systems.json id; null = rows no part is known for. */
    part: string | null;
    pages: number; aiCalls: number; aiFailed: number; errors: number; other: number;
    /** Shot warnings (kind 'action'): came or changed / cleared / paid with one open. */
    shotWarnings: number; shotFixed: number; shotWentAhead: number;
    /** A2 lines: a camera move that said it starts and ends on different people. Allowed, so a note, not a warning. */
    movesSaid: number;
    /** Newest first, at most TROUBLE_MAX of each kind (the counts above are the real totals). */
    trouble: AppTroubleLine[];
}
export interface AppUse { sessions: number; events: number; parts: AppPartUse[]; noPart: AppPartUse | null; notes: string[] }
export interface AppUseContext { ownerId: string; projectNames: ReadonlyMap<string, string>; showWords: (userId: string) => boolean }

/** A part's list stops here per kind; the page says "newest N of M". */
export const TROUBLE_MAX = 50;
const PART_IDS: ReadonlySet<string> = new Set(SYSTEMS.systems.map((s) => s.id));

/** The row's own part; a page row without a usable one → its section's part (only when that is one part). */
export function partOfRow(r: Pick<AppEventReadRow, 'kind' | 'name' | 'page' | 'part'>): string | null {
    if (r.part && PART_IDS.has(r.part)) return r.part;
    if (r.kind !== 'page') return null;
    const named = SECTIONS.filter((s) => s.name === r.name);
    const parts = new Set((named.length ? named : SECTIONS.filter((s) => s.page === r.page)).map((s) => s.part));
    const [only] = parts;
    return parts.size === 1 && PART_IDS.has(only) ? only : null;
}

/** PURE: rows → counts per part + the failed AI calls, errors and shot warnings behind them. Every row lands in exactly one bucket. */
export function appUse(rows: readonly AppEventReadRow[], ctx: AppUseContext): Omit<AppUse, 'notes'> {
    const by = new Map<string | null, AppPartUse>();
    const sorted = [...rows].sort((a, b) => Date.parse(b.client_at) - Date.parse(a.client_at)); // newest first
    for (const r of sorted) {
        const part = partOfRow(r);
        const u = by.get(part) ?? { part, pages: 0, aiCalls: 0, aiFailed: 0, errors: 0, other: 0, shotWarnings: 0, shotFixed: 0, shotWentAhead: 0, movesSaid: 0, trouble: [] };
        by.set(part, u);
        if (r.kind === 'page') { u.pages += 1; continue; }
        if (r.kind !== 'ai-call' && r.kind !== 'error' && r.kind !== 'action') { u.other += 1; continue; }
        let nth: number;
        if (r.kind === 'ai-call') {
            u.aiCalls += 1;
            if (r.level !== 'error') continue;
            nth = u.aiFailed += 1;
        } else if (r.kind === 'action') {
            // A timeline import line (detail.import) is not a shot warning: counted as other.
            if (r.imported || r.repaired) { u.other += 1; continue; }
            if (r.check === 'A2') { u.movesSaid += 1; continue; } // a said move is allowed: counted, never listed as trouble
            if (r.level === 'ok') u.shotFixed += 1; else if (r.level === 'question') u.shotWentAhead += 1; else u.shotWarnings += 1;
            nth = u.shotWarnings + u.shotFixed + u.shotWentAhead;
        } else nth = u.errors += 1;
        if (nth > TROUBLE_MAX) continue;
        u.trouble.push({
            id: r.id, kind: r.kind, at: r.client_at, who: whoLabel(r.user_id, ctx.ownerId),
            project: r.project_id ? ctx.projectNames.get(r.project_id) ?? NAME_NOT_SAVED : NO_PROJECT,
            text: (ctx.showWords(r.user_id) ? [r.name, r.error ?? r.more].filter(Boolean).join(': ') : TURN_WORDS_HIDDEN) + (r.kind === 'action' && r.level === 'ok' ? ' · fixed' : ''),
            ...(r.kind === 'action' ? { level: r.level } : {}),
            turn: r.ad_session_id && r.ad_turn ? { sessionId: r.ad_session_id, turn: r.ad_turn } : null,
        });
    }
    const noPart = by.get(null) ?? null;
    by.delete(null);
    return { sessions: new Set(rows.map((r) => r.session_id)).size, events: rows.length, parts: [...by.values()], noPart };
}

/** SERVER: the last `days` days of app records. Call ONLY after the owner check. Throws plain words on a failed read. */
export async function listAppUse(days: number, ownerId: string): Promise<AppUse> {
    const svc = ownerServiceClient();
    if ('error' in svc) throw new Error(svc.error);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    // ponytail: filters on client_at like the AD read; 034 has no index on it alone — add one when the table is big.
    const rows = await readAll<AppEventReadRow>(() => svc.sb.from('app_events')
        .select('id,user_id,session_id,ad_session_id,ad_turn,project_id,page,kind,name,part,level,client_at,error:detail->>error,more:detail->>more,check:detail->>check,imported:detail->>import,repaired:detail->>repair')
        .gte('client_at', since).order('client_at', { ascending: false }).order('id', { ascending: true }))
        .catch((e: Error) => {
            throw new Error(/app_events/.test(e.message) && /(does not exist|schema cache|Could not find)/i.test(e.message)
                ? 'The app record table is not set up in the StoryTown cloud yet (run supabase/migrations/034_app_events.sql).'
                : `The StoryTown cloud refused the read of app_events: ${e.message}`);
        });

    // The extras: a failed read keeps the numbers and says why. Words show for exactly who is recorded today
    // (fullRecordFor's rule: the owner, guests, research on); someone who switched research off → words hidden.
    const notes: string[] = [];
    const trouble = rows.filter((r) => r.kind === 'error' || r.kind === 'action' || (r.kind === 'ai-call' && r.level === 'error'));
    const users = [...new Set(trouble.map((r) => r.user_id))].filter((id) => id !== ownerId);
    const names = await readProjectNames(svc.sb, [...new Set(trouble.map((r) => r.project_id).filter((x): x is string => !!x))]);
    if ('error' in names) notes.push(`The project names could not be read: ${names.error}`);
    const research = await readResearch(svc.sb, users);
    if ('error' in research) notes.push(`The research switch could not be read (${research.error}); words of people with it on are hidden.`);
    const guests = new Set<string>();
    if (users.length) {
        const { data, error } = await svc.sb.from('guest_passes').select('user_id');
        if (error) notes.push(`The guest list could not be read (${error.message}); guests' words are hidden.`);
        for (const g of (data ?? []) as { user_id: string }[]) guests.add(g.user_id);
    }
    if (rows.length >= READ_MAX) notes.push(`Only the newest ${READ_MAX.toLocaleString('en-US')} app records of this range were counted.`);
    return {
        ...appUse(rows, {
            ownerId, projectNames: 'error' in names ? new Map() : names.map,
            showWords: (id) => id === ownerId || guests.has(id) || ('map' in research && research.map.get(id) === true),
        }),
        notes,
    };
}
