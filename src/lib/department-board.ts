/* ═══════════════════════════════════════════════════════════════
   Department desk (v1.12) — where Wardrobe and Makeup & Hair do their
   work for a character: a column per LOOK (one costume/makeup change),
   plus an Inspiration column for things that don't belong to a look yet.
   Each column holds pinned cards (pictures, notes, script lines, links);
   one picture per look can be starred as the director's pick.

   Pure, immutable operations so the desk is testable and nothing is ever
   silently lost: removing a look moves its cards to Inspiration.
   Pictures are stored durably in the media store (MediaKey) — never a
   blob: URL in the saved board.
   ═══════════════════════════════════════════════════════════════ */

export type DeptKind = 'wardrobe' | 'makeup';

export const DEPT_LABEL: Record<DeptKind, string> = {
    wardrobe: 'Wardrobe',
    makeup: 'Makeup & Hair',
};

export type DeptItemKind = 'image' | 'note' | 'quote' | 'link';

export interface DeptItem {
    id: string;
    kind: DeptItemKind;
    /** image: durable media-store key */
    mediaKey?: string;
    /** image caption / link title */
    caption?: string;
    /** note text / quoted script words */
    text?: string;
    /** link address */
    url?: string;
    /** quote: where in the script ("Sc 3 · Day 2") */
    sceneLabel?: string;
    /** slight tilt, like a print pinned to a wall (degrees, -3..3) */
    tilt: number;
    /** shown double width */
    wide?: boolean;
    createdAt: number;
}

export interface DeptColumn {
    id: string;
    kind: 'look' | 'inspiration';
    name: string;
    /** v1.13: the look's colour — the same chip on the desk and band on the continuity strip */
    color?: string;
    /** v1.14: this look came from the script (Deep Extraction) — 'ai-idea' = proposed for an open beat, not written */
    origin?: 'script' | 'ai-idea';
    /** continuity-strip scene ids this look is worn in (sc1, sc2…) */
    sceneIds: string[];
    items: DeptItem[];
    /** the director's pick (an image item id) */
    pickedItemId?: string;
}

export interface DeptBoard {
    columns: DeptColumn[];
    /** v1.13 montage: a scene split by hand into shots a, b, c… (sceneId → number of slots, 2–8).
        A look can then be worn per slot: its key is `sceneId#0`, `sceneId#1`… */
    splits?: Record<string, number>;
    /** v1.14: ids of script looks already brought onto this desk (each comes in once; deleting it is respected) */
    adopted?: string[];
    /** "The thinking" */
    why: string;
    era: string;
    palette: string[];
    research: string;
    updatedAt: number;
}

