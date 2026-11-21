/* ═══════════════════════════════════════════════════════════════
   Assistant Director — readToolCards (TOOLS-AD6, 2026-11-08)
   ───────────────────────────────────────────────────────────────
   ONE free read of EVERY tool card on the Muybridge canvas: its name + id,
   the shot it is wired from, its engine (maker name) or "none picked yet",
   its settings + Output in the card's own words (toolCardShownWords — the
   same words setToolCard reads back), its state (result size/length · job
   being made · the card's red line · nothing yet) and its version count.
   Read from the canvas's own card nodes (`getToolCardRunDeps().getNodes()`,
   the SAME nodes the cards draw from and makeToolCard runs) — never a copy.
   Never prints a MediaKey, a resume token, a url or a key.
   `find` narrows to the cards that match (engine / kind / state words); more
   than one match → the reply tells the AD to ask the director, naming each.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import * as muybridgeHandle from '@/components/vpb/ltx/muybridge-handle';
import { GRADE_CARD } from '@/components/vpb/grade-card';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';
import { outputPlan, stalePicks } from '@/components/vpb/tool-output';
import {
    type ToolCardRunDeps, type ToolCardKind, toolCardKindOf, toolCardName, toolCardShownWords,
    jobEngines, gradeEngines, isExactGradePicked,
} from './ad-tool-card-picks';

type CardNode = { id: string; type?: string; data?: Record<string, unknown> };
type Engine = { manifestId: string; modelId: string };

/** One card as the AD reads it — no MediaKeys, tokens or urls (test-pinned). */
export interface ToolCardRead {
    id: string;
    kind: ToolCardKind;
    name: string;
    from: string;
    engine: string;
    state: 'result' | 'making' | 'error' | 'nothing';
    stateWords: string;
    versions: number;
    line: string;
}

/** The name the card's header shows (Matte's header says "Alpha Gen"). */
export function toolCardShownName(kind: ToolCardKind): string {
    return kind === 'matte' ? 'Alpha Gen' : toolCardName(kind);
}

const NO_CANVAS = 'The Muybridge canvas isn\'t open, so I can\'t see its tool cards. Open Muybridge first (openSection muybridge), then ask again.';

function liveDeps(): ToolCardRunDeps | null {
    const get = (muybridgeHandle as unknown as { getToolCardRunDeps?: () => ToolCardRunDeps | null }).getToolCardRunDeps;
    return get ? get() : null;
}

/** Strip anything that looks like a url or a key from a line the card wrote (pending messages, errors). */
function plain(s: string): string {
    return s.replace(/\b(?:https?|wss?):\/\/\S+/gi, 'a web address').replace(/\b(?:sk|pk|key)[-_][A-Za-z0-9_-]{6,}\b/g, 'a key').trim();
}

const isMediaKey = (k: unknown): k is string => typeof k === 'string' && k !== '' && !k.startsWith('blob:');

function jobOf(kind: Exclude<ToolCardKind, 'merge'>) {
    return kind === 'matte' ? 'video-matte' as const : kind === 'grade' ? GRADE_CARD.job : FINISHING_CARDS[kind].job;
}

/** The engine's maker name (as the card's pill names it), or the plain "not picked" words. */
function engineName(kind: ToolCardKind, node: CardNode): { name: string; row?: ReturnType<typeof jobEngines>[number] } {
    if (kind === 'merge') return { name: 'none (Merge runs in this browser)' };
    const engine = node.data?.engine as Engine | undefined;
    if (!engine?.manifestId) return { name: 'not picked' };
    if (kind === 'grade' && isExactGradePicked(engine)) return { name: 'Exact' };
    const rows = kind === 'grade' ? gradeEngines() : jobEngines(jobOf(kind));
    const row = rows.find((r) => r.manifestId === engine.manifestId && r.modelId === engine.modelId);
    return { name: row?.name ?? engine.manifestId, row };
}

/** The card's red line: its own stored `error`, else the reasons the card itself turns red
 *  (picked engine can't run here · saved Output the engine no longer offers). */
