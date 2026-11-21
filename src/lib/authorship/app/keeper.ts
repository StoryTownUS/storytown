/* The record keeper: the ONE place the app writes the authorship record (spec §5).
   - one device key per browser + account (made on first use, private half can't be copied out);
   - one chain per project per browser (another browser = another chain; they never clash);
   - every write is serialised (Web Locks across tabs, a queue inside a tab) and atomic;
   - failures go to the Bell, loudly, and never break the action that was being recorded.
   Uses the core in `../` unchanged. */

import { canonicalize } from '../canonical.ts';
import { commitNew } from '../commit.ts';
import type { CommitKind } from '../commit.ts';
import { entryHash, entryLine, newChainId, nextEntry, startChain } from '../chain.ts';
import { createDeviceKey, deviceKeyFrom } from '../keys.ts';
import type { DeviceKey } from '../keys.ts';
import { sealHead, sealLine } from '../seal.ts';
import { sealUpgradeProblem } from '../upgrade.ts';
import { witnessKeysFile, witnessProblem } from '../witness.ts';
import { mergeTimestamp, parseOts, serializeOts } from '../ots/format.ts';
import { binaryToBytes, bytesToBinary, otsFileName, receiptsFromProof, receiptsProblem } from '../ots/receipts.ts';
import { TYPE_KEY_ADDED, V1 } from '../types.ts';
import type { Actor, Entry, KeyFile, ProviderReceipt, PublicKeyRecord, Ref, Seal, SealReason, Timing, Weight } from '../types.ts';
import { verifyRecord } from '../verify.ts';
import { TYPE_CLAIMED, claimValue, revealLine } from '../reveal.ts';
import type { RecordFiles, Report } from '../verify.ts';
import { openRecordDb, RecordDb } from './store.ts';
import type { ChainRow, DeviceKeyRow, EntryRow, KeyRow, OtsRow, SaltRow, SealRow } from './store.ts';

/** A ref as the app gives it: the content (if any) is fingerprinted here and never stored in the entry. */
export interface AppRef {
    role: string;
    id?: string;
    content?: { kind: CommitKind; value: string };
}

export interface RecordInput {
    type: string;
    w: Weight;
    by?: Actor;
    refs?: AppRef[];
    /** Maker + model + the maker's generation id (raw; fingerprinted here). */
    provider?: { name: string; model: string; generationId?: string | null; bridge?: string | null } | null;
    cause?: number | null;
    t?: Timing | null;
}

export interface Recorded { chain: string; seq: number }

export type BellKind = 'error' | 'warning' | 'info' | 'success';

export interface KeeperDeps {
    userId: string;
    now?: () => Date;
    subtle?: SubtleCrypto;
    bell?: (kind: BellKind, message: string, detail?: string) => void;
}

export interface MergeResult {
    ok: boolean;
    report: Report;
    chainsAdded: number;
    entriesAdded: number;
    sealsAdded: number;
    /** Seals this browser already had that came in with more receipts (witness / Bitcoin) and were upgraded. */
    sealsUpgraded: number;
    conflicts: string[];
}

export interface KeeperStatus {
    keyId: string | null;
    keyCreatedAt: string | null;
    report: Report | null;
}

const BELL_GAP_MS = 5 * 60 * 1000;

export class RecordKeeper {
    private queue: Promise<unknown> = Promise.resolve();
    private dbp: Promise<RecordDb> | null = null;
    private device: DeviceKey | null = null;
    private deviceCreatedAt: string | null = null;
    private lastBell = new Map<string, number>();
    private toldOnce = new Set<string>();

    constructor(private deps: KeeperDeps) {}

    get userId(): string { return this.deps.userId; }
    private now(): Date { return this.deps.now ? this.deps.now() : new Date(); }
    private at(): string { return this.now().toISOString(); }
    private account(): string | null { return this.deps.userId && this.deps.userId !== 'anon' ? `sb:${this.deps.userId}` : null; }
    private db(): Promise<RecordDb> {
        if (!this.dbp) this.dbp = openRecordDb(this.deps.userId).then(d => new RecordDb(d));
        return this.dbp;
    }

