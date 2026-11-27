/* Bitcoin stamping in the app (Phase 2 step 3). Works through this browser's seals for one project:
   - not stamped yet → stamp at ≥2 free calendars (only a blinded 32-byte fingerprint leaves the device);
   - stamped, pending → ask the calendars whether it's in Bitcoin yet (usually within a few hours).
   The proof goes to keeper.upgradeSeal, which joins it with the stored one and reads the receipts off it in one write.

   Loud, never silent: a seal not stamped, or still not in Bitcoin, a day after it was made → Bell warning (once
   per seal per tab). Being offline or a calendar being slow is normal and only retried. A broken calendar reply
   or a refused upgrade → Bell error. */

import { otsDigest } from '../seal.ts';
import type { Seal } from '../types.ts';
import { stamp, upgrade, type Fetch } from '../ots/calendar.ts';
import { parseOts, serializeOts } from '../ots/format.ts';
import type { BellKind, RecordKeeper } from './keeper.ts';

/** After this long without a stamp / without Bitcoin, tell the creator. */
export const LATE_MS = 24 * 60 * 60 * 1000;

export interface BitcoinPass {
    stamped: number;
    anchored: Seal[];
    waiting: number;
    failed: number;
}

const told = new Set<string>();
const running = new Set<string>();

export async function stampAndUpgrade(keeper: RecordKeeper, projectId: string, deps: {
    fetch: Fetch;
    bell: (kind: BellKind, message: string, detail?: string) => void;
    now?: () => Date;
    calendars?: readonly string[];
}): Promise<BitcoinPass> {
    const out: BitcoinPass = { stamped: 0, anchored: [], waiting: 0, failed: 0 };
    if (running.has(projectId)) return out;
    running.add(projectId);
    const now = (deps.now ?? (() => new Date()))().getTime();
    try {
        for (const s of await keeper.sealsNeedingBitcoin(projectId)) {
            const st = s.statement;
            const key = `${st.chain}-${st.seal}`;
            const late = now - Date.parse(st.at) > LATE_MS;
            try {
                if (!s.ots.length) {
                    const r = await stamp(otsDigest(st), { fetch: deps.fetch, calendars: deps.calendars });
                    if (!r.timestamp) {
                        out.waiting++;
                        if (late && !told.has(key)) {
                            told.add(key);
                            deps.bell('warning', "A seal couldn't be stamped in Bitcoin yet",
                                `Seal ${st.seal} of this project (${st.at.slice(0, 10)}): the free stamping services didn't answer (${r.failed.map(f => f.reason).join('; ') || 'offline'}). It will keep trying; your record is safe on this device.`);
                        }
                        continue;
                    }
                    const proof = serializeOts(otsDigest(st), r.timestamp);
                    await keeper.upgradeSeal(s, proof); // joined with any proof another tab saved meanwhile
                    out.stamped++;
                    continue;
                }
                const have = await keeper.otsProof(st.chain, st.seal);
                if (!have) throw new Error(`the Bitcoin receipt for seal ${st.seal} is missing on this device`);
                const p = parseOts(have);
                const u = await upgrade(p.timestamp, { fetch: deps.fetch });
                if (u.changed) {
                    const proof = serializeOts(p.digest, p.timestamp);
                    const next = await keeper.upgradeSeal(s, proof); // applied onto the STORED seal, never this older copy
                    if (next.ots.some(o => o.state === 'anchored') && !s.ots.some(o => o.state === 'anchored')) out.anchored.push(next);
                }
                if (u.waiting.length && !u.anchored.length) {
                    out.waiting++;
                    if (late && !told.has(key)) {
                        told.add(key);
                        deps.bell('warning', 'A seal is still waiting for Bitcoin',
                            `Seal ${st.seal} of this project (${st.at.slice(0, 10)}) was stamped but isn't confirmed in Bitcoin after a day. It will keep checking.`);
                    }
                }
            } catch (err) {
                out.failed++;
                if (!told.has(`err:${key}`)) {
                    told.add(`err:${key}`);
                    deps.bell('error', "A seal's Bitcoin stamp had a problem", `Seal ${st.seal}: ${(err as Error).message}`);
                }
            }
        }
    } finally {
        running.delete(projectId);
    }
    return out;
}

export function _resetBitcoinForTests(): void { told.clear(); running.clear(); }
