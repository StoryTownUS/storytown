/* ═══════════════════════════════════════════════════════════════
   Assistant Director — reading tools (the map, one scene, find)
   ───────────────────────────────────────────────────────────────
   scriptMap   — the scene list (heading, pages, who speaks). Small.
   readScene   — one scene's words, by number (long scenes in parts).
   findInScript— every line with a word/name, with its scene number.

   Source, in this order:
     1. 'dropped' — a document the director just dropped in the chat
        (held here for this session, not imported yet), or
     2. 'project' — the Writer's Room screenplay of the open project.
   The AD names which one it read in the result, so it never mixes them.

   All read-only, free, instant (reversible). They replace pasting the
   whole document into the conversation (the owner, 2026-10-17: "the 96
   pages every time"). See docs/design/ad-recorder-and-reading.md.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import {
    buildScriptMap, scriptMapText, sceneText, findInScript, linesFromPlainText, type ReaderLine,
} from './ad-script-reader';
import { pickSceneNumber } from './ad-call-repair';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });

/* ─── Dropped documents, as text, for this session ─── */
const droppedText = new Map<string, ReaderLine[]>();
let lastDropped: string | null = null;

/** Called when a document is dropped in the AD chat (before any import). */
export function holdDroppedText(fileName: string, text: string): void {
    droppedText.set(fileName, linesFromPlainText(text));
    lastDropped = fileName;
}
/** Test/reset helper. */
export function clearDroppedText(): void { droppedText.clear(); lastDropped = null; }

async function projectLines(): Promise<ReaderLine[]> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    return lines.map((l) => ({ type: l.type, text: l.text ?? '' }));
}

type Source = { label: string; lines: ReaderLine[] };

/** Resolve which document to read. Loud when there is nothing to read. */
async function resolveSource(from: unknown, fileName: unknown): Promise<Source | string> {
    const want = typeof from === 'string' ? from : '';
    const name = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : lastDropped;
    if (want !== 'project' && name && droppedText.has(name)) {
        return { label: `the dropped file "${name}"`, lines: droppedText.get(name)! };
    }
    if (want === 'dropped') {
        return name
            ? `No dropped file called "${name}" in this session — files dropped before a reload must be dropped again.`
            : 'No document has been dropped in this conversation.';
    }
    const lines = await projectLines();
    if (!lines.some((l) => l.text.trim())) {
        return "The Writer's Room is empty for this project — there is no screenplay to read yet.";
    }
    return { label: "the Writer's Room screenplay", lines };
}

/** One scriptMap page stays under the studio note's cut (ad-loop STUDIO_NOTE_MAX = 6000). */
const MAP_PAGE_CHARS = 5_000;

const FROM_PARAM = {
    id: 'from', type: 'enum' as const, options: ['dropped', 'project'] as const,
    description: "Which document: 'dropped' (a file dropped in this chat, not imported yet) or 'project' (the Writer's Room). Default: the last dropped file if there is one, else the Writer's Room.",
};
const FILE_PARAM = {
    id: 'fileName', type: 'string' as const,
    description: 'For from=dropped: which dropped file (default: the last one).',
};

export const scriptMap: ADTool = {
    key: 'scriptMap',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'write',
    label: 'Look at the script map',
    description:
        'The MAP of a script: every scene numbered in order with its heading, rough length in pages and ' +
        'who speaks in it, plus the cast. Small even for a feature. Read this FIRST instead of asking for ' +
        'the whole script; then open only the scenes you need with readScene, or search with findInScript. ' +
        'Read-only, free, instant.',
    classification: 'reversible',
    params: [FROM_PARAM, FILE_PARAM,
        { id: 'startScene', type: 'number', description: 'For a long script: the scene number to start the list from (the result says where the next page starts).' }],
    run: async (args) => {
        const src = await resolveSource(args.from, args.fileName);
        if (typeof src === 'string') return fail(src);
        const map = buildScriptMap(src.lines);
        if (!map.scenes.length) return fail(`${src.label} has no text to map.`);
        // H-RUN-11: the scene list itself is the result (and what the director sees on the step line), so a
        // "here is the map" reply can never come with no map. A feature's list is PAGED, loudly — never cut.
        const [head, cast, ...rows] = scriptMapText(map).split('\n');
        const start = Math.max(0, map.scenes.findIndex((s) => s.n >= Math.floor(Number(args.startScene) || 0)));
        const page: string[] = [];
        let size = head.length + cast.length;
        for (const r of rows.slice(start)) { if (page.length && size + r.length > MAP_PAGE_CHARS) break; page.push(r); size += r.length + 1; }
        const next = map.scenes[start + page.length];
        const more = next ? `\n(Scenes ${map.scenes[start].n}–${map.scenes[start + page.length - 1].n} of ${map.scenes.length} shown — scriptMap startScene=${next.n} for the rest.)` : '';
        const text = [head, cast, ...page].join('\n') + more;
        return { ok: true, message: `Mapped ${src.label}:\n${text}`, say: `Script map of ${src.label}:\n${text}`,
            data: { source: src.label, map: text } };
    },
};

