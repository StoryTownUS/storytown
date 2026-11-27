/* The record inside the project file and in the cloud (Phase 1 step 6). Spec §9.
   - Export: finish.exported (fingerprint of project.json) → seal ('export') → `authorship/` folder in the .storytown
     (chains, seals, keys, private salts). Failure → Bell; the export itself still happens (loudly incomplete).
   - Import: the file's record is checked, then joined to the open project's record (never replaces it).
   - Cloud: each of this account's chains is pushed to `authorship_chains` (the database refuses anything but growth)
     and pulled + joined when a project opens. Content never goes to the cloud, only the record. */

import type { Entry, KeyFile, Seal } from '../types.ts';
import type { RecordFiles } from '../verify.ts';
import { V1 } from '../types.ts';
import { canonicalize } from '../canonical.ts';
import type { MergeResult, RecordKeeper } from './keeper.ts';

export const FOLDER = 'authorship/';

type Bell = (kind: 'error' | 'warning', message: string, detail?: string) => void;

/** Minimal zip surface (JSZip). */
export interface ZipLike {
    file(path: string, data: string, opts?: { binary: boolean }): unknown;
    file(path: string): { async(type: 'string' | 'binarystring'): Promise<string> } | null;
    file(re: RegExp): { name: string; async(type: 'string' | 'binarystring'): Promise<string> }[];
}

/** `.ots` Bitcoin proofs are binary: written and read byte for byte (binary strings in RecordFiles). */
const isBinary = (p: string) => p.endsWith('.ots');

/** Adds the record to an export. Returns true when the record is in the file. */
export async function addRecordToZip(zip: ZipLike, keeper: RecordKeeper, projectId: string | null | undefined,
    projectJson: string, bell: Bell, beforeSeal?: () => void, afterSeal?: () => Promise<unknown>): Promise<boolean> {
    if (!projectId) return false;
    try {
        beforeSeal?.();
        await keeper.record(projectId, { type: 'finish.exported', w: 'big', refs: [{ role: 'project', id: projectId, content: { kind: 'text', value: projectJson } }] });
        await keeper.seal(projectId, 'export');
        // Bitcoin: stamp the new seal now so the file carries its (pending) receipt. Never blocks the export long.
        if (afterSeal) await Promise.race([afterSeal().catch(() => undefined), new Promise(r => setTimeout(r, 20_000))]);
        const files = await keeper.files(projectId, 'share');
        if (!Object.keys(files).length) return false;
        for (const [p, t] of Object.entries(files)) zip.file(FOLDER + p, t, isBinary(p) ? { binary: true } : undefined);
        const salts = await keeper.saltsFile(projectId);
        if (salts) zip.file(FOLDER + 'salts.jsonl', salts);
        return true;
    } catch (err) {
        bell('error', "This export doesn't include your authorship record", `${(err as Error).message}. The project itself was exported.`);
        return false;
    }
}

/** Reads `authorship/` from an opened .storytown (null when the file has none — old files open fine). */
/** The record as it comes out of a .storytown file: the open files + the private reveal codes. */
export interface FileRecord { files: RecordFiles; salts: string }

export async function readRecordFromZip(zip: ZipLike): Promise<FileRecord | null> {
    const found = zip.file(/^authorship\//);
    if (!found.length) return null;
    const files: RecordFiles = {};
    let salts = '';
    for (const f of found) {
        const p = f.name.slice(FOLDER.length);
        if (!p || p.endsWith('/')) continue;
        const text = await f.async(isBinary(p) ? 'binarystring' : 'string');
        if (p === 'salts.jsonl') salts = text;
        else files[p] = text;
    }
    return { files, salts };
}

/** Joins a record that came with an imported file into the open project's record. */
export async function importRecord(keeper: RecordKeeper, projectId: string, rec: { files: RecordFiles; salts: string },
    fileName: string): Promise<MergeResult | null> {
    if (!Object.keys(rec.files).some(p => p.startsWith('chains/'))) return null;
    const m = await keeper.merge(projectId, rec.files, `the file ${fileName}`);
    if (m.ok) await keeper.addSalts(projectId, rec.salts);
    return m;
}

/* ── Cloud ─────────────────────────────────────────────────────────────── */

export interface CloudRow {
    chain: string;
    project_id: string;
    last_seq: number;
    lines: string;
    seals: string;
    key_records: string;
    /** Bitcoin proofs of this chain's seals: file name → base64 of the `.ots` bytes (migration 015). */
    ots: Record<string, string>;
}

const b64 = (bin: string) => btoa(bin);
const unb64 = (s: string) => atob(s);
const sig = (r: CloudRow) => `${r.last_seq}|${r.seals.length}|${Object.values(r.ots ?? {}).reduce((n, v) => n + v.length, 0)}`;

/** The parts of the project's record this account may store in the cloud: its own chains, each with its seals and keys. */
export function cloudRows(files: RecordFiles, projectId: string, account: string): CloudRow[] {
    const keys = files['keys.json'] ? (JSON.parse(files['keys.json']) as KeyFile).keys : {};
    const seals = files['seals.jsonl'] ? files['seals.jsonl'].slice(0, -1).split('\n') : [];
    const rows: CloudRow[] = [];
    for (const [p, text] of Object.entries(files)) {
        if (!p.startsWith('chains/')) continue;
        const lines = text.slice(0, -1).split('\n');
        const start = JSON.parse(lines[0]) as Entry;
        if (start.account !== account) continue;
        const keyIds = new Set<string>();
        for (const l of lines) {
            const e = JSON.parse(l) as Entry;
            if (e.type === 'key.added') for (const r of e.refs) if (r.role === 'key' && r.id) keyIds.add(r.id);
        }
        const mine = seals.filter(s => (JSON.parse(s) as Seal).statement.chain === start.chain);
        rows.push({
            chain: start.chain, project_id: projectId, last_seq: lines.length - 1, lines: text,
            seals: mine.length ? mine.join('\n') + '\n' : '',
            key_records: [...keyIds].sort().filter(id => keys[id]).map(id => canonicalize({ id, rec: keys[id] }) + '\n').join(''),
            ots: Object.fromEntries(Object.entries(files)
                .filter(([f]) => f.startsWith(`ots/${start.chain}-`) && isBinary(f))
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([f, bin]) => [f, b64(bin)])),
        });
    }
    return rows;
}

