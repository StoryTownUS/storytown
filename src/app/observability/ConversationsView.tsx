/* ═══════════════════════════════════════════════════════════════
   ConversationsView — the Conversations tab of /observability (AD-O1c).
   PURE render: data in → plain text + numbers. No hooks, no fetch
   (ConversationsTab in ObservabilityClient owns those), so it renders
   headless in tests.
   OBS-READ (2026-12-01): readable headings (13px, normal case), tables with
   real row lines (`.obs-t`), lists in quiet cards, a thin line between chat
   turns, one font (no mono). No charts. Expand = a text button.
   ═══════════════════════════════════════════════════════════════ */

import type { ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Conversation, ConversationCall, ConversationLine, RecordedJob } from '@/lib/observability/conversations';
import type { FullRecordPart, PartRef } from '@/lib/assistant-director/ad-full-record';
import { money, PART_LABEL } from './ADReportView';
import { NAME_NOT_SAVED } from '@/lib/observability/people-shape';
import { callAnchor, turnAnchor } from '@/lib/observability/ad-struggles-shape';
import { LoadingLine } from '@/components/ui/loading-line';

const SENT_ORDER: FullRecordPart[] = ['voice', 'character', 'operations', 'storyCraft', 'language', 'rulesAndTools', 'memory', 'pageContext'];

const KIND_LABEL: Record<string, string> = {
    'session-start': 'Session started',
    'director-message': 'Director',
    'document-dropped': 'Document dropped',
    'ad-reply': 'AD',
    'tool-step': 'Step',
    approval: 'Approval',
    verdict: 'Verdict',
    'director-edit': 'Director edit',
    'system-edit': 'App edit (script read…)',
    'honesty-catch': 'Honesty catch',
};

const int = (n: number) => Math.round(n).toLocaleString('en-US');
/** OBS-2: a date + time in the VIEWER's own time zone (the browser's), e.g. "Nov 5, 2026, 06:30 AM". */
export const when = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

function Head({ children }: { children: ReactNode }) {
    return <h2 className="obs-card-title mt-6 mb-2">{children}</h2>;
}
function Small({ children }: { children: ReactNode }) {
    return <h4 className="mt-3 mb-1 text-[12px] font-medium obs-dim">{children}</h4>;
}
function Pre({ text, testId }: { text: string; testId?: string }) {
    return <pre data-testid={testId} className="mt-1 mb-2 max-h-[480px] overflow-auto whitespace-pre-wrap break-words obs-pre text-[12.5px] leading-[1.5] text-foreground/90">{text}</pre>;
}

/* ─── The list ─── */