let counter = 0;
export function newDeptId(prefix: string): string {
    counter = (counter + 1) % 1e6;
    return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Stable small tilt from an id, so a card keeps its angle across reloads. */
export function tiltFor(id: string): number {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return (Math.abs(h) % 7) - 3;
}

export function makeItem(kind: DeptItemKind, fields: Omit<Partial<DeptItem>, 'id' | 'kind' | 'tilt' | 'createdAt'> = {}): DeptItem {
    const id = newDeptId('it');
    return { id, kind, tilt: tiltFor(id), createdAt: Date.now(), ...fields };
}

/** Look colours (v1.13): calm, distinct, none of them the app's Cast orange or the pink script marks. */
export const LOOK_COLORS = ['#2dd4bf', '#a78bfa', '#60a5fa', '#fbbf24', '#f472b6', '#a3e635', '#38bdf8', '#e879f9'];
function freeColor(cols: DeptColumn[]): string {
    const used = new Set(cols.map((c) => c.color));
    return LOOK_COLORS.find((c) => !used.has(c)) ?? LOOK_COLORS[cols.length % LOOK_COLORS.length];
}

/** A fresh desk: Look 1 (seeded with what the card already says) + Inspiration. */
export function emptyBoard(seedNote?: string): DeptBoard {
    const look: DeptColumn = { id: newDeptId('look'), kind: 'look', name: 'Look 1', color: LOOK_COLORS[0], sceneIds: [], items: [] };
    if (seedNote?.trim()) look.items.push(makeItem('note', { text: `From the card: ${seedNote.trim()}` }));
    return {
        columns: [look, { id: newDeptId('insp'), kind: 'inspiration', name: 'Inspiration', sceneIds: [], items: [] }],
        why: '', era: '', palette: [], research: '', updatedAt: Date.now(),
    };
}

/** A saved board, repaired if needed (always exactly one Inspiration column, last). */
export function normalizeBoard(b: DeptBoard | undefined, seedNote?: string): DeptBoard {
    if (!b || !Array.isArray(b.columns)) return emptyBoard(seedNote);
    const looks = b.columns.filter((c) => c.kind === 'look');
    const insp = b.columns.filter((c) => c.kind === 'inspiration');
    const inspiration: DeptColumn = insp[0]
        ? { ...insp[0], items: insp.flatMap((c) => c.items) }
        : { id: newDeptId('insp'), kind: 'inspiration', name: 'Inspiration', sceneIds: [], items: [] };
    // One look per scene (or montage slot): an older board could have a scene on two looks — the first keeps it.
    const taken = new Set<string>();
    const cleanLooks: DeptColumn[] = [];
    for (const c of looks) {
        const sceneIds = (c.sceneIds ?? []).filter((k) => !taken.has(k));
        sceneIds.forEach((k) => taken.add(k));
        cleanLooks.push({ ...c, color: c.color || freeColor(cleanLooks.concat(looks.filter((l) => l.color))), sceneIds, items: c.items ?? [] });
    }
    return {
        why: b.why ?? '', era: b.era ?? '', palette: Array.isArray(b.palette) ? b.palette : [], research: b.research ?? '',
        updatedAt: b.updatedAt ?? Date.now(),
        splits: b.splits && typeof b.splits === 'object' ? { ...b.splits } : {},
        adopted: Array.isArray(b.adopted) ? [...b.adopted] : [],
        columns: [...cleanLooks, inspiration],
    };
}

function touch(b: DeptBoard, columns: DeptColumn[]): DeptBoard {
    return { ...b, columns, updatedAt: Math.max(Date.now(), b.updatedAt + 1) };
}

export function findItem(b: DeptBoard, itemId: string): { col: DeptColumn; item: DeptItem; index: number } | null {
    for (const col of b.columns) {
        const index = col.items.findIndex((i) => i.id === itemId);
        if (index >= 0) return { col, item: col.items[index], index };
    }
    return null;
}

/** Put a card in a column (before another card, or at the end). */
export function addItem(b: DeptBoard, colId: string, item: DeptItem, beforeId?: string): DeptBoard {
    return touch(b, b.columns.map((c) => {
        if (c.id !== colId) return c;
        const items = [...c.items];
        const at = beforeId ? items.findIndex((i) => i.id === beforeId) : -1;
        if (at >= 0) items.splice(at, 0, item); else items.push(item);
        return { ...c, items };
    }));
}

/** Move a card to a column (before another card, or at the end). A pick doesn't travel. */
export function moveItem(b: DeptBoard, itemId: string, toColId: string, beforeId?: string): DeptBoard {
    const found = findItem(b, itemId);
    if (!found || itemId === beforeId) return b;
    const stripped = b.columns.map((c) => c.id !== found.col.id ? c : {
        ...c,
        items: c.items.filter((i) => i.id !== itemId),
        pickedItemId: c.pickedItemId === itemId && c.id !== toColId ? undefined : c.pickedItemId,
    });
    return addItem({ ...b, columns: stripped }, toColId, found.item, beforeId);
}

export function updateItem(b: DeptBoard, itemId: string, patch: Partial<Omit<DeptItem, 'id' | 'kind'>>): DeptBoard {
    return touch(b, b.columns.map((c) => ({ ...c, items: c.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) })));
}

