/* ═══════════════════════════════════════════════════════════════
   AD-F9 · Hole #45 — the director never sees an internal id.
   ───────────────────────────────────────────────────────────────
   Live: the AD wrote "rename ba-249f8301-195 to …" in the chat. Ids and
   MediaKeys are for TOOL CALLS only; the director knows a Bin item by its
   name (the label the Bin card shows).

   Two layers:
   - the house rule (ad-persona-operations ALWAYS_ON) tells the AD so;
   - this module is the GUARANTEE in code: every visible AD line (the loop's
     `add`, the hook's lead-in / live stream / result line) goes through
     `plainNamesNow`, which swaps a Bin item's id or MediaKey for its name and
     any leftover Bin id ("ba-…") for "a Bin item". Pure text in → text out;
     the honesty check still reads the AD's raw words (this runs at display).

   React-free + headless-safe: the Bin is read through `@/lib/bin-store`'s
   `readBinAssets` (the SAME array the Bin panel renders), imported LAZILY by
   `primeBinNames()` so the MCP child never loads the store at startup.
   ═══════════════════════════════════════════════════════════════ */

import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { nameShots, pickModelName } from '@/lib/segments';
import { CLIP_TOOLS } from '@/lib/clip-tools';
import { LTX_GPU_TOOLS } from '@/lib/ltx-gpu-tools';
import type { Job } from '@/lib/capability-map';
import type { Scene, ShotRow } from '@/lib/schema';

/** The fields this needs from a Bin asset (a structural subset of schema `BinAsset`). */
export interface NamedBinItem {
    id: string;
    mediaKey?: string;
    label?: string;
}

/** What a Bin item is called to the director: its Bin name. Never its id. */
export function binItemName(a: Pick<NamedBinItem, 'label'>): string {
    const label = (a.label ?? '').trim();
    return label || 'an unnamed Bin item';
}

/** A Bin asset id as the app makes them: `ba-` + 12 chars of a uuid, or `ba-<ms>-<rand>`. Needs a digit. */
export const BIN_ID_RE = /\bba-(?=[0-9a-z-]*\d)[0-9a-z]{3,}(?:-[0-9a-z]{2,})?\b/gi;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "(id X)", "[Bin id X]", "(X)", "[asset id: X]" around a token. */
const wrapped = (tok: string) =>
    new RegExp(`\\s*[(\\[]\\s*(?:(?:bin\\s+)?(?:asset\\s+|item\\s+)?id:?\\s*)?${tok}\\s*[)\\]]`, 'gi');
/** The bare token, with any quotes around it (the name gets its own). */
const bare = (tok: string) => new RegExp(`["'“‘]?${tok}["'”’]?`, 'g');

/**
 * Swap every internal Bin id / MediaKey in `text` for the item's name.
 * A wrapper like "[Bin id ba-…]" right after the name is dropped (the name is already there).
 * An id the Bin does not know any more → "a Bin item". Text with no ids comes back unchanged.
 */
export function plainNames(text: string, items: readonly NamedBinItem[]): string {
    if (!text) return text;
    let out = text;
    // Longest token first, so a MediaKey is never half-replaced by a shorter one inside it.
    const tokens: { tok: string; name: string }[] = [];
    for (const a of items) {
        const name = binItemName(a);
        if (a.id) tokens.push({ tok: a.id, name });
        if (a.mediaKey) tokens.push({ tok: a.mediaKey, name });
    }
    tokens.sort((x, y) => y.tok.length - x.tok.length);
    for (const { tok, name } of tokens) {
        if (!out.includes(tok)) continue;
        const t = esc(tok);
        out = out.replace(wrapped(t), (_m: string, offset: number) =>
            // Name already said just before the wrapper → drop the wrapper; otherwise name it.
            out.slice(Math.max(0, offset - name.length - 3), offset).includes(name) ? '' : ` ("${name}")`,
        );
        out = out.replace(bare(t), `"${name}"`);
    }
    // Ids the Bin no longer holds (or a headless run with no Bin): never shown raw.
    out = out.replace(new RegExp(wrapped(BIN_ID_RE.source).source, 'gi'), '');
    out = out.replace(new RegExp(`["'“‘]?${BIN_ID_RE.source}["'”’]?`, 'gi'), 'a Bin item');
    return out;
}

