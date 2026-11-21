/* ═══════════════════════════════════════════════════════════════
   Assistant Director — delete a scene from the script (AD-T6, 2026-11-06; owner approved in the day's plan)
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS: on Write a writer deletes a scene by selecting its lines and deleting them;
   the scene list follows from the script (materialize-scenes). This tool removes EXACTLY that scene's
   lines through the editor's own line action (screenplay-store updateLines, source 'editor' — the same
   door writeSceneLines uses), then rebuilds the scenes from the script as after any edit.
   NOT the old timeline DeleteSceneCommand (lib/commands/scene/delete-scene.ts) — that is another editor's.
   IDENTITY BY ID: the scene is its heading line id or its project scene id (heading words only when
   one scene has them). Two scenes with the same heading → a loud "which one?", nothing is deleted.
   ASK FIRST: `destroys` always asks — the card names the heading, its lines and the shots/pictures on it.
   UNDO: the script record lives in the project (concept.screenplayDoc), so the executor's AD step holds
   the lines as they were; Ctrl+Z puts them back with the same ids (and the scene + its shots).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { headingKey } from '@/lib/script-scene-order';
import { useProjectStore } from '@/stores/project-store';
import { findSceneSpan, type SceneSpan } from './ad-scene-write-tool';
import { sceneHoldsUserWork } from '@/lib/materialize-scenes';
import { screenplayLinesOf } from '@/lib/screenplay-record';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Everything the ask card and the tool need to know about one scene of the script. */
export interface SceneToDelete {
    span: SceneSpan;
    heading: string;
    headingLineId: string;
    lineIds: string[];
    /** The project scene built from this heading (same pairing as the scene order: first unused per heading). */
    sceneId: string | null;
    shots: number;
    pictures: number;
    /** Do the shots go with the scene? No when they hold the director's work (pictures, own words…) or no heading is left. */
    shotsGo: boolean;
}

/** The project scene paired with the heading at `headingIndex` (first unused scene per heading, script order). */
function sceneAt(lines: readonly ScreenplayLine[], headingIndex: number, scenes: ReadonlyArray<{ id: string; heading: string }>): string | null {
    const used = new Set<string>();
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (l.type !== 'scene-heading' || !(l.text ?? '').trim()) continue;
        const match = scenes.find((s) => !used.has(s.id) && headingKey(s.heading) === headingKey(l.text));
        if (match) used.add(match.id);
        if (i === headingIndex) return match?.id ?? null;
    }
    return null;
}

/**
 * Pure: which scene does `ref` name, and what hangs on it. Heading line id or project scene id first; heading words
 * only when exactly one scene has them — two or more → `error` listing each (heading line id + its first line).
 */
export function sceneToDelete(
    lines: readonly ScreenplayLine[],
    ref: string,
    project: { scenes: ReadonlyArray<{ id: string; heading: string }>; shotRows: ReadonlyArray<{ sceneId: string; media?: { imageRef?: string } | null }> },
): SceneToDelete | { error: string } {
    const r = ref.trim();
    if (!r) return { error: 'Name the scene to delete (its heading line id or scene id from scriptMap / readProject). Nothing was deleted.' };
    const isId = lines.some((l) => l.id === r && l.type === 'scene-heading') || project.scenes.some((s) => s.id === r);
    if (!isId) {
        const same = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.type === 'scene-heading' && headingKey(l.text) === headingKey(r));
        if (same.length > 1) {
            const each = same.map(({ l, i }, k) => {
                const first = lines[i + 1] && lines[i + 1].type !== 'scene-heading' ? ` — starts "${lines[i + 1].text.slice(0, 50)}"` : ' — no lines under it';
                return `${k + 1}) heading line id ${l.id}${first}`;
            }).join('; ');
            return { error: `There are ${same.length} scenes called "${r}": ${each}. Ask the director which one, then delete it by its heading line id. Nothing was deleted.` };
        }
    }
    const span = findSceneSpan(lines, r, project.scenes);
    if ('error' in span) return { error: span.error.replace('nothing was written', 'nothing was deleted').replace('Nothing was written', 'Nothing was deleted').replace('so its lines have nowhere to go', 'so there are no lines to delete') };
    const head = lines[span.headingIndex];
    const sceneId = sceneAt(lines, span.headingIndex, project.scenes);
    const rows = sceneId ? project.shotRows.filter((s) => s.sceneId === sceneId) : [];
    const headingsLeft = lines.filter((l, i) => l.type === 'scene-heading' && (l.text ?? '').trim() && i !== span.headingIndex).length;
    // The heading may still be in the script under another scene of the same words — then the project scene stays.
    const stillInScript = lines.some((l, i) => i !== span.headingIndex && l.type === 'scene-heading' && headingKey(l.text) === headingKey(head.text));
    const holds = sceneId ? sceneHoldsUserWork(project as Parameters<typeof sceneHoldsUserWork>[0], sceneId) : false;
    return {
        span,
        heading: head.text.trim(),
        headingLineId: head.id,
        lineIds: lines.slice(span.headingIndex, span.lastIndex + 1).map((l) => l.id),
        sceneId,
        shots: rows.length,
        pictures: rows.filter((s) => !!s.media?.imageRef).length,
        shotsGo: !!sceneId && !holds && headingsLeft > 0 && !stillInScript,
    };
}

