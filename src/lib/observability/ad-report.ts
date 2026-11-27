/* ═══════════════════════════════════════════════════════════════
   AD report (AD-O1b) — the owner's numbers about the AD, from `ad_metrics`
   ───────────────────────────────────────────────────────────────
   PURE: rows in → one aggregate report out. No cloud, no React, no keys.
   The API route (src/app/api/observability/ad/route.ts) reads the rows
   and calls aggregateADReport; the page renders the result.

   Aggregates only: the report never carries a user id, job id or project
   id — only COUNTS (distinct people, distinct jobs). Rows that break the
   AD-O1a allow-list (checkMetricPayload) are skipped and counted, never
   trusted.

   Prompt tokens: Anthropic direct reports cached reads APART from
   inputTokens; every other maker (OpenAI, Google, OpenRouter, fal) counts
   them INSIDE inputTokens (studio-bridge MAP "Prompt caching"). So the
   prompt = input + cached for 'anthropic-llm', = input for the rest.

   Full price vs after cache: `cost` in the row is what the bridge billed
   (after cache). The bridge bills a cached read at 10% of the input
   price (cachedInputCostPerUnit is set by no manifest → 10%), so the full
   price = cost + cached × input price × 0.9. Input prices come from the
   app's one price table (llmPricing.getLLMPricing); a model with no
   documented price is left out of the full-price sum and counted.
   ═══════════════════════════════════════════════════════════════ */

import { getLLMPricing } from '@/lib/llm/llmPricing';
import { checkMetricPayload, HONESTY_RULE_IDS, PROMPT_PARTS, type ADPromptPart } from '@/lib/assistant-director/ad-metrics';

export const REPORT_RANGES = { '24h': 1, '7d': 7, '30d': 30 } as const;
export type ReportRange = keyof typeof REPORT_RANGES;
export const DAY_MS = 86_400_000;

export function isReportRange(v: unknown): v is ReportRange {
    return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REPORT_RANGES, v);
}

/** One row as the table holds it (only the columns the report reads). */
export interface ADMetricRowIn {
    created_at: string;
    user_id: string;
    job_id: string | null;
    kind: string;
    page: string | null;
    payload: Record<string, unknown>;
}

/** The share of the bridge's input price a cached read costs (bridge fallback, no manifest overrides it). */
export const CACHED_READ_RATE = 0.10;

