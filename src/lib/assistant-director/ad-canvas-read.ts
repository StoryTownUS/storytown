/* ═══════════════════════════════════════════════════════════════
   Assistant Director — readCanvas (AD canvas doors, 2026-11-10)
   ───────────────────────────────────────────────────────────────
   ONE free read of EVERY card on the Muybridge canvas, one line each:
   id · kind · on-screen name · short state (+ picture size where known) ·
   cables in/out (card id + socket) · group · position. Read from the
   canvas's OWN live nodes + edges (`getCanvasCardDoors().list()`, registered
   by MuybridgeNodeGraph) — never a copy. Cards are named by id, never by
   position. Never prints a MediaKey, a url or a key.
   `canvasCardRows` is pure (tested on a fixture canvas).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { getCanvasCardDoors, type CanvasNodeView, type CanvasEdgeView } from '@/components/vpb/ltx/muybridge-handle';
import { toolCardKindOf } from './ad-tool-card-picks';
import { toolCardShownName } from './ad-tool-card-read';

/** What a card is, in the director's words. Tool cards are `tool:<name>` (tool:upscale, tool:edit, tool:prompt…). */
export type CanvasCardKindWord = 'shot' | 'picture' | 'video' | 'sound' | 'Bible' | 'Coverage' | 'sticky' | 'group' | `tool:${string}`;

export interface CanvasCardRow {
    id: string;
    kind: CanvasCardKindWord;
    name: string;
    state: string;
    into: string[];   // "<cardId>.<socket>" wired INTO this card
    out: string[];    // "<cardId>.<socket>" this card feeds
    group?: string;
    x: number;
    y: number;
    line: string;
}

