/* Sends the outbox to the server log /api/authorship/log: each decision's fingerprint + its words-free STEP
   (`stepRowOf`, step-row.ts: step name, you/AD, ids, device time, AI maker/model — never content), so each decision gets a server time
   within seconds — the protection for decisions no seal covers yet. Offline / signed out / table not set up →
   keep them and try later (they are never dropped). A conflict (the server already holds a different fingerprint for
   that decision) goes to the Bell — loud, never hidden. */

import type { RecordKeeper } from './keeper.ts';
import { stepRowOf } from './step-row.ts';

export interface SendDeps {
    keeper: Pick<RecordKeeper, 'outbox' | 'outboxSent'>;
    token: () => Promise<string | null>;
    fetch: typeof fetch;
    bell: (kind: 'error' | 'warning', message: string, detail?: string) => void;
}

export type SendResult = 'empty' | 'sent' | 'signed-out' | 'offline' | 'not-set-up' | 'failed';

let notSetUpSaid = false;
let failSaid = false;
let stepSaid = false;

export async function sendOutbox(d: SendDeps): Promise<{ result: SendResult; sent: number; conflicts: number }> {
    const batch = await d.keeper.outbox(200);
    if (!batch.length) return { result: 'empty', sent: 0, conflicts: 0 };
    const token = await d.token();
    if (!token) return { result: 'signed-out', sent: 0, conflicts: 0 };
    let res: Response;
    try {
        res = await d.fetch('/api/authorship/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ items: batch.map(b => ({ projectId: b.projectId, chain: b.chain, seq: b.seq, hash: b.hash, ...(b.entry ? stepRowOf(b.entry) : {}) })) }),
        });
    } catch {
        return { result: 'offline', sent: 0, conflicts: 0 };
    }
    const body = await res.json().catch(() => ({})) as {
        receipts?: { chain: string; seq: number }[]; conflicts?: { chain: string; seq: number }[]; error?: string; stepError?: string; offline?: boolean };
    // The server could not reach the cloud (sign-in-check.ts → 503 offline:true): same as offline — kept, tried later.
    if (res.status === 503 && body.offline) return { result: 'offline', sent: 0, conflicts: 0 };
    if (res.status === 503) {
        if (!notSetUpSaid) {
            notSetUpSaid = true;
            d.bell('warning', "Your authorship record isn't reaching the server log yet",
                `${body.error ?? 'The server log is not set up.'} Your decisions are kept on this device and will be sent once it is.`);
        }
        return { result: 'not-set-up', sent: 0, conflicts: 0 };
    }
    if (!res.ok) {
        if (!failSaid) {
            failSaid = true;
            d.bell('error', "Your authorship record couldn't reach the server log",
                `${res.status} ${body.error ?? ''}`.trim() + '. Your decisions are kept on this device; trying again.');
        }
        return { result: 'failed', sent: 0, conflicts: 0 };
    }
    failSaid = false;
    if (body.stepError && !stepSaid) {
        stepSaid = true;
        d.bell('warning', 'The server log kept your decisions but not their step list',
            `${body.stepError}. The fingerprints are logged; the readable steps for these decisions are missing.`);
    }
    const done = new Set([...(body.receipts ?? []), ...(body.conflicts ?? [])].map(r => `${r.chain}:${r.seq}`));
    for (const c of body.conflicts ?? []) {
        d.bell('error', 'The server log holds a different version of one of your decisions',
            `Decision ${c.seq} in record ${c.chain}. The server's earlier fingerprint wins; this device's copy was changed after it was logged.`);
    }
    await d.keeper.outboxSent(batch.filter(b => done.has(`${b.chain}:${b.seq}`)).map(b => b.n));
    return { result: 'sent', sent: body.receipts?.length ?? 0, conflicts: body.conflicts?.length ?? 0 };
}

export function _resetSenderForTests(): void { notSetUpSaid = false; failSaid = false; stepSaid = false; }