/** The ask card's words. */
export function deleteSceneQuestion(s: SceneToDelete): string {
    const under = s.lineIds.length - 1;
    const lines = under ? `The heading and its ${plural(under, 'line')} go.` : 'It has no lines under its heading.';
    let shots = ' No storyboard shots hang on it.';
    if (s.shots) {
        const pics = s.pictures ? ` (${s.pictures} with a picture)` : '';
        shots = s.shotsGo
            ? ` ${plural(s.shots, 'storyboard shot')}${pics} hang on it — they go with it.`
            : ` ${plural(s.shots, 'storyboard shot')}${pics} hang on it — they stay on the storyboard (the app never throws your pictures or your own shots away); delete them there if you want them gone.`;
    }
    return `Delete the scene "${s.heading}" from the script? ${lines}${shots} Ctrl+Z brings it back.`;
}

/** The open script's lines (loads the screenplay for the open project when it isn't yet). */
async function openScript(): Promise<{ lines: ScreenplayLine[] } | { error: string }> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const project = useProjectStore.getState().project;
    if (!project) return { error: 'No project is open. Nothing was deleted.' };
    if (!useScreenplayStore.getState().document) useScreenplayStore.getState().loadForProject(project.id);
    const doc = useScreenplayStore.getState().document;
    if (!doc) return { error: 'The screenplay is not open, so there is no scene to delete. Nothing was deleted.' };
    return { lines: doc.lines };
}

/** Sync read for the ask card: the script record the editor writes (the open story's concept.screenplayDoc). */
function readScriptNow(): ScreenplayLine[] | null {
    const p = useProjectStore.getState().project;
    const concept = p?.concepts?.find((c) => c.id === p.selectedConceptId) ?? null;
    return screenplayLinesOf(concept);
}

export const deleteScene: ADTool = {
    key: 'deleteScene',
    area: 'write',
    label: 'Delete a scene',
    description:
        'Delete ONE scene from the screenplay (Write page): its heading and every line under it, exactly as if the writer ' +
        'selected those lines and deleted them. The scene list and its auto shots follow from the script; shots holding the ' +
        'director\'s work (pictures, his own shots) stay on the storyboard. `scene` = the scene\'s heading line id or scene id ' +
        '(from scriptMap / readProject) — never a position; heading words only when one scene has them (two with the same ' +
        'heading → the app answers with both: ask which). The app asks the director first with a red Delete button — never ' +
        'ask in words as well. Ctrl+Z brings the scene back. Free.',
    classification: 'reversible',
    params: [{ id: 'scene', type: 'string', required: true, description: 'The scene: its heading line id or project scene id (heading words only if unique).' }],
    destroys: (args) => {
        const lines = readScriptNow();
        const project = useProjectStore.getState().project;
        const ref = String(args.scene ?? '').trim();
        if (!lines || !project) return `Delete the scene "${ref}" from the script? Ctrl+Z brings it back.`;
        const s = sceneToDelete(lines, ref, project);
        return 'error' in s ? null : deleteSceneQuestion(s); // unknown / two of them → run() refuses loudly, nothing to ask about
    },
    run: async (args) => {
        const ref = String(args.scene ?? '').trim();
        const script = await openScript();
        if ('error' in script) return fail(script.error);
        const project = useProjectStore.getState().project!;
        const s = sceneToDelete(script.lines, ref, project);
        if ('error' in s) return fail(s.error);
        // The ask card read the script record; if that read found no such scene, no question was asked → never delete unasked.
        const asked = readScriptNow();
        if (asked && 'error' in sceneToDelete(asked, ref, project)) {
            return fail(`The script changed while I was asking — "${s.heading}" was not checked with the director. Nothing was deleted; ask again.`);
        }

        const gone = new Set(s.lineIds);
        const next = script.lines.filter((l) => !gone.has(l.id));
        if (!next.length) return fail(`"${s.heading}" is the whole script — the script can't be left with no line at all. Nothing was deleted.`);
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        useScreenplayStore.getState().updateLines(next, 'editor');

        // Read the script back: the scene's lines are gone, every other line is there in the same order.
        const landed = useScreenplayStore.getState().document?.lines ?? [];
        const kept = landed.map((l) => l.id).join('\n') === next.map((l) => l.id).join('\n');
        if (!kept) return fail(`The script did not take the delete — "${s.heading}" is still on Write. Nothing was deleted.`);

        // The scene list and shots follow the script, as after any edit.
        try {
            const { materializeScenesFromScreenplay } = await import('@/lib/materialize-scenes');
            materializeScenesFromScreenplay(landed);
        } catch (e) {
            return fail(`The scene's lines are out of the script, but the scenes could not be rebuilt from it: ${e instanceof Error ? e.message : String(e)}. Ctrl+Z puts the lines back.`);
        }
        const stays = s.sceneId && (useProjectStore.getState().project?.scenes ?? []).some((x) => x.id === s.sceneId);
        const shotsLine = !s.shots ? '' : stays
            ? ` Its ${plural(s.shots, 'storyboard shot')} stay on the storyboard (they hold your work).`
            : ` Its ${plural(s.shots, 'storyboard shot')} went with it.`;
        return ok(
            `Deleted the scene "${s.heading}" (${plural(s.lineIds.length, 'line')}) from the script.${shotsLine} Ctrl+Z brings it back.`,
            { heading: s.heading, headingLineId: s.headingLineId, lineIds: s.lineIds, sceneId: s.sceneId, shotsStay: !!stays, shots: s.shots },
        );
    },
};
