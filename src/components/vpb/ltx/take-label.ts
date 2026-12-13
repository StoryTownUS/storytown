/* THE take label (owner GO 2026-12-08: "the take needs that info"): "Take 4 · 4420 × 1872 · Finished with Kling O3 4K Edit".
   ONE function for every take picker — the shot card's Take list, the clip right-click Take row, the AD's take words.
   Size = the take's REAL made pixels (its probed width/height) — never the asked size;
   unknown = "size unknown". How = from the take's own record (`settings`), in the model name it recorded. Pure. */
import { pxWords } from '@/lib/studio-bridge/upres-ladder';
import { makerDraftOf } from '@/lib/maker-draft';
import { takeGrade } from '@/lib/draft-finish';
import { MADE_WITH, WORDS_SENT, takeWordsOf } from '@/lib/maker-readback';
import { getProviderById, PROVIDERS } from '@/lib/studio-bridge/registry';
import { toolWordOf } from '@/lib/tool-words';
import { formatMB } from '@/lib/bin-set3d';
import { withoutIds } from '@/lib/assistant-director/ad-plain-names';
import type { BinAsset } from '@/lib/schema';
import { NO_PIXELS, type TakeRecipe } from '@/lib/image-recipe';

/** The take-settings row a clip job (Reimagine / Restyle / a finishing card) writes so the label can say how it was made. */
export { MADE_WITH };
const VERB: Record<string, string> = { Reimagine: 'Reimagined', Restyle: 'Restyled', Upscale: 'Upscaled' };

export interface TakeFacts { width?: number; height?: number; settings?: Record<string, string> | null }

/** The take's loud note when its file's pixels could not be measured (never a silent blank). */
export const SIZE_NOT_READ = 'Size';
export const SIZE_NOT_READ_WORDS = "couldn't read the size";
/** An old take whose maker no record holds (take row / header) — said, never blank. */
export const MAKER_NOT_RECORDED = 'maker not recorded';

/** THE add-a-take stamp (owner 2026-12-11): the recipe written onto the take's OWN record — `Model` (who made it),
 *  `Made with` (the card / tool), width × height (the MEASURED pixels). A size the probe couldn't read lands as a loud
 *  `Size` row. A row the caller already wrote wins (it is the same fact, said by the door that knew it first). Pure. */
export function withTakeRecipe<T extends TakeFacts>(take: T, r: TakeRecipe): T {
    const m = /^(\d+)×(\d+)$/.exec(r.size ?? '');
    const s = take.settings ?? {};
    const tool = r.tool?.trim();
    return {
        ...take,
        ...(m ? { width: +m[1], height: +m[2] } : {}),
        settings: {
            ...s,
            ...((s.Model?.trim() || r.modelName.trim()) ? { Model: s.Model?.trim() || r.modelName.trim() } : {}),
            ...(tool && !s[MADE_WITH] && tool !== r.modelName ? { [MADE_WITH]: tool } : {}),
            ...(!m && r.size !== NO_PIXELS && !(take.width && take.height) ? { [SIZE_NOT_READ]: SIZE_NOT_READ_WORDS } : {}),
        },
    };
}

/** take-maker-honest (owner 2026-12-11): the row the old-take filler writes on every take it checked — WHICH record
 *  of that exact take its maker came from ("shot version record" / "Bin recipe" / "your imported file"), or
 *  MAKER_NO_RECORD. A take with this row is never re-guessed; a later stricter rule can find and re-check them. */
export const MAKER_FOUND_IN = 'Maker found in';
export const MAKER_NO_RECORD = 'no record of this take';
/** A tool-only record ("Upscale") — the tool is named, the model is not guessed. */
export const MODEL_NOT_RECORDED = 'model not recorded';
/** When the add-a-take gate (take-recipe 62a8d7e2) started stamping every new take. */
const GATE_AT = Date.parse('2026-12-11T18:37:58Z');

/** A `Model` the FIRST filler (62a8d7e2) wrote with no proof row: an old take (before the gate) whose record is
 *  exactly that filler's output — `Model` (+ its size note) and nothing else (every old door that wrote a Model wrote
 *  other rows with it). That filler read the take's key, which an old pinAssetPath bug could have swapped → re-checked. */
export function takeMakerSuspect(t: (TakeFacts & { createdAt?: number }) | null | undefined): boolean {
    const s = t?.settings;
    return !!s?.Model?.trim() && Object.keys(s).every((k) => k === 'Model' || k === SIZE_NOT_READ) && !((t?.createdAt ?? 0) >= GATE_AT);
}
/** The take shown is missing its size or an honest maker → the filler runs once (take row / shot card). */
export function takeNeedsRecipe(t: (TakeFacts & { createdAt?: number }) | null | undefined): boolean {
    if (!t) return false;
    const s = t.settings ?? {};
    const needMaker = !s[MAKER_FOUND_IN] && (!s.Model?.trim() || takeMakerSuspect(t));
    return needMaker || (!(t.width && t.height) && !s[SIZE_NOT_READ]);
}

