/* ═══════════════════════════════════════════════════════════════
   ADReportView — the AD tab of /observability (AD-O1b). PURE render:
   report in → plain text + numbers in tidy columns. No hooks, no state,
   no fetch (ObservabilityClient owns those), so it renders headless in tests.

   Owner's minimal rule (DaVinci): small dim UPPERCASE headers, right-aligned
   tabular numbers, no boxes, no bars, no charts, no switches. Fits a 15"
   laptop without sideways scroll (widest table = 12 narrow columns).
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

export function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="mb-8">
            <h2 className="mb-2 text-[10px] font-medium uppercase tracking-[0.05em] text-muted-foreground">{title}</h2>
            {children}
        </section>
    );
}

/** One small heading inside a section. */
function Sub({ children }: { children: ReactNode }) {
    return <h3 className="mt-4 mb-1 text-[11px] text-muted-foreground">{children}</h3>;
}

/** Label · value lines, two tidy columns. */
export function Lines({ rows }: { rows: [string, ReactNode][] }) {
    return (
        <dl className="grid w-fit grid-cols-[auto_auto] gap-x-8 gap-y-0.5 text-[13px]">
            {rows.map(([k, v]) => (
                <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right tabular-nums">{v}</dd>
                </div>
            ))}
        </dl>
    );
}

const plainRow = 'border-0 hover:bg-transparent';
const head = 'h-6 px-2 py-0 text-[11px] font-normal';
const cell = 'px-2 py-0.5 text-[13px]';
const numHead = `${head} text-right`;
const numCell = `${cell} text-right tabular-nums`;

/** `text` = every column is words (left-aligned), not numbers. */
export function Grid({ heads, rows, firstWide, text }: { heads: string[]; rows: (string | number)[][]; firstWide?: boolean; text?: boolean }) {
    return (
        <Table className="w-auto">
            <TableHeader className="[&_tr]:border-b-0">
                <TableRow className={plainRow}>
                    {heads.map((h, i) => <TableHead key={`${i}-${h}`} className={i === 0 ? `${head} ${firstWide ? 'pr-8' : ''}` : text ? head : numHead}>{h}</TableHead>)}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((r, ri) => (
                    <TableRow key={`${String(r[0])}-${ri}`} className={plainRow}>
                        {r.map((v, i) => <TableCell key={i} className={i === 0 ? `${cell} ${firstWide ? 'pr-8' : ''}` : text ? cell : numCell}>{v}</TableCell>)}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

export function Quiet({ children }: { children: ReactNode }) {
    return <p className="text-[13px] text-muted-foreground">{children}</p>;
}

export function ADReportView({ report: r }: { report: ADReport }) {
    const { size, cost, jobs, quality } = r;
    const saved = cost.fullPrice - cost.fullPriceAfterCache;
    return (
        <div className="text-[13px]">
            <p className="mb-6 text-[13px] text-muted-foreground tabular-nums">
                {int(r.people)} {r.people === 1 ? 'person' : 'people'} · {int(size.calls)} model {size.calls === 1 ? 'call' : 'calls'} · {int(jobs.count)} {jobs.count === 1 ? 'job' : 'jobs'}
                {r.skippedRows > 0 ? ` · ${int(r.skippedRows)} rows left out (not in the allowed shape)` : ''}
                {r.truncated ? ` · only the newest ${int(r.rowsRead)} rows were read` : ''}
            </p>

            <Section title="Size">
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
                            heads={['Part', 'Tokens', 'Characters', 'Share']}
                            rows={[
                                ...size.parts.map((p) => [PART_LABEL[p.part], int(p.avgTokens), int(p.avgChars), pct(p.share)]),
                                ['Total', int(size.avgPromptTokens), int(size.avgTotalChars), size.avgPromptTokens > 0 ? '100%' : '0%'],
                            ]}
                        />
                        <Sub>By page, tokens per call</Sub>
                        <Grid
                            heads={['Page', 'Calls', 'Tokens', ...size.parts.map((p) => PART_SHORT[p.part])]}
                            rows={size.byPage.map((p) => [p.page, int(p.calls), int(p.avgPromptTokens), ...size.parts.map((x) => int(p.parts[x.part]))])}
                        />
                    </>
                )}
            </Section>

            <Section title="Cost">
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
                            ['Saved by the cache', `${money(saved)}${cost.fullPrice > 0 ? ` (${pct(saved / cost.fullPrice)})` : ''}`],
                            ...(cost.unpricedCalls > 0 ? [['Calls with no price to compare', int(cost.unpricedCalls)] as [string, string]] : []),
                        ]} />
                        <Sub>By model</Sub>
                        <Grid
                            firstWide
                            heads={['Model', 'Calls', 'After cache', 'Per call', 'Full price', 'Tokens per call', 'From cache']}
                            rows={cost.byModel.map((m) => [m.model, int(m.calls), money(m.afterCache), opt(m.perCall, money), opt(m.fullPrice, money), int(m.avgPromptTokens), pct(m.cachedShare)])}
                        />
                        <Sub>By day (UTC)</Sub>
                        <Grid heads={['Day', 'Calls', 'After cache']} rows={cost.days.map((d) => [d.day, int(d.calls), money(d.afterCache)])} />
                    </>
                )}
            </Section>

            <Section title="Jobs">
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
                            ['Done', int(jobs.outcomes.done)],
                            ['Stopped by the director', int(jobs.outcomes.stopped)],
                            ['Error', int(jobs.outcomes.error)],
                            ['Brake (the app stopped it)', int(jobs.outcomes.brake)],
                        ]} />
                    </>
                )}
            </Section>

            <Section title="Quality">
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

            <Section title="Memory">
                {r.memory.rows === 0 ? <Quiet>No memory yet</Quiet> : <Lines rows={[['Memory events', int(r.memory.rows)]]} />}
            </Section>
        </div>
    );
}