export function removeItem(b: DeptBoard, itemId: string): DeptBoard {
    return touch(b, b.columns.map((c) => ({
        ...c,
        items: c.items.filter((i) => i.id !== itemId),
        pickedItemId: c.pickedItemId === itemId ? undefined : c.pickedItemId,
    })));
}

/** Star / un-star a picture as the director's pick for its look (one per look). */
export function togglePick(b: DeptBoard, itemId: string): DeptBoard {
    const found = findItem(b, itemId);
    if (!found || found.item.kind !== 'image' || found.col.kind !== 'look') return b;
    return touch(b, b.columns.map((c) => c.id !== found.col.id ? c : {
        ...c, pickedItemId: c.pickedItemId === itemId ? undefined : itemId,
    }));
}

export function addLook(b: DeptBoard, name?: string): DeptBoard {
    const looks = b.columns.filter((c) => c.kind === 'look');
    const col: DeptColumn = { id: newDeptId('look'), kind: 'look', name: (name?.trim() || `Look ${looks.length + 1}`).slice(0, 40), color: freeColor(looks), sceneIds: [], items: [] };
    const insp = b.columns.filter((c) => c.kind === 'inspiration');
    return touch(b, [...looks, col, ...insp]);
}

export function renameColumn(b: DeptBoard, colId: string, name: string): DeptBoard {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!clean) return b;
    return touch(b, b.columns.map((c) => (c.id === colId ? { ...c, name: clean } : c)));
}

/* ── Where each look is worn (v1.13) ─────────────────────────────
   A "key" is a scene id, or a montage slot `sceneId#n`. ONE look per key per
   department, so the desk and the continuity strip can never disagree. */

export const slotKey = (sceneId: string, i: number) => `${sceneId}#${i}`;
export const sceneOfKey = (key: string) => key.split('#')[0];
export const slotOfKey = (key: string): number | null => (key.includes('#') ? Number(key.split('#')[1]) : null);
export const slotLetter = (i: number) => 'abcdefgh'[i] ?? String(i + 1);

/** The look worn at a scene / montage slot. */
export function lookAt(b: DeptBoard, key: string): DeptColumn | undefined {
    return b.columns.find((c) => c.kind === 'look' && c.sceneIds.includes(key));
}

/** Wear a look at these scenes/slots. Exclusive: any other look loses them. `colId` null = clear. */
export function wear(b: DeptBoard, colId: string | null, keys: string[]): DeptBoard {
    const set = new Set(keys);
    return touch(b, b.columns.map((c) => {
        if (c.kind !== 'look') return c;
        const kept = c.sceneIds.filter((k) => !set.has(k));
        if (c.id === colId) return { ...c, sceneIds: [...kept, ...keys] };
        return kept.length === c.sceneIds.length ? c : { ...c, sceneIds: kept };
    }));
}

/** Toggle whether a look is worn in a scene (turning it on takes the scene from any other look). */
export function toggleScene(b: DeptBoard, colId: string, sceneId: string): DeptBoard {
    const col = b.columns.find((c) => c.id === colId);
    if (!col || col.kind !== 'look') return b;
    return col.sceneIds.includes(sceneId) ? wear(b, null, [sceneId]) : wear(b, colId, [sceneId]);
}

/** Split a scene into n montage slots (n < 2 joins it back into one scene).
    Splitting copies the scene's look onto every slot; joining keeps slot a's look. */