    private bell(kind: BellKind, message: string, detail?: string, throttleKey?: string): void {
        if (throttleKey) {
            const last = this.lastBell.get(throttleKey) ?? 0;
            const t = Date.now();
            if (t - last < BELL_GAP_MS) {
                console.warn(`[authorship] ${message}`, detail ?? '');
                return;
            }
            this.lastBell.set(throttleKey, t);
        }
        if (this.deps.bell) this.deps.bell(kind, message, detail);
        else console.warn(`[authorship] ${kind}: ${message}`, detail ?? '');
    }

    /** Runs fn alone: across tabs (Web Locks, per account) and inside this tab (queue). */
    private exclusive<T>(fn: () => Promise<T>): Promise<T> {
        const run = (): Promise<T> => {
            const locks = (globalThis.navigator as Navigator | undefined)?.locks;
            return locks ? locks.request(`storytown-authorship:${this.deps.userId}`, fn) as Promise<T> : fn();
        };
        const p = this.queue.then(run, run);
        this.queue = p.catch(() => undefined);
        return p;
    }

    // ── Device key ──

    private async deviceKey(db: RecordDb): Promise<DeviceKey> {
        if (this.device) return this.device;
        const row = await db.get<DeviceKeyRow>('device', 'device');
        if (row) {
            this.device = await deviceKeyFrom(row.keyPair, this.deps.subtle);
            this.deviceCreatedAt = row.createdAt;
            return this.device;
        }
        const dk = await createDeviceKey(this.deps.subtle);
        const createdAt = this.at();
        await db.write([
            { store: 'device', mode: 'add', value: { k: 'device', keyPair: dk.keyPair, id: dk.signer.keyId, createdAt } satisfies DeviceKeyRow },
            { store: 'keys', mode: 'put', value: { id: dk.signer.keyId, rec: { kind: 'device', alg: 'ES256', jwk: dk.jwk } } satisfies KeyRow },
        ]);
        this.device = dk;
        this.deviceCreatedAt = createdAt;
        return dk;
    }

    // ── Chains ──

    private async lastEntry(db: RecordDb, row: ChainRow): Promise<Entry | null> {
        if (row.lastSeq < 0) return null;
        const e = await db.get<EntryRow>('entries', [row.chain, row.lastSeq]);
        if (!e) throw new Error(`authorship: decision ${row.lastSeq} of chain ${row.chain} is missing in this browser`);
        return JSON.parse(e.line) as Entry;
    }

    /** This browser's chain for the project; starts one (chain.start + key.added) on first use. */
    private async myChain(db: RecordDb, projectId: string): Promise<{ row: ChainRow; head: Entry }> {
        const dk = await this.deviceKey(db);
        const rows = await db.byIndex<ChainRow>('chains', projectId);
        const mine = rows.find(r => r.mine && r.keyId === dk.signer.keyId);
        if (mine) {
            const head = await this.lastEntry(db, mine);
            if (head) return { row: mine, head };
        }
        // Heads of the project's other chains this browser knows: links the new chain to earlier work.
        const continues: string[] = [];
        for (const r of rows) {
            const h = await this.lastEntry(db, r).catch(() => null);
            if (h) continues.push(entryHash(h));
        }
        const at = this.at();
        const chain = newChainId();
        const projectFp = commitNew('text', projectId);
        const [start, added] = startChain({
            chain, at, account: this.account(), keyId: dk.signer.keyId,
            projectRef: { role: 'project', id: projectId, c: projectFp.c }, continues,
        });
        const row: ChainRow = { chain, projectId, mine: true, keyId: dk.signer.keyId, lastSeq: added.seq, createdAt: at };
        await db.write([
            { store: 'entries', mode: 'add', value: { chain, seq: 0, line: entryLine(start) } satisfies EntryRow },
            { store: 'entries', mode: 'add', value: { chain, seq: 1, line: entryLine(added) } satisfies EntryRow },
            { store: 'salts', mode: 'put', value: { ...projectFp, projectId } satisfies SaltRow },
            { store: 'chains', mode: 'put', value: row },
            { store: 'outbox', mode: 'add', value: { projectId, chain, seq: 0, hash: entryHash(start), at } },
            { store: 'outbox', mode: 'add', value: { projectId, chain, seq: 1, hash: entryHash(added), at } },
        ]);
        return { row, head: added };
    }

    // ── Public API ──