/* ─── AD-F15 · shots by number ───
   Live: step lines said "Format for shot seg-mw5sered-vfibwe". A director knows a shot by its place on the
   timeline — "Shot 1" — the SAME number readTimeline gives it (`shotLines` in muybridge-handle: the shots of
   ONE timeline, sorted by start, numbered from 1). The id stays in what the MODEL reads. */

/** The fields this needs from a timeline shot (a structural subset of `Segment`). */
export interface NumberedShot {
    id: string;
    timelineId?: string;
    start: number;
    job?: string;
    createdAt?: number;
    /** The timeline clip this shot made (`Segment.clipId`) — a clip id is said as the shot's name. */
    clipId?: string | null;
    /** G2 (KR3-6): the Storyboard shot this one is linked to — its name is that shot's code ("1A"), never a letter. */
    shotRowId?: string;
    /** stable-shot-names: the letter this shot was given once (`Segment.shotLetter`). */
    shotLetter?: string;
}

/** A shot (segment) id as `newSegmentId` makes them (`seg-<time>-<rand>`); a clip's `seg-asset-…` is not a shot. */
export const SHOT_ID_RE = /\bseg-(?!asset-)[0-9a-z]+(?:-[0-9a-z]+)*\b/gi;

/** A timeline clip / editor asset id (`clip-<ms>-<rand>`, `seg-asset-<ms>-<rand>`) — never on screen. */
export const CLIP_ID_RE = /\b(?:clip|seg-asset)-[0-9a-z]+(?:-[0-9a-z]+)*\b/gi;
/** A vault key (`vid:take2`, `shot-img:x/y.png`): a word, a colon, no space. */
const MEDIA_KEY_RE = /\b[a-z][\w-]*:[^\s"'”’)\]]+/gi;

/** A label / line with every code id taken out (clip, shot and Bin ids, vault keys) and the dangling dashes tidied.
 *  For NAMES on screen (the AD drawer's rows); a sentence the AD says goes through `plainNamesNow` instead. */
export function withoutIds(text: string): string {
    return text.replace(CLIP_ID_RE, '').replace(SHOT_ID_RE, '').replace(BIN_ID_RE, '').replace(STORY_ROW_ID_RE, '').replace(MEDIA_KEY_RE, '')
        .replace(/\s*[—·-]\s*$/, '').replace(/^\s*[—·-]\s*/, '').replace(/\s{2,}/g, ' ').trim();
}

/** "Shot N"'s N: the shot's place in time on its own timeline (same order as readTimeline's `#N`). Null = not there. */
export function shotNumberOf(id: string, shots: readonly NumberedShot[]): number | null {
    const me = shots.find((s) => s.id === id);
    if (!me) return null;
    const peers = shots.filter((s) => s.timelineId === me.timelineId).sort((a, b) => a.start - b.start);
    return peers.findIndex((s) => s.id === id) + 1;
}

/* ─── H-RUN-42 / H-RUN-32 · ONE naming rule (live 2026-11-10: a storyboard row and the 6th timeline box were BOTH
   "Shot 6", so "send Shot 6" sent the wrong one; a delete card said "Storyboard Shot 7" for the board's 2C).
   A timeline shot is called by the name ITS CARD SHOWS (nameShots: 1A from its storyboard picture, else A, B, C …
   in film order — the label on the shot card, Properties and the timeline box). A storyboard shot is called by its
   board code ("Storyboard Shot 2C" — shot-label, the code the shot list and Visualize show). Never a position. */

/** The card's own name for a timeline shot: the live label the canvas wrote (segment-wired-store), else the SAME
 *  rule (nameShots) without storyboard codes. null = not there. */
export function shotLabelOf(id: string, shots: readonly NumberedShot[]): string | null {
    if (!shots.some((s) => s.id === id)) return null;
    const live = useSegmentWired.getState().byId[id]?.label;
    const p = useProjectStore.getState().project;
    // KR4-7 (Klotho rerun 4: 1A's result said "Shot A"): a shot linked to a Storyboard shot is called by that board code —
    // a canvas label written before the link (a plain letter) never wins over it.
    const code = storyboardCodeOf(shots.find((s) => s.id === id)?.shotRowId, p);
    if (live && (!code || live.startsWith(code))) return live;
    // ponytail: canvas not mounted → no picture wires to read, so pictured shots fall back to letters until it opens.
    // stable-shot-names: the stored letter wins (ponytail: no letter top here — a shot not given one yet is named after the live highest).
    const all = shots.map((s) => ({ id: s.id, start: s.start, timelineId: s.timelineId ?? '', job: (s.job ?? 'text-to-video') as Job, createdAt: s.createdAt ?? 0, shotLetter: s.shotLetter }));
    return nameShots(all, (sid) => storyboardCodeOf(shots.find((s) => s.id === sid)?.shotRowId, p)).get(id) ?? null;
}

/** What a shot is called to the director: "Shot <its card's name>", or "a shot" when it is no longer there. */
export function shotName(id: string, shots: readonly NumberedShot[]): string {
    const n = shotLabelOf(id, shots);
    return n == null ? 'a shot' : `Shot ${n}`;
}

/** A storyboard shot as the board names it: "Storyboard Shot 2C" (scene number + letter). null = not a row. */
export function storyboardShotName(rowId: string, p: { scenes: readonly Scene[]; shotRows: readonly ShotRow[] } | null | undefined): string | null {
    const row = p?.shotRows.find((r) => r.id === rowId);
    if (!row || !p) return null;
    // ponytail: shot-label.ts's getShotLabel formula (scene number + letter), inlined because shot-label pulls posthog.tsx
    // into the headless MCP child. muybridge-bin-holes.test.ts pins this equal to getShotLabel.
    const sceneNo = [...p.scenes].sort((a, b) => a.order - b.order).findIndex((s) => s.id === row.sceneId) + 1;
    const i = p.shotRows.filter((r) => r.sceneId === row.sceneId).sort((a, b) => a.order - b.order).findIndex((r) => r.id === rowId);
    const letter = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : letter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)));
    return sceneNo > 0 ? `Storyboard Shot ${sceneNo}${letter(i)}` : `Storyboard Shot ${p.shotRows.findIndex((r) => r.id === rowId) + 1}`;
}

