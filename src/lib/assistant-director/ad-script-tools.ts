/* ═══════════════════════════════════════════════════════════════
   Assistant Director — script tools
   ───────────────────────────────────────────────────────────────
   readProject       (reversible) — look at what's already here
   importScreenplay  (asks first) — put a dropped screenplay into the
                     Writer's Room, WORD FOR WORD, through the app's own
                     screenplay importer (the same one as the top-menu
                     "Import screenplay"). The app's own breakdown takes it
                     from there.

   the owner, 2026-10-15: the AD does NOT write shot lists from a script.
   The screenplay is the one source; the app already breaks it down. The
   AD is just another door to the same importer — it reads, talks, asks.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';
import { holdDroppedText } from './ad-reading-tools';
import { storyboardShotName } from './ad-plain-names';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });

/* ─── Dropped files, held for this session so the AD can import the REAL file ─── */
// The importer needs the original file (its PDF reader keeps screenplay layout —
// scene headings, character cues, dialogue). Text alone would lose that.
const dropped = new Map<string, File>();
export function holdDroppedFile(file: File): void { dropped.set(file.name, file); }
export function droppedFileNames(): string[] { return [...dropped.keys()]; }
/** Test/reset helper. */
export function clearDroppedFiles(): void { dropped.clear(); pastedText.clear(); }
/** The words each held PASTE was made from (by its name), so the same words pasted again keep their one name. */
const pastedText = new Map<string, string>();

/**
 * AD-F12: hold a PASTED document (it has no File) exactly like a dropped file and return the name it is held
 * under. Two different pastes never share a name: "Pasted text", "Pasted text 2", "Pasted text 3"… (never one
 * silently over the other). The same words pasted again keep the name they already have.
 */
export function holdPastedDocument(text: string, base = 'Pasted text'): string {
    for (const [name, words] of pastedText) if (words === text && dropped.has(name)) return name;
    let name = base;
    for (let n = 2; dropped.has(name); n++) name = `${base} ${n}`;
    pastedText.set(name, text);
    holdDocument(name, text);
    return name;
}

/**
 * AD-F12: hold a document the director dropped OR pasted, in BOTH places the AD reads it from — the reader
 * (readScene/scriptMap, holdDroppedText) and the File map importScreenplay lands from. A paste has no File, so
 * one is built from its words under the SAME name (line breaks kept). A real dropped file (.fdx/.pdf) is kept
 * as the original file — never a text copy — under `fileName` (and its own name, if different).
 */
export function holdDocument(fileName: string, text: string, file?: File): void {
    holdDroppedText(fileName, text);
    dropped.set(fileName, file ?? new File([text], fileName, { type: 'text/plain' }));
    if (file && file.name !== fileName) dropped.set(file.name, file);
}

/* ─── readProject ─── */