    /** Writes one decision. Never throws: a failure goes to the Bell and returns null. */
    async record(projectId: string, input: RecordInput): Promise<Recorded | null> {
        try {
            return await this.exclusive(async () => {
                const db = await this.db();
                const { row, head } = await this.myChain(db, projectId);
                const salts: SaltRow[] = [];
                const fp = (kind: CommitKind, value: string): string => {
                    const s = commitNew(kind, value);
                    salts.push({ ...s, projectId });
                    return s.c;
                };
                const refs: Ref[] = (input.refs ?? []).map(r => {
                    const out: Ref = { role: r.role };
                    if (r.id) out.id = r.id;
                    if (r.content) out.c = fp(r.content.kind, r.content.value);
                    return out;
                });
                const provider: ProviderReceipt | null = input.provider
                    ? {
                        name: input.provider.name, model: input.provider.model,
                        gen: input.provider.generationId ? fp('text', input.provider.generationId) : null,
                        bridge: input.provider.bridge ?? null,
                    }
                    : null;
                const at = this.at();
                // KR-1: a cause must be an EARLIER entry of this chain; one that isn't (a seq from another project's chain)
                // is written as no cause — said in the console, never a failed write of the decision itself.
                const seq = head ? head.seq + 1 : 0;
                let cause = input.cause ?? null;
                if (cause !== null && !(Number.isInteger(cause) && cause >= 0 && cause < seq)) {
                    console.warn(`[authorship] ${input.type}: cause ${cause} is not an earlier entry of this chain (next seq ${seq}) — written with no cause.`);
                    cause = null;
                }
                const entry = nextEntry(row.chain, head, {
                    type: input.type, w: input.w, by: input.by ?? 'you', at, account: this.account(),
                    refs, provider, cause, t: input.t ?? null,
                });
                await db.write([
                    { store: 'entries', mode: 'add', value: { chain: row.chain, seq: entry.seq, line: entryLine(entry) } satisfies EntryRow },
                    ...salts.map(s => ({ store: 'salts' as const, mode: 'put' as const, value: s })),
                    { store: 'chains', mode: 'put', value: { ...row, lastSeq: entry.seq } satisfies ChainRow },
                    { store: 'outbox', mode: 'add', value: { projectId, chain: row.chain, seq: entry.seq, hash: entryHash(entry), at } },
                ]);
                return { chain: row.chain, seq: entry.seq };
            });
        } catch (err) {
            // KR-1: background info (amber) — the work itself is saved; the AD must never call the project blocked by it.
            this.bell('warning', "Authorship record: a decision couldn't be written", `${input.type}: ${(err as Error).message}`, 'record');
            return null;
        }
    }

    /** The newest seal of this browser's own chain for a project (what an exported file points at), or null. */
    async latestSeal(projectId: string): Promise<Seal | null> {
        const db = await this.db();
        const dk = await this.deviceKey(db);
        const row = (await db.byIndex<ChainRow>('chains', projectId)).find(r => r.mine && r.keyId === dk.signer.keyId);
        if (!row) return null;
        const seals = await db.seals(row.chain);
        const last = seals[seals.length - 1];
        return last ? (JSON.parse(last.line) as Seal) : null;
    }

    /**
     * Signs this browser's chain for the project. `export`: always, unless the head is already sealed.
     * `session_end`: at most once a day, and only when something new happened. Returns the seal (or null = nothing to do).
     * A failure THROWS after telling the Bell (the export must not claim "sealed" when it isn't).
     */
    /** This browser's seals that still miss a receipt: no witness yet, or not in Bitcoin yet (no anchored receipt). The Phase 2 stamper/witness loop works through these. */
    async sealsToUpgrade(projectId: string): Promise<Seal[]> {
        const db = await this.db();
        const out: Seal[] = [];
        for (const c of (await db.all<ChainRow>('chains')).filter(c => c.projectId === projectId && c.mine)) {
            for (const r of await db.seals(c.chain)) {
                const s = JSON.parse(r.line) as Seal;
                if (s.witness === null || !s.ots.some(o => o.state === 'anchored')) out.push(s);
            }
        }
        return out;
    }

    /** This browser's seals not yet in Bitcoin: not stamped, or no calendar confirmed yet (ONE anchored = done). */
    async sealsNeedingBitcoin(projectId: string): Promise<Seal[]> {
        return (await this.sealsToUpgrade(projectId)).filter(s => !s.ots.some(o => o.state === 'anchored'));
    }

    /** This browser's seals our server hasn't witnessed yet. */
    async sealsNeedingWitness(projectId: string): Promise<Seal[]> {
        return (await this.sealsToUpgrade(projectId)).filter(s => s.witness === null);
    }