export function splitScene(b: DeptBoard, sceneId: string, n: number): DeptBoard {
    const before = b.splits?.[sceneId] ?? 0;
    const splits = { ...(b.splits ?? {}) };
    const strip = (keep: (k: string) => boolean) => b.columns.map((c) => (c.kind !== 'look' ? c : { ...c, sceneIds: c.sceneIds.filter(keep) }));
    if (n < 2) {
        if (!before) return b;
        const first = lookAt(b, slotKey(sceneId, 0));
        delete splits[sceneId];
        const out: DeptBoard = { ...b, splits, columns: strip((k) => sceneOfKey(k) !== sceneId) };
        return first ? wear(out, first.id, [sceneId]) : touch(out, out.columns);
    }
    const count = Math.min(Math.round(n), 8);
    const whole = lookAt(b, sceneId);
    splits[sceneId] = count;
    let out: DeptBoard = {
        ...b, splits,
        columns: strip((k) => k !== sceneId && !(sceneOfKey(k) === sceneId && (slotOfKey(k) ?? 0) >= count)),
    };
    if (!before && whole) out = wear(out, whole.id, Array.from({ length: count }, (_, i) => slotKey(sceneId, i)));
    return touch(out, out.columns);
}

/** Every key of a scene: the scene itself, or its montage slots. */
export function keysOfScene(b: DeptBoard, sceneId: string): string[] {
    const n = b.splits?.[sceneId] ?? 0;
    return n >= 2 ? Array.from({ length: n }, (_, i) => slotKey(sceneId, i)) : [sceneId];
}

export interface WearCell {
    sceneId: string;
    /** the look worn in the whole scene (not split) */
    lookId?: string;
    /** a montage scene: the look per slot */
    slots?: { key: string; lookId?: string }[];
}

/** The look timeline across the film, in scene order — what the strip draws. */
export function wearTimeline(b: DeptBoard, sceneIds: string[]): WearCell[] {
    const at = new Map<string, string>();
    for (const c of b.columns) if (c.kind === 'look') for (const k of c.sceneIds) at.set(k, c.id);
    return sceneIds.map((sceneId) => {
        const n = b.splits?.[sceneId] ?? 0;
        if (n >= 2) return { sceneId, slots: Array.from({ length: n }, (_, i) => ({ key: slotKey(sceneId, i), lookId: at.get(slotKey(sceneId, i)) })) };
        return { sceneId, lookId: at.get(sceneId) };
    });
}

/** True once any look is worn anywhere — the strip then shows the look timeline. */
export function hasWear(b: DeptBoard | undefined): boolean {
    return !!b?.columns.some((c) => c.kind === 'look' && c.sceneIds.length > 0);
}

/** Remove a look. Its cards are kept: they move to Inspiration. */
export function removeLook(b: DeptBoard, colId: string): DeptBoard {
    const col = b.columns.find((c) => c.id === colId);
    if (!col || col.kind !== 'look') return b;
    return touch(b, b.columns
        .filter((c) => c.id !== colId)
        .map((c) => (c.kind === 'inspiration' ? { ...c, items: [...c.items, ...col.items] } : c)));
}

export function setThinking(b: DeptBoard, patch: Partial<Pick<DeptBoard, 'why' | 'era' | 'palette' | 'research'>>): DeptBoard {
    return { ...b, ...patch, updatedAt: Math.max(Date.now(), b.updatedAt + 1) };
}

/** Count of looks that have a pick — for the desk footer ("1 of 3 looks picked"). */
export function pickedCount(b: DeptBoard): { picked: number; looks: number } {
    const looks = b.columns.filter((c) => c.kind === 'look');
    return { picked: looks.filter((c) => c.pickedItemId).length, looks: looks.length };
}

/** A pasted/dropped web address → a short title ("pinterest.com/…/denim"). */
export function linkTitle(url: string): string {
    try {
        const u = new URL(url);
        const path = u.pathname.replace(/\/+$/, '');
        const last = path.split('/').filter(Boolean).pop() ?? '';
        return (u.hostname.replace(/^www\./, '') + (last ? ` · ${decodeURIComponent(last).replace(/[-_]+/g, ' ')}` : '')).slice(0, 70);
    } catch {
        return url.slice(0, 70);
    }
}

export function isImageAddress(url: string): boolean {
    return /^https?:\/\/\S+\.(png|jpe?g|webp|gif|avif)(\?\S*)?$/i.test(url.trim());
}

