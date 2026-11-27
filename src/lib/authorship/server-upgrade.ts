/* Server-side Bitcoin upgrade of a cloud chain's waiting stamps (server-ots-upgrade, owner GO 2026-11-21).
   PURE (fetch injected): the same steps the browser runs in app/bitcoin.ts — the EXISTING ots/calendar.ts
   upgrade() on the stored .ots proof, receipts read off the proof (ots/receipts.ts), the ONE seal-upgrade rule
   (upgrade.ts). Only the stamp is touched: statement, sig and witness are copied as-is, other seal lines stay
   byte-identical, and a proof can only gain branches. Migration 014/015 refuse anything else anyway. */

import { sealLine } from './seal.ts';
import type { Seal } from './types.ts';
import { upgrade, type Fetch } from './ots/calendar.ts';
import { parseOts, serializeOts } from './ots/format.ts';
import { binaryToBytes, bytesToBinary, otsFileName, receiptsFromProof } from './ots/receipts.ts';
import { sealUpgradeProblem } from './upgrade.ts';

export interface StampRowIn { chain: string; seals: string; ots: Record<string, string> | null }
export interface RowUpgrade {
    /** New seals text / ots map — set only when something was added. */
    seals?: string;
    ots?: Record<string, string>;
    checked: number; confirmed: number; waiting: number;
    errors: string[];
}

/** A seal still waiting for Bitcoin: stamped (has receipts) and no calendar confirmed yet. */
export const isWaiting = (s: Seal) => s.ots.length > 0 && !s.ots.some(o => o.state === 'anchored');

/** Upgrade at most `limit` waiting stamps of one chain row. Never throws: one stamp's error is counted, the rest go on. */
export async function upgradeRow(row: StampRowIn, opts: { fetch: Fetch; limit: number; timeoutMs?: number }): Promise<RowUpgrade> {
    const out: RowUpgrade = { checked: 0, confirmed: 0, waiting: 0, errors: [] };
    const lines = row.seals ? row.seals.slice(0, -1).split('\n') : [];
    const ots = { ...(row.ots ?? {}) };
    let changed = false;
    for (let i = 0; i < lines.length && out.checked < opts.limit; i++) {
        let seal: Seal;
        try { seal = JSON.parse(lines[i]) as Seal; } catch { continue; } // the report already names unreadable lines
        if (!isWaiting(seal)) continue;
        out.checked++;
        const label = `chain ${row.chain.slice(0, 8)} seal ${seal.statement.seal}`;
        try {
            const file = otsFileName(seal.statement.chain, seal.statement.seal);
            if (!ots[file]) throw new Error('its Bitcoin proof is not in the cloud copy');
            const p = parseOts(binaryToBytes(atob(ots[file])));
            const u = await upgrade(p.timestamp, { fetch: opts.fetch, timeoutMs: opts.timeoutMs });
            if (!u.changed) { out.waiting++; continue; }
            const proof = serializeOts(p.digest, p.timestamp);
            const next: Seal = { ...seal, ots: receiptsFromProof(seal, proof) };
            const problem = sealUpgradeProblem(seal, next);
            if (problem) throw new Error(problem);
            lines[i] = sealLine(next);
            ots[file] = btoa(bytesToBinary(proof));
            changed = true;
            if (isWaiting(next)) out.waiting++; else out.confirmed++;
        } catch (e) {
            out.errors.push(`${label}: ${(e as Error).message}`);
        }
    }
    if (changed) { out.seals = lines.join('\n') + '\n'; out.ots = ots; }
    return out;
}