    /** A public key from this browser's record (the witness checks the creator's signature with it). */
    async publicKey(id: string): Promise<PublicKeyRecord | undefined> {
        return (await (await this.db()).get<KeyRow>('keys', id))?.rec;
    }

    /** A seal's Bitcoin proof bytes, if this browser has them. */
    async otsProof(chain: string, seal: number): Promise<Uint8Array | undefined> {
        return (await (await this.db()).get<OtsRow>('ots', otsFileName(chain, seal)))?.bytes;
    }

    /** Add receipts to a seal. Only `next.statement` + `sig` (must equal the stored seal's), `next.witness` and `proof`
     *  are read: they are applied ONTO THE STORED SEAL inside one locked write (across tabs), so a caller holding an
     *  older copy can never undo another tab's receipt. Witness: kept if the stored seal has one (first wins), else
     *  added. Bitcoin: the given proof is JOINED with the stored one (joining only adds) and the receipts are read
     *  off the joined proof. The frozen rule (../upgrade.ts) still checks the result. Refused → Bell (once per seal
     *  and reason per session) + throw. Returns the stored seal after the write. */
    async upgradeSeal(next: Seal, proof?: Uint8Array): Promise<Seal> {
        const st = next.statement;
        let problem: string | null = null;
        const out = await this.exclusive(async () => {
            const db = await this.db();
            const have = await db.get<SealRow>('seals', [st.chain, st.seal]);
            if (!have) throw new Error(`authorship: no seal ${st.seal} on chain ${st.chain} to add receipts to`);
            const old = JSON.parse(have.line) as Seal;
            const file = otsFileName(st.chain, st.seal);
            const oldProof = (await db.get<OtsRow>('ots', file))?.bytes;
            let joined = oldProof ?? proof;
            if (oldProof && proof && bytesToBinary(oldProof) !== bytesToBinary(proof)) {
                try {
                    const a = parseOts(oldProof), b = parseOts(proof);
                    joined = mergeTimestamp(a.timestamp, b.timestamp) ? serializeOts(a.digest, a.timestamp) : oldProof;
                } catch (err) { problem = (err as Error).message; return old; }
            }
            const merged: Seal = { statement: st, sig: next.sig, witness: old.witness ?? next.witness, ots: old.ots };
            try {
                merged.ots = joined ? receiptsFromProof(merged, joined) : (next.ots.length ? next.ots : old.ots);
            } catch (err) { problem = (err as Error).message.replace(/^authorship: /, ''); return old; }
            problem = sealUpgradeProblem(old, merged)
                ?? (merged.witness && !old.witness ? witnessProblem(st, merged.witness) : null)
                ?? receiptsProblem(merged, joined);
            if (problem) return old;
            const line = sealLine(merged);
            const proofChanged = joined && joined !== oldProof;
            if (line === have.line && !proofChanged) return old;
            await db.write([
                { store: 'seals', mode: 'put', value: { ...have, line } satisfies SealRow },
                ...(proofChanged ? [{ store: 'ots' as const, mode: 'put' as const, value: { file, chain: st.chain, seal: st.seal, bytes: joined! } satisfies OtsRow }] : []),
            ]);
            return merged;
        });
        if (problem) {
            this.bellOnce(`upgrade:${st.chain}:${st.seal}:${problem}`, 'error', "A seal's receipts couldn't be added", `seal ${st.seal}: ${problem}`);
            throw new Error(`authorship: ${problem}`);
        }
        return out;
    }

    /** The same refusal rings the Bell once per session, never again and again (it still goes to the console). */
    private bellOnce(key: string, kind: BellKind, message: string, detail?: string): void {
        if (this.toldOnce.has(key)) { console.warn(`[authorship] ${message}`, detail ?? ''); return; }
        this.toldOnce.add(key);
        this.bell(kind, message, detail);
    }

