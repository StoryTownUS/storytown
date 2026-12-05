/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the TECHNICAL SCRIPT on Coverage (Step 3, owner 2026-11-16).
   THIN registration only: every tool calls the SAME function the Coverage page's line menu calls
   (src/components/coverage/tech-line-actions.ts). Read-backs: ad-read-backs-tech.ts (CONFIRMS).
   Lines are named by their NUMBER on the page ("3", "2-4") or their id from readTechScript.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import type { TechPresence } from '@/lib/schema';
import { sceneIdOf } from './ad-coverage-tools';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const guard = (fn: (args: Record<string, unknown>) => Promise<ADToolResult>) => async (args: Record<string, unknown>) => {
    try { return await fn(args); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};
const acts = () => import('@/components/coverage/tech-line-actions');
const lib = () => import('@/lib/technical-script/tech-lines');
const shotOf = async (ref: unknown) => (await import('@/components/coverage/camera-actions')).findShot(String(ref ?? ''));

const SCENE = { id: 'scene', type: 'string', required: true, description: 'The scene: its number in the script (1, 2…) or its scene id.' } as const;
const LINE = { id: 'line', type: 'string', required: true, description: 'One line of the technical script: its number on the Coverage page ("3") or its id (readTechScript).' } as const;
const SHOT = { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list number ("1C") or its id.' } as const;
const STATES = ['present', 'mentioned', 'photo', 'memory', 'voice', 'not here'] as const;

/** One line id from a number / id (a range is refused here). */
async function oneLine(sceneId: string, ref: unknown): Promise<string> {
    const ids = (await acts()).techLineIdsOf(sceneId, String(ref ?? ''));
    if (ids.length !== 1) throw new Error(`Name ONE line (a number like "3"), not ${ids.length}.`);
    return ids[0];
}

export const readTechScript: ADTool = {
    key: 'readTechScript',
    area: 'coverage',
    label: 'Read the technical script',
    description:
        'Read one scene\'s TECHNICAL SCRIPT as Coverage shows it: numbered lines (one idea each: an action or a dialogue line; ' +
        'dividers unnumbered), the speaker, who is present / mentioned / in a photo / in a memory / a voice on each line, where and how each person is (staging), the shots ' +
        'on each line (a shot can cover one line, a run of lines, or be an insert over a line), and whether the screenplay changed ' +
        'there since the read. Changes nothing. A scene not read yet says so (readScriptAgain reads it).',
    classification: 'reversible',
    params: [SCENE],
    run: guard(async (args) => {
        const a = await acts(), L = await lib();
        const { useProjectStore } = await import('@/stores/project-store');
        const { currentShotNames } = await import('@/components/coverage/coverage-actions');
        const sceneId = await sceneIdOf(args.scene);
        const sc = a.techSceneOf(sceneId);
        const p = useProjectStore.getState().project!;
        const names = currentShotNames(), who = L.nameOfIn(p.bibleEntities, sc.techNames), n = L.techNumbers(sc.techLines);
        const rows = p.shotRows.filter((r) => r.sceneId === sceneId);
        const changed = a.changedLinesOf(sceneId);
        const lines = sc.techLines.map((t) => ({
            number: n.get(t.id) ?? null, id: t.id, kind: t.kind, text: t.text,
            ...(t.speaker ? { speaker: who(t.speaker) } : {}),
            who: Object.entries(t.presence).map(([id, s]) => `${who(id)}: ${s}`), ...(L.stagingOn(t).length ? { staging: L.stagingOn(t).map((s) => `${who(s.who)}: ${L.stagingLine(s)}`) } : {}),
            shots: rows.filter((r) => L.linesOfShot(r).includes(t.id)).map((r) => names.get(r.id) ?? r.id),
            ...(changed.includes(t.id) ? { screenplayChanged: true } : {}),
        }));
        return ok(`${sc.heading}: ${L.techCountWords(L.techCount(sc.techLines))}, ${rows.length} shots.${changed.length ? ` The screenplay changed on ${changed.length} line(s) since the read — rereadScene re-reads it.` : ''}`, { sceneId, lines });
    }),
};

export const newShotOverLines: ADTool = {
    key: 'newShotOverLines',
    area: 'coverage',
    label: 'New shot over lines',
    description:
        'Make a NEW shot over one line or a run of lines of the technical script (a run = one shot covering them all: a sequence / long ' +
        'take). Same as selecting the lines on Coverage → right-click → New shot over these lines. Whole lines only. The shot\'s cast = ' +
        'the people present on its lines. Free and reversible (Ctrl+Z).',
    classification: 'reversible',
    params: [SCENE, { id: 'lines', type: 'string', required: true, description: 'The lines: "3" or "2-4" (numbers on the page) or line ids.' }],
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const ids = a.techLineIdsOf(sceneId, String(args.lines ?? ''));
        const { shot, name } = a.newShotOverLines(sceneId, ids);
        return ok(`New shot ${name} over ${ids.length === 1 ? a.lineWords(sceneId, ids[0]) : `${a.lineWords(sceneId, ids[0])}–${a.lineWords(sceneId, ids[ids.length - 1]).replace('line ', '')}`}.`, { sceneId, shotId: shot.id, lines: ids });
    }),
};