/* ── Looks from the script (v1.14) ───────────────────────────────
   Deep Extraction finds where a character's clothes / makeup change ("Mud",
   "Dirty", "Newborn"…), each starting at a scene. They come onto the desk as
   looks, worn from the scene they start in until the next change. Each comes
   in ONCE (board.adopted): if you delete or rename it, it stays your way.
   Scenes you already gave a look are never taken. */

export interface ScriptLook {
    id: string;
    name: string;
    /** strip scene id (sc1, sc2…) where this look starts */
    sceneId?: string;
    wardrobe?: string;
    makeup?: string;
    hair?: string;
    description?: string;
    /** 'ai-creative' = proposed by the AI for an open beat (montage, dream…), not written in the script */
    source?: string;
    rationale?: string;
}

export function scriptLookText(l: ScriptLook, dept: DeptKind): string {
    const t = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();
    if (dept === 'wardrobe') return t(l.wardrobe);
    return [t(l.makeup), t(l.hair) && `hair: ${t(l.hair)}`].filter(Boolean).join(' · ');
}

/**
 * Bring the script's looks onto a desk. `sceneIds` = the strip's scenes in film order;
 * `present` (optional) = scene ids the character is actually in.
 */
export function adoptScriptLooks(b: DeptBoard, dept: DeptKind, looks: ScriptLook[], sceneIds: string[], present?: Set<string>): DeptBoard {
    const order = new Map(sceneIds.map((id, i) => [id, i]));
    const relevant = looks
        .filter((l) => scriptLookText(l, dept))
        .map((l) => ({ l, at: l.sceneId !== undefined && order.has(l.sceneId) ? order.get(l.sceneId)! : -1 }))
        .sort((x, y) => x.at - y.at);
    const adopted = new Set(b.adopted ?? []);
    const fresh = relevant.filter((r) => !adopted.has(r.l.id));
    if (fresh.length === 0) return b;

    let out: DeptBoard = { ...b, adopted: [...adopted] };
    // A start scene shared by several looks is ambiguous (older reads pinned every look to the first scene):
    // those come onto the desk WITHOUT being worn anywhere — never guessed.
    const atCount = new Map<number, number>();
    relevant.forEach((r) => { if (r.at >= 0) atCount.set(r.at, (atCount.get(r.at) ?? 0) + 1); });
    const anchored = relevant.filter((r) => r.at >= 0 && atCount.get(r.at) === 1);
    for (const { l, at: rawAt } of fresh) {
        const at = rawAt >= 0 && atCount.get(rawAt) === 1 ? rawAt : -1;
        const name = (l.name || 'Look').trim().slice(0, 40);
        const ai = l.source === 'ai-creative';
        let col = out.columns.find((c) => c.kind === 'look' && c.name.toLowerCase() === name.toLowerCase());
        if (!col) {
            out = addLook(out, name);
            const added = out.columns.filter((c) => c.kind === 'look').at(-1)!;
            const text = scriptLookText(l, dept);
            const notes = [
                makeItem('note', { text: `From the script: ${text}` }),
                ...(ai && l.rationale ? [makeItem('note', { text: `AI idea: ${l.rationale}` })] : []),
            ];
            out = {
                ...out,
                columns: out.columns.map((c) => (c.id === added.id ? { ...c, origin: ai ? 'ai-idea' : 'script', items: [...notes, ...c.items] } : c)),
            };
            col = out.columns.find((c) => c.id === added.id)!;
        }
        if (at >= 0) {
            const next = anchored.find((r) => r.at > at)?.at ?? sceneIds.length;
            const span = sceneIds.slice(at, next).filter((id) => (!present || present.has(id)) && !lookAt(out, id) && !(out.splits?.[id]));
            if (span.length) out = wear(out, col.id, span);
        }
        out = { ...out, adopted: [...(out.adopted ?? []), l.id] };
    }
    return touch(out, out.columns);
}