    async seal(projectId: string, reason: SealReason): Promise<Seal | null> {
        try {
            return await this.exclusive(async () => {
                const db = await this.db();
                const dk = await this.deviceKey(db);
                const rows = await db.byIndex<ChainRow>('chains', projectId);
                const row = rows.find(r => r.mine && r.keyId === dk.signer.keyId);
                if (!row) return null;
                const head = await this.lastEntry(db, row);
                if (!head) return null;
                const seals = await db.seals(row.chain);
                const last = seals[seals.length - 1];
                if (last && last.seq === head.seq) return null;
                if (reason === 'session_end') {
                    const today = this.at().slice(0, 10);
                    if (seals.some(s => s.reason === 'session_end' && s.at.slice(0, 10) === today)) return null;
                }
                const seal = await sealHead({ head, seal: seals.length, reason, at: this.at(), signer: dk.signer });
                await db.write([{
                    store: 'seals', mode: 'add',
                    value: { chain: row.chain, seal: seal.statement.seal, line: sealLine(seal), seq: head.seq, reason, at: seal.statement.at } satisfies SealRow,
                }]);
                return seal;
            });
        } catch (err) {
            this.bell('error', "Authorship record: the seal couldn't be signed", (err as Error).message);
            throw err;
        }
    }

    /** The creator's claim (ledger note "Phase 3 step 1"): records `finish.claimed` with a fingerprint of
     *  JCS({name, title}), seals it (reason 'export': a claim is made when a proof package is made), and returns the
     *  `revealed.jsonl` line that shows the name + title to whoever gets the package. Every package gets a fresh claim
     *  (the name/title are not kept anywhere else). Loud: throws with the real reason. */
    async claim(projectId: string, name: string, title: string): Promise<{ seal: Seal; revealed: string }> {
        if (!name.trim()) throw new Error('A name is needed to sign the claim');
        const value = claimValue(name, title);
        const rec = await this.record(projectId, { type: TYPE_CLAIMED, w: 'big', by: 'you', refs: [{ role: 'claim', content: { kind: 'text', value } }] });
        if (!rec) throw new Error("The claim couldn't be recorded (see the Bell)");
        const seal = await this.seal(projectId, 'export');
        if (!seal || seal.statement.chain !== rec.chain || seal.statement.seq < rec.seq) throw new Error("The claim couldn't be sealed");
        const db = await this.db();
        const row = await db.get<EntryRow>('entries', [rec.chain, rec.seq]);
        const c = row ? (JSON.parse(row.line) as Entry).refs[0]?.c : undefined;
        const salt = c ? await db.get<SaltRow>('salts', c) : undefined;
        if (!c || !salt) throw new Error("The claim's private salt is missing in this browser");
        return { seal, revealed: revealLine({ chain: rec.chain, seq: rec.seq, ref: 0, kind: 'text', value, salt: salt.salt }) + '\n' };
    }

    /** The record's files for one project (what goes in `.storytown` → `authorship/`). Salts are NOT included. */
    /** `use`: 'share' = the files leave the device (export / proof package): each witnessed seal is marked shared, so a
     *  later merge never swaps its witness. 'cloud' = the cloud push: a seal whose cloud copy holds another valid
     *  witness (old data, see merge) is sent with the cloud's, so the database's upgrade rule accepts the row. */
    async files(projectId: string, use?: 'share' | 'cloud'): Promise<RecordFiles> {
        const db = await this.db();
        const mark: SealRow[] = [];
        const rows = (await db.byIndex<ChainRow>('chains', projectId)).sort((a, b) => a.chain.localeCompare(b.chain));
        const out: RecordFiles = {};
        const sealLines: string[] = [];
        const keyIds = new Set<string>();
        for (const r of rows) {
            const entries = await db.entries(r.chain);
            if (!entries.length) continue;
            out[`chains/${r.chain}.jsonl`] = entries.map(e => e.line).join('\n') + '\n';
            for (const e of entries) {
                const parsed = JSON.parse(e.line) as Entry;
                if (parsed.type === TYPE_KEY_ADDED) for (const ref of parsed.refs) if (ref.role === 'key' && ref.id) keyIds.add(ref.id);
            }
            for (const s of await db.seals(r.chain)) {
                const cw = use === 'cloud' ? s.cloudWitness : undefined;
                sealLines.push(cw ? sealLine({ ...(JSON.parse(s.line) as Seal), witness: cw }) : s.line);
                if (use === 'share' && !s.shared && (JSON.parse(s.line) as Seal).witness) mark.push({ ...s, shared: true });
                const proof = await db.get<OtsRow>('ots', otsFileName(s.chain, s.seal));
                if (proof) out[proof.file] = bytesToBinary(proof.bytes);
            }
        }
        if (mark.length) await db.write(mark.map(value => ({ store: 'seals' as const, mode: 'put' as const, value })));
        if (sealLines.length) out['seals.jsonl'] = sealLines.join('\n') + '\n';
        const wk = witnessKeysFile(sealLines.map(l => (JSON.parse(l) as Seal).witness?.key).filter((k): k is string => !!k));
        if (wk) out['witness-keys.json'] = wk;
        const keys: KeyFile = { v: V1, keys: {} };
        for (const id of [...keyIds].sort()) {
            const k = await db.get<KeyRow>('keys', id);
            if (k) keys.keys[id] = k.rec;
        }
        if (Object.keys(keys.keys).length) out['keys.json'] = canonicalize(keys) + '\n';
        return out;
    }