export const readProject: ADTool = {
    key: 'readProject',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'Look at the project',
    description:
        'Read what is already in the open project: its name, every scene (heading, shot count, shot ids), ' +
        'the Bible (characters, locations), and the story: logline, summary, story world, every beat (id + words) and ' +
        'treatment section (id + words), and whether each is already in the treatment / script. ' +
        'Read-only, free, instant. Use it before importing so you can tell the director whether the ' +
        'script goes into a new project.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const p = useProjectStore.getState().project;
        if (!p) return ok('No project is open yet — importing will start one.', { project: null });
        const scriptLines = await screenplayLineCount();
        // Job 3: loose (Muybridge canvas) scenes are hidden here until "Attach to scene" — the Coverage & Blocking tools reach them.
        const scenes = (p.scenes ?? []).filter((s) => !s.loose).map((s) => {
            const sceneShots = (p.shotRows ?? []).filter((r) => r.sceneId === s.id).sort((a, b) => a.order - b.order);
            return {
                id: s.id,
                heading: s.heading,
                shots: sceneShots.length,
                // Per-shot detail so the AD can READ a shot's words and picture (Phase 2):
                // action (the words), framing, duration, prompt, and the picture's media key.
                // S25 polish (live: "Shot 1A is sr-…"): each row LEADS with its name + words; the id comes after (tool calls only).
                shotRows: sceneShots.map((r) => ({
                    // Step 4b: the code the card shows ("1A") — the director names shots by it; pass it as `shot`
                    label: storyboardShotName(r.id, p)?.replace(/^Storyboard Shot /, '') ?? null,
                    action: r.action,
                    id: r.id,
                    framing: r.shotFraming ?? r.framingOverride ?? null,
                    duration: r.durationSeconds ?? null,
                    prompt: r.prompt ?? '',
                    pictureKey: r.media?.imageRef ?? null,
                })),
                shotIds: sceneShots.map((r) => r.id),
            };
        });
        // A person's tier as the card shows it now (the director may have clicked it) — same rule as the card
        const { castTierOf, speakingNames, isBackgroundGroup } = await import('@/lib/background-cast');
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const spoken = speakingNames(useScreenplayStore.getState().document?.lines ?? []);
        const { voiceOnlyIds, screenLineCounts } = await import('@/lib/character-kind');
        const voices = voiceOnlyIds(p.bibleEntities, p.scenes), onScreen = screenLineCounts(p.scenes).present;
        const bible = (p.bibleEntities ?? []).filter((e) => e.type !== 'lora').map((e) => ({ type: e.type, // project LoRAs: bibleStatus name: e.name,
            ...(voices.has(e.id) ? { voiceOnly: true } : e.type === 'character' && !isBackgroundGroup(e) ? { tier: castTierOf(e, spoken, onScreen) } : {}) }));

        // Read ingested beats from the Writer's Room so the AD can verify
        // its own ingestBeatsheet work (F9 — 2026-10-19 dogfood v1.67).
        let beatCount = 0;
        let beats: Array<{ id: string; text: string; act?: number }> = [];
        try {
            if (p.id) {
                useWritingStore.getState().loadForProject(p.id);
                const doc = useWritingStore.getState().document;
                if (doc?.beats?.length) {
                    beatCount = doc.beats.length;
                    beats = doc.beats.map((b) => ({
                        id: b.id,
                        text: b.text, // whole beat — never a silent cut
                        act: b.act,
                    }));
                }
            }
        } catch { /* beats are secondary — don't fail the read on a store load issue */ }

        // Story steps (logline → summary → beats → treatment), read from the SAME places the Story tab shows,
        // with ids so the AD names beats / sections by id (never by position).
        let story: {
            logline: string; summary: string; storyWorld: string;
            beats: Array<{ id: string; text: string; inTreatment: boolean; inScript: boolean }>;
            treatment: Array<{ id: string; text: string; fromBeats: string[]; inScript: boolean }>;
        } | null;
        try {
            const { readStoryLogline, readStoryNarrative, readStoryWorld } = await import('@/lib/story-steps');
            const doc = useWritingStore.getState().document;
            story = {
                logline: readStoryLogline(),
                summary: readStoryNarrative(),
                storyWorld: readStoryWorld(),
                beats: (doc?.beats ?? []).map((b) => ({
                    id: b.id, text: b.text, inTreatment: b.linkedTreatmentIds.length > 0, inScript: (b.linkedSceneIds ?? []).length > 0,
                })),
                treatment: (doc?.treatment ?? []).map((s) => ({
                    id: s.id, text: s.text, fromBeats: s.linkedBeatIds, inScript: !!s.linkedSceneHeading,
                })),
            };
        } catch (e) {
            return { ok: false, message: `The story (logline, beats, treatment) could not be read: ${e instanceof Error ? e.message : String(e)}` };
        }

        return ok(
            `Looked at "${p.name}": ${scriptLines > 0 ? 'has a screenplay' : 'no screenplay yet'}, ` +
            `${scenes.length} scene(s), ${bible.length} Bible entr${bible.length === 1 ? 'y' : 'ies'}` +
            `${beatCount ? `, ${beatCount} beat(s) on the timeline` : ''}. ` +
            `Story: logline ${story.logline ? 'written' : 'empty'}, summary ${story.summary ? 'written' : 'empty'}, ` +
            `${story.beats.length} beat(s), ${story.treatment.length} treatment section(s).`,
            { project: { name: p.name, hasScreenplay: scriptLines > 0, scenes, bible, beatCount, beats, story } },
        );
    },
};

