/* Every asset THIS AD chat made or used (ad-drawer-2, 2026-11-15) — read from the records the app already keeps, never a
   second list: the chat's turns (pictures / video / sound on a turn, the director's @mentions, and the hidden
   "[studio] <tool> done: …" receipt every tool / file drop leaves with its data), the Make box results + slots, and the
   job list (only to say "making…"). Pure: the live lookups come in as `ChatReaders`. Each ref resolves to Bin ids.
   Receipt shapes are read with `claimsIn` (ad-landing-check) — the SAME parser the AD's landing check uses. */
import type { ADTurn } from '@/stores/ad-conversation-store';
import type { MakeResult } from '@/lib/make-box/make-run';
import type { BinAsset, BibleEntity } from '@/lib/schema';
import { claimsIn } from './ad-landing-check';
import { STUDIO_NOTE } from './ad-honesty';
import { mentionsIn, referencePictureOf } from '@/lib/bible-mentions';
import { withoutIds } from './ad-plain-names';

/** One thing the chat points at, by id / vault key. */
export type ChatRef =
    | { key: string }
    | { binId: string }
    | { clipId: string; take?: number }
    | { segmentId: string }
    | { entityId: string }
    | { shotId: string }
    | { jobId: string };

/** A MEDIA run that did NOT land (a take that failed) — red in the drawer (it also stays in the chat). A non-media tool's
 *  failure (rentCloudGpu…) is never one: it stays in the chat and the Bell only (ad-drawer-3). */
export interface ChatFailure { id: string; what: string; line: string; r?: MakeResult }

/** `media` = the tool's result is a media file (ad-change-check MEDIA_CHECKED); `label` = its plain name (never its key). */
export interface ReceiptTool { reads?: boolean; classification?: string; media?: boolean; label?: string }

/** The file door's receipt name (ad-file-door IMPORT_NOTE_TOOL; the lock pins the two together — that module pulls the
 *  whole AD loop in, this one must stay light). A file drop is no AD tool, so it is read without the registry. */
export const FILE_DROP_TOOL = 'importToBin';

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

/** A receipt's head + the JSON data line it carries (null data = none, or cut past STUDIO_NOTE_MAX). */
export function readReceipt(content: string): { tool: string; ok: boolean; message: string; data: unknown } | null {
    const m = STUDIO_NOTE.exec(content);
    if (!m) return null;
    let data: unknown = null;
    // ponytail: a receipt cut at STUDIO_NOTE_MAX (6000 chars) has broken JSON → its refs are not read. Media results are small.
    for (const line of content.split('\n').slice(1)) {
        if (!line.startsWith('{')) continue;
        try { data = JSON.parse(line); break; } catch { /* not this line */ }
    }
    return { tool: m[1], ok: m[2] === 'done', message: m[3], data };
}

/** What one receipt made or used. A READING tool's data (listBin…) is never "used" — only what a making tool names. */
export function receiptRefs(tool: string, data: unknown, info: ReceiptTool | undefined): ChatRef[] {
    const d = rec(data);
    if (!d || info?.reads) return [];
    const out: ChatRef[] = [];
    for (const c of claimsIn(tool, d)) {
        if (c.binAssetId) out.push({ binId: c.binAssetId });
        if (c.mediaKey) out.push({ key: c.mediaKey });
        if (c.clipId) out.push({ clipId: c.clipId, take: typeof d.take === 'number' ? d.take : undefined });
        if (c.shotId) out.push({ shotId: c.shotId });
    }
    // A file dropped / pasted (importToBin), a frame grab (exportShotFrame): a top-level Bin id / key.
    if (str(d.binAssetId)) out.push({ binId: str(d.binAssetId)! });
    if (str(d.mediaKey)) out.push({ key: str(d.mediaKey)! });
    // The take a GPU clip tool worked FROM (runGpuTool sourceKey) — used by the chat.
    if (str(d.sourceKey)) out.push({ key: str(d.sourceKey)! });
    // A shot take still making (started long job / pending provider job) → its shot; it resolves once the take lands.
    if (str(d.segmentId)) out.push({ segmentId: str(d.segmentId)! });
    const started = rec(d.started);
    if (started && str(started.jobId)) out.push({ jobId: str(started.jobId)! });
    // Story Bible references a shot run sent (makeSegment refs: SentRef[]), a Bible picture made (makeBiblePicture cardId).
    if (Array.isArray(d.refs)) for (const r of d.refs) { const id = str(rec(r)?.entityId); if (id) out.push({ entityId: id }); }
    if (tool === 'makeBiblePicture' && str(d.cardId)) out.push({ entityId: str(d.cardId)! });
    return out;
}

export interface ChatMedia { refs: ChatRef[]; failures: ChatFailure[] }

