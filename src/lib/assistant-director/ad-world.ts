/**
 * ad-world — the BEFORE/AFTER look every changing AD tool gets (truth checks, docs/ad/truth-checks.md).
 *
 * The app's own state (project store, Muybridge shots, the open timeline, the canvas, the script) is
 * flattened into one map of "thing → its saved value", every thing found BY ID (never array position):
 *   project.shotRows[<id>] · project.coverage{<scene>}.lines[<id>] · project.coverage{<scene>}.cameraMoves{<line>}
 *   · segments[<id>] · timeline.clips[<id>] · canvas.nodes[<id>] · script.lines[<id>] …
 * The executor takes it before a tool runs and after; `diffWorld` says what really changed. Two uses:
 *   - a read-back may not rest on the tool's own word: a confirm gets the diff (what changed, by id);
 *   - `unasked` = changes to things the call never named (not a target, not inside one, not pointing at one)
 *     → reported loudly on the receipt ("this step also changed …"), so a side effect can't hide.
 * Plain code, no AI. Readers that are not mounted (no Muybridge open) are simply absent from the map.
 */
import { useProjectStore } from '@/stores/project-store';

export type World = Map<string, string>;
export interface WorldChange { key: string; before?: string; after?: string }

/** Bookkeeping fields that change on every save — never a "change" the director made. */
const NOISE = /^(updatedAt|modifiedAt|lastModified|savedAt|lastSavedAt|lastOpenedAt|lastEditedAt|revision|rev)$/;
/** Object fields that are maps keyed BY ID (not by field name) — their keys are entity ids, written {id}.
 *  'leaf' = each entry is one thing (its JSON) · 'object' = each entry has fields of its own (a scene's coverage)
 *  · 'idmap' = each entry is again a map by id (actorMoves{line}{actor}). */
const ID_MAPS: ReadonlyMap<string, 'leaf' | 'object' | 'idmap'> = new Map([
    ['coverage', 'object'], ['cameraMoves', 'leaf'], ['actorMoves', 'idmap'], ['actorStarts', 'idmap'], ['offSet', 'idmap'], ['actorActions', 'idmap'], ['actorSteps', 'idmap'], ['cameraKeys', 'leaf'],
    ['actorPositions', 'leaf'], ['groupAreas', 'leaf'], ['backgroundCrops', 'leaf'],
]);
const MAX_DEPTH = 8;

/** JSON without the bookkeeping fields, so a re-save alone is never a change. */
const json = (v: unknown) => JSON.stringify(v, (k, x) => (NOISE.test(k) || typeof x === 'function' ? undefined : x));
const isIdArray = (v: unknown[]): v is Array<{ id: string }> =>
    v.length > 0 && v.every((e) => !!e && typeof e === 'object' && typeof (e as { id?: unknown }).id === 'string');

function put(out: World, path: string, v: unknown, depth: number, idMap?: 'leaf' | 'object' | 'idmap'): void {
    if (v === undefined || typeof v === 'function') return;
    if (v === null || typeof v !== 'object') { out.set(path, json(v)); return; }
    if (Array.isArray(v)) {
        if (!v.length) return;
        if (isIdArray(v)) { for (const e of v) out.set(`${path}[${e.id}]`, json(e)); return; }
        out.set(path, json(v));
        return;
    }
    if (depth > MAX_DEPTH) { out.set(path, json(v)); return; }
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (NOISE.test(k)) continue;
        if (idMap === 'leaf') { if (x !== undefined) out.set(`${path}{${k}}`, json(x)); }
        else if (idMap) put(out, `${path}{${k}}`, x, depth + 1, idMap === 'idmap' ? 'leaf' : undefined);
        else put(out, `${path}.${k}`, x, depth + 1, ID_MAPS.get(k));
    }
}

/** A world from plain parts (tests build one by hand; the app uses snapshotWorld). */
export function worldOf(parts: Record<string, unknown>): World {
    const out: World = new Map();
    for (const [k, v] of Object.entries(parts)) put(out, k, v, 0);
    return out;
}