function redLine(kind: ToolCardKind, node: CardNode, eng: ReturnType<typeof engineName>): string | undefined {
    const stored = node.data?.error;
    if (typeof stored === 'string' && stored.trim()) return plain(stored);
    if (kind === 'merge' || !eng.row) return undefined;
    const label = toolCardShownName(kind);
    if (!eng.row.usable) return `${label}: ${eng.row.name} can't run here — ${eng.row.reason}`;
    const settings = (node.data?.settings as Record<string, unknown>) ?? {};
    const stale = stalePicks(outputPlan({ manifestId: eng.row.manifestId, modelId: eng.row.modelId, name: eng.row.name }), settings);
    return stale.length ? `${label}: ${eng.row.name} doesn't offer the saved output ${stale.join(', ')} — pick again in Output.` : undefined;
}

async function resultWords(key: string, deps: ToolCardRunDeps): Promise<string> {
    try {
        const { clipSourceFacts } = await import('@/components/vpb/ltx/finishing-card-run');
        const f = await clipSourceFacts(key, deps as Parameters<typeof clipSourceFacts>[1]);
        const size = f.sourceWidth && f.sourceHeight ? `${f.sourceWidth}×${f.sourceHeight}` : '';
        const len = f.durationSec ? `${f.durationSec.toFixed(1)} s` : '';
        return size || len ? `result ${[size, len].filter(Boolean).join(', ')}` : 'result (size and length not measured)';
    } catch (e) {
        return `result (couldn't measure it: ${e instanceof Error ? e.message : String(e)})`;
    }
}

/** Where the card's picture comes from, in shot words: "from Shot 3", "from Alpha Gen v1 (no shot upstream)". */
async function fromWords(node: CardNode, nodes: CardNode[], deps: ToolCardRunDeps): Promise<string> {
    const edges = deps.getEdges();
    const into = edges.filter((e) => e.target === node.id);
    if (!into.length) return 'nothing wired in';
    const { findSourceSegmentId } = await import('@/components/vpb/ltx/finishing-card-run');
    const { toolSourceName } = await import('@/components/vpb/tool-card-source-name');
    const seg = findSourceSegmentId(nodes, edges, node.id);
    if (seg) return `from ${toolSourceName(`segment-${seg}`, nodes)}`;
    return `from ${toolSourceName(into[0].source, nodes)} (no shot upstream)`;
}

/** Read ONE card. Pure apart from the result-size probe (the card's own result clip). */
export async function readOneToolCard(node: CardNode, nodes: CardNode[], deps: ToolCardRunDeps): Promise<ToolCardRead | null> {
    const kind = toolCardKindOf(node);
    if (!kind) return null;
    const d = node.data ?? {};
    const name = toolCardShownName(kind);
    const eng = engineName(kind, node);
    const from = await fromWords(node, nodes, deps);
    const shown = await toolCardShownWords(kind, node);
    const versions = Array.isArray(d.versions) ? (d.versions as Array<{ mediaKey?: string }>) : [];
    const showing = versions.findIndex((v) => v.mediaKey === d.resultMediaKey);
    const pending = d.pending as { message?: unknown } | undefined;
    const err = redLine(kind, node, eng);
    const result = isMediaKey(d.resultMediaKey) ? await resultWords(d.resultMediaKey, deps) : undefined;

    const parts: string[] = [];
    let state: ToolCardRead['state'];
    if (pending) {
        state = 'making';
        const msg = typeof pending.message === 'string' && pending.message.trim() ? ` ("${plain(pending.message)}")` : '';
        parts.push(`job being made${msg} — the card doesn't record when it started; makeToolCard with checkOnly picks it up, never a new job`);
    }
    if (err) { state ??= 'error'; parts.push(`error: "${err}"`); }
    if (result) { state ??= 'result'; parts.push(pending || err ? `last ${result}` : result); }
    state ??= 'nothing';
    if (state === 'nothing') parts.push('nothing made yet');
    const stateWords = parts.join('; ');
    const versionWords = versions.length
        ? `${versions.length} version${versions.length === 1 ? '' : 's'}${versions.length > 1 && showing >= 0 ? `, showing v${showing + 1}` : ''}`
        : 'no versions';
    const line = `- ${name} (id ${node.id}) · ${from} · ${shown} · State: ${stateWords} · ${versionWords}`;
    return { id: node.id, kind, name, from, engine: eng.name, state, stateWords, versions: versions.length, line };
}

