/**
 * ad-read-back-kit — the small shared pieces every read-back (CONFIRMS) uses. A read-back reads the app's
 * stores AFTER the action, BY ID, independently of the tool's own words, and answers:
 *   yes("what the app holds")            → " Checked: …" on the receipt
 *   no("what is wrong")                  → loud failure, "Do NOT tell the director it was done"
 *   yes("…", "a flaw the director must hear") → done, but the receipt carries "⚠ Check this: …" and the
 *                                          lie check refuses a reply that doesn't say it (hidden-flaw).
 * `ctx.changes` = what really changed during the step (ad-world diff, by id) — use it for "nothing else
 * changed" and "exactly one was added". No AI; no tool code; never array position.
 */
import type { ADToolResult } from './ad-types';
import type { WorldChange } from './ad-world';
import { useProjectStore } from '@/stores/project-store';

export type ChangeVerdict = { ok: true; checked: string; flaw?: string } | { ok: false; problem: string };
export interface ConfirmCtx { changes: readonly WorldChange[] }
export type Confirm = (args: Record<string, unknown>, result: ADToolResult, ctx: ConfirmCtx) => ChangeVerdict | Promise<ChangeVerdict>;

export const yes = (checked: string, flaw?: string): ChangeVerdict => (flaw ? { ok: true, checked, flaw } : { ok: true, checked });
export const no = (problem: string): ChangeVerdict => ({ ok: false, problem });
export const arg = (args: Record<string, unknown>, k: string) => String(args[k] ?? '').trim();
export const data = (r: ADToolResult) => (r.data && typeof r.data === 'object' ? (r.data as Record<string, unknown>) : {});
export const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
export const project = () => useProjectStore.getState().project;
/** The SAVED coverage of one scene (project store), or undefined. */
export const savedCoverage = (sceneId: unknown) => project()?.coverage?.[str(sceneId)];
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const near = (a: unknown, b: unknown, eps = 0.01) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps;

/** shot-agrees-words (A7): a cast / camera read-back also says whether each shot's first frame sees who its words name —
 *  from THE one function (shotAgreement). They disagree = a flaw the director must hear, so "all five are in the shot"
 *  passes only when the first frame really sees them. */
export async function withAgreement(v: ChangeVerdict, shotIds: readonly string[]): Promise<ChangeVerdict> {
    if (!v.ok || !shotIds.length) return v;
    const { shotAgreementWords, currentShotNames } = await import('@/components/coverage/coverage-actions');
    const names = currentShotNames();
    const ids = new Set(shotIds), rows = (project()?.shotRows ?? []).filter((r) => ids.has(r.id));
    const bad = rows.flatMap((r) => { const w = shotAgreementWords(r.id); return [...(w.warning ? [`${names.get(r.id) ?? 'that shot'}: ${w.warning}`] : []), ...(w.size ? [w.size] : [])]; });
    if (!bad.length) return v;
    const more = bad.length > 4 ? ` (and ${bad.length - 4} more shots)` : '';
    return yes(v.checked, [v.flaw, bad.slice(0, 4).join(' ') + more].filter(Boolean).join('; '));
}

/** Look up to ~1 s (10 × 100 ms): React commits a store write / a canvas card on its next render. */
export async function settle<T>(read: () => T | null | undefined | false, tries = 10): Promise<T | null> {
    for (let i = 0; i < tries; i++) {
        const v = read();
        if (v) return v;
        await new Promise((r) => setTimeout(r, 100));
    }
    return null;
}

/** Changes whose key matches (e.g. /^timeline\.clips\[/). */
export const changesOf = (ctx: ConfirmCtx | undefined, re: RegExp) => (ctx?.changes ?? []).filter((c) => re.test(c.key));
export const addedOf = (ctx: ConfirmCtx | undefined, re: RegExp) => changesOf(ctx, re).filter((c) => c.before === undefined);
export const removedOf = (ctx: ConfirmCtx | undefined, re: RegExp) => changesOf(ctx, re).filter((c) => c.after === undefined);
/** The saved value BEFORE the step, by exact key (parsed), or undefined. */
export function beforeOf<T = Record<string, unknown>>(ctx: ConfirmCtx | undefined, key: string): T | undefined {
    const c = ctx?.changes.find((x) => x.key === key);
    return c?.before !== undefined ? (JSON.parse(c.before) as T) : undefined;
}
export const parse = <T = Record<string, unknown>>(json: string | undefined): T | undefined => (json === undefined ? undefined : (JSON.parse(json) as T));

/** H-RT-27: an `unlink` flag that is there and not a plain "no" — on a link tool it means UNLINK, never a link
 *  (the tool and its read-back read it the same way). */
export const unlinkAsked = (v: unknown): boolean => v !== undefined && v !== null && v !== false && !/^(false|no|0|)$/i.test(String(v).trim());
