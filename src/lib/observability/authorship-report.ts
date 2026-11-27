/* ═══════════════════════════════════════════════════════════════
   Authorship report (obs-authorship, owner GO 2026-11-21) — PURE.
   The owner's read-only view of OUR proof-of-authorship ledger, built from
   rows the route already read (authorship_fingerprints / _chains / _witnesses,
   migrations 013/014/015/024/026). COUNTS + TIMES ONLY: no hash, head, sig,
   salt, step, ref, project id or any story content ever enters the output —
   the route never even selects those columns (seals text is parsed here for
   statement.seal/at + witness presence + ots states, then dropped).
   No imports: the client imports the types from here too.
   ═══════════════════════════════════════════════════════════════ */

export const DAY = 86_400_000;
/** A Bitcoin stamp still waiting after this long shows amber. */
export const STAMP_LATE_MS = DAY;

export interface FpRowIn { user_id: string; chain: string; received_at: string }
export interface ChainRowIn { chain: string; user_id: string; created_at: string; updated_at: string; seals: string }
export interface WitnessRowIn { user_id: string; chain: string; seal: number; created_at: string }

export interface Windows { day: number; week: number; all: number }
export type EventKind = 'entry' | 'seal' | 'witness' | 'stamp confirmed';
export interface LedgerEvent {
    at: string;
    /** true = the cloud copy's last change (the confirmation reached the cloud by then), not the exact moment. */
    by?: boolean;
    author: string;
    chain: string; // short id (first 8)
    kind: EventKind;
}
export interface WaitingStamp { author: string; chain: string; seal: number; sealedAt: string; waitingMs: number; late: boolean }
export interface AuthorshipReport {
    totals: { authors: Windows; chains: Windows; entries: Windows; seals: Windows; witnesses: Windows };
    stamps: { confirmed: number; waiting: number; notSent: number; waitingList: WaitingStamp[] };
    events: LedgerEvent[];
    /** Problems found in the stored data itself (e.g. a seal line that isn't readable JSON). */
    problems: string[];
}

/** The server's Bitcoin check (/api/authorship/upgrade-stamps): CRON_SECRET set? + its newest run (migration 030). */
export interface ServerRun { ran_at: string; by: 'cron' | 'owner'; chains: number; checked: number; confirmed: number; waiting: number; errors: number; left_over: number; error_notes: string[] }
export interface ServerCheck { set: boolean; last: ServerRun | null; missing?: boolean; error?: string }

export const shortChain = (c: string) => c.slice(0, 8);

interface SealFacts { seal: number; at: string; ots: ('pending' | 'anchored')[] }

/** Only the counting facts of a seal line; anything unreadable → null (reported as a problem). */
function sealFacts(line: string): SealFacts | null {
    try {
        const s = JSON.parse(line) as { statement?: { seal?: unknown; at?: unknown }; ots?: { state?: unknown }[] };
        const seal = s?.statement?.seal, at = s?.statement?.at;
        if (typeof seal !== 'number' || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
        const ots = Array.isArray(s.ots) ? s.ots.map((o) => (o?.state === 'anchored' ? 'anchored' : 'pending') as 'pending' | 'anchored') : [];
        return { seal, at, ots };
    } catch { return null; }
}

export function buildAuthorshipReport(
    fps: FpRowIn[], chains: ChainRowIn[], wits: WitnessRowIn[],
    emailOf: (userId: string) => string, now: number,
): AuthorshipReport {
    const win = (times: number[]): Windows => ({
        day: times.filter((t) => t >= now - DAY).length,
        week: times.filter((t) => t >= now - 7 * DAY).length,
        all: times.length,
    });
    const ms = (s: string) => Date.parse(s);
    const events: LedgerEvent[] = [];
    const problems: string[] = [];

    // Authors using it: an account counts in a window when it did anything there (entry, seal, witness, cloud copy).
    const lastSeen = new Map<string, number>();
    const seen = (u: string, t: number) => { if (!(lastSeen.get(u)! >= t)) lastSeen.set(u, t); };
    // Chains: first time each chain id appeared on the server (fingerprint log or cloud copy).
    const chainFirst = new Map<string, number>();
    const chainSeen = (c: string, t: number) => { if (!(chainFirst.get(c)! <= t)) chainFirst.set(c, t); };

    for (const f of fps) {
        const t = ms(f.received_at);
        seen(f.user_id, t); chainSeen(f.chain, t);
        events.push({ at: f.received_at, author: emailOf(f.user_id), chain: shortChain(f.chain), kind: 'entry' });
    }
    for (const w of wits) {
        seen(w.user_id, ms(w.created_at));
        events.push({ at: w.created_at, author: emailOf(w.user_id), chain: shortChain(w.chain), kind: 'witness' });
    }

    const sealTimes: number[] = [];
    const waitingList: WaitingStamp[] = [];
    let confirmed = 0, notSent = 0;
    for (const c of chains) {
        seen(c.user_id, ms(c.updated_at)); chainSeen(c.chain, ms(c.created_at));
        const author = emailOf(c.user_id);
        const lines = (c.seals ?? '').split('\n').filter((l) => l.trim());
        let anyConfirmed = false;
        lines.forEach((line, i) => {
            const s = sealFacts(line);
            if (!s) { problems.push(`Chain ${shortChain(c.chain)} (${author}): seal line ${i + 1} in the cloud copy is not readable.`); return; }
            sealTimes.push(ms(s.at)); seen(c.user_id, ms(s.at));
            events.push({ at: s.at, author, chain: shortChain(c.chain), kind: 'seal' });
            if (s.ots.length === 0) notSent++;
            else if (s.ots.includes('anchored')) { confirmed++; anyConfirmed = true; }
            else {
                const waitingMs = Math.max(0, now - ms(s.at));
                waitingList.push({ author, chain: shortChain(c.chain), seal: s.seal, sealedAt: s.at, waitingMs, late: waitingMs > STAMP_LATE_MS });
            }
        });
        // ponytail: the server keeps no "confirmed at" time; the chain's last cloud change is the honest upper bound.
        if (anyConfirmed) events.push({ at: c.updated_at, by: true, author, chain: shortChain(c.chain), kind: 'stamp confirmed' });
    }

    events.sort((a, b) => ms(b.at) - ms(a.at));
    waitingList.sort((a, b) => b.waitingMs - a.waitingMs);
    return {
        totals: {
            authors: win([...lastSeen.values()]),
            chains: win([...chainFirst.values()]),
            entries: win(fps.map((f) => ms(f.received_at))),
            seals: win(sealTimes),
            witnesses: win(wits.map((w) => ms(w.created_at))),
        },
        stamps: { confirmed, waiting: waitingList.length, notSent, waitingList },
        events: events.slice(0, 50),
        problems,
    };
}