/** Non-empty lines in the open project's screenplay (0 = blank Writer's Room). */
async function screenplayLineCount(): Promise<number> {
    try {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        const lines = useScreenplayStore.getState().document?.lines ?? [];
        return lines.filter((l) => (l.text ?? '').trim()).length;
    } catch {
        return 0;
    }
}

/* ─── runFilmCheck / readFilmCheck ─── */

/** At most this many findings go back to the AD from one run (the rest: readFilmCheck). */
export const FILM_CHECK_AD_FINDINGS = 8;

/**
 * The script Film Check reads, built EXACTLY as the toolbar button builds it
 * (CoveragePage: `screenplayPrintout(lines)` of the open version's lines), plus the
 * key its findings are saved under (`<projectId>:<versionId>`, the hook's key).
 */
export async function filmCheckScript(): Promise<{ projectKey: string | undefined; text: string; lineCount: number }> {
    const { useScreenplayStore } = await import('@/stores/screenplay-store');
    const { screenplayPrintout } = await import('@/lib/screenplay-record');
    const { filmCheckProjectKey } = await import('@/lib/film-check-run');
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    const p = useProjectStore.getState().project;
    const conceptRec = p?.concepts?.find((c) => c.id === p.selectedConceptId);
    return {
        projectKey: filmCheckProjectKey(p?.id, conceptRec?.id),
        text: screenplayPrintout(lines),
        lineCount: lines.filter((l) => (l.text ?? '').trim()).length,
    };
}

type FindingOut = { quote: string; reason: string; suggestion: string };
const findingOut = (f: FindingOut): FindingOut => ({ quote: f.quote, reason: f.reason, suggestion: f.suggestion });
const findingLine = (f: FindingOut, i: number) => {
    const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    return `${i + 1}. "${cut(f.quote, 90)}" — ${cut(f.reason, 110)}`;
};

/**
 * Run the Writer's Room Film Check — the app's own "can a camera shoot this?" pass — the SAME
 * run the toolbar button makes (`@/lib/film-check-run`), from whatever page the director is on.
 * The AD waits for it and gets the real findings back; they are also saved where the Film Check
 * panel + marks read them. The AD never re-does that judgment itself, and nothing changes the script.
 */
export const runFilmCheck: ADTool = {
    key: 'runFilmCheck',
    area: 'write',
    label: 'Run Film Check',
    description:
        "Run Film Check on the screenplay — the app's own pass that finds what a camera can't shoot " +
        '(feelings, backstory, unfilmable lines). Use it when the director wants the script checked for ' +
        'shootability. It waits for the check and returns how many it found plus the first 8 (quote, reason, ' +
        "suggestion); the same marks show in the Writer's Room Film Check panel, where the writer decides each " +
        'one. Nothing in the script changes. Works from any page. It uses the AI, so it asks first.',
    classification: 'costly',
    params: [],
    ask: () => "Run Film Check on the screenplay? It finds what a camera can't shoot, and you decide each one — nothing in the script changes.",
    run: async () => {
        const { projectKey, text, lineCount } = await filmCheckScript();
        if (lineCount === 0) return fail("There's no screenplay in the Writer's Room yet.");
        const fc = await import('@/lib/film-check-run');
        if (fc.isFilmCheckRunning(projectKey)) return fail(new fc.FilmCheckBusyError().message);
        let r: { findings: FindingOut[]; truncated: boolean };
        try {
            r = await fc.runFilmCheck(projectKey, text, { force: true });
        } catch (e) {
            return fail(`Film Check did not run: ${e instanceof Error ? e.message : String(e)}`);
        }
        const shown = r.findings.slice(0, FILM_CHECK_AD_FINDINGS).map(findingOut);
        const more = r.findings.length - shown.length;
        const part = r.truncated ? ' The script is longer than one pass, so only its first part (about 25 pages) was checked.' : '';
        if (r.findings.length === 0) {
            return ok(`Film Check found nothing a camera can't shoot.${part}`, { count: 0, findings: [], truncated: r.truncated });
        }
        return ok(
            `Film Check found ${r.findings.length} thing${r.findings.length === 1 ? '' : 's'} a camera can't shoot:\n` +
            shown.map(findingLine).join('\n') +
            (more > 0 ? `\n(+${more} more — readFilmCheck lists them all.)` : '') +
            part +
            "\nThe marks are also in the Writer's Room Film Check panel, if the director wants to see them on the page.",
            { count: r.findings.length, findings: shown, truncated: r.truncated },
        );
    },
};

