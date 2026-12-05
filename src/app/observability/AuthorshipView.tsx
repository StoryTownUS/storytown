'use client';

/* ═══════════════════════════════════════════════════════════════
   AuthorshipView (obs-authorship, owner GO 2026-11-21) — the Authorship tab: the owner's READ-ONLY view of our
   proof-of-authorship ledger. `AuthorshipReportView` = PURE render (headless in tests); `AuthorshipView` = one fetch
   of GET /api/observability/authorship (owner-only; 404 = not the owner). Counts + times only — the route never
   sends content, salts or fingerprints. Same look as the AD tab (its Section / Lines / Grid / Quiet).
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useState } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type { AuthorshipReport, ServerCheck, Windows } from '@/lib/observability/authorship-report';
import { Grid, Lines, Quiet, Section, duration } from './ADReportView';
import { when } from './ConversationsView';
import { LoadingLine } from '@/components/ui/loading-line';

export interface AuthorshipAnswer extends AuthorshipReport {
    missing: { table: string; migration: string }[];
    failureSource: string;
    notes: string[];
    /** Absent from an older server → shown as "not reported". */
    serverCheck?: ServerCheck;
}

/** One loud line: never a silent "fine" when the server check never ran or isn't set up. */
export function ServerCheckLine({ c }: { c: ServerCheck | undefined }) {
    if (!c) return <p className={ERR}>Server check: not reported by this server.</p>;
    if (c.error) return <p className={ERR}>Server check: its run log couldn't be read: {c.error}</p>;
    if (!c.set) return <p className={ERR}>Server check not set up: add CRON_SECRET on Vercel. Stamps are only upgraded when an author reopens the project.</p>;
    if (c.missing) return <p className={ERR}>Server check: its run log is not set up (run supabase/migrations/030_authorship_stamp_runs.sql).</p>;
    if (!c.last) return <p style={{ color: 'var(--mx-amber)' }}>Server check: has never run yet.</p>;
    const l = c.last;
    return (
        <div>
            <p style={Date.now() - Date.parse(l.ran_at) > 2 * 86_400_000 ? { color: 'var(--mx-amber)' } : undefined}>
                Last server check: {when(l.ran_at)} ({l.by}) · {int(l.confirmed)} confirmed · {int(l.waiting)} still waiting · {int(l.checked)} checked
                {l.left_over ? ` · ${int(l.left_over)} left for the next run` : ''}
                {l.errors ? <span className={ERR}> · {int(l.errors)} calendar errors</span> : ''}
            </p>
            {l.error_notes.length > 0 && <ul className={`mt-1 text-[12px] ${ERR}`}>{l.error_notes.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
    );
}

const ERR = 'text-[#f3a3a3]';
const int = (n: number) => n.toLocaleString('en-US');
const waited = (ms: number) => (ms >= 86_400_000 ? `${Math.floor(ms / 86_400_000)} d ${Math.floor((ms % 86_400_000) / 3_600_000)} h` : ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h ${Math.floor((ms % 3_600_000) / 60_000)} m` : duration(ms));

export function AuthorshipReportView({ r }: { r: AuthorshipAnswer }) {
    const gone = new Set(r.missing.map((m) => m.table));
    const fp = gone.has('authorship_fingerprints'), ch = gone.has('authorship_chains'), wi = gone.has('authorship_witnesses');
    const row = (label: string, w: Windows, off: boolean): (string | number)[] => off ? [label, '—', '—', '—'] : [label, int(w.day), int(w.week), int(w.all)];
    const t = r.totals;
    const waitingLate = r.stamps.waitingList.some((x) => x.late);
    return (
        <div className="text-[13px]">
            <div data-testid="authorship-sum" className="obs-sum">
                <div><b>{fp && ch && wi ? '—' : int(t.authors.all)}</b>authors</div>
                <div><b>{fp ? '—' : int(t.entries.all)}</b>entries logged</div>
                <div><b>{ch ? '—' : int(t.seals.all)}</b>seals</div>
                <div className={ch ? '' : 'obs-sum--ok'}><b>{ch ? '—' : int(r.stamps.confirmed)}</b>in Bitcoin</div>
                <div className={!ch && waitingLate ? 'obs-sum--nt' : ''}><b>{ch ? '—' : int(r.stamps.waiting)}</b>still waiting</div>
                <div className={r.problems.length > 0 ? 'obs-sum--bad' : 'obs-sum--dim'}><b>{int(r.problems.length)}</b>failures</div>
            </div>
            {r.missing.length > 0 && (
                <div className="mb-6">
                    {r.missing.map((m) => (
                        <p key={m.table} className={ERR}>Table {m.table} is not set up in the StoryTown cloud (run supabase/migrations/{m.migration}). Its numbers show as —.</p>
                    ))}
                </div>
            )}
            {r.notes.map((n) => <p key={n} className="mb-2 text-muted-foreground">{n}</p>)}

            <Section title="Totals" sub="How many authors use the ledger, and what it recorded.">
                <Grid firstWide heads={['', 'Last 24 h', 'Last 7 days', 'All time']} rows={[
                    row('Authors using it', t.authors, fp && ch && wi),
                    row('Chains', t.chains, fp && ch),
                    row('Entries logged (fingerprints)', t.entries, fp),
                    row('Seals', t.seals, ch),
                    row('Witnesses signed', t.witnesses, wi),
                ]} />
            </Section>

            <Section title="Bitcoin stamps (OpenTimestamps)" sub="Each seal is sent to Bitcoin as public proof of its date; confirming usually takes hours, not days.">
                {ch ? <Quiet>Not readable: authorship_chains is not set up.</Quiet> : (
                    <>
                        <div className="mb-3"><ServerCheckLine c={r.serverCheck} /></div>
                        <Lines rows={[
                            ['Confirmed in Bitcoin', int(r.stamps.confirmed)],
                            ['Still waiting', int(r.stamps.waiting)],
                            ['Seals not sent to Bitcoin yet', int(r.stamps.notSent)],
                        ]} />
                        {r.stamps.waitingList.length > 0 && (
                            <ul className="obs-lines mt-3 tabular-nums">
                                {r.stamps.waitingList.map((s) => (
                                    <li key={`${s.chain}-${s.seal}-${s.author}`} style={s.late ? { color: 'var(--mx-amber)' } : undefined}>
                                        {s.author} · chain {s.chain} · seal {s.seal} · sealed {when(s.sealedAt)} · waiting {waited(s.waitingMs)}{s.late ? ' (over 24 h)' : ''}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}
            </Section>

            <Section title="Newest 50 ledger events" sub="The latest things written to the ledger, newest first.">
                {r.events.length === 0 ? <Quiet>No ledger events recorded yet.</Quiet> : (
                    <Grid firstWide text heads={['Time', 'Author', 'Chain', 'Kind']} rows={r.events.map((e) => [
                        e.by ? `by ${when(e.at)}` : when(e.at), e.author, e.chain, e.kind,
                    ])} />
                )}
            </Section>

            <Section title="Failures" sub="Anything that went wrong while recording or stamping.">
                {r.problems.length === 0
                    ? <Quiet>No failures recorded.</Quiet>
                    : r.problems.map((f) => <p key={f} className={ERR}>{f}</p>)}
                <p className="mt-2 text-[12px] text-muted-foreground">{r.failureSource}</p>
            </Section>
        </div>
    );
}

type Load = { s: 'loading' } | { s: 'error'; error: string } | { s: 'ready'; r: AuthorshipAnswer };

export function AuthorshipView() {
    const [st, setSt] = useState<Load>({ s: 'loading' });
    useEffect(() => {
        let live = true;
        (async () => {
            try {
                const res = await fetch('/api/observability/authorship', { headers: await getAuthHeaders(), cache: 'no-store' });
                const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & Partial<AuthorshipAnswer>) | null;
                if (!live) return;
                if (res.status === 404) setSt({ s: 'error', error: 'Only the owner can see this.' });
                else if (!res.ok || !body?.ok) setSt({ s: 'error', error: body?.error ?? `The authorship report could not load (the server answered ${res.status}).` });
                else setSt({ s: 'ready', r: body as AuthorshipAnswer });
            } catch (e) {
                if (live) setSt({ s: 'error', error: `The authorship report could not load: ${e instanceof Error ? e.message : String(e)}` });
            }
        })();
        return () => { live = false; };
    }, []);
    if (st.s === 'loading') return <p className="text-[13px] text-muted-foreground"><LoadingLine /></p>;
    if (st.s === 'error') return <p className={`text-[13px] ${ERR}`}>{st.error}</p>;
    return <AuthorshipReportView r={st.r} />;
}