/** The app's state NOW, by id. Each reader is optional: a closed page is just not in the map. */
export async function snapshotWorld(): Promise<World> {
    // `muybridgeCut` is only a MIRROR of the segment store + the open timeline (both read below, by id). Walking it
    // turned every new clip into "the item tl-1 was changed" — its timelines[tl-1] is the whole saved timeline, the
    // SAME one the clip was added to (live generateVideo run, 2026-11-11). ad-step-undo ignores it for the same reason.
    const { muybridgeCut: _mirror, ...project } = useProjectStore.getState().project ?? ({} as Record<string, unknown>);
    void _mirror;
    const parts: Record<string, unknown> = { project: useProjectStore.getState().project ? project : undefined };
    try {
        const { useSegments } = await import('@/stores/segment-store');
        parts.segments = useSegments.getState().segments;
    } catch (e) { console.warn('[ad-world] segments could not be read', e); }
    try {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        parts.script = { lines: useScreenplayStore.getState().document?.lines };
    } catch (e) { console.warn('[ad-world] script could not be read', e); }
    try {
        const { getTimelineEditDoor, getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
        const t = getTimelineEditDoor()?.read();
        if (t) parts.timeline = { clips: t.clips, tracks: t.tracks, inPoint: t.inPoint, outPoint: t.outPoint, clipboard: t.clipboard };
        const c = getCanvasCardDoors()?.list?.();
        // H-RUN-92: a card's width/height in the list is React Flow's MEASURED DOM size. The canvas runs
        // `onlyRenderVisibleElements`, so an off-screen card has none until the view pans onto it — a voice run's
        // showShotOnCanvas did, and storyboard card shot-0 "changed" (undefined → 480×…). Nobody sets a card's size
        // (no resizer; a group frame keeps its size in data), so it is never a change. Position + data stay in the look.
        const { retiredPick } = await import('@/components/vpb/change-card-facts');
        if (c) parts.canvas = { ...c, nodes: c.nodes.map(({ width: _w, height: _h, ...n }) => ({ ...n, data: withoutViewCache(n.data, retiredPick) })) };
    } catch (e) { console.warn('[ad-world] Muybridge could not be read', e); }
    return worldOf(parts);
}

/** LTX-12 (2026-11-13): fields a canvas card writes INTO ITS OWN data when it renders — a view cache, never the
 *  director's work. A shot "Picture" card with a made video lifts 3 frames (`extractedFrames`, data URIs) on mount
 *  (MuybridgeCardNode / MuybridgeShotNode → onFramesExtracted); the canvas runs `onlyRenderVisibleElements`, so an
 *  off-screen card mounts whenever the view reaches it — during a minutes-long GPU run, shot-0 and shot-6 "changed".
 *  Same root as H-RUN-92's measured size. The video they come from is in the look already (by id).
 *  ad-card-target-3 (live 2026-12-10, "⚠ Not asked for: 2 canvas cards changed" on the asked addToolCard): a NEW cable into a
 *  Change it card re-runs MuybridgeNodeGraph's reframe wiring effect, which re-resolves `sourceVideoUrl` / `sourceImageUrl`
 *  (a fresh URL from the vault key) on EVERY Change it card wired to a shot — the shot's other cards "changed". Who feeds a
 *  card is its cable (canvas.edges, in the look). */
const CARD_VIEW_CACHE = ['extractedFrames', 'sourceVideoUrl', 'sourceImageUrl', 'sourceTake'] as const; // sourceTake: take-no-switch, recorded on wiring
/** LTX-FIX (live 2026-12-10, "⚠ Not asked for: 1 canvas card changed" right after the asked Day to Night add): a Change it
 *  card saved on a model its maker retired (LTX-2 19B) has its successor PRE-PICKED by the card itself the moment it mounts
 *  (MuybridgeModifierNode `retiredPick` effect) — and landCardAndShow's pan mounts the off-screen cards. The look reads such
 *  a card as that pre-pick already, so the card's own upkeep is never "changed" (a real engine change still is). */
type RetiredPick = (pick: string) => { words: string; next?: string } | null;
export function withoutViewCache(data: Record<string, unknown> | undefined, retired?: RetiredPick): Record<string, unknown> | undefined {
    if (!data) return data;
    const tp = data.toolParams as Record<string, unknown> | undefined;
    const r = retired && typeof tp?.preferredProvider === 'string' && tp.preferredProvider ? retired(tp.preferredProvider) : null;
    if (!r && !CARD_VIEW_CACHE.some((k) => k in data)) return data;
    const out = { ...data };
    for (const k of CARD_VIEW_CACHE) delete out[k];
    if (r) out.toolParams = { ...tp, preferredProvider: r.next ?? '', retiredNote: r.words };
    return out;
}

/** The open project's id in a look (absent = no project open). */
export const PROJECT_KEY = 'project.id';

export function diffWorld(before: World, after: World): WorldChange[] {
    // H-RUN-103: a look across a project switch is not a diff of ONE project. A 15-min 4K run saw the open
    // project go to "Untitled" and listed every thing of the old film as removed ("64 things changed: Shots 1–6
    // removed"). Different project → ONE change: the open project itself (every caller — the unasked heads-up,
    // failedButLanded, the read-backs' ctx — routes through here).
    const was = before.get(PROJECT_KEY), now = after.get(PROJECT_KEY);
    if (was !== undefined && was !== now) return [{ key: PROJECT_KEY, before: was, ...(now !== undefined ? { after: now } : {}) }];
    const out: WorldChange[] = [];
    for (const [key, b] of before) {
        const a = after.get(key);
        if (a !== b) out.push(a === undefined ? { key, before: b } : { key, before: b, after: a });
    }
    for (const [key, a] of after) if (!before.has(key)) out.push({ key, after: a });
    return out;
}

/** Every id a call names: args + result data, any field called id / …Id / …Ids (nested too). */
export function idsIn(...values: unknown[]): Set<string> {
    const out = new Set<string>();
    const walk = (v: unknown, key: string, depth: number) => {
        if (depth > 6 || v == null) return;
        const idKey = /(^id$|Id$|Ids$)/.test(key);
        if (typeof v === 'string') { if (idKey && v.trim()) out.add(v.trim()); return; }
        if (Array.isArray(v)) { for (const x of v) walk(x, idKey ? key : '', depth + 1); return; }
        if (typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, k, depth + 1);
    };
    for (const v of values) walk(v, '', 0);
    return out;
}

/** The entity ids along a key, outermost first: "project.coverage{S}.cameraMoves{L}" → [S, L]. */
export function idsOfKey(key: string): string[] {
    return [...key.matchAll(/[[{]([^\]}]+)[\]}]/g)].map((m) => m[1]);
}