/** Read the saved Film Check findings for this script — free, no AI — and whether the script changed since. */
export const readFilmCheck: ADTool = {
    key: 'readFilmCheck',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'write',
    label: 'Read the Film Check findings',
    description:
        "Read the last Film Check findings for the open screenplay (what a camera can't shoot: quote, reason, " +
        'suggestion), the same list the Film Check panel shows, and whether the script has changed since that ' +
        'check (then the findings may be out of date). Read-only, free, instant — no AI.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const { projectKey, text, lineCount } = await filmCheckScript();
        if (lineCount === 0) return fail("There's no screenplay in the Writer's Room yet.");
        const fc = await import('@/lib/film-check-run');
        const running = fc.isFilmCheckRunning(projectKey);
        const saved = fc.readSavedFilmCheck(projectKey);
        if (!saved) {
            return ok(
                running ? 'Film Check is running on this script right now — no findings yet.'
                    : 'Film Check has not been run on this script yet (runFilmCheck runs it).',
                { ran: false, running, count: 0, findings: [] },
            );
        }
        const changedSince = saved.checkedText !== text;
        const findings = saved.findings.map(findingOut);
        const when = new Date(saved.at).toISOString();
        const stale = changedSince ? ' The script has changed since that check, so these may be out of date (runFilmCheck checks it again).' : ' The script has not changed since.';
        const head = findings.length === 0
            ? "The last Film Check found nothing a camera can't shoot."
            : `The last Film Check has ${findings.length} open finding${findings.length === 1 ? '' : 's'}:\n` +
              findings.slice(0, FILM_CHECK_AD_FINDINGS).map(findingLine).join('\n') +
              (findings.length > FILM_CHECK_AD_FINDINGS ? `\n(+${findings.length - FILM_CHECK_AD_FINDINGS} more in data.)` : '');
        return ok(head + stale + (running ? ' A new check is running right now.' : ''), {
            ran: true, running, changedSince, checkedAt: when, count: findings.length,
            truncated: !!saved.truncated, findings,
        });
    },
};

/* ─── importScreenplay ─── */

/** Words of the open project's choice, for the card AND the result (they must match — H-RUN-53). */
function modeOf(args: Record<string, unknown>): 'replace' | 'new' {
    return args.mode === 'new' ? 'new' : 'replace';
}

