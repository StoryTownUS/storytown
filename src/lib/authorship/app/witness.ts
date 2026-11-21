/* Witness in the app (Phase 2 step 4): ask our server to co-sign this browser's unwitnessed seals for one project
   (POST /api/authorship/witness). The answer is checked against Story Town's PUBLISHED witness key before it is
   kept (keeper.upgradeSeal re-checks) — a server reply is never trusted blindly.

   Normal, quiet, retried: signed out, offline, not set up (503), the sealed decision not logged yet. Loud (Bell):
   the server refuses a seal (its reason), or a reply that doesn't verify. Still no witness a day after the seal →
   one Bell warning per seal per tab. A witness is a bonus, never required, so nothing here blocks the creator. */

import type { Seal } from '../types.ts';
import type { BellKind, RecordKeeper } from './keeper.ts';
import { LATE_MS } from './bitcoin.ts';

export interface WitnessPass { witnessed: number; waiting: number; failed: number }

type Reply = { chain: string; seal: number; witness?: Seal['witness']; waiting?: string; problem?: string };

const told = new Set<string>();
const running = new Set<string>();

export async function witnessSeals(keeper: RecordKeeper, projectId: string, deps: {
    token: () => Promise<string | null>;
    fetch: typeof fetch;
    bell: (kind: BellKind, message: string, detail?: string) => void;
    now?: () => Date;
}): Promise<WitnessPass> {
    const out: WitnessPass = { witnessed: 0, waiting: 0, failed: 0 };
    if (running.has(projectId)) return out;
    running.add(projectId);
    try {
        const seals = (await keeper.sealsNeedingWitness(projectId)).slice(0, 20);
        if (!seals.length) return out;
        const now = (deps.now ?? (() => new Date()))().getTime();
        const lateCheck = (list: Seal[]) => {
            for (const s of list) {
                const key = `${s.statement.chain}-${s.statement.seal}`;
                if (now - Date.parse(s.statement.at) > LATE_MS && !told.has(key)) {
                    told.add(key);
                    deps.bell('warning', "A seal hasn't been witnessed by Story Town yet",
                        `Seal ${s.statement.seal} (${s.statement.at.slice(0, 10)}). Your own seal is valid; our server's co-signature is still missing and will be asked for again.`);
                }
            }
        };
        const token = await deps.token();
        if (!token) { out.waiting = seals.length; lateCheck(seals); return out; }
        const asks = [];
        for (const s of seals) {
            const key = await keeper.publicKey(s.statement.key);
            if (key) asks.push({ seal: { statement: s.statement, sig: s.sig }, key });
        }
        let res: Response;
        try {
            res = await deps.fetch('/api/authorship/witness', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ seals: asks }),
            });
        } catch {
            out.waiting = seals.length; lateCheck(seals); return out;
        }
        const body = await res.json().catch(() => ({})) as { results?: Reply[]; error?: string };
        if (res.status === 503 || res.status === 401) { out.waiting = seals.length; lateCheck(seals); return out; }
        if (!res.ok || !Array.isArray(body.results)) {
            out.failed = seals.length;
            if (!told.has('err:server')) {
                told.add('err:server');
                deps.bell('error', "Story Town's witness couldn't co-sign your seals", `${res.status} ${body.error ?? ''}`.trim() + '. Your seals are valid; trying again later.');
            }
            return out;
        }
        const waiting: Seal[] = [];
        for (const s of seals) {
            const r = body.results.find(x => x.chain === s.statement.chain && x.seal === s.statement.seal);
            if (r?.witness) {
                try {
                    await keeper.upgradeSeal({ ...s, witness: r.witness }); // only the witness is taken, onto the STORED seal; re-checked against the published key; Bell on refusal
                    out.witnessed++;
                } catch { out.failed++; }
            } else if (r?.problem) {
                out.failed++;
                const key = `problem:${s.statement.chain}-${s.statement.seal}`;
                if (!told.has(key)) {
                    told.add(key);
                    deps.bell('error', "Story Town's witness refused a seal", `Seal ${s.statement.seal}: ${r.problem}`);
                }
            } else {
                out.waiting++;
                waiting.push(s);
            }
        }
        lateCheck(waiting);
        return out;
    } finally {
        running.delete(projectId);
    }
}

export function _resetWitnessForTests(): void { told.clear(); running.clear(); }