/**
 * Changes the call did NOT name. A change is "asked" when its OWN id (the innermost) is named, or its saved
 * value (before or after) points at a named id (a line whose shotId is the shot), or `allow(key)` says so
 * (a tool that rightly touches a whole scene / the whole timeline). Keys with no id at all (project-wide
 * fields) are never counted. ponytail: a background job writing during the step shows up here too — the
 * receipt words say "while this step ran", never "this tool broke it".
 */
/** Owner rule 2026-11-11 (H-RUN-21/37): a NEW script line or timeline track is never "the tool's product" unless the
 *  tool's scope allows it (writeSceneLines, addTrack…) — the director sees a line they never wrote or a track they never added. */
/*  CHANGE CHECK gaps (H-RT-5/6, owner 2026-11-13): a NEW shot-list row is watched too (re-block made "1D" unseen),
 *  and who a camera is ON is its own change (`…setups[<id>].subjectIds`, split by `withSubjectsSplit`) so a scope
 *  that allows camera SPOTS never hides a subject change. */
const WATCHED_ADDS = /^(script\.lines|timeline\.tracks|project\.shotRows)\[/;
const SETUP_KEY = /^project\.coverage\{[^}]+\}\.setups\[[^\]]+\]$/;
export const SUBJECTS_SUFFIX = '.subjectIds';
/** A changed camera setup whose subjects changed → a `.subjectIds` change of its own (+ the rest, if that changed too). */
export function withSubjectsSplit(changes: readonly WorldChange[]): WorldChange[] {
    return changes.flatMap((c) => {
        if (!SETUP_KEY.test(c.key) || c.before === undefined || c.after === undefined) return [c];
        const b = JSON.parse(c.before) as { subjectIds?: string[] }, a = JSON.parse(c.after) as { subjectIds?: string[] };
        const bs = JSON.stringify(b.subjectIds ?? []), as = JSON.stringify(a.subjectIds ?? []);
        if (bs === as) return [c];
        const rest = (x: Record<string, unknown>) => { const { subjectIds: _s, subjectsByHand: _h, ...o } = x; void _s; void _h; return JSON.stringify(o); };
        const out: WorldChange[] = [{ key: c.key + SUBJECTS_SUFFIX, before: bs, after: as }];
        if (rest(b) !== rest(a)) out.push({ key: c.key, before: rest(b), after: rest(a) });
        return out;
    });
}
/** `namedOnly` (H-RT-27): keys that count as asked ONLY when their own id is named — a camera link that merely POINTS at
 *  a named shot (1A now continuing from the named 1B) is another shot's change, never "the asked link". */
/** take-shape-fit-2 (live 2026-12-10, "⚠ Not asked for: 3 canvas cards changed" on placing the Day to Night card): the
 *  pan that shows a card mounts the off-screen ones (`onlyRenderVisibleElements`), and a card with NO engine fills its own
 *  default on mount (a Change it card's `toolParams.preferredProvider` — MuybridgeModifierNode seed; a Matte card's
 *  `engine`). A canvas card whose ONLY change is an empty engine filled is that upkeep, never the director's work (a pick
 *  changed from one engine to another still counts). Pure. */
