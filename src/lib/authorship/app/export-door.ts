/* The app's binding of the export door (stamp.ts): the real credit, the real record seal, the real Bell.
   Lane owners wire their export buttons to `stampBlob` (Phase 4 step 5) — one action, the button and the AD call
   the same function. Never throws: whatever happens, a Blob comes back to save. */
import { getUserId } from '@/lib/user-storage';
import { supabase } from '@/lib/supabase';
import { APP_VERSION } from '@/lib/version';
import { credentialSigner as browserCredentialSigner } from '../c2pa/browser-signer.ts';
import { useErrorLogStore } from '@/stores/error-log-store';
import { currentCredit } from './credit.ts';
import { getKeeper } from './keeper.ts';
import { nameForBytes, stampExport, type StampDeps, type StampInput, type StampResult } from './stamp.ts';
import type { DigitalSource } from './notice.ts';
import { digitalSourceForAsset, digitalSourceForFilm } from './source-type.ts';
import { useProjectStore } from '@/stores/project-store';
import { currentActor } from './actor.ts';
import { isADWorking } from '@/lib/assistant-director/ad-recorder';
import { isPersonalMode } from '@/lib/personal-mode';

/** Content Credentials signer: the browser builds + hashes, our server signs the claim (c2pa/browser-signer.ts).
 *  Tests (or a desktop build) can swap it with setCredentialSigner. */
let credentialSigner: StampDeps['credentials'] = browserCredentialSigner({
    token: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    appVersion: APP_VERSION,
});
export function setCredentialSigner(fn: StampDeps['credentials']): void { credentialSigner = fn; }

// A batch download (40 pictures) must not ring 40 identical Bells: one per message per 30 s.
const lastRung = new Map<string, number>();
function bell(kind: 'error' | 'warning' | 'info', message: string, detail?: string): void {
    const t = Date.now();
    if (t - (lastRung.get(message) ?? 0) < 30_000) return;
    lastRung.set(message, t);
    useErrorLogStore.getState().log(message, detail, 'Authorship', kind);
}

/** Seal now (reason 'export'); when nothing new happened since the last seal, point at that one. */
async function sealForExport(projectId: string): Promise<string | null> {
    const uid = getUserId();
    if (uid === 'anon') return null;
    const k = getKeeper(uid);
    const fresh = await k.seal(projectId, 'export');
    return (fresh ?? (await k.latestSeal(projectId)))?.statement.head ?? null;
}

export function appStampDeps(): StampDeps {
    // Personal mode: Content Credentials are signed by OUR server (its secret) — not here; stamp.ts says so on the Bell.
    return { credit: currentCredit, seal: sealForExport, credentials: isPersonalMode() ? undefined : credentialSigner, bell };
}

/** Bytes in → what to save out. */
export function stampBytes(input: StampInput): Promise<StampResult> {
    return stampExport(input, appStampDeps());
}

/** Blob in → Blob to save (same type) + what it carries. */
export async function stampBlob(blob: Blob, opts: Omit<StampInput, 'bytes'>): Promise<{ blob: Blob; result: StampResult }> {
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await blob.arrayBuffer()); }
    catch (e) {
        bell('error', "Saved without your copyright notice: the file couldn't be read", (e as Error).message);
        return { blob, result: { saved: new Uint8Array(), carries: 'original', format: null, sealHead: null, reason: 'broken' } };
    }
    const result = await stampExport({ ...opts, bytes }, appStampDeps());
    return { blob: result.carries === 'original' ? blob : new Blob([result.saved as BlobPart], { type: blob.type }), result };
}

// ---- The ONE save step for every export button + AD tool (Phase 4 step 5) ------------------------------------------

/** What made a Bin item (by id, in the open project) — never a guess (app/source-type.ts). */
export function digitalSourceForBinId(assetId: string | null | undefined): DigitalSource | undefined {
    if (!assetId) return undefined;
    const all = useProjectStore.getState().project?.binAssets ?? [];
    const find = (id: string) => all.find(a => a.id === id);
    const a = find(assetId);
    return a ? digitalSourceForAsset(a, find) : undefined;
}