    /** Private reveal codes for this project (kept by the creator, never shared by default). */
    async saltsFile(projectId: string): Promise<string> {
        const db = await this.db();
        const rows = (await db.byIndex<SaltRow>('salts', projectId)).sort((a, b) => a.c.localeCompare(b.c));
        return rows.map(r => canonicalize({ c: r.c, kind: r.kind, salt: r.salt })).join('\n') + (rows.length ? '\n' : '');
    }

    /**
     * Brings in private reveal codes from the creator's own project file. Only well-formed codes for fingerprints
     * that appear in this project's record are kept; a code already here is never replaced. Returns how many were added.
     */
    async addSalts(projectId: string, text: string): Promise<number> {
        if (!text.trim()) return 0;
        const files = await this.files(projectId);
        const used = new Set<string>();
        for (const [p, t] of Object.entries(files)) {
            if (!p.startsWith('chains/')) continue;
            for (const line of t.slice(0, -1).split('\n')) {
                const e = JSON.parse(line) as Entry;
                for (const r of e.refs) if (r.c) used.add(r.c);
                if (e.provider?.gen) used.add(e.provider.gen);
            }
        }
        const rows: SaltRow[] = [];
        for (const line of text.split('\n')) {
            if (!line.trim()) continue;
            let s: { c?: unknown; salt?: unknown; kind?: unknown };
            try { s = JSON.parse(line); } catch { continue; }
            if (typeof s.c !== 'string' || !used.has(s.c) || typeof s.salt !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(s.salt)
                || (s.kind !== 'text' && s.kind !== 'hash')) continue;
            rows.push({ c: s.c, salt: s.salt, kind: s.kind, projectId });
        }
        if (!rows.length) return 0;
        return this.exclusive(async () => {
            const db = await this.db();
            const fresh: SaltRow[] = [];
            for (const r of rows) if (!(await db.get<SaltRow>('salts', r.c))) fresh.push(r);
            if (fresh.length) await db.write(fresh.map(value => ({ store: 'salts' as const, mode: 'add' as const, value })));
            return fresh.length;
        });
    }

    /** Checks the project's record. Same verifier as the open CLI. */
    async check(projectId: string): Promise<Report> {
        return verifyRecord(await this.files(projectId));
    }