/** G2 (KR3-6): a linked Storyboard shot's bare code ("1A") — the name its Muybridge shot carries. */
export function storyboardCodeOf(rowId: string | undefined, p: { scenes: readonly Scene[]; shotRows: readonly ShotRow[] } | null | undefined): string | undefined {
    return rowId ? storyboardShotName(rowId, p)?.replace(/^Storyboard Shot /, '') : undefined;
}

const SHOT_WORD_RE = new RegExp(`\\b([Ss]hot)\\s+(${SHOT_ID_RE.source})|(${SHOT_ID_RE.source})`, 'gi');
/** H-RUN-37: "its id is seg-…" / "ID: seg-…" — the reply GIVES the id (the director asked for it). Swapping it read
 *  "Its id is Shot 6", a wrong answer. A "(id seg-…)" aside stays swapped (that is an id the director didn't ask for). */
const GIVES_ID_RE = /(?<![([]\s*)\bid\s*(?:is|was|:|=)\s*[`"'“‘]?$/i;

/** Swap every shot id in `text` for "Shot N" ("shot seg-…" reads "Shot N", never "shot Shot N"). */
export function plainShotNames(text: string, shots: readonly NumberedShot[]): string {
    if (!text || !/\bseg-/i.test(text)) return text;
    return text.replace(new RegExp(SHOT_WORD_RE.source, 'g'), (m: string, word: string | undefined, afterWord: string | undefined, alone: string | undefined, offset: number) => {
        if (alone && GIVES_ID_RE.test(text.slice(Math.max(0, offset - 24), offset))) return m;
        const n = shotLabelOf((afterWord ?? alone) as string, shots);
        if (n != null) return `Shot ${n}`;
        return word === 'Shot' ? 'A shot' : 'a shot';
    });
}

/* ─── S25 size truth (live 2026-11-16: 'came out 21:9 … clip clip-1794875351605-ksilrao80'): a clip by its shot ─── */
const CLIP_WORD_RE = new RegExp(`\\b([Cc]lip)\\s+(${CLIP_ID_RE.source})|(${CLIP_ID_RE.source})`, 'gi');

/** Swap every timeline clip id for its shot's name ("Shot B's clip"), else "the clip" ("clip clip-…" reads once). */
export function plainClipNames(text: string, shots: readonly NumberedShot[]): string {
    if (!text || !/\b(?:clip|seg-asset)-/i.test(text)) return text;
    return text.replace(new RegExp(CLIP_WORD_RE.source, 'g'), (m: string, word: string | undefined, afterWord: string | undefined, alone: string | undefined, offset: number) => {
        if (alone && GIVES_ID_RE.test(text.slice(Math.max(0, offset - 24), offset))) return m;
        const shot = shots.find((s) => s.clipId === (afterWord ?? alone));
        const n = shot ? shotLabelOf(shot.id, shots) : null;
        if (n != null) return `Shot ${n}'s clip`;
        return word === 'Clip' ? 'The clip' : 'the clip';
    });
}