export interface ADReport {
    range: ReportRange;
    page: string;
    since: string;
    until: string;
    /** Every page seen in the range (for the page filter), whatever the filter. */
    pages: string[];
    /** Distinct people in the (filtered) rows. A count only. */
    people: number;
    rowsRead: number;
    skippedRows: number;
    /** The read stopped at the row cap: the numbers cover the newest rows only. */
    truncated: boolean;
    size: {
        calls: number;
        avgPromptTokens: number;
        avgCachedTokens: number;
        avgOutputTokens: number;
        avgTotalChars: number;
        parts: { part: ADPromptPart; avgChars: number; avgTokens: number; share: number }[];
        byPage: { page: string; calls: number; avgPromptTokens: number; parts: Record<ADPromptPart, number> }[];
    };
    cost: {
        calls: number;
        callsWithCost: number;
        afterCache: number;
        perCall: number | null;
        jobs: number;
        perJob: number | null;
        perDay: number;
        /** Full price of the calls that could be priced, and the same calls after cache. */
        fullPrice: number;
        fullPriceAfterCache: number;
        unpricedCalls: number;
        days: { day: string; calls: number; afterCache: number }[];
        byModel: { model: string; calls: number; afterCache: number; perCall: number | null; fullPrice: number | null; avgPromptTokens: number; cachedShare: number }[];
    };
    jobs: {
        count: number;
        avgSteps: number;
        avgDurationMs: number;
        outcomes: { done: number; stopped: number; error: number; brake: number };
        approvalsAsked: number;
        approvalsDeclined: number;
        leftWaiting: number;
    };
    quality: {
        jobs: number;
        catches: number;
        catchesPer100Jobs: number | null;
        byRule: { rule: string; count: number; per100Jobs: number | null }[];
        verdicts: { good: number; notRight: number };
        repeats: number;
        /** One job = one director message (a job opens on his message), so per 100 jobs. */
        repeatsPer100Messages: number | null;
        repeatsByMatch: { match: string; count: number }[];
    };
    memory: { rows: number };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const avg = (sum: number, n: number): number => (n > 0 ? sum / n : 0);
const per100 = (count: number, n: number): number | null => (n > 0 ? (count / n) * 100 : null);

/** Tokens the model read for this call (see the header: Anthropic direct reports cached apart). */
export function promptTokensOf(p: Record<string, unknown>): number {
    const input = num(p.inputTokens);
    return p.provider === 'anthropic-llm' ? input + num(p.cachedInputTokens) : input;
}

/** The input price per 1M tokens for a model id ('maker/model' ids are looked up without the maker). */
function inputPriceOf(model: string | null): number | null {
    if (!model) return null;
    const p = getLLMPricing(model) ?? (model.includes('/') ? getLLMPricing(model.slice(model.lastIndexOf('/') + 1)) : null);
    return p ? p.input : null;
}

/** What this call would have cost with no cache. null = can't say (no cost, or cached tokens on an unpriced model). */
export function fullPriceOf(a: { model: string | null; cost: number | null; cachedInputTokens: number }): number | null {
    if (a.cost == null) return null;
    if (!a.cachedInputTokens) return a.cost;
    const price = inputPriceOf(a.model);
    if (price == null) return null;
    return a.cost + (a.cachedInputTokens / 1_000_000) * price * (1 - CACHED_READ_RATE);
}

const zeroParts = (): Record<ADPromptPart, number> => Object.fromEntries(PROMPT_PARTS.map((p) => [p, 0])) as Record<ADPromptPart, number>;

export function aggregateADReport(
    rowsIn: readonly ADMetricRowIn[],
    opts: { range: ReportRange; page: string; now: number; truncated?: boolean },
): ADReport {
    const sinceMs = opts.now - REPORT_RANGES[opts.range] * DAY_MS;
    const inRange = rowsIn.filter((r) => {
        const t = Date.parse(r.created_at);
        return Number.isFinite(t) && t >= sinceMs && t <= opts.now;
    });
    let skipped = 0;
    const valid = inRange.filter((r) => {
        const ok = checkMetricPayload(r.kind, r.payload).ok;
        if (!ok) skipped++;
        return ok;
    });
    const pages = [...new Set(valid.map((r) => r.page).filter((p): p is string => !!p))].sort();
    const rows = opts.page === 'all' ? valid : valid.filter((r) => r.page === opts.page);
    const of = (kind: string) => rows.filter((r) => r.kind === kind);

    /* ── Size ── */
    const calls = of('model-call');
    const partChars = zeroParts();
    const partTokens = zeroParts();
    let promptSum = 0, cachedSum = 0, outSum = 0, totalChars = 0;
    const pageAcc = new Map<string, { calls: number; prompt: number; parts: Record<ADPromptPart, number> }>();
    for (const r of calls) {
        const p = r.payload;
        const prompt = promptTokensOf(p);
        const ch = p.chars as Record<string, number>;
        const total = num(ch.total);
        promptSum += prompt; cachedSum += num(p.cachedInputTokens); outSum += num(p.outputTokens); totalChars += total;
        const key = r.page ?? '(none)';
        const acc = pageAcc.get(key) ?? { calls: 0, prompt: 0, parts: zeroParts() };
        acc.calls++; acc.prompt += prompt;
        for (const part of PROMPT_PARTS) {
            const c = num(ch[part]);
            const tokens = total > 0 ? (prompt * c) / total : 0;
            partChars[part] += c;
            partTokens[part] += tokens;
            acc.parts[part] += tokens;
        }
        pageAcc.set(key, acc);
    }
    const n = calls.length;
    const avgPrompt = avg(promptSum, n);
    const size: ADReport['size'] = {
        calls: n,
        avgPromptTokens: avgPrompt,
        avgCachedTokens: avg(cachedSum, n),
        avgOutputTokens: avg(outSum, n),
        avgTotalChars: avg(totalChars, n),
        parts: PROMPT_PARTS.map((part) => ({
            part,
            avgChars: avg(partChars[part], n),
            avgTokens: avg(partTokens[part], n),
            share: promptSum > 0 ? partTokens[part] / promptSum : 0,
        })),
        byPage: [...pageAcc.entries()]
            .sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0]))
            .map(([page, a]) => ({
                page,
                calls: a.calls,
                avgPromptTokens: avg(a.prompt, a.calls),
                parts: Object.fromEntries(PROMPT_PARTS.map((part) => [part, avg(a.parts[part], a.calls)])) as Record<ADPromptPart, number>,
            })),
    };

    /* ── Cost ── */
    let afterCache = 0, withCost = 0, full = 0, fullAfter = 0, unpriced = 0;
    const jobCost = new Map<string, number>();
    const dayAcc = new Map<string, { calls: number; afterCache: number }>();
    const modelAcc = new Map<string, { calls: number; withCost: number; afterCache: number; full: number; fullOk: boolean; prompt: number; cached: number }>();
    for (const r of calls) {
        const p = r.payload;
        const cost = typeof p.cost === 'number' ? p.cost : null;
        const model = typeof p.model === 'string' ? p.model : null;
        const cached = num(p.cachedInputTokens);
        const day = r.created_at.slice(0, 10);
        const d = dayAcc.get(day) ?? { calls: 0, afterCache: 0 };
        d.calls++;
        const m = modelAcc.get(model ?? '(unknown)') ?? { calls: 0, withCost: 0, afterCache: 0, full: 0, fullOk: true, prompt: 0, cached: 0 };
        m.calls++; m.prompt += promptTokensOf(p); m.cached += cached;
        if (cost != null) {
            afterCache += cost; withCost++; d.afterCache += cost; m.withCost++; m.afterCache += cost;
            if (r.job_id) jobCost.set(r.job_id, (jobCost.get(r.job_id) ?? 0) + cost);
        }
        const f = fullPriceOf({ model, cost, cachedInputTokens: cached });
        if (f == null) { unpriced++; m.fullOk = false; } else { full += f; fullAfter += cost ?? 0; m.full += f; }
        dayAcc.set(day, d);
        modelAcc.set(model ?? '(unknown)', m);
    }
    const jobCostSum = [...jobCost.values()].reduce((a, b) => a + b, 0);
    const cost: ADReport['cost'] = {
        calls: n,
        callsWithCost: withCost,
        afterCache,
        perCall: withCost > 0 ? afterCache / withCost : null,
        jobs: jobCost.size,
        perJob: jobCost.size > 0 ? jobCostSum / jobCost.size : null,
        perDay: afterCache / REPORT_RANGES[opts.range],
        fullPrice: full,
        fullPriceAfterCache: fullAfter,
        unpricedCalls: unpriced,
        days: [...dayAcc.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, d]) => ({ day, calls: d.calls, afterCache: d.afterCache })),
        byModel: [...modelAcc.entries()]
            .sort((a, b) => b[1].afterCache - a[1].afterCache || b[1].calls - a[1].calls)
            .map(([model, m]) => ({
                model,
                calls: m.calls,
                afterCache: m.afterCache,
                perCall: m.withCost > 0 ? m.afterCache / m.withCost : null,
                fullPrice: m.fullOk ? m.full : null,
                avgPromptTokens: avg(m.prompt, m.calls),
                cachedShare: m.prompt > 0 ? m.cached / m.prompt : 0,
            })),
    };

    /* ── Jobs ── */
    const ends = of('job-end');
    const outcomes = { done: 0, stopped: 0, error: 0, brake: 0 };
    let steps = 0, dur = 0, asked = 0, declined = 0, waiting = 0;
    for (const r of ends) {
        const p = r.payload;
        steps += num(p.steps); dur += num(p.durationMs); asked += num(p.approvalsAsked); declined += num(p.approvalsDeclined);
        if (p.leftWaiting === true) waiting++;
        const o = p.outcome as keyof typeof outcomes;
        if (o in outcomes) outcomes[o]++;
    }
    const jobsN = ends.length;
    const jobs: ADReport['jobs'] = {
        count: jobsN, avgSteps: avg(steps, jobsN), avgDurationMs: avg(dur, jobsN), outcomes,
        approvalsAsked: asked, approvalsDeclined: declined, leftWaiting: waiting,
    };

    /* ── Quality ── */
    const catches = of('honesty-catch');
    const ruleCount = new Map<string, number>();
    for (const r of catches) ruleCount.set(String(r.payload.rule), (ruleCount.get(String(r.payload.rule)) ?? 0) + 1);
    const ruleOrder = (r: string) => (HONESTY_RULE_IDS as readonly string[]).indexOf(r);
    const verdicts = { good: 0, notRight: 0 };
    for (const r of of('verdict')) { if (r.payload.good === true) verdicts.good++; else verdicts.notRight++; }
    const repeats = of('repeat');
    const matchCount = new Map<string, number>();
    for (const r of repeats) matchCount.set(String(r.payload.match), (matchCount.get(String(r.payload.match)) ?? 0) + 1);
    const quality: ADReport['quality'] = {
        jobs: jobsN,
        catches: catches.length,
        catchesPer100Jobs: per100(catches.length, jobsN),
        byRule: [...ruleCount.entries()]
            .sort((a, b) => b[1] - a[1] || ruleOrder(a[0]) - ruleOrder(b[0]))
            .map(([rule, count]) => ({ rule, count, per100Jobs: per100(count, jobsN) })),
        verdicts,
        repeats: repeats.length,
        repeatsPer100Messages: per100(repeats.length, jobsN),
        repeatsByMatch: [...matchCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([match, count]) => ({ match, count })),
    };

    return {
        range: opts.range,
        page: opts.page,
        since: new Date(sinceMs).toISOString(),
        until: new Date(opts.now).toISOString(),
        pages,
        people: new Set(rows.map((r) => r.user_id)).size,
        rowsRead: rowsIn.length,
        skippedRows: skipped,
        truncated: !!opts.truncated,
        size,
        cost,
        jobs,
        quality,
        memory: { rows: of('memory').length },
    };
}