export const readScene: ADTool = {
    key: 'readScene',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'write',
    label: 'Read a scene',
    description:
        "The full words of ONE scene, by its number from scriptMap (0 = the opening before the first scene; " +
        'for a document with no scene headings the numbers are its parts). A long scene comes in parts: ' +
        'the result says "part 1 of 3" — ask for part 2 to keep reading. Quote the heading back so a ' +
        'renumbered script is caught. Read-only, free, instant. NOT the AI script read: "read the script / screenplay again" = readScriptAgain.',
    classification: 'reversible',
    params: [
        { id: 'scene', type: 'number', required: true, description: 'Scene number from scriptMap.',
            // AD-CALL-1: a heading given for the number ("INT. ROSIE'S DINER - DAY") → its number, said back.
            pickFromText: async (text, args) => {
                const src = await resolveSource(args.from, args.fileName);
                return typeof src === 'string' ? null : pickSceneNumber(text, buildScriptMap(src.lines).scenes);
            } },
        { id: 'part', type: 'number', description: 'Which part of a long scene (default 1).' },
        FROM_PARAM, FILE_PARAM,
    ],
    run: async (args) => {
        const src = await resolveSource(args.from, args.fileName);
        if (typeof src === 'string') return fail(src);
        const n = Math.floor(Number(args.scene));
        const got = sceneText(src.lines, n, args.part === undefined ? 1 : Number(args.part));
        if (!got) {
            const count = buildScriptMap(src.lines).scenes.filter((s) => s.n > 0).length;
            return fail(`There is no scene ${n} in ${src.label} (it has ${count}). Look at scriptMap for the numbers.`);
        }
        const partNote = got.parts > 1 ? ` (part ${got.part} of ${got.parts})` : '';
        return ok(`Read scene ${n}${partNote} of ${src.label}: ${got.heading}`, {
            source: src.label, scene: n, heading: got.heading, part: got.part, parts: got.parts, text: got.text,
        });
    },
};

export const findInScriptTool: ADTool = {
    key: 'findInScript',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'write',
    label: 'Search the script',
    description:
        'Find every line that mentions a word or name (e.g. "gun", "MARIA", "rain"), with the scene number ' +
        'of each. Use it to track a prop, a character or a detail across the script without reading it all. ' +
        'Read-only, free, instant.',
    classification: 'reversible',
    params: [
        { id: 'query', type: 'string', required: true, description: 'The word, name or phrase to find (not case-sensitive).' },
        FROM_PARAM, FILE_PARAM,
    ],
    run: async (args) => {
        const src = await resolveSource(args.from, args.fileName);
        if (typeof src === 'string') return fail(src);
        const q = String(args.query ?? '').trim();
        if (!q) return fail('Say what to look for.');
        const { hits, total } = findInScript(src.lines, q);
        const scenes = [...new Set(hits.map((h) => h.scene))];
        return ok(
            total
                ? `"${q}" appears ${total} time(s) in ${src.label}, in scene(s) ${scenes.join(', ')}${total > hits.length ? ` (first ${hits.length} shown)` : ''}.`
                : `"${q}" does not appear in ${src.label}.`,
            { source: src.label, query: q, total, hits },
        );
    },
};
