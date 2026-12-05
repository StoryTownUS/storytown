/* ═══════════════════════════════════════════════════════════════
   ADReportView — the AD tab of /observability (AD-O1b). PURE render:
   report in → plain text + numbers in tidy columns. No hooks, no state,
   no fetch (ObservabilityClient owns those), so it renders headless in tests.

   OBS-READ (owner 2026-12-01 "readable, not a blob of text"): a summary
   strip of big numbers on top (the Models tab's look), each section a quiet
   card with a readable title + one plain line, tables with real row lines,
   share bars (the biggest part in gold). No charts, no switches. The wide
   "By page" table scrolls inside its own box, first column pinned.
   ═══════════════════════════════════════════════════════════════ */

import type { ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { ADReport } from '@/lib/observability/ad-report';
import type { ADPromptPart } from '@/lib/assistant-director/ad-metrics';

/** Plain film words for each prompt part (the order is the send order). */
export const PART_LABEL: Record<ADPromptPart, string> = {
    voice: 'Voice',
    character: 'Personality',
    operations: 'Operations',
    storyCraft: 'Story craft',
    language: 'Language',
    rulesAndTools: 'Rules + tools',
    memory: 'Memory',
    summary: 'Older chat summary',
    history: 'Chat history',
    pageContext: 'Page context',
};
/** Short column heads for the per-page table. */
const PART_SHORT: Record<ADPromptPart, string> = {
    voice: 'Voice', character: 'Pers.', operations: 'Ops', storyCraft: 'Craft', language: 'Lang.',
    rulesAndTools: 'Rules+tools', memory: 'Memory', summary: 'Summary', history: 'History', pageContext: 'Page',
};

const int = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (n: number) => `${(n * 100).toFixed(n > 0 && n < 0.1 ? 1 : 0)}%`;
const opt = (n: number | null, f: (x: number) => string) => (n == null ? '—' : f(n));
const one = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
export function money(n: number): string {
    if (n === 0) return '$0';
    if (Math.abs(n) < 1) return `$${n.toFixed(4)}`;
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function duration(ms: number): string {
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s} s`;
    return `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, '0')} s`;
}

export function Section({ title, sub, children, testId }: { title: string; sub?: string; children: ReactNode; testId?: string }) {
    return (
        <section className="obs-card" data-testid={testId}>
            <h2 className="obs-card-title">{title}</h2>
            {sub ? <p className="obs-card-sub">{sub}</p> : <div className="mb-3" />}
            {children}
        </section>
    );
}

/** One small heading inside a section. */
function Sub({ children }: { children: ReactNode }) {
    return <h3 className="obs-h3">{children}</h3>;
}

/** Label · value lines, two tidy columns with a thin line under each row. */
export function Lines({ rows }: { rows: [string, ReactNode][] }) {
    return (
        <dl className="obs-kv">
            {rows.map(([k, v]) => (
                <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                </div>
            ))}
        </dl>
    );
}

/** OBS-READ: a thin share bar (0..1) next to a number; `top` = the biggest part (gold). */
export function Bar({ of, top, bad }: { of: number; top?: boolean; bad?: boolean }) {
    const w = Math.max(0, Math.min(1, of)) * 100;
    return <span className={`obs-bar${top ? ' obs-bar--top' : ''}${bad ? ' obs-bar--bad' : ''}`} aria-hidden="true"><i style={{ width: `${w}%` }} /></span>;
}

/** `text` = every column is words (left-aligned), not numbers. OBS-READ options (look only): `total` = the last row
 *  is a totals row (set apart); `topRow` = this row is the biggest (gold name); `keyCol` = the column that matters
 *  (gold), the other number columns muted; `wide` = scrolls sideways with its first column pinned. */
export function Grid({ heads, rows, firstWide, text, total, topRow, keyCol, wide }: {
    heads: string[]; rows: ReactNode[][]; firstWide?: boolean; text?: boolean;
    total?: boolean; topRow?: number; keyCol?: number; wide?: boolean;
}) {
    const colClass = (i: number) => {
        if (i === 0) return firstWide ? 'pr-8' : '';
        const base = text ? '' : 'obs-num';
        if (keyCol == null || i < 3) return base;
        return `${base} ${i === keyCol ? 'obs-col-key' : 'obs-col-mute'}`;
    };
    return (
        <Table className={`obs-t w-auto${wide ? ' obs-t--wide' : ''}`}>
            <TableHeader>
                <TableRow>
                    {heads.map((h, i) => <TableHead key={`${i}-${h}`} className={colClass(i)}>{h}</TableHead>)}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((r, ri) => (
                    <TableRow key={`${typeof r[0] === 'string' || typeof r[0] === 'number' ? r[0] : ''}-${ri}`} className={total && ri === rows.length - 1 ? 'obs-total' : ri === topRow ? 'obs-top' : undefined}>
                        {r.map((v, i) => <TableCell key={i} className={colClass(i)}>{v}</TableCell>)}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

export function Quiet({ children }: { children: ReactNode }) {
    return <p className="obs-quiet">{children}</p>;
}

/** The biggest value's index (−1 when empty / all zero). */
const topIndex = (xs: number[]) => xs.reduce((best, x, i) => (x > 0 && (best < 0 || x > xs[best]) ? i : best), -1);

export function ADReportView({ report: r }: { report: ADReport }) {
    const { size, cost, jobs, quality } = r;
    const saved = cost.fullPrice - cost.fullPriceAfterCache;
    const partTop = topIndex(size.parts.map((p) => p.share));
    const topPart = partTop >= 0 ? size.parts[partTop].part : null;
    const modelTop = topIndex(cost.byModel.map((m) => m.afterCache));
    const dayMax = Math.max(0, ...cost.days.map((d) => d.afterCache));
    return (
        <div className="text-[13px]">
            <div data-testid="ad-report-sum" className="obs-sum">
                <div><b>{int(r.people)}</b>{r.people === 1 ? 'person' : 'people'}</div>
                <div><b>{int(size.calls)}</b>model {size.calls === 1 ? 'call' : 'calls'}</div>
                <div><b>{int(jobs.count)}</b>{jobs.count === 1 ? 'job' : 'jobs'}</div>
                <div><b>{money(cost.afterCache)}</b>cost</div>
                <div><b>{int(size.avgPromptTokens)}</b>tokens in per call</div>
            </div>
            {(r.skippedRows > 0 || r.truncated) && (
                <p className="obs-warn mb-4 text-[12px]">
                    {r.skippedRows > 0 ? `${int(r.skippedRows)} rows left out (not in the allowed shape)` : ''}
                    {r.skippedRows > 0 && r.truncated ? ' · ' : ''}
                    {r.truncated ? `only the newest ${int(r.rowsRead)} rows were read` : ''}
                </p>
            )}

            <Section title="Size" sub="How big each AD message is, and which part takes the room.">
                {size.calls === 0 ? <Quiet>No model calls in this range.</Quiet> : (
                    <>
                        <Lines rows={[
                            ['Input tokens per call', int(size.avgPromptTokens)],
                            ['of which from the cache', `${int(size.avgCachedTokens)} (${pct(size.avgPromptTokens > 0 ? size.avgCachedTokens / size.avgPromptTokens : 0)})`],
                            ['Output tokens per call', int(size.avgOutputTokens)],
                            ['Characters sent per call', int(size.avgTotalChars)],
                        ]} />
                        <Sub>By part, per call (tokens are the part&apos;s share of the input)</Sub>
                        <Grid
                            firstWide
                            total
                            topRow={partTop}
                            heads={['Part', 'Tokens', 'Characters', 'Share']}
                            rows={[
                                ...size.parts.map((p, i) => [PART_LABEL[p.part], int(p.avgTokens), int(p.avgChars), <>{pct(p.share)}<Bar of={p.share} top={i === partTop} /></>]),
                                ['Total', int(size.avgPromptTokens), int(size.avgTotalChars), size.avgPromptTokens > 0 ? '100%' : '0%'],
                            ]}
                        />
                        <Sub>By page, tokens per call</Sub>
                        <Grid
                            wide
                            keyCol={topPart ? 3 + size.parts.findIndex((p) => p.part === topPart) : undefined}
                            heads={['Page', 'Calls', 'Tokens', ...size.parts.map((p) => PART_SHORT[p.part])]}
                            rows={size.byPage.map((p) => [p.page, int(p.calls), int(p.avgPromptTokens), ...size.parts.map((x) => int(p.parts[x.part]))])}
                        />
                    </>
                )}
            </Section>

            <Section title="Cost" sub="What the AD's model calls cost, and how much the cache saved.">
                {cost.calls === 0 ? <Quiet>No model calls in this range.</Quiet> : (
                    <>
                        <Lines rows={[
                            ['Total, after cache', money(cost.afterCache)],
                            ['Per model call', opt(cost.perCall, money)],
                            ['Per job', opt(cost.perJob, money)],
                            ['Per day', money(cost.perDay)],
                        ]} />
                        <Sub>Full price vs after cache</Sub>
                        <Lines rows={[
                            ['Full price (no cache)', money(cost.fullPrice)],
                            ['After cache', money(cost.fullPriceAfterCache)],
                            ['Saved by the cache', <span key="s" className="obs-st--ok">{money(saved)}{cost.fullPrice > 0 ? ` (${pct(saved / cost.fullPrice)})` : ''}</span>],
                            ...(cost.unpricedCalls > 0 ? [['Calls with no price to compare', <span key="u" className="obs-warn">{int(cost.unpricedCalls)}</span>] as [string, ReactNode]] : []),
                        ]} />
                        <Sub>By model</Sub>
                        <Grid
                            firstWide
                            topRow={modelTop}
                            heads={['Model', 'Calls', 'After cache', 'Per call', 'Full price', 'Tokens per call', 'From cache']}
                            rows={cost.byModel.map((m) => [m.model, int(m.calls), money(m.afterCache), opt(m.perCall, money), opt(m.fullPrice, money), int(m.avgPromptTokens), pct(m.cachedShare)])}
                        />
                        <Sub>By day (UTC)</Sub>
                        <Grid heads={['Day', 'Calls', 'After cache']} rows={cost.days.map((d) => [d.day, int(d.calls), <>{money(d.afterCache)}<Bar of={dayMax > 0 ? d.afterCache / dayMax : 0} /></>])} />
                    </>
                )}
            </Section>

            {/* OBS-FLUID: the three short sections sit side by side when the window has room, stack when narrow. */}
            <div className="obs-card-row">
            <Section title="Jobs" sub="The jobs the AD ran: how long, how many steps, and how they ended.">
                {jobs.count === 0 ? <Quiet>No finished jobs in this range.</Quiet> : (
                    <>
                        <Lines rows={[
                            ['Jobs', int(jobs.count)],
                            ['Steps per job', one(jobs.avgSteps)],
                            ['Time per job', duration(jobs.avgDurationMs)],
                            ['Approvals asked', int(jobs.approvalsAsked)],
                            ['Approvals declined', int(jobs.approvalsDeclined)],
                            ['Left waiting on a question', int(jobs.leftWaiting)],
                        ]} />
                        <Sub>How they ended</Sub>
                        <Lines rows={[
                            ['Done', <span key="d" className="obs-st obs-st--ok"><i className="mx-dot" />{int(jobs.outcomes.done)}</span>],
                            ['Stopped by the director', <span key="s" className="obs-st obs-st--nc"><i className="mx-dot" />{int(jobs.outcomes.stopped)}</span>],
                            ['Error', <span key="e" className={`obs-st ${jobs.outcomes.error > 0 ? 'obs-st--bad' : 'obs-st--nc'}`}><i className="mx-dot" />{int(jobs.outcomes.error)}</span>],
                            ['Brake (the app stopped it)', <span key="b" className={`obs-st ${jobs.outcomes.brake > 0 ? 'obs-st--nt' : 'obs-st--nc'}`}><i className="mx-dot" />{int(jobs.outcomes.brake)}</span>],
                        ]} />
                    </>
                )}
            </Section>

            <Section title="Quality" sub="Honesty catches (the AD about to say something untrue) and how often the director has to ask again.">
                <Lines rows={[
                    ['Honesty catches per 100 jobs', opt(quality.catchesPer100Jobs, one)],
                    ['Good', int(quality.verdicts.good)],
                    ['Not right', int(quality.verdicts.notRight)],
                    ['Repeats per 100 director messages', opt(quality.repeatsPer100Messages, one)],
                ]} />
                {quality.byRule.length > 0 && (
                    <>
                        <Sub>Honesty catches by rule</Sub>
                        <Grid firstWide heads={['Rule', 'Catches', 'Per 100 jobs']} rows={quality.byRule.map((q) => [q.rule, int(q.count), opt(q.per100Jobs, one)])} />
                    </>
                )}
                {quality.repeatsByMatch.length > 0 && (
                    <>
                        <Sub>Repeats by phrase</Sub>
                        <Grid firstWide heads={['Phrase', 'Times']} rows={quality.repeatsByMatch.map((q) => [q.match, int(q.count)])} />
                    </>
                )}
            </Section>

            <Section title="Memory" sub="What the AD has saved to remember between conversations.">
                {r.memory.rows === 0 ? <Quiet>No memory yet</Quiet> : <Lines rows={[['Memory events', int(r.memory.rows)]]} />}
            </Section>
            </div>
        </div>
    );
}