export interface RecoveredMaker { model?: string; tool?: string; from: string }
const MODEL_NAMES = () => new Set(PROVIDERS.flatMap((p) => p.models.map((m) => m.name)));
/** A record's maker words: a `manifest|model` id → the model's official name; a model's name → itself; a maker id with
 *  one model → that model; anything else (a tool / card / maker name: "Upscale", "Merge") is a TOOL, model unknown. */
export function makerWords(by: string): Omit<RecoveredMaker, 'from'> {
    const [m, id] = by.split('|');
    if (id) { const n = makerModelName(m, id); return n ? { model: n } : { tool: getProviderById(m)?.name ?? by }; }
    if (MODEL_NAMES().has(by)) return { model: by };
    // a bare model id (old version records: "ltx-2-3-quality-day-to-night") held by exactly one maker → its official name
    const ids = PROVIDERS.flatMap((p) => p.models.filter((x) => x.id === by));
    if (ids.length === 1) return { model: ids[0].name };
    const p = getProviderById(by);
    if (p) return p.models.length === 1 ? { model: p.models[0].name } : { tool: p.name };
    return { tool: by };
}

/** An OLD take's maker, ONLY from a record tied to THAT exact take (owner 2026-12-11: never the card, the shot, a
 *  neighbour or the size): the shot's version record with the SAME media key AND the same take slot, else the Bin
 *  item's own recipe for that media key. A key another take of the clip also points at (a swapped key) → no record.
 *  undefined = no record → "maker not recorded". Pure. */
export function recoverTakeMaker(key: string | null | undefined, takeIndex: number, takeKeys: ReadonlyArray<string | null | undefined>,
    versions: ReadonlyArray<{ mediaKey: string; madeBy: string; takeIndex: number }>, bin: ReadonlyArray<BinFile>): RecoveredMaker | undefined {
    if (!key || takeKeys.filter((k) => k === key).length > 1) return undefined;
    const by = versions.find((v) => v.mediaKey === key && v.takeIndex === takeIndex && v.madeBy && v.madeBy !== 'original')?.madeBy.trim();
    if (by) return { ...makerWords(by), from: 'shot version record' };
    const a = bin.find((b) => b.mediaKey === key);
    const r = a ? binMadeRecord(a) : {};
    const model = r.Model?.trim(), tool = r[MADE_WITH]?.trim();
    return model || tool ? { ...(model ? { model } : {}), ...(tool ? { tool } : {}), from: 'Bin recipe' } : undefined; // the recipe's own modelName field
}

/** The take's real made size in words ("4420 × 1872"), or "size unknown". The take's own width/height = the probe of
 *  its file (every take writer stores it — the same probe its `Resolution` row came from). ponytail: no read of the
 *  `Resolution` row — that would pull video-cell (`takeMadeSize`), whose load sets the shot-length rule. */
export function takeSizeWords(t: TakeFacts | null | undefined): string {
    return t?.width && t.height ? pxWords(t.width, t.height) : t?.settings?.[SIZE_NOT_READ]?.trim() || 'size unknown';
}

/** How the take was made, in plain words — '' when its record says nothing. */
export function takeHowWords(s: Record<string, string> | null | undefined): string {
    if (!s) return '';
    const model = (s.Model ?? '').split(' · ')[0].trim();
    if (makerDraftOf(s) || takeGrade(s)?.grade === 'Draft') return model ? `Draft by ${model}` : 'Draft';
    if (s['Finished from'] || takeGrade(s)?.grade === 'Final') return model ? `Finished with ${model}` : 'Finished';
    const job = s[MADE_WITH]?.trim();
    if (job && model) return `${VERB[job] ?? job} with ${model}`;
    if (/upscal/i.test(model)) return `Upscaled with ${model}`;
    return model ? `made by ${model}` : job ?? '';
}

/** "Take 4 · 4420 × 1872 · Finished with Kling O3 4K Edit" — `n` is the 1-based take number. */
export function takeLabel(n: number, t: TakeFacts | null | undefined): string {
    const how = takeHowWords(t?.settings);
    return `Take ${n} · ${takeSizeWords(t)}${how ? ` · ${how}` : ''}`;
}

/** The clip menu's take row (owner GO 2026-12-11), two short lines: `size` = "1472 × 624" (+ " · Day to Night" — the
 *  Change it card / tool its record says made it), `model` = the model it recorded; `prompt` = the words sent (hover). */