/** The names the read needs from outside the canvas (shots, Bible entries, Bin sizes) — passed in so the core stays pure. */
export interface CanvasReadContext {
    segments: ReadonlyArray<{ id: string; status?: string; clipId?: string; timelineId?: string; start?: number }>;
    shotName: (segId: string) => string;
    bibleName: (entityId: string) => string | undefined;
    stillSize: (mediaKey: string) => { width: number; height: number } | null;
    /** media-export-door `mediaCardType` (the card tool menu's own rule) — passed in: that module can't load headless (MCP server). */
    mediaCardType: (node: { type?: string; data?: Record<string, unknown> }) => 'still' | 'clip' | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const DIRECTION_TYPES: Record<string, string> = {
    promptNode: 'prompt', emotionNode: 'emotion', fxNode: 'fx', transitionNode: 'transition', reframeNode: 'reframe',
};

/** The card's kind word. */
export function canvasKindOf(n: CanvasNodeView, ctx: Pick<CanvasReadContext, 'mediaCardType'>): CanvasCardKindWord {
    const t = n.type ?? '';
    if (t === 'segmentNode') return 'shot';
    if (t === 'stickyNote') return 'sticky';
    if (t === 'groupNode') return 'group';
    if (t === 'bibleNode') return 'Bible';
    if (t === 'coverageNode') return 'Coverage';
    if (t === 'soundNode' || t === 'sceneAudioNode') return 'sound';
    const tk = toolCardKindOf(n);
    if (tk) return `tool:${tk}`;
    if (DIRECTION_TYPES[t]) return `tool:${str(n.data.toolKey) || str(n.data.modifierKind) || DIRECTION_TYPES[t]}`;
    if (t === 'output') return 'tool:output';
    const m = ctx.mediaCardType(t === 'shotCard' ? { ...n, type: 'cardNode' } : n);   // shotCard = cardNode's old name
    if (m) return m === 'clip' ? 'video' : 'picture';
    return `tool:${t || 'unknown'}`;
}

/** Short state in plain words — made / not made / ready / running / failed (+ picture size where known). */
function stateOf(n: CanvasNodeView, kind: CanvasCardKindWord, ctx: CanvasReadContext): string {
    const d = n.data;
    if (kind === 'shot') {
        const seg = ctx.segments.find((s) => s.id === n.id.replace(/^segment-/, ''));
        if (!seg) return 'shot gone from the timeline';
        const st = seg.status === 'generating' ? 'running' : seg.status === 'failed' ? 'failed' : seg.clipId || seg.status === 'done' ? 'made' : 'not made';
        return st;
    }
    if (kind === 'picture' || kind === 'video') {
        const key = str(d.mediaKey);
        const has = !!(key || str(d.imageUrl) || str(d.approvedImageUrl) || str(d.videoUrl));
        if (!has) return 'empty';
        const size = kind === 'picture' && key ? ctx.stillSize(key) : null;
        return size ? `ready, ${size.width}×${size.height}` : 'ready';
    }
    if (kind === 'sound') return str(d.mediaKey) || str(d.audioUrl) ? 'ready' : 'empty';
    if (kind === 'Bible') return d.entityId ? 'ready' : 'waiting for a name';
    if (kind === 'Coverage') return d.sceneId ? 'ready' : 'waiting for a location';
    if (kind === 'sticky' || kind === 'group') return '';
    // Tool cards: the card's own fields.
    if (d.pending) return 'running';
    if (str(d.error)) return 'failed';
    if (str(d.resultMediaKey) || str(d.croppedMediaKey)) return 'made';
    return 'not made';
}

function nameOf(n: CanvasNodeView, kind: CanvasCardKindWord, ctx: CanvasReadContext): string {
    const d = n.data;
    if (kind === 'shot') return ctx.shotName(n.id.replace(/^segment-/, ''));
    if (kind === 'sticky') return `"${short(str(d.text) || '(empty)')}"`;
    if (kind === 'group') return str(d.label) || 'Group';
    if (kind === 'Bible') {
        const who = str(d.entityId) ? ctx.bibleName(str(d.entityId)) : undefined;
        return `${str(d.kind) || 'entry'}: ${who ?? (str(d.entityId) ? '(entry removed)' : '(no name yet)')}`;
    }
    if (kind === 'Coverage') return 'Coverage & Blocking';
    if (kind.startsWith('tool:')) {
        const tk = toolCardKindOf(n);
        if (tk) return toolCardShownName(tk);
        const word = kind.slice(5);
        return word.charAt(0).toUpperCase() + word.slice(1);
    }
    // H-RT-9 (2026-11-13): a STORYBOARD card carries its shot code (3B) + beat label — named by them and its card id, so
    // "the 3B card" is found (it was listed as plain "Picture" and the AD denied it was on the canvas).
    const code = str(d.shotCode);
    if (code && (kind === 'picture' || kind === 'video')) return `storyboard ${code}${str(d.shotLabel) ? ` "${short(str(d.shotLabel))}"` : ''} (card ${n.id})`;
    return short(str(d.label) || str(d.slateName) || (kind === 'picture' ? 'Picture' : kind === 'video' ? 'Video' : 'Sound'));
}

/** Every card as a row, in canvas order. Pure. */
export function canvasCardRows(nodes: readonly CanvasNodeView[], edges: readonly CanvasEdgeView[], ctx: CanvasReadContext): CanvasCardRow[] {
    const groupOf = new Map<string, string>();
    for (const g of nodes) {
        if (g.type !== 'groupNode') continue;
        for (const c of (g.data.childNodeIds as string[] | undefined) ?? []) groupOf.set(c, g.id);
    }
    return nodes.map((n) => {
        const kind = canvasKindOf(n, ctx);
        const into = edges.filter((e) => e.target === n.id).map((e) => `${e.source}.${e.sourceHandle ?? 'out'}→${e.targetHandle ?? 'in'}`);
        const out = edges.filter((e) => e.source === n.id).map((e) => `${e.sourceHandle ?? 'out'}→${e.target}.${e.targetHandle ?? 'in'}`);
        const name = nameOf(n, kind, ctx);
        const state = stateOf(n, kind, ctx);
        const group = groupOf.get(n.id);
        const x = Math.round(n.position?.x ?? 0), y = Math.round(n.position?.y ?? 0);
        const parts = [`[${n.id}] ${kind} · ${name}`];
        if (state) parts.push(state);
        if (into.length) parts.push(`in: ${into.join(', ')}`);
        if (out.length) parts.push(`out: ${out.join(', ')}`);
        if (group) parts.push(`group ${group}`);
        parts.push(`at ${x},${y}`);
        return { id: n.id, kind, name, state, into, out, group, x, y, line: parts.join(' · ') };
    });
}

/** Does a row match the filter words (kind / name / state / id)? All words must hit. */
export function rowMatches(r: CanvasCardRow, find: string): boolean {
    const words = find.toLowerCase().split(/[^a-z0-9:×.-]+/).filter((w) => w && !['the', 'a', 'an', 'card', 'cards', 'on', 'canvas', 'all', 'every'].includes(w));
    const hay = `${r.id} ${r.kind} ${r.name} ${r.state}`.toLowerCase();
    return words.every((w) => hay.includes(w) || (w.length > 3 && w.endsWith('s') && hay.includes(w.slice(0, -1))));
}

export const READ_CANVAS_CAP = 60;

async function liveContext(): Promise<CanvasReadContext> {
    const [{ useSegments }, { useProjectStore }, { knownStillSize }, { shotName }, { mediaCardType }] = await Promise.all([
        import('@/stores/segment-store'), import('@/stores/project-store'), import('@/lib/bin-store'), import('./ad-plain-names'),
        import('@/components/vpb/ltx/media-export-door'),
    ]);
    const segments = useSegments.getState().segments;
    const project = useProjectStore.getState().project;
    return {
        segments,
        mediaCardType,
        shotName: (id) => shotName(id, segments as Parameters<typeof shotName>[1]),
        bibleName: (id) => project?.bibleEntities?.find((e) => e.id === id)?.name,
        stillSize: (key) => { const a = project?.binAssets?.find((b) => b.mediaKey === key); return a ? knownStillSize(a) : null; },
    };
}

export const readCanvas: ADTool = {
    key: 'readCanvas',
    reads: true,
    area: 'muybridge',
    label: 'List every card on the canvas',
    description:
        'List EVERY card on the Muybridge canvas, one line each: its id (use THIS id with every card tool — never guess a ' +
        'card by its name or place), kind (shot / picture / video / sound / Bible / Coverage / sticky / group / tool:<name> ' +
        'like tool:upscale, tool:edit, tool:prompt), on-screen name, state (made / not made / ready / running / failed, ' +
        'picture size where known), cables in and out (card id + socket), its group and its spot. Call it BEFORE acting on ' +
        'a card the director names. `find` narrows by kind, name or state words ("picture", "upscale failed", "Sal"). ' +
        'Free, changes nothing.',
    classification: 'reversible',
    params: [
        { id: 'find', type: 'string', description: 'Optional words to narrow the list — kind, name or state ("video", "tool:grade", "not made", "Sal").' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const doors = getCanvasCardDoors();
        if (!doors?.list) return { ok: false, message: 'The Muybridge canvas isn\'t open, so I can\'t list its cards. Open it first (openSection muybridge), then ask again.' };
        let rows: CanvasCardRow[];
        try {
            const { nodes, edges } = doors.list();
            rows = canvasCardRows(nodes, edges, await liveContext());
        } catch (e) {
            return { ok: false, message: `Couldn't read the canvas: ${e instanceof Error ? e.message : String(e)}` };
        }
        if (!rows.length) return { ok: true, message: 'The canvas is empty — no cards on it.', data: { cards: [] } };
        const find = typeof args.find === 'string' ? args.find.trim() : '';
        const hit = find ? rows.filter((r) => rowMatches(r, find)) : rows;
        const shown = hit.slice(0, READ_CANVAS_CAP);
        const more = hit.length - shown.length;
        const head = find
            ? (hit.length ? `${hit.length} of ${rows.length} cards match "${find}"` : `No card matches "${find}" (${rows.length} cards on the canvas — try a kind word: shot, picture, video, sound, Bible, Coverage, sticky, group, tool)`)
            : `${rows.length} card${rows.length === 1 ? '' : 's'} on the canvas`;
        const tail = more > 0 ? `\n…and ${more} more — narrow with find (a kind like "video" or "tool:upscale", a name, or "failed").` : '';
        return {
            ok: true,
            message: `${head} (nothing was changed):${shown.length ? `\n${shown.map((r) => r.line).join('\n')}` : ''}${tail}`,
            data: { total: rows.length, cards: shown.map(({ line: _l, ...r }) => r) },
        };
    },
};