/* ─── S24 polish (live 2026-11-16: the AD wrote "id tl-69325561d4c5"): a technical-script line by its words ─── */

/** A tech line id as `newTechId` makes them (`tl-` + 12 chars) — never a timeline's short `tl-1`. */
export const TECH_LINE_ID_RE = /\btl-(?=[0-9a-z]*\d)[0-9a-z]{8,}\b/gi;
const LINE_WORD_RE = new RegExp(`\\s*\\(\\s*(?:line\\s+)?id:?\\s*(${TECH_LINE_ID_RE.source})\\s*\\)|(?:\\bline\\s+)?(?:\\bid:?\\s*)?(${TECH_LINE_ID_RE.source})`, 'gi');

/** Swap every tech line id (with a "line" / "id" word before it) for the line's words (`nameOf`), else "a line".
 *  An "(id tl-…)" aside right after the line's own words is dropped (they are already said). */
export function plainLineNames(text: string, nameOf: (id: string) => string | null): string {
    if (!text || !/\btl-/i.test(text)) return text;
    return text.replace(LINE_WORD_RE, (_m: string, aside: string | undefined, bare: string | undefined, offset: number) => {
        const name = nameOf((aside ?? bare)!);
        if (aside) { const words = name && /"[^"]*"/.exec(name)?.[0]; return !name || (words && text.slice(Math.max(0, offset - 200), offset).includes(words)) ? '' : ` (${name})`; }
        return name ?? 'a line';
    });
}

/* ─── S25 polish (live 2026-11-16: 'Storyboard Shot 1A is sr-eb6f7282-c36 ("She takes…")'): a storyboard shot by its code ─── */

/** A storyboard shot row id as `createShotRow` makes them (`sr-` + 12 chars of a uuid). Needs a digit. */
export const STORY_ROW_ID_RE = /\bsr-(?=[0-9a-z-]*\d)[0-9a-z]{3,}(?:-[0-9a-z]{2,})?\b/gi;
const ROW_WORD_RE = new RegExp(`(\\s+(?:is|=)\\s+|\\s*:\\s*|\\s*[(\\[]\\s*(?:id:?\\s*)?)?[\`"'“‘]?(${STORY_ROW_ID_RE.source})[\`"'”’]?(\\s*[)\\]])?`, 'gi');

/** Swap every storyboard row id for its board name ("Storyboard Shot 1A", `nameOf`), else "a storyboard shot".
 *  Right after its own name ("Shot 1A is sr-…", "Shot 1A (sr-…)") the id and its link word are dropped. */