export function takeRowWords(t: TakeFacts | null | undefined): { size: string; model: string; made: string; prompt: string } {
    const s = t?.settings ?? {};
    return { size: takeSizeWords(t), model: (s.Model ?? '').split(' · ')[0].trim(), made: s[MADE_WITH]?.trim() ?? '', prompt: s[WORDS_SENT] ?? takeWordsOf(s).sent ?? '' };
}

/** The take row's header name (owner 2026-12-11): "Original" for the first take, else the MODEL that made it (its
 *  official name — the card / tool only in the hover), else "<tool> · model not recorded", else "maker not recorded". */
export function takeHeaderName(index: number, t: TakeFacts | null | undefined): string {
    if (index === 0) return 'Original';
    const w = takeRowWords(t);
    return w.model || (w.made ? `${w.made} · ${MODEL_NOT_RECORDED}` : MAKER_NOT_RECORDED);
}

/* ═══ BIN LABELS (owner GO 2026-12-08: "in the bin we need a way to know it") ═══
   The SAME words for a Bin file — tile, Get Info, the viewer footer, the download name, the AD's listBin. Built on
   takeSizeWords / takeHowWords above (never a second label rule). Facts come from the file itself (BinAsset width/height
   + `facts`, read by bin-file-facts), how it was made from its own recipe or the timeline take that plays it. */

export { toolWordOf };

/** The maker's official model name from its manifest (identity by id). undefined = not in the app's list. */
export function makerModelName(manifestId: string | undefined, modelId: string | undefined): string | undefined {
    return manifestId && modelId ? getProviderById(manifestId)?.models.find((m) => m.id === modelId)?.name : undefined;
}

/** Where the file plays on the open timeline (muybridge-handle `mediaWhereMap`). */
export interface BinWhere { clipId: string; shot: string | null; take: number; settings?: Record<string, string> }
type BinFile = Pick<BinAsset, 'id' | 'mediaKey' | 'label' | 'labelTyped' | 'width' | 'height' | 'facts' | 'fileKind' | 'lineage' | 'createdAt'>;

/** The take-style record of how a Bin file was made: the timeline take's own record wins, else the file's recipe. */
export function binMadeRecord(a: BinFile, where?: BinWhere | null): Record<string, string> {
    const r = a.lineage?.recipe;
    const p = (r?.params ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const model = str(p.modelName) ?? makerModelName(r?.engine, str(p.modelId));
    const job = str(p.job) ?? a.lineage?.modifier;
    const own: Record<string, string> = { ...(model ? { Model: model } : {}), ...(job ? { [MADE_WITH]: toolWordOf(job) } : {}), ...(str(p.prompt) ? { [WORDS_SENT]: str(p.prompt)! } : {}) };
    return { ...own, ...(where?.settings ?? {}) };
}

const fromWords = (w?: BinWhere | null) => (w?.shot && w.shot !== 'a shot' ? `${w.shot} · Take ${w.take}` : '');
const modelOf = (s: Record<string, string>) => (s.Model ?? '').split(' · ')[0].trim();

/** "DRAFT" / "Finished" when the file's record says so, else null. */
export function binGradeTag(a: BinFile, where?: BinWhere | null): 'DRAFT' | 'Finished' | null {
    const s = binMadeRecord(a, where);
    if (makerDraftOf(s) || takeGrade(s)?.grade === 'Draft') return 'DRAFT';
    return s['Finished from'] || takeGrade(s)?.grade === 'Final' ? 'Finished' : null;
}

/* An auto-made name (a code word, "upscale-video (fal.ai)"; the prompt as a name, "Reimagine — Keep this shot…";
   "seg-…-4k") is replaced by the plain one; a name the person typed is kept. */
const CODE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)+(?: \([^()]*\))?$|^seg-\S*$/;
function isAutoName(label: string, s: Record<string, string>): boolean {
    if (!label || CODE_NAME.test(label) || /^(Reimagine|Restyle) — /.test(label) || /^\w+ed with /.test(label)) return true;
    const tail = / — (.+?)…?$/.exec(label)?.[1]?.trim();
    const words = s[WORDS_SENT] ?? takeWordsOf(s).sent;
    return !!tail && !!words && words.startsWith(tail);
}

/** The plain name of a Bin file: the person's own name, else "Reimagined with Luma Ray 2 · Shot 1A · Take 4". */
export function binItemName(a: BinFile, where?: BinWhere | null): string {
    const label = withoutIds(a.label ?? '');
    const s = binMadeRecord(a, where);
    if (a.labelTyped && label) return label;   // only a name the person gave through Rename is kept as-is
    if (!isAutoName(label, s)) return label.replace(/^([a-z0-9]+(?:-[a-z0-9]+)+) \([^)]*\)/, (_m, job: string) => toolWordOf(job));
    // An app-made "Reimagine — <prompt>" with no record to read (old item / timeline not open) → "Reimagined clip", never the prompt.
    const job = /^(Reimagine|Restyle) — /.exec(label)?.[1];
    const made = [takeHowWords(s) || (job ? `${VERB[job]} clip` : ''), fromWords(where)].filter(Boolean).join(' · ');
    return made || label.replace(CODE_NAME, (m) => toolWordOf(m.split(' (')[0])) || a.mediaKey.split('/').pop() || '—';
}