export const addInsertOnLine: ADTool = {
    key: 'addInsertOnLine',
    area: 'coverage',
    label: 'Add an insert on a line',
    description:
        'Add an INSERT on one line: a second shot over the same line (size Insert — e.g. a close-up of the frame in her hands while the ' +
        'wide holds the whole action). Same as right-click → Add an insert on this line. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, LINE],
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const { shot, name } = a.addInsertOnLine(sceneId, lineId);
        return ok(`Insert ${name} added on ${a.lineWords(sceneId, lineId)}.`, { sceneId, shotId: shot.id, lineId });
    }),
};

export const mergeShotWithNext: ADTool = {
    key: 'mergeShotWithNext',
    area: 'coverage',
    label: 'Merge a shot with the next',
    description:
        'Merge a shot with the NEXT shot of the scene: it then covers the lines of both (they must touch). The next shot goes; one with ' +
        'pictures or takes is never merged away (refused). Same as right-click → Merge with the next shot. Free and reversible.',
    classification: 'reversible',
    params: [SHOT],
    run: guard(async (args) => {
        const a = await acts();
        const shot = await shotOf(args.shot);
        const { shot: after, name, removed } = a.mergeShotWithNext(shot.id);
        const L = await lib();
        return ok(`${name} now covers ${L.linesOfShot(after).length} lines; ${removed} was merged into it.`, { sceneId: after.sceneId, shotId: after.id, lines: L.linesOfShot(after), removedName: removed });
    }),
};

export const splitShotAtLine: ADTool = {
    key: 'splitShotAtLine',
    area: 'coverage',
    label: 'Split a shot at a line',
    description:
        'Split a shot that covers several lines AT one of its lines (never inside a line): the shot keeps the lines before it, a new ' +
        'shot (same camera) takes that line and the rest. Same as right-click → Split <shot> at this line. Free and reversible.',
    classification: 'reversible',
    params: [SHOT, LINE],
    run: guard(async (args) => {
        const a = await acts(), L = await lib();
        const shot = await shotOf(args.shot);
        const lineId = await oneLine(shot.sceneId, args.line);
        const { first, second, name } = a.splitShotAtLine(shot.id, lineId);
        return ok(`Split: the new shot ${name} starts at ${a.lineWords(shot.sceneId, lineId)}.`, { sceneId: shot.sceneId, shotId: first.id, newShotId: second.id, lineId, firstLines: L.linesOfShot(first), secondLines: L.linesOfShot(second) });
    }),
};

export const editTechLine: ADTool = {
    key: 'editTechLine',
    area: 'coverage',
    label: 'Change a line\'s words',
    description:
        'Change the words of one line of the technical script (Coverage only — the screenplay in Write is not changed). Its shots stay ' +
        'on it; a shot\'s words follow where they still said the line. Same as double-clicking the line. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, LINE, { id: 'text', type: 'string', required: true, description: 'The new words of the line.' }],
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const t = a.editTechLine(sceneId, lineId, String(args.text ?? ''));
        return ok(`${a.lineWords(sceneId, lineId)} now reads: "${t.text}".`, { sceneId, lineId });
    }),
};

export const splitTechLine: ADTool = {
    key: 'splitTechLine',
    area: 'coverage',
    label: 'Split a line in two',
    description:
        'Split one line of the technical script in two, ONLY where a sentence ends: give the words the second line starts with. Its ' +
        'shots cover both halves. Same as right-click → Split line here. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, LINE, { id: 'startsWith', type: 'string', required: true, description: 'The first words of the second half (they must start a sentence of the line).' }],
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const text = a.techSceneOf(sceneId).techLines.find((t) => t.id === lineId)!.text;
        const want = String(args.startsWith ?? '').trim();
        const at = want ? text.indexOf(want) : -1;
        if (at < 0) return fail(`"${want}" is not in that line ("${text}").`);
        const { first, second } = a.splitTechLine(sceneId, lineId, at);
        return ok(`Split into "${first.text}" and "${second.text}".`, { sceneId, lineId, newLineId: second.id });
    }),
};

export const joinTechLines: ADTool = {
    key: 'joinTechLines',
    area: 'coverage',
    label: 'Join a line with the next',
    description:
        'Join one line of the technical script with the NEXT line (same kind; dialogue = the same speaker). Shots of both cover the ' +
        'joined line. Same as right-click → Join with next line. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, LINE],
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const all = a.techSceneOf(sceneId).techLines;
        const nextId = all[all.findIndex((t) => t.id === lineId) + 1]?.id;
        const t = a.joinTechLineWithNext(sceneId, lineId);
        return ok(`Joined: ${a.lineWords(sceneId, lineId)} now reads "${t.text}".`, { sceneId, lineId, removedLineId: nextId });
    }),
};

