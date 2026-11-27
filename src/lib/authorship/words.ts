/* The check result in plain words — storytown.us/verify (and anything else that shows a checked proof to a
   stranger). Pure: takes the checker's report + the block-source answers. Public view: NO AD split (owner, Nov 5
   2026: the AD only acts on the creator's direction). Honest: a claim is "claimed and signed", never proven identity;
   "Sealed in Bitcoin" only when the block sources the visitor's browser asked agree. */

import type { Report } from './verify.ts';
import type { BlockCheck } from './ots/headers.ts';
import { shortKey } from './app/status.ts';

export type Mark = 'ok' | 'fail' | 'btc' | 'wait';
export interface CheckLine { mark: Mark; text: string }
export interface Verdict { ok: boolean; headline: string; lines: CheckLine[]; claim: { name: string; title: string } | null }

const num = (v: number) => v.toLocaleString('en-US');
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

export function verdictWords(report: Report, blocks: BlockCheck[] | null, sources: string[] = []): Verdict {
    const t = report.totals;
    const claim = report.claim ? { name: report.claim.name, title: report.claim.title } : null;
    const title = claim?.title || 'This record';
    const bad = blocks?.filter(b => b.ok === false) ?? [];
    if (!report.ok || bad.length) {
        const why = bad.length
            ? `Bitcoin disagrees: block ${num(bad[0].height)} doesn't hold this proof`
            : report.errors[0]?.message ?? 'unknown problem';
        // Never repeat a claimed name/title from a record that failed: it can't be trusted.
        return { ok: false, headline: "This record doesn't check out", claim: null, lines: [{ mark: 'fail', text: `Something in this record was changed or doesn't match: ${why}` }] };
    }
    const lines: CheckLine[] = [];
    lines.push({ mark: 'ok', text: `Record unchanged since it was sealed · ${plural(t.decisions, 'decision')}` });
    if (claim) lines.push({ mark: 'ok', text: `Directed by ${claim.name} · claimed and signed by the creator` });
    const keys = [...new Set(report.chains.flatMap(c => c.keys))];
    lines.push({ mark: 'ok', text: `Signed with the creator's own key, on their own device · ${plural(t.seals, 'seal')}${keys.length ? ` · key ${keys.map(shortKey).join(', ')}` : ''}` });
    lines.push({ mark: t.sealsWitnessed ? 'ok' : 'wait', text: t.sealsWitnessed ? `Witnessed by Story Town · ${num(t.sealsWitnessed)} of ${num(t.seals)}` : 'Not witnessed by Story Town (the record is still valid without it)' });
    if (!report.bitcoin.length) {
        lines.push({ mark: 'wait', text: 'On its way into Bitcoin · Bitcoin takes a few hours; a newer copy of this proof will show the block' });
    } else {
        const heights = [...new Set(report.bitcoin.map(b => b.height))].sort((a, b) => a - b);
        const first = blocks?.find(b => b.height === heights[0]);
        const all = blocks && heights.every(h => blocks.find(b => b.height === h)?.ok === true);
        const when = first?.time ? ` · ${day(first.time)}` : '';
        const blockWords = `block${heights.length > 1 ? 's' : ''} ${heights.map(num).join(', ')}`;
        lines.push(all
            ? { mark: 'btc', text: `Sealed in Bitcoin · ${blockWords}${when} · confirmed by ${sources.join(' and ')}` }
            : { mark: 'wait', text: `The proof points at Bitcoin ${blockWords}, but the block sources couldn't be reached to confirm it · try again` });
    }
    if (t.generations) lines.push({ mark: 'ok', text: `Tied to ${plural(t.generations, 'real AI generation')}` });
    if (t.imported) lines.push({ mark: 'ok', text: `${plural(t.imported, 'imported file')} marked as imported, not made in Story Town` });
    if (t.unsealed) lines.push({ mark: 'wait', text: `${plural(t.unsealed, 'later decision')} not sealed yet (not counted above)` });
    lines.push({ mark: 'wait', text: `Made ${day(t.first)} – ${day(t.last)} (the device's clock; Bitcoin is the trusted date)` });
    return { ok: true, headline: `${title} checks out`, claim, lines };
}