    /**
     * Adds a record that came from the cloud or a file. Checked FIRST; a record that fails is never merged.
     * A chain may only grow: same chain with different decisions = conflict (kept out, said loudly).
     */
    async merge(projectId: string, incoming: RecordFiles, from: string, opts: { cloud?: boolean } = {}): Promise<MergeResult> {
        const report = verifyRecord(incoming);
        const res: MergeResult = { ok: report.ok, report, chainsAdded: 0, entriesAdded: 0, sealsAdded: 0, sealsUpgraded: 0, conflicts: [] };
        if (!report.ok) {
            const e = report.errors[0];
            this.bell('error', `Authorship record from ${from} failed its check, so it wasn't added`, `${e.code} ${e.file}${e.line ? `:${e.line}` : ''} ${e.message}`);
            return res;
        }
        await this.exclusive(async () => {
            const db = await this.db();
            if (incoming['keys.json']) {
                const kf = JSON.parse(incoming['keys.json']) as KeyFile;
                await db.write(Object.entries(kf.keys).map(([id, rec]) => ({ store: 'keys' as const, mode: 'put' as const, value: { id, rec } satisfies KeyRow })));
            }
            for (const path of Object.keys(incoming).filter(p => p.startsWith('chains/'))) {
                const chain = path.slice(7, -6);
                const lines = incoming[path].slice(0, -1).split('\n');
                const existing = await db.get<ChainRow>('chains', chain);
                const have = existing ? await db.entries(chain) : [];
                const common = Math.min(have.length, lines.length);
                let fork = -1;
                for (let i = 0; i < common; i++) if (have[i].line !== lines[i]) { fork = i; break; }
                if (fork >= 0 || (existing && existing.projectId !== projectId)) {
                    res.conflicts.push(chain);
                    continue;
                }
                if (lines.length > have.length) {
                    const first = JSON.parse(lines[0]) as Entry;
                    const addedEntry = JSON.parse(lines[1]) as Entry;
                    const keyId = addedEntry.refs.find(r => r.role === 'key')?.id ?? '';
                    const row: ChainRow = existing
                        ? { ...existing, lastSeq: lines.length - 1 }
                        : { chain, projectId, mine: false, keyId, lastSeq: lines.length - 1, createdAt: first.at };
                    await db.write([
                        ...lines.slice(have.length).map((line, i) => ({ store: 'entries' as const, mode: 'add' as const, value: { chain, seq: have.length + i, line } satisfies EntryRow })),
                        { store: 'chains', mode: 'put', value: row },
                    ]);
                    res.entriesAdded += lines.length - have.length;
                    if (!existing) res.chainsAdded++;
                }
            }
            if (incoming['seals.jsonl']) {
                for (const line of incoming['seals.jsonl'].slice(0, -1).split('\n')) {
                    const s = JSON.parse(line) as Seal;
                    const st = s.statement;
                    if (res.conflicts.includes(st.chain)) continue;
                    const have = await db.get<SealRow>('seals', [st.chain, st.seal]);
                    const haveSeal = have ? JSON.parse(have.line) as Seal : null;
                    const file = otsFileName(st.chain, st.seal);
                    const label = `${st.chain} seal ${st.seal}`;
                    // What was signed must be identical; a witness, once set, too.
                    if (haveSeal && (canonicalize(haveSeal.statement) !== canonicalize(st) || haveSeal.sig !== s.sig)) { res.conflicts.push(label); continue; }
                    // Two DIFFERENT witnesses (old data: before the witness route kept the first one, two copies of
                    // this seal each asked). Both are our server's valid signatures over the same statement, so every
                    // record holding either one verifies. Keep the cloud's (the server's first that reached it) unless
                    // this device already shared its own in a file; then keep both where they are (one quiet Bell).
                    let witness = haveSeal?.witness ?? s.witness;
                    let swapWitness = false;
                    if (haveSeal?.witness && s.witness && canonicalize(haveSeal.witness) !== canonicalize(s.witness)) {
                        if (witnessProblem(st, haveSeal.witness) || witnessProblem(st, s.witness)) { res.conflicts.push(`${label} witness`); continue; }
                        if (opts.cloud && !have!.shared) { witness = s.witness; swapWitness = true; }
                        else {
                            if (opts.cloud && !have!.cloudWitness) await db.write([{ store: 'seals', mode: 'put', value: { ...have!, cloudWitness: s.witness } satisfies SealRow }]);
                            this.bellOnce(`witness2:${label}`, 'warning', `Seal ${st.seal} has two Story Town witnesses`,
                                `This browser keeps the one already in your exported file; ${from} keeps the other. Both are valid — nothing to do.`);
                        }
                    }
                    // A witness is taken only if Story Town's PUBLISHED key confirms it (never a key from the file).
                    if (s.witness && !haveSeal?.witness && witnessProblem(st, s.witness)) { res.conflicts.push(`${label} witness`); continue; }
                    // Bitcoin: join both proofs (joining only adds), then read the receipts off the joined proof.
                    const mineProof = (await db.get<OtsRow>('ots', file))?.bytes;
                    let proof = mineProof;
                    if (incoming[file] !== undefined) {
                        let theirs: Uint8Array;
                        try {
                            theirs = binaryToBytes(incoming[file]);
                            receiptsFromProof(s, theirs); // must belong to this seal
                        } catch { res.conflicts.push(`${label} Bitcoin receipt`); continue; }
                        if (!proof) proof = theirs;
                        else {
                            const a = parseOts(proof), b = parseOts(theirs);
                            if (mergeTimestamp(a.timestamp, b.timestamp)) proof = serializeOts(a.digest, a.timestamp);
                        }
                    }
                    const final: Seal = {
                        statement: st, sig: s.sig,
                        witness,
                        ots: proof ? receiptsFromProof(s, proof) : (haveSeal?.ots ?? []),
                    };
                    // No proof here or incoming → no Bitcoin receipts are taken (receipts are only ever read off a proof).
                    const finalLine = sealLine(final);
                    const proofOp = proof && proof !== mineProof
                        ? [{ store: 'ots' as const, mode: 'put' as const, value: { file, chain: st.chain, seal: st.seal, bytes: proof } satisfies OtsRow }] : [];
                    if (!have) {
                        await db.write([
                            { store: 'seals', mode: 'add', value: { chain: st.chain, seal: st.seal, line: finalLine, seq: st.seq, reason: st.reason, at: st.at } satisfies SealRow },
                            ...proofOp,
                        ]);
                        res.sealsAdded++;
                        continue;
                    }
                    if (finalLine === have.line && !proofOp.length) continue;
                    if (sealUpgradeProblem(swapWitness ? { ...haveSeal!, witness: null } : haveSeal!, final)) { res.conflicts.push(label); continue; }
                    const fresh = (await db.get<SealRow>('seals', [st.chain, st.seal]))!; // may carry cloudWitness written above
                    await db.write([{ store: 'seals', mode: 'put', value: { ...fresh, line: finalLine } satisfies SealRow }, ...proofOp]);
                    if (finalLine !== have.line) res.sealsUpgraded++;
                }
            }
        });
        if (res.conflicts.length) {
            res.ok = false;
            this.bellOnce(`merge:${from}:${res.conflicts.join(',')}`, 'error', `Authorship record from ${from}: ${res.conflicts.length} part(s) disagree with this browser's copy and were kept out`, res.conflicts.join(', '));
        }
        return res;
    }