export const setWhoIsOnLine: ADTool = {
    key: 'setWhoIsOnLine',
    area: 'coverage',
    label: 'Say who is on a line',
    description:
        'Say how one person is on a line of the technical script: present (in the room — puts them in the shot\'s cast), mentioned, ' +
        'photo, memory, voice (V.O. / phone), or "not here" — and / or WHERE they are ("in the bed") and HOW (lies, sits…), kept when the script is read again. The cast of shots on that line follows unless the director set it. ' +
        'Same as right-click → Who\'s here. Free and reversible.',
    classification: 'reversible',
    params: [SCENE, LINE, { id: 'person', type: 'string', required: true, description: 'The character\'s Story Bible name or id.' },
        { id: 'state', type: 'enum', options: [...STATES], required: false, description: 'How they are on the line. Leave out to keep it (where / how only).' }, { id: 'where', type: 'string', required: false, description: 'Where they are on the line: "in the bed", "by the window", "behind the counter"; "not said" = the line does not say.' }, { id: 'how', type: 'string', required: false, description: 'How: stands, sits, lies, enters, leaves, moves, stays; "not said" = the line does not say.' }],
    run: guard(async (args) => {
        const a = await acts();
        const { useProjectStore } = await import('@/stores/project-store');
        const { findEntryByName } = await import('@/lib/entity-name-key');
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const ents = useProjectStore.getState().project?.bibleEntities ?? [];
        const raw = String(args.person ?? '').trim();
        const person = ents.find((e) => e.id === raw && e.type === 'character') ?? findEntryByName(ents, 'character', raw);
        if (!person) return fail(`"${raw}" is not a character in the Story Bible.`);
        const st = String(args.state ?? '');
        const state = st === 'not here' ? null : (st as TechPresence); if (String(args.where ?? '').trim() || String(args.how ?? '').trim()) return (await import('./ad-line-staging')).stageOnLine(args, sceneId, lineId, person, st ? { state } : null); if (!st) return fail('Say how they are on the line (state), where, or how.');
        a.setWhoIsOnLine(sceneId, lineId, person.id, state);
        return ok(`${person.name} is ${state ?? 'not'} on ${a.lineWords(sceneId, lineId)}${state ? '' : ' any more'}.`, { sceneId, lineId, personId: person.id, state });
    }),
};

export const removeTechLine: ADTool = {
    key: 'removeTechLine',
    area: 'coverage',
    label: 'Remove a line',
    description:
        'Take one line out of the technical script (Coverage only — the screenplay in Write is not changed). Its shots move to the line ' +
        'before — no shot is deleted. Asks the director first.',
    classification: 'reversible',
    params: [SCENE, LINE],
    destroys: (args) => `Remove line ${String(args.line ?? '')} from scene ${String(args.scene ?? '')}'s technical script? Its shots move to the line before.`,
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const lineId = await oneLine(sceneId, args.line);
        const { useProjectStore } = await import('@/stores/project-store');
        const L = await lib();
        const shotIds = (useProjectStore.getState().project?.shotRows ?? []).filter((r) => r.sceneId === sceneId && L.linesOfShot(r).includes(lineId)).map((r) => r.id);
        const out = a.removeTechLine(sceneId, lineId);
        return ok(`The line is out of the technical script.${out.movedShots.length ? ` ${out.movedShots.join(', ')} moved to ${out.to}.` : ''}`, { sceneId, lineId, shotIds });
    }),
};

export const rereadScene: ADTool = {
    key: 'rereadScene',
    area: 'coverage',
    label: 'Re-read one scene',
    description:
        'Re-read ONE scene of the screenplay with the AI (one call — the same read as import) after the screenplay changed there: its ' +
        'technical lines are re-made; lines that match keep their ids and shots; a shot whose line vanished moves to the nearest line ' +
        'and is marked "check this shot" — never deleted. Uses the AI, so it asks first. Say only what the result says.',
    classification: 'costly',
    params: [SCENE],
    ask: (args) => `Re-read scene ${String(args.scene ?? '')} with the AI? Its technical lines are re-made from the screenplay; your shots are kept.`,
    run: guard(async (args) => {
        const a = await acts();
        const sceneId = await sceneIdOf(args.scene);
        const r = await a.rereadScene(sceneId);
        if (!r.ok) return fail(r.message);
        return ok(r.message, { sceneId, techLines: r.report!.techLines, shots: r.report!.shots, model: r.model });
    }),
};

export const TECH_LINE_TOOLS: readonly ADTool[] = [
    readTechScript, newShotOverLines, addInsertOnLine, mergeShotWithNext, splitShotAtLine,
    editTechLine, splitTechLine, joinTechLines, setWhoIsOnLine, removeTechLine, rereadScene,
];
