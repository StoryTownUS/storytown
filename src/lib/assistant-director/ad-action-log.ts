/**
 * AD ACTION LOG (owner's honesty list #4 + #5): a REAL numbered record of every AD action, for
 * every user — not chat text, not only for recorded accounts. Each entry:
 *   id (A1, A2… this session) · move (the director message it served = intent) · tool · target ids ·
 *   params · result (done / failed / waiting for an ask) · how it was VERIFIED · failure type ·
 *   undone? · time.
 * The AD reads it with the look-only tool `readActionLog`, so "what did I do?" is answered from the
 * record, not from memory. Kept in memory for this session (last 200); cleared on reload — the
 * opt-in research recorder (ad-recorder.ts) is the durable copy.
 */
import type { ADErrorKind } from './ad-errors';
import type { ADTool } from './ad-types';
import { currentProjectId } from '@/stores/ad-budget-store';

export type ADVerification =
    | 'look-only'        // read the app, changed nothing
    | 'change-checked'   // the app was re-read and the change is there (ad-change-check CONFIRMS)
    | 'media-checked'    // the made file exists and landed in the right place (ad-landing-check)
    | 'self-checked'     // the tool checks its own result inside
    | 'not-checked-yet'  // a named gap — trusted, NOT verified
    | 'failed-check';    // the check ran and the change was NOT there

export interface ADActionEntry {
    id: string;
    n: number;
    move: number | null;
    intent: string | null;
    tool: string;
    label: string;
    targets: Record<string, string>;
    params: Record<string, unknown>;
    status: 'done' | 'failed' | 'waiting-for-ok';
    message: string;
    verification: ADVerification | null;
    errorKind?: ADErrorKind;
    undone: boolean;
    at: string;
    projectId: string | null;
}

const MAX = 200;
const entries: ADActionEntry[] = [];
const intents = new Map<number, string>();
let n = 0;

export function noteMoveIntent(move: number, intent: string): void {
    intents.set(move, intent.slice(0, 300));
    if (intents.size > 100) intents.delete(intents.keys().next().value as number);
}

/** Target ids in the call: any arg named *Id / *Ids / id (identity by id, never position). */
export function targetsOf(args: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(args ?? {})) {
        if (!/(^id$|Id$|Ids$)/.test(k)) continue;
        out[k] = Array.isArray(v) ? v.map(String).join(',') : String(v);
    }
    return out;
}

export function logADAction(e: Omit<ADActionEntry, 'id' | 'n' | 'intent' | 'undone' | 'at'>): ADActionEntry {
    n += 1;
    const entry: ADActionEntry = {
        ...e, id: `A${n}`, n, intent: e.move != null ? intents.get(e.move) ?? null : null,
        undone: false, at: new Date().toISOString(),
    };
    entries.push(entry);
    while (entries.length > MAX) entries.shift();
    return entry;
}

/** Ctrl+Z took a whole move back: mark its changes undone (the record never pretends they stand). */
export function markMoveUndone(move: number | undefined | null): string[] {
    if (move == null) return [];
    const hit = entries.filter((e) => e.move === move && e.status === 'done' && e.verification !== 'look-only');
    for (const e of hit) e.undone = true;
    return hit.map((e) => e.id);
}

export function readADActionLog(opts: { last?: number; projectId?: string | null } = {}): ADActionEntry[] {
    const pool = opts.projectId === undefined ? entries : entries.filter((e) => e.projectId === opts.projectId);
    return pool.slice(-(opts.last ?? 20));
}

/** One plain line per action (what the AD sees). */
export function actionLine(e: ADActionEntry): string {
    const tgt = Object.entries(e.targets).map(([k, v]) => `${k}=${v}`).join(' ');
    const state = e.status === 'done' ? (e.undone ? 'done, then UNDONE by Ctrl+Z' : 'done') : e.status === 'failed' ? `FAILED (${e.errorKind ?? 'tool-failed'})` : 'waiting for the director\'s OK';
    return `${e.id} · ${e.label}${tgt ? ` [${tgt}]` : ''} · ${state} · verified: ${e.verification ?? 'n/a'} · ${e.message}`;
}

/** Tests only. */
export function __resetADActionLog(): void { entries.length = 0; intents.clear(); n = 0; }

/* ─── readActionLog — the AD's look at its OWN record (look-only, free) ─── */

export const readActionLog: ADTool = {
    key: 'readActionLog',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'Read my action record',
    description:
        'Read the numbered record of what YOU (the AD) actually did in this project this session: each action\'s id (A1, A2…), ' +
        'tool, target ids, whether it worked or FAILED (and why), how it was verified, and whether Ctrl+Z undid it. ' +
        'Read-only and free. Use it before telling the director what you did or didn\'t do — answer from the record, never from memory. ' +
        'Optional: last (how many, default 20).',
    classification: 'reversible',
    params: [{ id: 'last', type: 'number', required: false, description: 'How many of the newest actions (default 20, max 100).' }],
    run: (args) => {
        const last = Math.min(100, Math.max(1, Number(args?.last) || 20));
        const list = readADActionLog({ last, projectId: currentProjectId() });
        if (!list.length) return { ok: true, message: 'No actions recorded in this project this session (the record starts fresh on reload).', data: { actions: [] } };
        return {
            ok: true,
            message: `${list.length} action(s) on record:\n${list.map(actionLine).join('\n')}`,
            data: { actions: list.map((e) => ({ id: e.id, tool: e.tool, targets: e.targets, status: e.status, verification: e.verification, errorKind: e.errorKind, undone: e.undone, at: e.at })) },
        };
    },
};