export const importScreenplay: ADTool = {
    key: 'importScreenplay',
    area: 'write',
    label: 'Bring the screenplay into the Writer\'s Room',
    description:
        'Put a screenplay the director dropped or pasted into the Writer\'s Room, word for word, through the app\'s ' +
        'ONE screenplay importer (same as the Write tab and top-menu Import). The app then makes the scenes and shots ' +
        'itself — you do NOT write scenes or shots. `mode`: "replace" (default) = REPLACE the script of the OPEN ' +
        'project (same project; one Ctrl+Z brings the old script back) — use it when the director says replace, ' +
        're-import, "as the script", or the project has no script yet; "new" = make a NEW project named after the ' +
        'script — only when the director asks for a new project. Say exactly what the card says: "replace" is never ' +
        '"a new project" and "new" never "replacing". After it lands, report the line/scene/shot counts from the ' +
        'result, never your own count. Asks first. `fileName` = the dropped file\'s exact name (a paste: "Pasted text").',
    classification: 'costly', // it changes the project → the director says yes first
    params: [
        { id: 'fileName', type: 'string', required: true, description: 'The exact name of the dropped file (a paste: "Pasted text").' },
        { id: 'mode', type: 'enum', options: ['replace', 'new'], description: 'replace (default) = this project\'s script is replaced; new = a new project.' },
    ],
    ask: (args) => {
        const name = String(args.fileName ?? '').trim() || 'this script';
        const p = useProjectStore.getState().project;
        const what = /^pasted text( \d+)?$/i.test(name) ? 'the pasted script' : `"${name.replace(/\.[^.]+$/, '')}"`;
        if (!p) return `Bring ${what} into the Writer's Room as a new project? It is named after the script's title.`;
        if (modeOf(args) === 'new') return `Bring ${what} into the Writer's Room as a NEW project, named after the script's title? "${p.name}" stays as it is.`;
        return `Replace the script in "${p.name}" with ${what}? Same project, in the Writer's Room; the scenes and shots are made again from the new script. One Ctrl+Z brings the old script back.`;
    },
    run: async (args) => {
        const name = String(args.fileName ?? '').trim();
        const file = dropped.get(name) ?? (dropped.size === 1 ? [...dropped.values()][0] : undefined);
        if (!file) return fail(`I don't have "${name}" anymore — drop the file on me again.`);
        return landScreenplay(file, modeOf(args));
    },
};

/**
 * THE one way a screenplay lands from the AD (dropped file, pasted text, ingestDocument): word for word through
 * the app's ONE importer (`importScreenplayFile`, same as the Write tab / top-menu Import), in the mode the card
 * named. The result's words come from what the importer did (its mode, project, counts) — never from the ask.
 */
export async function landScreenplay(file: File, mode: 'replace' | 'new' = 'replace'): Promise<ReturnType<typeof ok>> {
    const before = useProjectStore.getState().project?.id ?? null;
    const { importScreenplayFile, importLine } = await import('@/lib/screenplay-import');
    const res = await importScreenplayFile(file, { mode });
    if (!res.ok) return fail(res.error || "The screenplay didn't come in.");

    const after = useProjectStore.getState().project;
    const landedName = after?.name ?? res.projectName ?? '';
    // Read back: "replace" must keep the project, "new" must make one (H-RUN-53).
    if (res.mode === 'replace' && after?.id !== before) return fail('The script was meant to replace this project\'s script, but a different project is open now. Do NOT say it was replaced.');
    if (res.mode === 'new' && before && after?.id === before) return fail('A new project was meant to be made, but the same project is still open. Do NOT say a new project was made.');
    let sceneHeadings: string[] = [];
    try {
        const { useScreenplayStore } = await import('@/stores/screenplay-store');
        sceneHeadings = (useScreenplayStore.getState().document?.lines ?? [])
            .filter((l) => l.type === 'scene-heading')
            .map((l) => l.text.trim())
            .filter(Boolean);
    } catch { /* the counts below still tell the AD it landed */ }
    const placeholderTitle = isPlaceholderTitle(landedName);
    return ok(
        importLine({ mode: res.mode!, projectName: landedName, lineCount: res.lineCount ?? 0, sceneCount: res.sceneCount ?? 0, shotCount: res.shotCount ?? 0 })
            + (res.renameOffer ? ` The script's title page says "${res.renameOffer}"; the project is still called "${landedName}". ASK the director: keep "${landedName}" or rename the project "${res.renameOffer}"? Do not rename it yourself.` : '')
            // Step 2: the AI script read runs in the background — say only that it is RUNNING (its own result line comes later).
            + (res.techRead === 'running'
                ? ' The AI script read is running in the background (Story Bible descriptions + the technical script, one idea per line); until it finishes these are the script rules\' shots. The Bell and this chat say when it is done, with how many technical lines and shots.'
                : res.techRead ? ` The AI script read did NOT start (${res.techRead}); the shots are the script rules' shots.` : ''),
        {
            navigateTo: '/develop?tab=write',
            mode: res.mode,
            replaced: res.mode === 'replace',
            newProject: res.mode === 'new',
            lineCount: res.lineCount,
            sceneCount: res.sceneCount,
            shotCount: res.shotCount,
            projectName: landedName,
            ...(res.renameOffer ? { renameOffer: res.renameOffer } : {}),
            techRead: res.techRead,
            placeholderTitle,
            sceneHeadings,
            ...(placeholderTitle ? { check: 'The project name is a placeholder — offer a real title (renameProject).' } : {}),
        },
    );
}

