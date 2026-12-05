'use client';

/* xray-app-events (X-Ray step 2b): the app's own records (app_events) in the X-Ray — one line per part, and the
   failed AI calls / errors behind it. A row that happened inside an AD turn opens that turn in the Run map. */

import { useState } from 'react';
import s from './xray.module.css';
import type { AppPartUse, AppTroubleLine } from '@/lib/observability/app-events-read';
import { when } from '@/app/observability/ConversationsView';

export const NO_APP_RECORDS = 'No app records in this range yet (recording started Dec 2)';
const RED = 'text-[#f3a3a3]';
type OpenTurn = (sessionId: string, turn: number) => void;

const shotLines = (u: AppPartUse) => u.shotWarnings + u.shotFixed + u.shotWentAhead;
const rowRed = (r: AppTroubleLine) => (r.level === 'ok' || r.level === 'question' ? '' : RED);

export function AppLine({ u, events }: { u: AppPartUse | null; events: number }) {
    if (!events) return <>{NO_APP_RECORDS}</>;
    if (!u) return <>No app records for this part in this range</>;
    return (
        <>
            Pages opened <b>{u.pages}</b> · AI calls <b>{u.aiCalls}</b> (<b className={u.aiFailed ? RED : undefined}>{u.aiFailed}</b> failed) · Errors <b className={u.errors ? RED : undefined}>{u.errors}</b>
            {shotLines(u) > 0 && <> · Shot warnings <b className={u.shotWarnings ? RED : undefined}>{u.shotWarnings}</b> ({u.shotFixed} fixed, {u.shotWentAhead} went ahead)</>}
            {u.movesSaid > 0 && <> · Camera moves said <b>{u.movesSaid}</b></>}
            {u.other > 0 && <> · Other records <b>{u.other}</b></>}
        </>
    );
}

function Rows({ rows, total, onOpenTurn }: { rows: AppTroubleLine[]; total: number; onOpenTurn?: OpenTurn }) {
    return (
        <>
            <ul className={s.list} data-testid="xray-app-rows">
                {rows.map((r) => (
                    <li key={r.id}>
                        <div>{when(r.at)} · {r.who} · {r.project}</div>
                        {r.turn && onOpenTurn
                            ? <button type="button" className={`${s.adReason} ${rowRed(r)}`} title="Open this turn in the Run map" onClick={() => onOpenTurn(r.turn!.sessionId, r.turn!.turn)}>{r.text}</button>
                            : <span className={rowRed(r)}>{r.text}</span>}
                    </li>
                ))}
            </ul>
            {rows.length < total && <div className={s.hint}>The newest {rows.length} of {total}.</div>}
        </>
    );
}

/** "3 failed AI calls" / "2 errors" / "4 shot warning lines" buttons: a click lists those rows. */
export function AppTrouble({ u, onOpenTurn }: { u: AppPartUse | null; onOpenTurn?: OpenTurn }) {
    const [open, setOpen] = useState<AppTroubleLine['kind'] | null>(null);
    if (!u) return null;
    const groups = ([
        ['ai-call', u.aiFailed, `failed AI call${u.aiFailed === 1 ? '' : 's'}`],
        ['error', u.errors, `error${u.errors === 1 ? '' : 's'}`],
        ['action', shotLines(u), `shot warning line${shotLines(u) === 1 ? '' : 's'}`],
    ] as const).filter(([, n]) => n > 0);
    return (
        <>
            {groups.map(([kind, n, word]) => (
                <div key={kind}>
                    <button type="button" className={`${s.adReason} ${RED}`} aria-expanded={open === kind} data-xray-app-open={kind} onClick={() => setOpen((k) => (k === kind ? null : kind))}>
                        {open === kind ? 'Hide' : 'Show'} {n} {word}
                    </button>
                    {open === kind && <Rows rows={u.trouble.filter((r) => r.kind === kind)} total={n} onOpenTurn={onOpenTurn} />}
                </div>
            ))}
        </>
    );
}

/** Records no part is known for (every Bell error today): the count and the latest 5 texts, so nothing is hidden. */
export function AppNoPart({ u, onOpenTurn }: { u: AppPartUse; onOpenTurn?: OpenTurn }) {
    const [all, setAll] = useState(false);
    const errors = u.trouble.filter((r) => r.kind === 'error');
    const rest = [u.pages && `Pages opened ${u.pages}`, u.aiCalls && `AI calls ${u.aiCalls} (${u.aiFailed} failed)`, u.other && `Other records ${u.other}`].filter(Boolean);
    return (
        <div className="mb-2 text-[12px]" data-testid="xray-app-nopart">
            {u.errors > 0 && (
                <>
                    <div className={s.empty}>Errors (no part): <b className={RED}>{u.errors}</b></div>
                    <Rows rows={all ? errors : errors.slice(0, 5)} total={u.errors} onOpenTurn={onOpenTurn} />
                    {errors.length > 5 && <button type="button" className={s.adReason} onClick={() => setAll((v) => !v)}>{all ? 'Show the latest 5' : `Show ${errors.length}`}</button>}
                </>
            )}
            {rest.length > 0 && <div className={s.empty}>Not mapped to a part yet: {rest.join(' · ')}</div>}
            {(u.aiFailed > 0 || shotLines(u) > 0) && <AppTrouble u={{ ...u, errors: 0 }} onOpenTurn={onOpenTurn} />}
        </div>
    );
}
