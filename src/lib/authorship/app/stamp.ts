/* Authorship Phase 4 step 3: the ONE export door. Every export (a picture download, a film, a frame) passes its
   bytes through `stampExport` right before saving:
     1. seal the record (reason 'export') so the file can point at a sealed head;
     2. write the plain copyright notice (notice.ts) with the creator's OWN credit;
     3. sign Content Credentials (injected — step 4 brings the real signer).
   It NEVER throws and never blocks the save: anything that goes wrong goes to the Bell in plain words and the
   result says exactly what the file carries. Two hard rules:
   - A file that arrived with its maker's Content Credentials (Google's AI pictures) is never saved with a broken
     credential: if our own credential can't be signed, the ORIGINAL bytes are saved, untouched.
   - Someone else's copyright notice is never overwritten: the file is saved as it came.
   Pure: no stores, no network — the app binding is export-door.ts. */
import { addNotice, NoticeError, sniffNoticeFormat, type DigitalSource, type NoticeFacts, type NoticeFormat } from './notice.ts';

export type StampBellKind = 'error' | 'warning' | 'info';

export interface CredentialRequest {
    /** The file WITH our notice, ready to sign. */
    bytes: Uint8Array;
    /** The file as it came (kept as an ingredient when it carries its maker's credential). */
    original: Uint8Array;
    format: NoticeFormat;
    facts: NoticeFacts;
    hadContentCredentials: boolean;
}

export interface StampDeps {
    /** The signed-in creator's credit (Settings → Authorship "Credit as"), or null when none is set. */
    credit: () => Promise<string | null>;
    /** Seals the project for this export and returns the head the file should point at (null = no record yet). */
    seal: (projectId: string) => Promise<string | null>;
    /** Content Credentials signer (step 4). Missing = not set up yet (said plainly, never faked). */
    credentials?: (req: CredentialRequest) => Promise<Uint8Array>;
    bell: (kind: StampBellKind, message: string, detail?: string) => void;
    now?: () => Date;
}

export interface StampInput {
    bytes: Uint8Array;
    projectId: string | null;
    title?: string;
    /** IPTC digital source type: what made the picture/film (e.g. a cut with AI shots in it). */
    digitalSource?: DigitalSource;
}

/** What the saved file carries. `saved` is the bytes to write — ALWAYS present. */
export interface StampResult {
    saved: Uint8Array;
    /** 'stamped' = notice + Content Credentials, 'noticed' = notice only, 'original' = the file as it came. */
    carries: 'stamped' | 'noticed' | 'original';
    format: NoticeFormat | null;
    sealHead: string | null;
    /** Plain reason when it carries less than both layers (also rung on the Bell, except 'unsupported'). */
    reason?: 'unsupported' | 'no-credit' | 'theirs' | 'broken' | 'no-credentials' | 'credentials-failed' | 'kept-maker-credential';
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function stampExport(input: StampInput, deps: StampDeps): Promise<StampResult> {
    const original = input.bytes;
    const asCame = (reason: StampResult['reason'], format: NoticeFormat | null = null, sealHead: string | null = null): StampResult =>
        ({ saved: original, carries: 'original', format, sealHead, reason });

    let credit: string | null = null;
    try { credit = (await deps.credit())?.trim() || null; }
    catch (e) { deps.bell('error', "Saved without your copyright notice: your credit couldn't be read", msg(e)); return asCame('no-credit'); }
    if (!credit) {
        deps.bell('warning', 'Saved without your copyright notice: add the name to credit in Settings → Authorship → Credit as');
        return asCame('no-credit');
    }

    let sealHead: string | null = null;
    if (input.projectId) {
        try { sealHead = await deps.seal(input.projectId); }
        catch (e) { deps.bell('warning', "Saved without the link to your sealed record: the seal couldn't be made", msg(e)); }
    }

    const facts: NoticeFacts = {
        credit,
        year: (deps.now?.() ?? new Date()).getFullYear(),
        ...(input.title?.trim() ? { title: input.title.trim() } : {}),
        ...(sealHead ? { sealHead } : {}),
        ...(input.digitalSource ? { digitalSource: input.digitalSource } : {}),
    };

    let noticed: ReturnType<typeof addNotice>;
    try { noticed = addNotice(original, facts); }
    catch (e) {
        if (e instanceof NoticeError && e.code === 'unsupported') return asCame('unsupported', null, sealHead);
        if (e instanceof NoticeError && e.code === 'conflict') {
            deps.bell('warning', "Saved as it came: this file already carries someone else's copyright notice", e.message);
            return asCame('theirs', null, sealHead);
        }
        if (e instanceof NoticeError && e.code === 'bad-credit') {
            deps.bell('warning', 'Saved without your copyright notice: fix the name in Settings → Authorship → Credit as', e.message);
            return asCame('no-credit', null, sealHead);
        }
        deps.bell('error', "Saved as it came: the copyright notice couldn't be written into this file", msg(e));
        return asCame('broken', null, sealHead);
    }

    const keepMaker = noticed.hadContentCredentials;
    const fallback = (reason: 'no-credentials' | 'credentials-failed', detail?: string): StampResult => {
        if (keepMaker) {
            deps.bell('warning', "Saved as it came: it carries its maker's Content Credentials, and ours couldn't be added, so nothing was changed", detail);
            return asCame('kept-maker-credential', noticed.format, sealHead);
        }
        deps.bell('warning', reason === 'no-credentials'
            ? 'Saved with your copyright notice, without Content Credentials (not set up yet)'
            : 'Saved with your copyright notice, without Content Credentials', detail);
        return { saved: noticed.bytes, carries: 'noticed', format: noticed.format, sealHead, reason };
    };

    if (!deps.credentials) return fallback('no-credentials');
    try {
        const signed = await deps.credentials({ bytes: noticed.bytes, original, format: noticed.format, facts, hadContentCredentials: keepMaker });
        if (!(signed instanceof Uint8Array) || signed.length <= noticed.bytes.length) throw new Error('the signer returned no signed file');
        return { saved: signed, carries: 'stamped', format: noticed.format, sealHead };
    } catch (e) {
        return fallback('credentials-failed', msg(e));
    }
}

const EXT: Record<string, string> = { png: 'png', jpeg: 'jpg', webp: 'webp', mp4: 'mp4', mov: 'mov' };

/** The file name with the extension of what the bytes REALLY are (a JPEG never leaves as ".png").
 *  Unknown kinds keep the name's own extension. */
export function nameForBytes(baseName: string, bytes: Uint8Array): string {
    const fmt = sniffNoticeFormat(bytes);
    if (!fmt) return baseName;
    const stem = baseName.replace(/\.(png|jpe?g|webp|mp4|mov|m4v)$/i, '');
    return `${stem}.${EXT[fmt]}`;
}