export function isCardEngineSeed(c: WorldChange): boolean {
    if (!/^canvas\.nodes\[/.test(c.key) || c.before === undefined || c.after === undefined) return false;
    let b: { data?: Record<string, unknown> }, a: { data?: Record<string, unknown> };
    try { b = JSON.parse(c.before); a = JSON.parse(c.after); } catch { return false; }
    const empty = (v: unknown) => v === undefined || v === '' || v === 'auto';
    const bt = (b.data?.toolParams ?? {}) as Record<string, unknown>, at = (a.data?.toolParams ?? {}) as Record<string, unknown>;
    const seededPick = empty(bt.preferredProvider) && !empty(at.preferredProvider);
    const seededEngine = b.data?.engine === undefined && a.data?.engine !== undefined;
    if (!seededPick && !seededEngine) return false;
    const strip = (x: { data?: Record<string, unknown> }) => {
        const { engine: _e, toolParams, ...data } = x.data ?? {};
        void _e;
        const { preferredProvider: _p, ...tp } = (toolParams ?? {}) as Record<string, unknown>;
        void _p;
        return JSON.stringify({ ...x, data: { ...data, toolParams: tp } });
    };
    return strip(b) === strip(a);
}

export function unasked(changes: readonly WorldChange[], named: ReadonlySet<string>, allow?: (key: string, change?: WorldChange) => boolean, namedOnly?: RegExp): WorldChange[] {
    // H-RT-19 (2026-11-13): being IN the named scene is not pointing at it — every shot row carries its `sceneId`,
    // so a scene-named call (chainCameraMoves) hid 1D's size + composition change. The container link is dropped.
    const points = (json: string | undefined) => !!json && [...named].some((id) => id.length >= 3 && json.replace(/"sceneId":"[^"]*"/g, '').includes(`"${id}"`));
    return withSubjectsSplit(changes).filter((c) => {
        if (c.key === PROJECT_KEY) return c.before !== undefined && !(allow?.(c.key, c)); // H-RUN-103: a switch is always said
        // ponytail: a NEW thing (pure addition) is the tool's product, not a side effect — read-backs that must
        // count additions (addCoverageLine's "exactly one") do it themselves. Changed + removed things count here.
        if (c.before === undefined) return WATCHED_ADDS.test(c.key) && !named.has(idsOfKey(c.key).pop() ?? '') && !(allow?.(c.key, c));
        const ids = idsOfKey(c.key);
        if (!ids.length) return false;
        if (named.has(ids[ids.length - 1])) return false;
        if (isCardEngineSeed(c)) return false;
        if (!namedOnly?.test(c.key) && (points(c.before) || points(c.after))) return false;
        return !(allow?.(c.key, c));
    });
}

const KIND: Array<[RegExp, string]> = [
    [/^project\.coverage\{[^}]+\}\.lines\[/, 'coverage line'],
    [/^project\.coverage\{[^}]+\}\.setups\[[^\]]+\]\.subjectIds$/, 'who-is-on of camera'],
    [/^project\.coverage\{[^}]+\}\.setups\[/, 'camera'],
    [/\.cameraMoves\{/, 'camera move'],
    [/\.actorMoves\{/, 'character walk'],
    [/\.actorStarts\{/, 'character start mark'],
    [/\.offSet\{/, 'who is in the room mark'],
    [/\.actorActions\{/, 'character action'],
    [/\.actorSteps\{/, 'character step'],
    [/\.cameraKeys\{/, 'camera key'],
    [/\.actorPositions\{/, 'character spot'],
    [/\.floorPlan\.lights\[/, 'light'],
    [/\.floorPlan\.pieces\[/, 'set piece'],
    [/\.floorPlan\.openings\[/, 'door / window'],
    [/\.floorPlan\.actors\[/, 'person on the plan'],
    [/\.ruleBreaks\[/, '"on purpose" mark'],
    [/^project\.shotRows\[/, 'storyboard shot'],
    [/^project\.scenes\[/, 'scene'],
    [/^project\.bibleEntities\[/, 'Story Bible card'],
    [/^project\.binAssets\[/, 'Bin item'],
    [/^segments\[/, 'Muybridge shot'],
    [/^timeline\.clips\[/, 'timeline clip'],
    [/^timeline\.tracks\[/, 'timeline track'],
    [/^canvas\.nodes\[/, 'canvas card'],
    [/^canvas\.edges\[/, 'canvas cable'],
    [/^script\.lines\[/, 'script line'],
];
/** Step 3b (owner 2026-11-16): what changed in the director's words — kinds and counts only, NEVER an id or a field
 *  name ("3 storyboard shots changed, 1 Story Bible card added"). This is what reaches the chat; the by-id detail
 *  (changeWords) goes to the record only. */
export function changeSummary(cs: readonly WorldChange[]): string {
    const n = new Map<string, number>();
    for (const c of cs) {
        if (c.key === PROJECT_KEY) { n.set(c.after === undefined ? 'the open project was closed' : 'the open project was switched', 0); continue; }
        const kind = KIND.find(([re]) => re.test(c.key))?.[1] ?? 'other thing';
        const verb = c.before === undefined ? 'added' : c.after === undefined ? 'removed' : 'changed';
        const k = `${kind}|${verb}`;
        n.set(k, (n.get(k) ?? 0) + 1);
    }
    return [...n].map(([k, count]) => {
        if (!k.includes('|')) return k;
        const [kind, verb] = k.split('|');
        return `${count} ${kind}${count === 1 ? '' : 's'} ${verb}`;
    }).join(', ');
}

/** One change in words the model can pass on: "the coverage line L7 (scene S2) was removed". */
export function changeWords(c: WorldChange): string {
    if (c.key === PROJECT_KEY) {
        const id = (j?: string) => (j ? String(JSON.parse(j)) : 'none');
        return c.after === undefined ? `the open project ${id(c.before)} was closed (no project is open now)`
            : `the open project was switched from ${id(c.before)} to ${id(c.after)}`;
    }
    const ids = idsOfKey(c.key);
    const kind = KIND.find(([re]) => re.test(c.key))?.[1] ?? 'item';
    const scene = /^project\.coverage\{([^}]+)\}/.exec(c.key)?.[1];
    const what = `the ${kind} ${ids[ids.length - 1]}${scene && ids[ids.length - 1] !== scene ? ` (scene ${scene})` : ''}`;
    if (c.after === undefined || c.before === undefined) return `${what} was ${c.after === undefined ? 'removed' : 'added'}`;
    const fields = changedFields(c.before, c.after);
    return `${what} was changed${fields ? ` (${fields})` : ''}`;
}

/** take-shape-fit-2 (owner 2026-12-10): the dev line for an unasked change — the thing's key (ids in it) + the DEEP field
 *  paths that changed ("canvas.nodes[mod-x] data.toolParams.preferredProvider"), so the next live false "Not asked for"
 *  names exactly which card and which field. Pure. */
export function changeDetailLine(c: WorldChange): string {
    if (c.before === undefined || c.after === undefined) return `${c.key} ${c.before === undefined ? 'added' : 'removed'}`;
    let b: unknown, a: unknown;
    try { b = JSON.parse(c.before); a = JSON.parse(c.after); } catch { return `${c.key} changed`; }
    const out: string[] = [];
    const walk = (x: unknown, y: unknown, at: string, depth: number) => {
        if (JSON.stringify(x) === JSON.stringify(y)) return;
        if (depth < 4 && x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
            for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], at ? `${at}.${k}` : k, depth + 1);
        } else out.push(at || '(value)');
    };
    walk(b, a, '', 0);
    return `${c.key} ${out.join(', ')}`;
}

/** H-RT-19 (2026-11-13): EVERY field that changed, never just the first — "shotFraming FS → WS, shotComposition
 *  two-shot → single". A list (subjectIds) says its before → after. '' = not two objects / nothing to name. */
export function changedFields(before: string, after: string): string {
    let b: unknown, a: unknown;
    try { b = JSON.parse(before); a = JSON.parse(after); } catch { return ''; }
    const short = (v: unknown) => { const t = typeof v === 'string' ? v : JSON.stringify(v) ?? 'none'; return t.length > 40 ? `${t.slice(0, 40)}…` : t; };
    if (Array.isArray(b) || Array.isArray(a)) return `${short(b)} → ${short(a)}`;
    if (!b || !a || typeof b !== 'object' || typeof a !== 'object') return '';
    const o = b as Record<string, unknown>, n = a as Record<string, unknown>;
    return [...new Set([...Object.keys(o), ...Object.keys(n)])]
        .filter((k) => JSON.stringify(o[k]) !== JSON.stringify(n[k]))
        .map((k) => `${k} ${short(o[k] ?? 'none')} → ${short(n[k] ?? 'none')}`).join(', ');
}