export function ConversationList({ sessions, onOpen }: { sessions: ConversationLine[]; onOpen?: (sessionId: string) => void }) {
    if (sessions.length === 0) {
        return <p data-testid="conv-empty" className="text-[13px] text-muted-foreground">No recorded conversations in this range. Only your account and people who turned research on are recorded.</p>;
    }
    return (
        <Table data-testid="conv-list" className="obs-t">
            <TableHeader>
                <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Project</TableHead>
                    <TableHead>Who</TableHead>
                    <TableHead className="obs-num">Jobs</TableHead>
                    <TableHead className="obs-num">Calls</TableHead>
                    <TableHead className="obs-num">Cost</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {sessions.map((s) => (
                    <TableRow key={s.sessionId} data-testid="conv-row">
                        <TableCell>
                            <button type="button" className="hover:underline" onClick={() => onOpen?.(s.sessionId)}>{when(s.startedAt)}</button>
                        </TableCell>
                        <TableCell className="obs-dim">{s.projectId ?? '—'}</TableCell>
                        <TableCell>{s.who}</TableCell>
                        <TableCell className="obs-num">{int(s.jobs)}</TableCell>
                        <TableCell className="obs-num">{int(s.calls)}</TableCell>
                        <TableCell className="obs-num">{money(s.cost)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

/** The AD tab's link list: jobs that have a full record. */
export function RecordedJobsList({ jobs, onOpen }: { jobs: RecordedJob[]; onOpen?: (sessionId: string) => void }) {
    if (jobs.length === 0) return null;
    return (
        <section data-testid="recorded-jobs" className="obs-card">
            <h2 className="obs-card-title">Jobs with a full record</h2>
            <p className="obs-card-sub">The newest AD jobs whose every step was saved. Click a date to open that conversation.</p>
            <Table className="obs-t">
                <TableHeader>
                    <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Who</TableHead>
                        <TableHead className="obs-num">Calls</TableHead>
                        <TableHead className="obs-num">Cost</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {jobs.map((j) => (
                        <TableRow key={j.jobId}>
                            <TableCell>
                                {j.sessionId
                                    ? <button type="button" data-testid="recorded-job-link" className="hover:underline" onClick={() => onOpen?.(j.sessionId!)}>{when(j.at)}</button>
                                    : when(j.at)}
                            </TableCell>
                            <TableCell>{j.who}</TableCell>
                            <TableCell className="obs-num">{int(j.calls)}</TableCell>
                            <TableCell className="obs-num">{money(j.cost)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </section>
    );
}

/* ─── One conversation ─── */

export interface ExpandProps {
    /** Texts fetched so far, by hash. */
    texts: Record<string, string>;
    /** Which hashes are open (keyed `${callId}:${hash}` so the same part opens per call). */
    open: ReadonlySet<string>;
    onToggle?: (key: string, hash: string) => void;
    /** obs-buttons: why a part's text could not load, by hash (shown in place; Hide + Show tries again). */
    failed?: Record<string, string>;
}

function Expandable({ label, refOf, callId, x }: { label: string; refOf: PartRef; callId: string; x: ExpandProps }) {
    const key = `${callId}:${refOf.h}`;
    const isOpen = x.open.has(key);
    const text = x.texts[refOf.h];
    return (
        <div>
            <div className="flex items-baseline gap-3 text-[12px]">
                <span className="w-[140px] shrink-0">{label}</span>
                <span className="w-[90px] shrink-0 text-right tabular-nums text-muted-foreground">{int(refOf.n)} chars</span>
                <button type="button" data-testid="part-toggle" className="text-muted-foreground hover:text-foreground" onClick={() => x.onToggle?.(key, refOf.h)}>
                    {isOpen ? 'Hide' : 'Show'}
                </button>
            </div>
            {isOpen && (text !== undefined ? <Pre text={text} testId="part-text" />
                : x.failed?.[refOf.h] ? <p data-testid="part-failed" className="text-[12px] text-[#f3a3a3]">{x.failed[refOf.h]}</p>
                : <p className="text-[12px] text-muted-foreground"><LoadingLine /></p>)}
        </div>
    );
}

export function CallRecord({ call, x, here }: { call: ConversationCall; x: ExpandProps; here?: string | null }) {
    const sent = call.sent;
    const back = call.cameBack;
    const totalSent = sent
        ? SENT_ORDER.reduce((a, p) => a + (sent.parts?.[p]?.n ?? 0), 0) + (sent.messages ?? []).reduce((a, m) => a + m.ref.n, 0)
        : 0;
    const id = callAnchor(call.id);
    return (
        <div id={id} data-testid="call-record" data-here={here === id ? 'yes' : undefined} className={`mt-1 mb-3 ml-[122px] obs-call pl-3${here === id ? ' obs-turn--here' : ''}`}>
            <Small>What was sent · {int(totalSent)} chars{call.stepIndex != null ? ` · step ${call.stepIndex + 1}` : ''}</Small>
            {sent ? (
                <>
                    {SENT_ORDER.map((p) => {
                        const r = sent.parts?.[p];
                        return r ? <Expandable key={p} label={PART_LABEL[p]} refOf={r} callId={call.id} x={x} /> : null;
                    })}
                    {sent.pageContextOn && <p className="text-[11px] text-muted-foreground">Page context rode on the end of the latest message.</p>}
                    <Small>Messages · {int((sent.messages ?? []).length)}</Small>
                    {(sent.messages ?? []).map((m, i) => (
                        <Expandable key={`${i}-${m.ref.h}`} label={`${i + 1}. ${m.role === 'assistant' ? 'AD' : m.role === 'user' ? 'Director' : m.role}`} refOf={m.ref} callId={`${call.id}#${i}`} x={x} />
                    ))}
                    {sent.tools && (
                        <>
                            <Small>Tool list · {int(sent.tools.shown)} shown, {int(sent.tools.more)} more</Small>
                            <Expandable label="Tool names" refOf={sent.tools} callId={call.id} x={x} />
                        </>
                    )}
                </>
            ) : <p className="text-[12px] text-muted-foreground">Not recorded.</p>}
            <Small>What came back</Small>
            {back ? (
                <>
                    <p className="text-[12px] tabular-nums text-muted-foreground">
                        {back.usage?.model ?? back.usage?.provider ?? '—'} · in {int(back.usage?.inputTokens ?? 0)} · cached {int(back.usage?.cachedInputTokens ?? 0)} · out {int(back.usage?.outputTokens ?? 0)}
                        {back.usage?.finish ? ` · ${back.usage.finish}` : ''} · {call.cost == null ? 'cost —' : money(call.cost)}
                    </p>
                    <Pre text={back.text || '(empty answer)'} testId="came-back-text" />
                    {(back.toolCalls ?? []).map((t, i) => (
                        <p key={i} data-testid="came-back-tool" className="text-[12px]">
                            <span className="text-muted-foreground">Asked for </span>{t.tool ?? '(could not be read)'}{' '}
                            <span className="text-muted-foreground">{t.garbled ?? JSON.stringify(t.args ?? {})}</span>
                        </p>
                    ))}
                </>
            ) : <p className="text-[12px] text-muted-foreground">Not recorded.</p>}
        </div>
    );
}

function itemText(kind: string, p: Record<string, unknown>): string {
    switch (kind) {
        case 'director-message':
        case 'ad-reply':
            return str(p.text);
        case 'tool-step':
            return `${str(p.tool)} — ${str(p.status)}${p.message ? `: ${str(p.message)}` : ''}`;
        case 'approval':
            return `${str(p.tool)} — ${str(p.decision)}${p.question ? ` (${str(p.question)})` : ''}`;
        case 'verdict':
            return [str(p.verdict ?? p.value), str(p.why ?? p.note)].filter(Boolean).join(' — ') || JSON.stringify(p);
        case 'honesty-catch':
            return `${str(p.kind)}${p.reason ? ` — ${str(p.reason)}` : ''}`;
        case 'session-start':
            return str(p.reason);
        default:
            return JSON.stringify(p);
    }
}

/** `backLabel` (OBS-2): where "←" goes, e.g. "← The Long Night" when opened from a person's project. */
export function ConversationDetail({ conversation, x, onBack, backLabel, here }: { conversation: Conversation; x: ExpandProps; onBack?: () => void; backLabel?: string; here?: string | null }) {
    const c = conversation;
    // OBS-2: the project by NAME, never its id.
    const project = c.projectName?.trim() || (c.projectId ? NAME_NOT_SAVED : 'no project');
    return (
        <div data-testid="conv-detail" className="text-[13px]">
            <button type="button" className="mb-3 text-[12px] text-muted-foreground hover:text-foreground" onClick={() => onBack?.()}>{backLabel ?? '← All conversations'}</button>
            <div data-testid="conv-sum" className="obs-sum">
                <div><b className="text-[16px]">{project}</b>project</div>
                <div><b className="text-[16px]">{c.who}</b>who</div>
                <div><b className="text-[16px]">{when(c.startedAt)}</b>started</div>
                <div><b className="text-[16px]">{money(c.cost)}</b>cost</div>
            </div>
            <Head>The chat, in order</Head>
            {c.items.length === 0 && <p className="text-muted-foreground">No chat events were recorded for this session (only the model calls below).</p>}
            {c.items.map((it) => {
                // OBS-3: every turn has an id (`turn-<seq>`) so "Where the AD struggles" can open right here.
                const id = turnAnchor(it.seq);
                return (
                <div key={it.seq} id={id} data-testid="conv-item" data-kind={it.kind} data-here={here === id ? 'yes' : undefined} className={here === id ? 'obs-turn--here' : undefined}>
                    <div className="obs-turn-row flex gap-3 py-1.5">
                        <span className="w-[110px] shrink-0 pt-px text-[12px] font-medium obs-dim">{KIND_LABEL[it.kind] ?? it.kind}</span>
                        <span className="whitespace-pre-wrap break-words">{itemText(it.kind, it.payload)}</span>
                    </div>
                    {it.calls.map((call) => <CallRecord key={call.id} call={call} x={x} here={here} />)}
                </div>
                );
            })}
            {c.unmatchedCalls.length > 0 && (
                <>
                    <Head>Model calls with no AD reply in the chat</Head>
                    {c.unmatchedCalls.map((call) => <CallRecord key={call.id} call={call} x={x} here={here} />)}
                </>
            )}
        </div>
    );
}