/** The one line under a Bin tile: "4420 × 1872 · Kling O3 4K Edit"; `from` puts "Shot 1A · Take 4 · " first (viewer). */
export function binItemLine(a: BinFile, where?: BinWhere | null, opts: { from?: boolean } = {}): string {
    const size = a.facts?.unread ? "couldn't read the file" : a.fileKind === 'audio' ? (a.facts?.seconds ? `${a.facts.seconds.toFixed(1)} s` : '') : takeSizeWords(a);
    return [opts.from ? fromWords(where) : '', size, modelOf(binMadeRecord(a, where))].filter(Boolean).join(' · ');
}

/** A plain, readable download name: "Leo test – Shot 1A – Take 4 – Kling O3 4K Edit – 4420x1872.mp4". */
export function binDownloadName(a: BinFile, where: BinWhere | null | undefined, project: string | undefined, ext: string): string {
    const s = binMadeRecord(a, where);
    const parts = [project, where?.shot && where.shot !== 'a shot' ? where.shot : '', where ? `Take ${where.take}` : '',
        modelOf(s) || binItemName(a, where), a.width && a.height ? `${a.width}x${a.height}` : ''];
    return `${parts.map((p) => (p ?? '').replace(/[\/\\:*?"<>|\n\r]+/g, ' ').trim()).filter(Boolean).join(' – ')}.${ext}`;
}

export type BinKindWord = 'Video' | 'Picture' | 'Sound' | 'Matte';
/** Get Info, in plain words — every row from the file's own facts / record; unknown = "unknown", never a guess. */
export interface BinInfo { rows: Array<[string, string]>; from: { words: string; clipId: string } | null; words: string | null }
export function binItemInfo(a: BinFile, kind: 'still' | 'video' | 'audio', where?: BinWhere | null): BinInfo {
    const s = binMadeRecord(a, where);
    const f = a.facts;
    const r = a.lineage?.recipe;
    const job = (r?.params as Record<string, unknown> | undefined)?.job ?? a.lineage?.modifier;
    const isMatte = job === 'video-matte' || /:matte$/.test(a.mediaKey);
    const kindWord: BinKindWord = isMatte ? 'Matte' : kind === 'video' ? 'Video' : kind === 'audio' ? 'Sound' : 'Picture';
    const unknown = 'unknown';
    const door = r?.engine ? getProviderById(r.engine)?.organization : undefined;
    const model = modelOf(s);
    const grade = binGradeTag(a, where);
    const how = s[MADE_WITH] ?? (grade === 'DRAFT' ? 'Draft' : grade === 'Finished' ? 'Finish' : undefined);
    const timed = kind !== 'still';
    const rows: Array<[string, string]> = [
        ['Name', binItemName(a, where)],
        ['Kind', kindWord],
        ...(kind !== 'audio' ? [['Size', a.width && a.height ? pxWords(a.width, a.height) : unknown] as [string, string]] : []),
        ...(timed ? [['Length', f?.seconds ? `${f.seconds.toFixed(1)} s` : unknown] as [string, string]] : []),
        ...(kind === 'video' ? [['Frame rate', f?.fps ? `${+f.fps.toFixed(3)} fps` : unknown], ['Sound', f?.sound === undefined ? unknown : f.sound ? 'yes' : 'no']] as Array<[string, string]> : []),
        ['File type', f?.fileType ?? unknown],
        ['File size', f?.bytes ? formatMB(f.bytes) : unknown],
        ['Made with', model ? [model, door].filter(Boolean).join(' · ') : unknown],
        ['How', how ?? unknown],
        ['Created', a.createdAt ? new Date(a.createdAt).toLocaleString() : unknown],
    ];
    const words = s[WORDS_SENT] ?? takeWordsOf(s).sent ?? null;
    return { rows, from: where && fromWords(where) ? { words: fromWords(where), clipId: where.clipId } : null, words };
}

/** A file the browser can't draw (ProRes) — the plain line the tile and the viewer show instead of a blank. null = it plays. */
export function binNoPreviewWords(a: Pick<BinAsset, 'facts'>): string | null {
    const t = a.facts?.fileType;
    return t?.startsWith('ProRes') ? `No preview for ${t} in the browser — Download to open it` : null;
}