/** Cloud rows (any account's chains for this project the user can read) → record files. */
export function filesFromCloud(rows: CloudRow[]): RecordFiles {
    const files: RecordFiles = {};
    const seals: string[] = [];
    const keys: KeyFile = { v: V1, keys: {} };
    for (const r of [...rows].sort((a, b) => a.chain.localeCompare(b.chain))) {
        files[`chains/${r.chain}.jsonl`] = r.lines;
        if (r.seals) seals.push(...r.seals.slice(0, -1).split('\n'));
        for (const l of r.key_records.split('\n')) if (l) { const k = JSON.parse(l); keys.keys[k.id] = k.rec; }
        for (const [f, v] of Object.entries(r.ots ?? {})) {
            if (f.startsWith(`ots/${r.chain}-`) && isBinary(f) && typeof v === 'string') files[f] = unb64(v);
        }
    }
    if (seals.length) files['seals.jsonl'] = seals.join('\n') + '\n';
    if (Object.keys(keys.keys).length) {
        const sorted: KeyFile = { v: V1, keys: Object.fromEntries(Object.entries(keys.keys).sort(([a], [b]) => a.localeCompare(b))) };
        files['keys.json'] = canonicalize(sorted) + '\n';
    }
    return files;
}

export interface CloudDb {
    pull(projectId: string): Promise<{ rows: CloudRow[] } | { error: string; missing?: boolean }>;
    push(rows: CloudRow[]): Promise<{ ok: true } | { error: string; missing?: boolean }>;
}

const pushed = new Map<string, string>(); // chain → last pushed signature (this tab)
const toldPush = new Set<string>();

/** Pull + join the cloud copy, then push this account's chains if they grew. Never throws; problems → Bell. */
export async function syncWithCloud(keeper: RecordKeeper, db: CloudDb, projectId: string, account: string | null, bell: Bell,
    opts: { pull?: boolean } = {}): Promise<{ pulled: MergeResult | null; pushed: number; skipped?: string }> {
    if (!account) return { pulled: null, pushed: 0, skipped: 'signed-out' };
    let pulled: MergeResult | null = null;
    if (opts.pull !== false) {
        const got = await db.pull(projectId);
        if ('error' in got) {
            if (!got.missing) bell('error', "Your authorship record couldn't be read from the cloud", got.error);
            return { pulled: null, pushed: 0, skipped: got.missing ? 'not-set-up' : 'error' };
        }
        if (got.rows.length) {
            pulled = await keeper.merge(projectId, filesFromCloud(got.rows), 'the cloud', { cloud: true });
            // What the cloud already holds needn't be sent back.
            if (pulled.ok) for (const r of got.rows) pushed.set(r.chain, sig(r));
        }
    }
    const rows = cloudRows(await keeper.files(projectId, 'cloud'), projectId, account)
        .filter(r => pushed.get(r.chain) !== sig(r));
    if (!rows.length) return { pulled, pushed: 0 };
    const res = await db.push(rows);
    if ('error' in res) {
        // The cloud copy may hold receipts this tab hasn't pulled (the server's daily Bitcoin check adds them):
        // a push of the older seal is refused (migration 014). Join the cloud copy, then try once more.
        if (!res.missing && opts.pull === false) return syncWithCloud(keeper, db, projectId, account, bell, { pull: true });
        if (!res.missing && !toldPush.has(res.error)) { // the same refusal rings once per session, not every sync
            toldPush.add(res.error);
            bell('error', "Your authorship record couldn't be saved to the cloud", `${res.error}. It is safe on this device; trying again later.`);
        }
        return { pulled, pushed: 0, skipped: res.missing ? 'not-set-up' : 'error' };
    }
    for (const r of rows) pushed.set(r.chain, sig(r));
    return { pulled, pushed: rows.length };
}

export function _resetCloudForTests(): void { pushed.clear(); toldPush.clear(); }