/* ─── readScriptAgain (Step 2, owner 2026-11-16) ───
   ONE ACTION, TWO DOORS: the SAME read every import starts in the background (lib/technical-script/run), awaited here.
   Read-back: ad-change-check CONFIRMS counts the scenes' technical lines and the shots on them from the project. */
export const readScriptAgain: ADTool = {
    key: 'readScriptAgain',
    area: 'write',
    label: 'Read the script again (technical script + Story Bible)',
    description:
        'Run the app\'s AI script read again on the screenplay in the Writer\'s Room — the SAME read every import starts on its own: ' +
        'it fills the EMPTY fields of the Story Bible cards from the writer\'s own words, writes the TECHNICAL ' +
        'SCRIPT (one idea per numbered line, the writer\'s words; a character description is never a line) with who is present / ' +
        'mentioned / in a photo / in a memory / a voice on each line, and rebuilds each scene\'s shots from those lines (one per line; ' +
        'shots with the director\'s work are kept). Use it when the director asks to re-read / read the script or screenplay AGAIN, ' +
        '"use the red button" / "Read the script" in Coverage (THIS is that button), "refresh the characters / Story Bible from the script", ' +
        'or after a failed read. readScene only LOOKS at words and rebuildShotList only redoes one scene\'s shots — neither is this read. ' +
        'Waits for the answer (a minute or more for a long script). It uses the AI (the director\'s brain), so it asks first. ' +
        'Say only what the result says.',
    classification: 'costly',
    params: [],
    ask: () => 'Read the script again with the AI? It fills empty Story Bible descriptions and rebuilds the technical script and its shots (shots with your work are kept).',
    run: async () => {
        const { readTechnicalScript } = await import('@/lib/technical-script/run');
        const r = await readTechnicalScript();
        if (!r.ok) return fail(r.message);
        return ok(r.message, { techLines: r.report!.techLines, shots: r.report!.shots, scenes: r.report!.scenes, filled: r.report!.filled.length, newCards: r.report!.entriesCreated.length, model: r.model, repairs: r.repairs ?? [] });
    },
};

/** "SCRIPT TITLE", "Untitled", "New Project", the file name… — a name nobody chose. */
export function isPlaceholderTitle(name: string): boolean {
    const n = name.trim().toLowerCase();
    return !n || /^(script title|title|untitled( project)?|new project|screenplay|my script)$/.test(n);
}

/* ─── renameProject ─── */

export const renameProject: ADTool = {
    key: 'renameProject',
    area: 'project',
    label: 'Rename the project',
    description:
        'Give the open project a new name (e.g. when it came in as a placeholder like "SCRIPT TITLE"). ' +
        'Asks the director first with the exact name. `name` = the new title.',
    classification: 'costly', // it changes their project → a quick yes first
    params: [{ id: 'name', type: 'string', required: true, description: 'The new project title.' }],
    ask: (args) => {
        const cur = useProjectStore.getState().project?.name ?? 'this project';
        return `Rename "${cur}" to "${String(args.name ?? '').trim()}"?`;
    },
    run: async (args) => {
        // The header's own rename (lib/project-actions) — renames AND saves, same as typing the new name up there.
        const { renameOpenProject } = await import('@/lib/project-actions');
        const r = renameOpenProject(String(args.name ?? ''));
        if (!r.ok) return fail(r.error);
        return ok(`Renamed "${r.old}" to "${r.name}".`, { projectName: r.name });
    },
};
