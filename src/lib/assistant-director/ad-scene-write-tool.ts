/* ═══════════════════════════════════════════════════════════════
   Assistant Director — write the lines INSIDE a scene (t_b1f894f6)
   ───────────────────────────────────────────────────────────────
   writeSceneLines — action / character / dialogue / parenthetical / transition lines,
   added after the scene's last line (or after a named line inside the scene).

   ONE ACTION, TWO DOORS: the lines go in through the screenplay editor's own line action
   (screenplay-store updateLines, source 'editor' — what the editor's Enter / paste use),
   with ids from the store's own nextLineId. No AD-only write path.
   ADD, NEVER OVERRIDE: written lines keep their ids, words and types. Changing or removing
   lines is not this tool. Unknown scene / bad line → a loud failure, nothing changes.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import type { ScreenplayElement, ScreenplayLine } from '@/lib/screenplay-model';
import { nextLineId } from '@/lib/screenplay-model';
import { headingKey } from '@/lib/script-scene-order';
import { useProjectStore } from '@/stores/project-store';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });

/** The line kinds a writer types inside a scene. A new heading is addScene's job. */
export const SCENE_LINE_TYPES = ['action', 'character', 'dialogue', 'parenthetical', 'transition'] as const;
type SceneLineType = (typeof SCENE_LINE_TYPES)[number];

/** Where a scene sits in the script: its heading line index and its last line index (inclusive). */
export interface SceneSpan { headingIndex: number; lastIndex: number }

/**
 * Find the scene named by `ref` in the script lines: a heading line id, a project scene id
 * (matched to its heading the same way the scene order does — first unused scene per heading),
 * or the heading's words. Pure. Returns a plain error sentence when it can't tell.
 */
export function findSceneSpan(
    lines: readonly ScreenplayLine[],
    ref: string,
    scenes: ReadonlyArray<{ id: string; heading: string }> = [],
): SceneSpan | { error: string } {
    const heads = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.type === 'scene-heading' && (l.text ?? '').trim());
    const spanOf = (headingIndex: number): SceneSpan => {
        let lastIndex = headingIndex;
        for (let j = headingIndex + 1; j < lines.length && lines[j].type !== 'scene-heading'; j++) lastIndex = j;
        return { headingIndex, lastIndex };
    };

    const byLineId = heads.find(({ l }) => l.id === ref);
    if (byLineId) return spanOf(byLineId.i);

    if (scenes.some((s) => s.id === ref)) {
        const used = new Set<string>();
        for (const { l, i } of heads) {
            const match = scenes.find((s) => !used.has(s.id) && headingKey(s.heading) === headingKey(l.text));
            if (!match) continue;
            used.add(match.id);
            if (match.id === ref) return spanOf(i);
        }
        return { error: `That scene is in the project but its heading is not in the script (Write), so its lines have nowhere to go.` };
    }

    const want = headingKey(ref);
    const same = heads.filter(({ l }) => headingKey(l.text) === want);
    if (same.length === 1) return spanOf(same[0].i);
    if (same.length > 1) {
        return { error: `There are ${same.length} scenes called "${ref}". Name the scene by its id (scriptMap or readProject) — nothing was written.` };
    }
    return { error: `There is no scene "${ref}" in the script. Read the scenes first (scriptMap) or add it with addScene — nothing was written.` };
}