/** The whole chat, in chat order. `toolOf` = the AD tool registry (getADTool), injected. */
export function chatMedia(i: {
    turns: readonly ADTurn[];
    results: readonly MakeResult[];
    entities: readonly BibleEntity[];
    /** null = the AD tool registry is not loaded yet → only file drops are read from the receipts (never guess a tool). */
    toolOf: ((key: string) => ReceiptTool | undefined) | null;
    /** The Make box's own slots: picture references (Bible ids) + each result shot's wired frames / Bible cables. */
    pictureRefs?: readonly string[];
    shotSlots?: (shotId: string) => { start?: string; end?: string; entityIds: string[] } | null;
}): ChatMedia {
    const refs: ChatRef[] = [];
    const failures: ChatFailure[] = [];
    i.turns.forEach((t, n) => {
        for (const m of [t.image, t.video, t.audio]) if (m?.mediaKey) refs.push({ key: m.mediaKey });
        if (t.role === 'user' && !t.hidden && t.content.includes('@')) {
            for (const f of mentionsIn(t.content, undefined, i.entities).found) refs.push({ entityId: f.entity.id });
        }
        if (!t.hidden || t.role !== 'user') return;
        const r = readReceipt(t.content);
        if (!r) return;
        if (!i.toolOf && r.tool !== FILE_DROP_TOOL) return;
        const info = i.toolOf?.(r.tool);
        if (r.ok) refs.push(...receiptRefs(r.tool, r.data, info));
        // A MEDIA tool that failed: red in the drawer, by its place in the chat (seq, else turn index). Its plain name only.
        else if (info?.media) failures.push({ id: `turn:${t.seq ?? n}`, what: `${info.label ?? 'A take'} · not made`, line: withoutIds(r.message) });
    });
    for (const r of i.results) {
        if (r.mediaKey) refs.push({ key: r.mediaKey });
        if (!r.ok) failures.push({ id: r.id, what: `${r.mode === 'video' ? 'Video' : 'Picture'} · not made`, line: withoutIds(r.line), r });
        const s = r.shotId ? i.shotSlots?.(r.shotId) : null;
        if (s) {
            if (s.start) refs.push({ key: s.start });
            if (s.end) refs.push({ key: s.end });
            for (const id of s.entityIds) refs.push({ entityId: id });
        }
    }
    for (const id of i.pictureRefs ?? []) refs.push({ entityId: id });
    return { refs, failures };
}

export interface ChatReaders {
    /** The timeline's clip → its current key + every take's key (muybridge-handle getClipKeyReader). null = not open. */
    clip?: (clipId: string) => { mediaKey: string | null; takes?: Array<{ take: number; key: string | null }> } | null;
    /** A shot's clip id (segment-store). */
    shotClip?: (segmentId: string) => string | undefined;
    entities: readonly BibleEntity[];
}

/** The refs → Bin asset ids, in chat order, each once. Identity by id / key — never a list position. */
export function chatBinIds(refs: readonly ChatRef[], assets: readonly BinAsset[], rd: ChatReaders): string[] {
    const byKey = new Map(assets.map((a) => [a.mediaKey, a.id]));
    const ids = new Set(assets.map((a) => a.id));
    const out: string[] = [];
    const add = (id: string | undefined) => { if (id && ids.has(id) && !out.includes(id)) out.push(id); };
    const addKey = (k: string | null | undefined) => { if (k) add(byKey.get(k)); };
    const clipKey = (clipId: string, take?: number) => {
        const c = rd.clip?.(clipId);
        if (!c) return;
        addKey(take != null ? c.takes?.find((t) => t.take === take)?.key ?? c.mediaKey : c.mediaKey);
    };
    for (const r of refs) {
        if ('key' in r) addKey(r.key);
        else if ('binId' in r) add(r.binId);
        else if ('clipId' in r) clipKey(r.clipId, r.take);
        else if ('segmentId' in r) { const c = rd.shotClip?.(r.segmentId); if (c) clipKey(c); }
        else if ('entityId' in r) {
            const e = rd.entities.find((x) => x.id === r.entityId);
            const pic = e ? referencePictureOf(e) : null;
            if (pic && 'mediaKey' in pic) addKey(pic.mediaKey);   // the entry's CURRENT picture (the one a run sends)
        } else if ('shotId' in r) { for (const a of assets) if (a.shotRowId === r.shotId) add(a.id); }
    }
    return out;
}

/** Job ids this chat started that are still on the job list → "making…" rows (job-status, read only). */
export function chatJobIds(refs: readonly ChatRef[]): string[] {
    return [...new Set(refs.flatMap((r) => ('jobId' in r ? [r.jobId] : [])))];
}

/** Where a vault key sits on the timeline: the shot whose clip shows it, and which take (the clip key reader). */
export function placeOfKey(key: string, shots: readonly { id: string; clipId?: string }[], clip: ChatReaders['clip']): { shotId: string; take?: number } | null {
    for (const s of shots) {
        const c = s.clipId ? clip?.(s.clipId) : null;
        if (!c) continue;
        const t = c.takes?.find((x) => x.key === key);
        if (t) return { shotId: s.id, take: t.take };
        if (c.mediaKey === key) return { shotId: s.id };
    }
    return null;
}

/** The maker once (ad-drawer-5): "Seedance 2.0 (via OpenRouter) · OpenRouter" → "Seedance 2.0" — a "(via X)" and a
 *  later part the first part already names are dropped. */
export function makerOnce(base: string): string {
    const [head, ...rest] = base.split(' · ');
    const low = head.toLowerCase();
    return [head.replace(/\s*\(via [^)]*\)/i, ''), ...rest.filter((part) => !low.includes(part.trim().toLowerCase()))].join(' · ');
}

/** A drawer row's NAME (ad-drawer-3): what the user sees elsewhere — the shot's card name ("Shot E", ad-plain-names
 *  shotName), what made it (the Bin label's head, ids taken out; a Make box result = its kind, like its card's head),
 *  and the take: "Shot E · New Lines · take 2", "Picture · take 1". Never a clip id, a vault key or a tool's code name. */
export function drawerRowName(p: { label?: string; kind: string; shot?: string | null; take?: number; fromBox?: boolean;
    /** true = the full engine line as saved (the hover); default = the maker said once (ad-drawer-5). */ whole?: boolean }): string {
    const head = (!p.fromBox && withoutIds((p.label ?? '').split(' — ')[0])) || p.kind;
    const base = p.whole ? head : makerOnce(head);
    const shot = p.shot && !base.includes('Shot ') ? p.shot : '';
    const take = p.take != null && !/\b(T\d+|take)\b/i.test(base) ? `take ${p.take}` : '';
    return [shot, base, take].filter(Boolean).join(' · ');
}