    /** This browser's key and what it has signed (all projects), plus fingerprints still waiting for the server log. */
    async deviceInfo(): Promise<{ keyId: string | null; createdAt: string | null; sealsSigned: number; projects: number; waiting: number }> {
        const db = await this.db();
        const row = await db.get<DeviceKeyRow>('device', 'device');
        const chains = (await db.all<ChainRow>('chains')).filter(c => c.mine && row && c.keyId === row.id);
        let sealsSigned = 0;
        for (const c of chains) sealsSigned += (await db.seals(c.chain)).length;
        return {
            keyId: row?.id ?? null, createdAt: row?.createdAt ?? null, sealsSigned,
            projects: new Set(chains.map(c => c.projectId)).size,
            waiting: (await db.all('outbox')).length,
        };
    }

    async status(projectId: string | null): Promise<KeeperStatus> {
        const db = await this.db();
        const row = await db.get<DeviceKeyRow>('device', 'device');
        const report = projectId && (await db.byIndex<ChainRow>('chains', projectId)).length ? await this.check(projectId) : null;
        return { keyId: row?.id ?? null, keyCreatedAt: row?.createdAt ?? null, report };
    }

    /** Fingerprints waiting to go to the server log (step 5 sends them), each with its own entry (the sender
     *  builds the words-free step from it — `step-row.ts`). No entry found → `entry: null`, the fingerprint still goes. */
    async outbox(limit = 200): Promise<{ n: number; projectId: string; chain: string; seq: number; hash: string; at: string; entry: Entry | null }[]> {
        const db = await this.db();
        const rows = (await db.all<{ n: number; projectId: string; chain: string; seq: number; hash: string; at: string }>('outbox')).slice(0, limit);
        return Promise.all(rows.map(async r => {
            const e = await db.get<EntryRow>('entries', [r.chain, r.seq]);
            return { ...r, entry: e ? JSON.parse(e.line) as Entry : null };
        }));
    }
    async outboxSent(ns: number[]): Promise<void> {
        await (await this.db()).deleteOutbox(ns);
    }
}

const keepers = new Map<string, RecordKeeper>();
let defaultDeps: Omit<KeeperDeps, 'userId'> = {};

/** The app sets the Bell + clock once (authorship/app/taps). Tests pass their own. */
export function configureKeepers(deps: Omit<KeeperDeps, 'userId'>): void {
    defaultDeps = deps;
    keepers.clear();
}

/** One keeper per account in this tab. */
export function getKeeper(userId: string): RecordKeeper {
    let k = keepers.get(userId);
    if (!k) {
        k = new RecordKeeper({ ...defaultDeps, userId });
        keepers.set(userId, k);
    }
    return k;
}