const FILLER = new Set(['the', 'a', 'an', 'card', 'cards', 'tool', 'on', 'with', 'that', 'has', 'which', 'one', 'earlier', 'this', 'canvas', 'of', 'and', 'is']);
const STATE_WORDS: Record<ToolCardRead['state'], string> = {
    result: 'result made done finished',
    making: 'job being made pending running kept making',
    error: 'error red failed problem',
    nothing: 'nothing empty new unmade',
};
function matches(c: ToolCardRead, find: string): boolean {
    const words = find.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w && !FILLER.has(w));
    if (!words.length) return true;
    const hay = `${c.id} ${c.name} ${c.kind} ${c.engine} ${c.from} ${STATE_WORDS[c.state]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
}

export const readToolCards: ADTool = {
    key: 'readToolCards',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'muybridge',
    label: 'Read every tool card on the canvas',
    description:
        'Read EVERY tool card on the Muybridge canvas in one go (Alpha Gen/Matte, Merge, Grade, Refine Details, ' +
        'Upscale, Decompression): per card its id (use THIS id to target it), the shot it is wired from, its engine ' +
        '(maker name) or "not picked", its settings and Output in the card\'s own words, its state — result (size, ' +
        'length) / job being made (a kept job) / error (the card\'s own red line) / nothing made yet — and how many ' +
        'versions it has. Use it for "list the tool cards" and BEFORE acting on a card the director names by engine, ' +
        'kind or state ("the SeedVR2 Upscale card"): pass `find` with those words. More than one card matches → ' +
        'ask the director which one, naming each; never pick one yourself. Free, changes and runs nothing.',
    classification: 'reversible',
    params: [
        { id: 'find', type: 'string', description: 'Optional words to narrow the list — engine, kind or state ("SeedVR2 Upscale", "grade with a result", "error"). Absent = every card.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const deps = liveDeps();
        if (!deps) return { ok: false, message: NO_CANVAS };
        let nodes: CardNode[];
        try { nodes = deps.getNodes(); } catch (e) {
            return { ok: false, message: `Couldn't read the canvas's tool cards: ${e instanceof Error ? e.message : String(e)}` };
        }
        const cards = (await Promise.all(nodes.map((n) => readOneToolCard(n, nodes, deps)))).filter((c): c is ToolCardRead => !!c);
        const data = { cards: cards.map(({ line: _line, ...c }) => c) };
        if (!cards.length) return { ok: true, message: 'There are no tool cards on the canvas yet (addToolCard puts one on a clip).', data };
        const find = typeof args.find === 'string' ? args.find.trim() : '';
        const list = (cs: ToolCardRead[]) => cs.map((c) => c.line).join('\n');
        if (!find) {
            return { ok: true, message: `${cards.length} tool card${cards.length === 1 ? '' : 's'} on the canvas (nothing was run):\n${list(cards)}`, data };
        }
        const hit = cards.filter((c) => matches(c, find));
        if (!hit.length) return { ok: true, message: `No tool card matches "${find}". The cards on the canvas:\n${list(cards)}`, data };
        if (hit.length === 1) return { ok: true, message: `1 card matches "${find}":\n${list(hit)}`, data: { cards: data.cards.filter((c) => c.id === hit[0].id) } };
        return {
            ok: true,
            message: `${hit.length} cards match "${find}" — ask the director which one they mean, naming each (shot, engine, state); don't pick one yourself:\n${list(hit)}`,
            data: { cards: data.cards.filter((c) => hit.some((x) => x.id === c.id)) },
        };
    },
};