export function plainRowNames(text: string, nameOf: (id: string) => string | null): string {
    if (!text || !/\bsr-/i.test(text)) return text;
    return text.replace(ROW_WORD_RE, (m: string, lead: string | undefined, id: string, close: string | undefined, offset: number) => {
        const before = text.slice(0, offset);
        if (GIVES_ID_RE.test(before.slice(-24) + (lead ?? ''))) return m; // the director asked for the id (H-RUN-37)
        const name = nameOf(id);
        const said = before.trimEnd();
        if (name && (said.endsWith(name) || said.endsWith(name.replace(/^Storyboard /, '')))) return '';
        const shown = name ?? 'a storyboard shot';
        return lead && /[([]/.test(lead) && close ? ` (${shown})` : `${lead ?? ''}${shown}`;
    });
}

/* ─── G-1 (Klotho live 2026-11-24: "the one at 600,364", "upscale-1795479582601"): a canvas tool card by its plain name ───
   THE name is made once (ad-tool-card-read `toolCardPlainName`: "Shot 1A's Upscale (Topaz Precision, v2)"); each card
   read remembers it here by id, and every shown line swaps a card id for it ("that card" when not read yet). */

/** A tool card id as muybridge-node-factory makes them (`<idPrefix>-<Date.now()>`). */
export const TOOL_CARD_ID_RE = /\b(?:matte|merge|grade|refine|upscale|decompress)-\d{10,}\b/g;
const cardNames = new Map<string, string>();
/** Called by the card reads (readToolCards, readCanvas) with the names they just made, by card id. */
export function rememberCardNames(names: Iterable<readonly [string, string]>): void {
    for (const [id, name] of names) cardNames.set(id, name);
}
/** Swap every tool card id (and an "(id …)" / "[card …]" aside around it) for the card's plain name. */
export function plainCardNames(text: string): string {
    if (!text || !/\b(?:matte|merge|grade|refine|upscale|decompress)-\d/.test(text)) return text;
    const aside = new RegExp(`\\s*[([]\\s*(?:card\\s+)?(?:id:?\\s*)?(${TOOL_CARD_ID_RE.source})\\s*[)\\]]|(?:\\bcard\\s+)?(?:\\bid:?\\s*)?(${TOOL_CARD_ID_RE.source})`, 'g');
    return text.replace(aside, (_m, a?: string, b?: string, offset?: number) => {
        const name = cardNames.get((a ?? b)!);
        if (a) return name && text.slice(Math.max(0, (offset ?? 0) - name.length - 2), offset).includes(name) ? '' : ` (${name ?? 'that card'})`;
        return name ?? 'that card';
    });
}

/* ─── Live readers (lazy, headless-safe) ─── */

let readBin: (() => readonly NamedBinItem[]) | null = null;
let readShots: (() => readonly NumberedShot[]) | null = null;
let readLineName: ((id: string) => string | null) | null = null;
let readRowName: ((id: string) => string | null) | null = null;

/** Load the Bin reader (`readBinAssets`, the Bin panel's own array) and the timeline's shots once. Loud on failure. */
export async function primeBinNames(): Promise<void> {
    if (!readBin) {
        try {
            const m = await import('@/lib/bin-store');
            readBin = m.readBinAssets;
        } catch (e) {
            console.warn('[AD] could not read the Bin for names — leftover Bin ids will show as "a Bin item":', e);
        }
    }
    if (!readShots) {
        try {
            const { useSegments } = await import('@/stores/segment-store');
            readShots = () => useSegments.getState().segments;
        } catch (e) {
            console.warn('[AD] could not read the timeline shots — shot ids will show as "a shot":', e);
        }
    }
    if (!readRowName) {
        try {
            const { useProjectStore } = await import('@/stores/project-store');
            readRowName = (id) => storyboardShotName(id, useProjectStore.getState().project);
        } catch (e) {
            console.warn('[AD] could not read the storyboard — storyboard shot ids will show as "a storyboard shot":', e);
        }
    }
    if (!readLineName) {
        try {
            const [{ useProjectStore }, { lineName, findTechLine }] = await Promise.all([import('@/stores/project-store'), import('@/lib/line-reads')]);
            // the Coverage scene numbers load in the BACKGROUND (a heavy module; awaiting it here delayed the AD's first
            // model call past a quick Stop — ad-stale-crop). Until it lands a line says its scene heading.
            let scenes: (() => { sceneId: string; number: number }[]) | null = null;
            void import('@/components/coverage/coverage-actions').then((m) => { scenes = m.currentSceneScripts; }, () => { /* headless: headings */ });
            readLineName = (id) => {
                const p = useProjectStore.getState().project, at = p && findTechLine(p, id);
                if (!p || !at) return null;
                let n: number | null = null;
                try { n = scenes?.().find((s) => s.sceneId === at.scene.id)?.number ?? null; } catch { /* no screenplay → the heading */ }
                return lineName(p, id, n);
            };
        } catch (e) {
            console.warn('[AD] could not read the technical script — line ids will show as "a line":', e);
        }
    }
}

/** `plainNames` over the Bin as it is right now, then shots by number (AD-F15). */
export function plainNamesNow(text: string): string {
    if (!text) return text;
    let items: readonly NamedBinItem[] = [];
    try {
        items = readBin ? readBin() : [];
    } catch (e) {
        console.warn('[AD] reading the Bin for names failed:', e);
    }
    let shots: readonly NumberedShot[] = [];
    try {
        shots = readShots ? readShots() : [];
    } catch (e) {
        console.warn('[AD] reading the timeline shots for names failed:', e);
    }
    const line = (id: string) => { try { return readLineName?.(id) ?? null; } catch (e) { console.warn('[AD] naming a line failed:', e); return null; } };
    const row = (id: string) => { try { return readRowName?.(id) ?? null; } catch (e) { console.warn('[AD] naming a storyboard shot failed:', e); return null; } };
    return plainEngineWords(plainCardNames(plainRowNames(plainLineNames(plainShotNames(plainClipNames(plainNames(text, items), shots), shots), line), row)));
}

/* ─── R1 / R1b / R2b (GPU smoke 2026-11-15): no engine id, no GPU tool id, no raw tool-call JSON on a shown line ───
   Live: "ltx-direct|ltx-2-5-fast", "comfyui|ltx-2.5-…", "tiled-4k, gpu-reimagine…" and a whole `{"tool": …}` call were
   printed into the chat. Ids are for tool calls only; the director reads the card's plain names. */
const ENGINE_ID_RE = /`?\b(?:gpu:[a-z0-9-]+\|)?(?:comfyui|ltx-direct|fal-[a-z0-9-]+|google-[a-z0-9-]+|openrouter-[a-z]+|runway|kling|luma-[a-z-]+|minimax[a-z0-9-]*|higgsfield|hedra|akool|runware|wavespeed|novita|wan-replicate|bfl[a-z0-9-]*|stability[a-z-]*|elevenlabs|suno|sync-labs)\|[A-Za-z0-9][\w.\-/]*`?/g;
/** A raw tool call written as prose (a ```json block or a bare `{ "tool": … }`). */
const RAW_CALL_RE = /```(?:json|ad-action)?\s*\{\s*"tool"\s*:[\s\S]*?```|\{\s*"tool"\s*:\s*"[^"]+"\s*,\s*"args"\s*:\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\s*\}/g;
const gpuToolName = (id: string) => (CLIP_TOOLS.find((c) => c.id === id)?.name ?? id).replace(/\s*\(your GPU\)\s*$/i, '');
/** GPU tool ids that are no plain English word (bare "restore" / "water" stay; in `backticks` every id is swapped). */
const GPU_IDS = Object.keys(LTX_GPU_TOOLS).sort((a, b) => b.length - a.length);
const DASHED_ID_RE = new RegExp(`\`(${GPU_IDS.join('|')})\`|(?<![\\w|/-])(${GPU_IDS.filter((i) => i.includes('-')).join('|')})(?![\\w|/-])`, 'g');
export function plainEngineWords(text: string): string {
    if (!text) return text;
    const out = text
        .replace(RAW_CALL_RE, '')
        .replace(ENGINE_ID_RE, (m) => { const id = m.replace(/`/g, ''); return pickModelName(id) ?? (/^(?:gpu:[^|]*\|)?comfyui\|/.test(id) ? 'an engine on your GPU' : 'that engine'); })
        .replace(DASHED_ID_RE, (_m, a?: string, b?: string) => gpuToolName(a ?? b ?? ''));
    return out === text ? text : out.replace(/\n{3,}/g, '\n\n').trim();
}

/** What the director reads for a tool result: its `say` line when it has one, else its message (AD-F15). */
export function shownText(res: { message: string; say?: string }): string {
    return res.say ?? res.message;
}

/** Add words to a result for BOTH readers (the model's message and the director's `say`), e.g. " Checked: …". */
export function withSuffix<T extends { message: string; say?: string }>(res: T, suffix: string): T {
    return { ...res, message: res.message + suffix, ...(res.say != null ? { say: res.say + suffix } : {}) };
}

/** Tests only. */
export function __setBinNameReader(fn: (() => readonly NamedBinItem[]) | null): void {
    readBin = fn;
}

/** Tests only. */
export function __setLineNameReader(fn: ((id: string) => string | null) | null): void {
    readLineName = fn;
}

/** Tests only. */
export function __setRowNameReader(fn: ((id: string) => string | null) | null): void {
    readRowName = fn;
}

/** Tests only. */
export function __setShotReader(fn: (() => readonly NumberedShot[]) | null): void {
    readShots = fn;
}

/** A scene's header notes in the director's words: `1. "…"; 2. "…" (a picture is attached)` or "none". ONE wording for
 *  readStoryboard's notes line AND editSceneNotes' noteNamed list (board-read-notes, 2026-11-26) — never a second one.
 *  The AD cannot see a picture note's picture: it only says one is attached. No ids, no MediaKeys. */
export const sceneNotesWords = (notes: readonly { text: string; imageRef?: string }[] | undefined): string =>
    (notes ?? []).map((x, i) => `${i + 1}. "${x.text}"${x.imageRef ? ' (a picture is attached)' : ''}`).join('; ') || 'none';