export const writeSceneLines: ADTool = {
    key: 'writeSceneLines',
    area: 'write',
    label: 'Write in a scene',
    description:
        'Write lines INTO a scene of the screenplay (Write page): action, character (the speaker\'s name), parenthetical, dialogue, ' +
        'transition. They are added after the scene\'s last line (or after afterLineId, a line inside that scene), in order — ' +
        'exactly as if typed in the editor. Only ADDS new lines: every written line stays exactly as it is. ' +
        'Only when the director asked to WRITE script — never to make a shot: words already in the scene are refused (line them with addCoverageLine). ' +
        '`scene` = the scene heading words (e.g. "INT. ORCHESTRA PIT - NIGHT"), or a scene id / heading line id. ' +
        '`lines` = [{type, text}], e.g. [{type:"action",text:"She tunes the cello."},{type:"character",text:"MARA"},{type:"dialogue",text:"Again."}]. ' +
        'Use it right after addScene when the director gives the scene\'s content. Free.',
    classification: 'reversible',
    menu: { group: 'Direct', label: 'Write in a scene', starter: 'In the scene ', icon: 'pen', order: 2 },
    params: [
        { id: 'scene', type: 'string', required: true, description: 'The scene: its heading words, a scene id, or its heading line id.' },
        { id: 'lines', type: 'object', required: true, description: 'Array of { type: action|character|dialogue|parenthetical|transition, text }.' },
        { id: 'afterLineId', type: 'string', description: 'Optional: put the lines after this line of the scene (default: after the scene\'s last line).' },
        { id: 'repeat', type: 'boolean', description: 'true ONLY when the director asked for words already in the scene to be written again.' },
    ],
    run: async (args) => {
        const ref = String(args.scene ?? '').trim();
        if (!ref) return fail('Name the scene to write in (its heading). Nothing was written.');

        let raw: unknown = args.lines;
        if (typeof raw === 'string') {
            try { raw = JSON.parse(raw); } catch { return fail('`lines` must be a list of { type, text }. Nothing was written.'); }
        }
        const list: unknown[] = Array.isArray(raw) ? raw : [];
        if (!list.length) return fail('No lines to write — give at least one { type, text }. Nothing was written.');
        const add: ScreenplayLine[] = [];
        for (const [n, item] of list.entries()) {
            const it = (item ?? {}) as { type?: unknown; text?: unknown };
            const type = String(it.type ?? '').trim().toLowerCase();
            const text = String(it.text ?? '').trim();
            if (!(SCENE_LINE_TYPES as readonly string[]).includes(type)) {
                return fail(`Line ${n + 1} has type "${type}" — use one of ${SCENE_LINE_TYPES.join(', ')} (a new scene heading is addScene). Nothing was written.`);
            }
            if (!text) return fail(`Line ${n + 1} is empty. Nothing was written.`);
            add.push({ id: nextLineId(), type: type as SceneLineType as ScreenplayElement, text });
        }

        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const project = useProjectStore.getState().project;
        if (!project) return fail('No project is open. Nothing was written.');
        if (!useScreenplayStore.getState().document) useScreenplayStore.getState().loadForProject(project.id);
        const doc = useScreenplayStore.getState().document;
        if (!doc) return fail('The screenplay is not open, so the lines have nowhere to go. Nothing was written.');

        const span = findSceneSpan(doc.lines, ref, project.scenes ?? []);
        if ('error' in span) return fail(span.error);

        // H-RUN-21: the AD wrote "We're closed." AGAIN (as a new dialogue line) to have something to line, though the
        // words were already in the scene (inside an action block) → the script said it twice. Words already in the
        // scene are refused, naming the line that holds them; a real repeat needs repeat: true.
        if (args.repeat !== true && args.repeat !== 'true') {
            const norm = (t: string) => ` ${t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
            const inScene = doc.lines.slice(span.headingIndex + 1, span.lastIndex + 1);
            for (const a of add) {
                const w = norm(a.text);
                if ((a.type !== 'dialogue' && a.type !== 'action') || w.length < 10) continue;   // "Yes." / "Again." may repeat
                const there = inScene.find((l) => norm(l.text ?? '').includes(w));
                if (there) {
                    return fail(`"${a.text}" is already in this scene (line ${there.id}, ${there.type}: "${there.text}"). Nothing was written. ` +
                        `To make a shot on those words, line them where they are (addCoverageLine from/to line ${there.id}). ` +
                        'Write them again only if the director asked for the words to be said twice (repeat: true).');
                }
            }
        }

        let at = span.lastIndex;
        const after = String(args.afterLineId ?? '').trim();
        if (after) {
            const i = doc.lines.findIndex((l) => l.id === after);
            if (i < span.headingIndex || i > span.lastIndex) {
                return fail(`Line "${after}" is not in the scene "${doc.lines[span.headingIndex].text}". Nothing was written.`);
            }
            at = i;
        }

        const next = [...doc.lines.slice(0, at + 1), ...add, ...doc.lines.slice(at + 1)];
        useScreenplayStore.getState().updateLines(next, 'editor');

        // Read the script back: every new line is there, right after the anchor, in order.
        const landed = useScreenplayStore.getState().document?.lines ?? [];
        const start = landed.findIndex((l) => l.id === add[0].id);
        const inPlace = start === at + 1 && add.every((a, k) => landed[start + k]?.id === a.id && landed[start + k].text === a.text);
        if (!inPlace) return fail('The lines did not reach the script (Write). Nothing was written.');

        // Shots / Coverage pick the new words up from the script, as after any edit.
        try {
            const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
            materializeScenesFromScreenplay(landed);
        } catch (e) {
            return fail(`The lines are in the script, but the shots could not be rebuilt from them: ${e instanceof Error ? e.message : String(e)}`);
        }

        const heading = landed[span.headingIndex]?.text ?? ref;
        return ok(
            `Wrote ${add.length} line${add.length === 1 ? '' : 's'} into "${heading}" in the script (Write).`,
            { heading, headingLineId: landed[span.headingIndex]?.id, lineIds: add.map((l) => l.id), lines: add.map(({ type, text }) => ({ type, text })) },
        );
    },
};
