/* The authorship status in plain words — ONE function for Settings → Authorship and (later) the AD's
   `authorshipStatus` tool (one action, two doors). Reads only; never changes the record. */

import type { RecordKeeper } from './keeper.ts';
import type { Seal, SealReason } from '../types.ts';
import { sealBlock } from './flash.ts';

/** One seal as the creator sees it (Settings → Authorship "Seals" list). */
export interface SealLine { at: string; reason: SealReason; witnessed: boolean; block: number | null; stamped: boolean }

export interface AuthorshipStatus {
    key: { short: string; made: string | null; sealsSigned: number; projects: number } | null;
    waiting: number;
    project: null | {
        intact: boolean;
        problem: string | null;
        decisions: number; byYou: number; byAd: number;
        generations: number; rejected: number; imported: number;
        seals: number; unsealed: number; devices: number;
        first: string | null; last: string | null;
        /** Newest first. */
        sealList: SealLine[];
        witnessed: number; inBitcoin: number;
    };
}

/** "sha256:193aba62…" → "193A·BA62" (how the mockup names a key). */
export function shortKey(keyId: string): string {
    const hex = keyId.replace(/^sha256:/, '').slice(0, 8).toUpperCase();
    return `${hex.slice(0, 4)}·${hex.slice(4, 8)}`;
}

/** One plain sentence for a failed check: which file / decision, never a code alone. */
export function plainProblem(e: { code: string; file: string; line?: number; message: string }): string {
    const where = e.file.startsWith('chains/') && e.line ? `decision ${e.line - 1}` : e.file;
    return `Record changed · ${where} doesn't match (${e.message})`;
}

export async function authorshipStatus(keeper: Pick<RecordKeeper, 'deviceInfo' | 'check' | 'files'>, projectId: string | null): Promise<AuthorshipStatus> {
    const d = await keeper.deviceInfo();
    const key = d.keyId ? { short: shortKey(d.keyId), made: d.createdAt, sealsSigned: d.sealsSigned, projects: d.projects } : null;
    if (!projectId) return { key, waiting: d.waiting, project: null };
    const r = await keeper.check(projectId);
    if (!r.chains.length) return { key, waiting: d.waiting, project: null };
    const t = r.totals;
    const text = (await keeper.files(projectId))['seals.jsonl'] ?? '';
    const sealList: SealLine[] = text.split('\n').filter(Boolean).map(l => JSON.parse(l) as Seal)
        .map(s => ({ at: s.statement.at, reason: s.statement.reason, witnessed: s.witness !== null, block: sealBlock(s), stamped: s.ots.length > 0 }))
        .sort((a, b) => b.at.localeCompare(a.at));
    return {
        key, waiting: d.waiting,
        project: {
            intact: r.ok, problem: r.ok ? null : plainProblem(r.errors[0]),
            decisions: t.decisions, byYou: t.byYou, byAd: t.byAd, generations: t.generations, rejected: t.rejected,
            imported: t.imported, seals: t.seals, unsealed: t.unsealed, devices: t.chains, first: t.first, last: t.last,
            sealList, witnessed: sealList.filter(s => s.witnessed).length, inBitcoin: sealList.filter(s => s.block !== null).length,
        },
    };
}

/** The ONE door for "the status right now" — Settings → Authorship and the AD's authorshipStatus tool both call this
 *  (one action, two doors). Lazy imports keep status.ts importable in plain Node for the checker tests. */
export async function currentAuthorshipStatus(projectId: string | null): Promise<AuthorshipStatus> {
    const [{ getKeeper }, { getUserId }] = await Promise.all([import('./keeper.ts'), import('@/lib/user-storage')]);
    return authorshipStatus(getKeeper(getUserId()), projectId);
}

/** The status in plain sentences (what the AD says; numbers the same as Settings → Authorship). */
export function statusWords(s: AuthorshipStatus, projectName: string): string[] {
    const out: string[] = [];
    if (!s.key) out.push('No signing key yet on this browser: it is made with your first change.');
    if (!s.project) { out.push(`${projectName}: nothing recorded yet.`); return out; }
    const p = s.project;
    out.push(`${projectName}: record ${p.intact ? 'intact' : `CHANGED (${p.problem})`}. ${p.decisions} decisions (${p.byYou} by you, ${p.byAd} by your AD), ${p.generations} AI generations.`);
    const n = p.sealList.length;
    out.push(n ? `${n} ${n === 1 ? 'seal' : 'seals'}, sealed with your own key on this device. Witnessed by Story Town: ${p.witnessed} of ${n}. Sealed in Bitcoin: ${p.inBitcoin} of ${n}${p.inBitcoin < n ? ' (the rest are on their way: Bitcoin takes a few hours)' : ''}.` : 'Not sealed yet: a seal is made when you export or close the project.');
    const lastBtc = p.sealList.find(x => x.block !== null);
    if (lastBtc) out.push(`Latest in Bitcoin: block ${lastBtc.block!.toLocaleString('en-US')}, sealing your work as of ${lastBtc.at.slice(0, 10)}.`);
    if (p.unsealed) out.push(`${p.unsealed} newer decisions are not sealed yet.`);
    if (s.waiting) out.push(`${s.waiting} decisions waiting to reach the server (sent when online and signed in).`);
    return out;
}