export interface SaveExportOptions {
    /** Defaults to the open project. */
    projectId?: string | null;
    title?: string;
    /** Prefer `binAssetId` (the rule decides); pass this only when the caller KNOWS (e.g. a film: digitalSourceForFilm). */
    digitalSource?: DigitalSource;
    binAssetId?: string | null;
    /** Or the file's media key (the Bin item that holds it is found by key — an id, never a position). */
    mediaKey?: string | null;
}

/** What made the Bin item holding this media key — undefined when no Bin item has it (never a guess). */
export function digitalSourceForMediaKey(mediaKey: string | null | undefined): DigitalSource | undefined {
    if (!mediaKey) return undefined;
    const a = (useProjectStore.getState().project?.binAssets ?? []).find(x => x.mediaKey === mediaKey);
    return a ? digitalSourceForBinId(a.id) : undefined;
}

/** What made a cut film, from its clips' media keys (any AI clip → a composite with AI; else unknown — never a guess). */
export function digitalSourceForFilmKeys(mediaKeys: (string | null | undefined)[]): DigitalSource | undefined {
    const all = useProjectStore.getState().project?.binAssets ?? [];
    const find = (id: string) => all.find(a => a.id === id);
    return digitalSourceForFilm(mediaKeys.map(k => (k ? all.find(a => a.mediaKey === k) : undefined)), find);
}

const sourceFor = (o: SaveExportOptions) => o.digitalSource ?? digitalSourceForBinId(o.binAssetId) ?? digitalSourceForMediaKey(o.mediaKey);

/** `finish.exported` for one saved file (the film, a clip, a picture): a fingerprint of the file's SHA-256 as the
 *  exporter made it, written BEFORE the export seal so the seal covers it. Never throws (record() → the Bell).
 *  ponytail: batch zips (stampForZip) aren't recorded per file — 40 files would mean 40 seals. */
export async function recordExport(projectId: string | null, blob: Blob): Promise<void> {
    const uid = getUserId();
    if (!projectId || uid === 'anon') return;
    let hash: string;
    try {
        // WebCrypto, not the JS hash: a film can be gigabytes.
        const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
        hash = 'sha256:' + Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
    }
    catch (e) { bell('error', "This export wasn't added to your authorship record: the file couldn't be read", (e as Error).message); return; }
    await getKeeper(uid).record(projectId, {
        type: 'finish.exported', w: 'big', by: isADWorking() ? 'ad' : currentActor(),
        refs: [{ role: 'file', content: { kind: 'hash', value: hash } }],
    });
}

/** Notice + Content Credentials, the right extension, then the browser download. Never throws: a failure to stamp
 *  still saves the file (the Bell says what it lacks); only a failure to READ the file is thrown, loudly. */
export async function saveExport(blob: Blob, baseName: string, opts: SaveExportOptions = {}): Promise<{ fileName: string; result: StampResult }> {
    const projectId = opts.projectId !== undefined ? opts.projectId : (useProjectStore.getState().project?.id ?? null);
    const digitalSource = sourceFor(opts);
    await recordExport(projectId, blob);
    const { blob: out, result } = await stampBlob(blob, { projectId, ...(opts.title ? { title: opts.title } : {}), ...(digitalSource ? { digitalSource } : {}) });
    const head = new Uint8Array(await out.slice(0, 64).arrayBuffer());
    const fileName = nameForBytes(baseName, head);
    const href = URL.createObjectURL(out);
    try {
        const a = document.createElement('a');
        a.href = href; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
    } finally {
        setTimeout(() => URL.revokeObjectURL(href), 1000);
    }
    return { fileName, result };
}

/** For a zip of many files (Bin batch download): stamp each file's bytes; returns bytes + real name. */
export async function stampForZip(blob: Blob, baseName: string, opts: SaveExportOptions = {}): Promise<{ bytes: Uint8Array; fileName: string; result: StampResult }> {
    const projectId = opts.projectId !== undefined ? opts.projectId : (useProjectStore.getState().project?.id ?? null);
    const digitalSource = sourceFor(opts);
    const { blob: out, result } = await stampBlob(blob, { projectId, ...(opts.title ? { title: opts.title } : {}), ...(digitalSource ? { digitalSource } : {}) });
    const bytes = new Uint8Array(await out.arrayBuffer());
    return { bytes, fileName: nameForBytes(baseName, bytes), result };
}
