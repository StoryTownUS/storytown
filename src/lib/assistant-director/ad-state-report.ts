/* ─── AD TRUTH 1 — the State report ("what is true right now") ───
   the owner, 2026-10-25: the AD must read the REAL app state before it acts, never trust the chat.
   Before every model call the app itself writes this short report and puts it FIRST in the AD's
   context. It is rebuilt on every call, so it is never stale, and it doesn't depend on the AI
   choosing to look. The deep reads (readTimeline, readProject…) stay tools; this is the summary.

   Pure builder (`buildStateReport`, tested) + one gatherer (`gatherStateReport`) that reads the
   SAME live doors the buttons/readers use: the Muybridge reader, the segment store, the project
   store. Never a copy of their logic. */

import { houseVoiceList } from './ad-honesty-grounded';
import type { TimelineSnapshot } from '@/components/vpb/ltx/muybridge-handle';
import { shotName } from './ad-plain-names';
import { kindOf, bellForAD, type ErrorLogEntry } from '@/stores/error-log-store';

/** Keep the report small: it rides on every message. Shots beyond this → "use readTimeline". */
export const REPORT_MAX_SHOTS = 40;

export interface StateReportInput {
    /** WHAT'S HAPPENING NOW (owner 2026-11-14) — `happeningNowLines`, built from the Bell store + live state. */
    happening?: string[];
    /** Cloud GPU lines (lib/cloud-gpu cloudGpuLines), only while a GPU is rented. */
    cloudGpu?: string[];
    /** Training Studio lines (training-report.ts), only when something is set up there. */
    training?: string[];
    /** Honest job progress: the job list's lines (job-status jobLinesForAD — the SAME words the top bar and cards show). */
    jobs?: string[];
    projectName: string | null;
    /** The live address (pathname) — the page the director is actually on. */
    path: string;
    /** Muybridge's live read, or null when Muybridge isn't open. */
    timeline: TimelineSnapshot | null;
    /** G-34: tool cards wired to each shot on the open timeline, as [shot name, n] in time order — ad-canvas-read
     *  `toolCardsByShot`, the SAME count and names readCanvas gives. null = canvas not read (the report says so, never "0"). */
    toolCardsByShot?: ReadonlyArray<readonly [string, number]> | null;
    /** Muybridge shot cards: the one open, and the selected ones (segment ids). */
    openShotId: string | null;
    selectedShotIds: string[];
    /** Write/Visualize side (the project store). */
    scenes: number;
    storyboardShots: number;
    storyboardShotsWithPicture: number;
    /** The storyboard shot the director pressed "Ask the AD" on, if any. */
    askedAboutShot: string | null;
    /** Honesty #2: per job, the engine names the director's keys can run RIGHT NOW (read live from
     *  the Studio Bridge + key bag). [] = nothing can do it now. Omitted = not read. */
    engines?: Partial<Record<EngineJob, string[]>>;
    /** t_3611f197: the Story Bible card whose page is open (bible-view-store), read live; for a location,
     *  `set3d` = its 3D set status words from readLocationSet. null/omitted = no card open. */
    openBibleCard?: OpenBibleCard | null;
}

export interface OpenBibleCard { name: string; type: 'character' | 'location' | 'object'; set3d?: string }

/** The open Bible card lines (pure). A location always gets a 3D set line, so the AD reads the CURRENT truth. */
export function openBibleCardLines(c: OpenBibleCard | null | undefined): string[] {
    if (!c) return ['Open Bible card: none'];
    const out = [`Open Bible card: ${c.name} (${c.type})`];
    if (c.type === 'location') out.push(`3D set: ${c.set3d || 'no 3D set yet'}`);
    return out;
}

/** Live: the open card from bible-view-store + the project, and a location's set from the SAME readLocationSet
 *  the "Build 3D set" line and readLocationSet3D use. A failed set read is SAID (never a guessed status). */
export async function readOpenBibleCard(): Promise<OpenBibleCard | null> {
    const [{ useBibleViewStore }, { useProjectStore }] = await Promise.all([
        import('@/stores/bible-view-store'),
        import('@/stores/project-store'),
    ]);
    const id = useBibleViewStore.getState().openCardId;
    if (!id) return null;
    const e = (useProjectStore.getState().project?.bibleEntities ?? []).find((x) => x.id === id);
    if (!e || (e.type !== 'character' && e.type !== 'location' && e.type !== 'object')) return null;
    if (e.type !== 'location') return { name: e.name, type: e.type };
    try {
        const { readLocationSet } = await import('@/components/coverage/location-set-actions');
        return { name: e.name, type: 'location', set3d: readLocationSet(e.id).status };
    } catch (err) {
        return { name: e.name, type: 'location', set3d: `could not be read (${err instanceof Error ? err.message : String(err)}) — call readLocationSet3D` };
    }
}

/** The jobs the AD offers, in the director's words, and the Studio Bridge capability behind each. */
export const ENGINE_JOBS = {
    pictures: { cap: 'text-to-image', say: 'make pictures' },
    'picture edits': { cap: 'image-edit', say: 'edit pictures' },
    'video from text': { cap: 'text-to-video', say: 'make video from words' },
    'video from a picture': { cap: 'image-to-video', say: 'turn a picture into video' },
    voices: { cap: 'text-to-speech', say: 'make spoken voice', sound: 'text-to-speech' },
    'sound effects': { cap: 'sound-effects', say: 'make sound effects', sound: 'text-to-sfx' },
    music: { cap: 'music-generation', say: 'make music', sound: 'text-to-music' },
} as const;
export type EngineJob = keyof typeof ENGINE_JOBS;

/** Sound-engine router keys → the maker's name + which key it runs on (the director has two
 *  ElevenLabs doors: his own ElevenLabs key, and ElevenLabs through his fal key). */
export const SOUND_ENGINE_NAMES: Record<string, string> = {
    'elevenlabs-tts': 'ElevenLabs v3 (your ElevenLabs key)',
    'fal-elevenlabs-tts': 'ElevenLabs v3 (via fal)',
    'fal-elevenlabs-v4': 'Eleven v4 (via fal)',
    'openai-tts': 'OpenAI TTS',
    'minimax-tts': 'MiniMax Speech-02 HD',
    'elevenlabs-sfx': 'SFX v3 (your ElevenLabs key)',
    'fal-elevenlabs-sfx': 'SFX v3 (via fal)',
    'fal-sfx': 'fal sound effects',
    'stability-audio': 'Stable Audio',
    'stability-music': 'Stable Audio',
    'suno-wrapper': 'Suno',
    'fal-elevenlabs-music': 'Eleven Music (via fal)',
    'fal-stable-audio': 'Stable Audio 2.5 (via fal)',
    comfyui: 'ComfyUI (your computer)',
};

/** The "what you can do right now" block: only real choices are ever offered. */
export function canDoNowLines(i: StateReportInput): string[] {
    const out: string[] = ['WHAT YOU CAN DO RIGHT NOW (offer ONLY these; anything else: "I can\'t do that right now, because …" + how to make it possible):'];
    out.push(`  Muybridge tools (timeline, shots, canvas): ${i.timeline ? 'yes — Muybridge is open' : 'not until Muybridge is open (you can open it: openSection muybridge)'}`);
    if (i.engines) {
        for (const job of Object.keys(ENGINE_JOBS) as EngineJob[]) {
            const names = i.engines[job];
            if (!names) continue;
            const ready = names.filter((n) => !n.includes('— OFF'));
            if (!ready.length && names.length) {
                out.push(`  ${job}: NO right now — ${names.join('; ')}. Say so plainly.`);
                continue;
            }
            out.push(names.length
                ? `  ${job}: yes — ${names.slice(0, 6).join(', ')}${names.length > 6 ? `, +${names.length - 6} more` : ''}`
                : `  ${job}: NO — none of the director's keys can ${ENGINE_JOBS[job].say}. Say so; the fix is a key in Settings → API keys.`);
        }
    }
    out.push('  Choices inside a tool (layouts, shapes, engines, voices) = ONLY the options that tool lists. Never invent a name, a menu or a button.');
    // AD-FIX H2 (KR4-2): the house voices, from the app's ONE list — a person's voice is set from ANY page.
    out.push(`  Voices (pickCharacterVoice, free, any page): ${houseVoiceList(undefined, true)}. Engines (Eleven v3, Eleven v4, GPT-4o mini TTS) are NOT voices.`);
    // AD-FIX H2 (KR4-1): script words are read, never remembered.
    out.push('  Script words / line numbers: ONLY from readTechScript / readScene results this turn — every quote is checked.');
    // AD-T2b: name tools BY KEY so a registry test (ad-stale-cant-lines) catches this line going stale.
    // Same limit as the ad-protocol rule (owner 2026-10-25: no script deletes; AD-T6 2026-11-06: a whole scene may go, asks first).
    out.push('  Screenplay: you CAN add to it — new lines inside a scene (writeSceneLines) and new scenes (addScene, beatToScene, treatmentToScene) — and delete a whole scene (deleteScene, asks first). Not possible in this version: deleting or changing other text already written in the screenplay (the director does that in the Write tab).');
    // AD-T6: the Project menu's New / Load are open to the AD (named by key).
    out.push('  Projects: you CAN list the saved projects (listProjects), make a new one (createProject) and open one (openProject) — both ask first — and save the open project to the director\'s account online (saveProjectToCloud — the same save as Project menu (the project name, top left) → Save Project, ⌘S; there is no other save menu).');
    // AD-E1: export is open to the AD (named by key, same guard as above). Downloads only; nothing is uploaded or shared.
    out.push("  Files: you CAN export — the project as a .storytown file with its authorship record sealed in (exportProject), and the screenplay as PDF, Final Draft or Fountain (exportScreenplay). Both download to the director's computer; nothing is uploaded or shared.");
    // AD-F9: the Bin's own Quick Look + Rename are open to the AD (named by key).
    out.push('  Bin: you CAN list it (listBin), show an item full size (showBinItem), rename an item (renameBinItem) and delete one (deleteBinItem — the app asks first). Call an item by its name, never its id.');
    // AD-A7: the authorship record is open to the AD (reads only), named by key.
    out.push("  Authorship: you CAN check the project's authorship record (authorshipStatus): seals, witness, Bitcoin.");
    return out;
}

/** The address → the section name the director sees. Studio is gone ("there is no studio"). */
export function sectionFor(path: string): string {
    const p = path.toLowerCase();
    if (p.includes('muybridge')) return 'Muybridge';
    if (p.includes('training')) return 'Training Studio';
    if (p.includes('visualize') || p.includes('storyboard')) return 'Visualize';
    if (p.includes('write') || p.includes('screenplay')) return 'Write';
    if (p === '/' || p === '') return 'Home';
    return path;
}

/** G-34: the tool cards wired to each shot, by the shot's name — or "not read" (canvas closed): never a guessed 0. */
export function toolCardsLine(by: ReadonlyArray<readonly [string, number]> | null): string {
    if (!by) return 'Tool cards wired to each shot: not read (the canvas is not showing) — readCanvas or readToolCards before saying any number.';
    return `Tool cards wired to each shot (the canvas, same count as readCanvas): ${by.length ? by.map(([name, n]) => `${name} ${n}`).join(', ') : 'no shots'}`;
}

/** Pure: everything → the report text. Shot numbers are 1-based in time order (what "shot 3" means). */
export function buildStateReport(i: StateReportInput): string {
    const out: string[] = [];
    out.push('WHAT IS TRUE RIGHT NOW — read by the app at this moment. Trust this over the conversation: if they disagree, this wins.');
    out.push(`Project: ${i.projectName ?? '(none open)'} · Section on screen: ${sectionFor(i.path)}`);
    if (i.happening?.length) out.push(...i.happening);

    const tl = i.timeline;
    if (tl) {
        // Shot number by id, from the same time-ordered list the shots lines use.
        const order = tl.segments.slice().sort((a, b) => a.start - b.start).map((s) => s.id);
        // H-RUN-42: a shot is called by its card's name (one rule), never its place in the list.
        const num = (id: string) => (order.includes(id) ? `${shotName(id, tl.segments)} (${id})` : `a shot not on this timeline (${id})`);
        out.push(`Muybridge timeline: ${tl.timeline ? `"${tl.timeline.name}"` : '(none open)'} · ${order.length} shot${order.length === 1 ? '' : 's'} · length ${Math.max(tl.length, ...tl.segments.map((s) => s.end))} s · playhead ${tl.playhead} s${tl.drafts ? ` · ${tl.drafts} draft card${tl.drafts === 1 ? '' : 's'} not on the timeline` : ''}`);
        // F-9: which timeline is OPEN and which others exist, so the AD never guesses (switchTimeline opens one by name).
        if (tl.otherTimelines?.length) out.push(`Open timeline: "${tl.timeline?.name ?? 'none'}". Other timelines (not open): ${tl.otherTimelines.map((t) => `"${t.name}"`).join(', ')} — switchTimeline opens one, like clicking its tab.`);
        if (tl.shots.length) {
            out.push('Shots (name · id · time · type · model · linked to music · made):');
            for (const line of tl.shots.slice(0, REPORT_MAX_SHOTS)) out.push(`  ${line}`);
            if (tl.shots.length > REPORT_MAX_SHOTS) out.push(`  … ${tl.shots.length - REPORT_MAX_SHOTS} more — call readTimeline to see them.`);
        }
        if (i.toolCardsByShot !== undefined) out.push(toolCardsLine(i.toolCardsByShot));
        out.push(`Open shot card: ${i.openShotId ? num(i.openShotId) : 'none'}`);
        out.push(`Selected shot cards: ${i.selectedShotIds.length ? i.selectedShotIds.map(num).join(', ') : 'none'}`);
        if (tl.selectedClipIds.length) out.push(`Selected timeline clips: ${tl.selectedClipIds.length} (${tl.selectedClipIds.slice(0, 8).join(', ')}${tl.selectedClipIds.length > 8 ? ', …' : ''})`);
    } else {
        out.push('Muybridge: not open (its tools need openSection muybridge first).');
    }
    out.push(`Storyboard: ${i.scenes} scene${i.scenes === 1 ? '' : 's'} · ${i.storyboardShots} shot${i.storyboardShots === 1 ? '' : 's'}: ${i.storyboardShotsWithPicture} with a picture, ${i.storyboardShots - i.storyboardShotsWithPicture} not`); // storyboard-doors-1 (size lock: < 6000): counts = storyboardCounts (readStoryboard's rows)
    if (i.askedAboutShot) out.push(`The director asked about storyboard shot: ${i.askedAboutShot}`);
    if (i.openBibleCard !== undefined) out.push(...openBibleCardLines(i.openBibleCard));
    if (i.cloudGpu?.length) out.push(...i.cloudGpu);
    if (i.training?.length) out.push(...i.training);
    if (i.jobs?.length) out.push(...i.jobs);

    // TRUTH 5 (which shot?) — the plain rule, stated where the facts are.
    out.push('"This/that shot" = the open shot card; else the ONE selected card; else, if the timeline has exactly one shot, that one. Otherwise (none or several) ask which one — never guess.');
    out.push('When talking to the director, name shots by number ("Shot 3"), never by id. Ids are for tool calls only.');
    out.push(...canDoNowLines(i));
    return out.join('\n');
}

/* ─── WHAT'S HAPPENING NOW (owner 2026-11-14: "Whatever the Bell tells the user, the AD must already know before it
   answers anything. It's not about the GPU — it's the harness.") ONE feed, two readers: the Bell store is the list, the
   director reads it in the Bell, the AD reads it here. Never a second event list. */

/** Cap on the block (it rides on every model call); older Bell lines fold into "N more". */
export const HAPPENING_MAX_CHARS = 1_500;
export const HAPPENING_RULE = "Read WHAT'S HAPPENING NOW before answering. The director's CURRENT ask comes first — do that job. The live facts here (GPU, jobs, saving) are current: an older chat message that contradicts them is stale. Bell lines are BACKGROUND, not urgent unless the director asks about them or one blocks the very job asked now (then say which line and why): never pause an asked job to \"clear the errors first\", never call the project blocked by a Bell line. \"Anything wrong?\" is answered from here — no tool needed. A long job (a shot, a sound, a GPU tool, 4K) never holds this chat: its tool says \"Started —\" and it runs on — say it STARTED (never made yet); the app posts one line here when it lands or fails.";
const TONE_WORD = { error: 'RED', warning: 'AMBER', success: 'done', info: 'note' } as const;
const hhmm = (t: number) => new Date(t).toTimeString().slice(0, 5);

/** Which Bell lines the AD is told: every unread red/amber (until read), and every line since the AD's previous turn. */
export function bellLinesForAD(entries: readonly ErrorLogEntry[], since: number): ErrorLogEntry[] {
    return entries
        .filter((e) => !e.resolved)
        .filter((e) => (!e.read && (kindOf(e) === 'error' || kindOf(e) === 'warning')) || e.timestamp > since)
        .sort((a, b) => b.timestamp - a.timestamp);
}

/** Pure: the block. `live` = the state the Bell's colours come from (GPU, "Not saved", jobs) — always kept;
 *  Bell lines newest first until the cap, then "N more". */
export function happeningNowLines(entries: readonly ErrorLogEntry[], since: number, live: readonly string[]): string[] {
    const out = [`WHAT'S HAPPENING NOW (the Bell + live state, newest first). ${HAPPENING_RULE}`, ...live.map((l) => `  ${l.trim()}`)];
    const items = bellLinesForAD(entries, since);
    let size = out.join('\n').length;
    let shown = 0;
    for (const e of items) {
        // Owner 2026-12-09 (live: "Restyle failed" with no reason): a line's detail IS its reason — the AD reads it too.
        const full = e.detail && !e.message.includes(e.detail) ? `${e.message} — ${e.detail}` : e.message;
        const msg = full.length > 300 ? `${full.slice(0, 299)}…` : full;
        const line = `  Bell · ${TONE_WORD[kindOf(e)]}${e.read ? '' : ' (unread)'} · ${hhmm(e.timestamp)} · id ${e.id}${e.source ? ` · ${e.source}` : ''}: ${msg}${(e.count ?? 1) > 1 ? ` (×${e.count})` : ''}`;
        if (size + line.length + 1 > HAPPENING_MAX_CHARS) break;
        out.push(line);
        size += line.length + 1;
        shown += 1;
    }
    if (!items.length) out.push('  Bell: nothing unread, nothing new since your last turn.');
    else if (shown < items.length) out.push(`  … ${items.length - shown} more in the Bell (older).`);
    return out;
}

/** "Since the AD's previous turn": the time of the last report made for an EARLIER director message. Session start
 *  before the first one. ponytail: module state = one AD per tab (true today). */
const turnClock = { directorTurns: -1, since: typeof performance !== 'undefined' ? Math.floor(performance.timeOrigin) : Date.now(), lastAt: 0 };
export function sinceLastTurn(directorTurns: number, now = Date.now()): number {
    if (directorTurns !== turnClock.directorTurns) {
        if (turnClock.lastAt) turnClock.since = turnClock.lastAt;
        turnClock.directorTurns = directorTurns;
    }
    turnClock.lastAt = now;
    return turnClock.since;
}

/** Live: the Bell store + the live states behind its colours, read now (no network). */
export async function gatherHappeningNow(directorTurns: number): Promise<string[]> {
    const [{ useErrorLogStore }, , { saveProblem }, jobs, gpu] = await Promise.all([
        import('@/stores/error-log-store'),
        // KR-3: lines whose state is fixed now are marked resolved first (never handed to the AD).
        import('@/lib/bell-recheck').then((m) => m.recheckBell()).catch((e) => console.error('[AD] Bell re-check failed', e)),
        import('@/lib/project-data-store'),
        readJobsForReport(),
        readCloudGpuForReport(),
    ]);
    const problem = saveProblem();
    const live = [...gpu, ...(problem ? [`Not saved (the top bar shows it): ${problem}`] : []), ...jobs];
    // H10/KF-17: only the open project's lines + app-wide ones; never another project's, never an old unlabeled one.
    return happeningNowLines(bellForAD(useErrorLogStore.getState().entries), sinceLastTurn(directorTurns), live);
}

/** The Training Studio's lines, only when something is set up there (else nothing — the report stays short). */
async function readTrainingForReport(): Promise<string[] | undefined> {
    const { useTrainingStore } = await import('@/stores/training-store');
    const s = useTrainingStore.getState();
    if (!s.target && !s.job) return undefined;
    const { readTrainingNow } = await import('./ad-training-tools');
    return readTrainingNow();
}

/** The job list right now (what is being made, by which engine, in which phase) — read, never a copy. */
async function readJobsForReport(): Promise<string[]> {
    const [{ useJobStatus }, { jobLinesForAD }] = await Promise.all([import('@/stores/job-status-store'), import('@/lib/job-status/job-status')]);
    return jobLinesForAD(Object.values(useJobStatus.getState().jobs));
}

/** The cloud GPU's lines (the clock's last reading — no network here): "none rented" (+ how the last one ended) or
 *  phase · since when billing · free GB. */
async function readCloudGpuForReport(): Promise<string[]> {
    const { useCloudGpuStore, cloudGpuLines } = await import('@/lib/cloud-gpu/cloud-gpu');
    const { rental: r, training: t } = useCloudGpuStore.getState();
    return [...cloudGpuLines(r), ...(r && typeof r.freeGb === 'number' ? [`Cloud GPU free disk: ${r.freeGb} GB`] : []),
        ...(t ? cloudGpuLines(t) : [])]; // the training GPU is its own rental (gpu split) — said only while one exists
}

/** Live: read the app now. Throws are the caller's to surface (never a silent half-report). */
export async function gatherStateReport(): Promise<string> {
    const [{ getMuybridgeReader }, { useSegments }, { useProjectStore }, { useADConversationStore }] = await Promise.all([
        import('@/components/vpb/ltx/muybridge-handle'),
        import('@/stores/segment-store'),
        import('@/stores/project-store'),
        import('@/stores/ad-conversation-store'),
    ]);
    const project = useProjectStore.getState().project;
    const reader = getMuybridgeReader();
    const snap = reader ? reader() : null;
    const seg = useSegments.getState();
    const board = (await import('./ad-storyboard-board')).storyboardCounts(project); // the SAME rows readStoryboard lists
    const conv = useADConversationStore.getState();
    const focus = conv.shotFocus;
    return buildStateReport({
        happening: await gatherHappeningNow(conv.turns.filter((t) => t.role === 'user' && !t.hidden).length),
        projectName: project?.name ?? null,
        path: typeof window !== 'undefined' ? window.location.pathname : '',
        timeline: snap,
        toolCardsByShot: snap ? await readToolCardsByShot(snap.segments) : undefined,
        openShotId: seg.openId,
        selectedShotIds: seg.selectedIds,
        scenes: project?.scenes?.length ?? 0,
        storyboardShots: board.shots,
        storyboardShotsWithPicture: board.withPicture,
        askedAboutShot: focus?.label ?? null,
        engines: await readEngines(),
        openBibleCard: await readOpenBibleCard(),
        // the cloud GPU + jobs lines ride in WHAT'S HAPPENING NOW (above), not twice
        training: await readTrainingForReport(),
    });
}

/** G-34: the canvas's tool cards per shot of the open timeline through readCanvas's own rows + names (ad-canvas-read
 *  `liveContext`). null = canvas not mounted. */
export async function readToolCardsByShot(shots: ReadonlyArray<{ id: string; start: number }>): Promise<Array<[string, number]> | null> {
    const [{ getCanvasCardDoors }, { canvasCardRows, toolCardsByShot, liveContext }] = await Promise.all([
        import('@/components/vpb/ltx/muybridge-handle'), import('./ad-canvas-read'),
    ]);
    const doors = getCanvasCardDoors();
    if (!doors?.list) return null;
    try {
        const { nodes, edges } = doors.list();
        const ctx = await liveContext();
        const by = toolCardsByShot(canvasCardRows(nodes, edges, ctx));
        return shots.slice().sort((a, b) => a.start - b.start).map((s) => [ctx.shotName(s.id), by.get(s.id) ?? 0]);
    } catch (e) {
        console.error('[ad-state-report] tool cards per shot could not be read — the report says "not read"', e); // loud, never a 0
        return null;
    }
}

/** Live engine names per job, from the SAME list the app's model menus use. A job whose read throws
 *  is left out (not "NO") — a failed read must never tell the director a key is missing. */
async function readEngines(): Promise<Partial<Record<EngineJob, string[]>>> {
    const { getEditorProviderOptions } = await import('@/components/image-editor-providers');
    const out: Partial<Record<EngineJob, string[]>> = {};
    for (const job of Object.keys(ENGINE_JOBS) as EngineJob[]) {
        const spec = ENGINE_JOBS[job] as { cap: string; sound?: string };
        if (spec.sound) {
            // Sound jobs run through the audio router, NOT the Studio Bridge menus — read ITS list
            // (the same one the AD's sound tools dispatch from). A failed read is left out.
            try {
                // SOUND-GRID: the sound decider's ready list (the cells a sound shot would really run with these keys).
                const [{ soundOptions, soundJobOf }, { browserTruthContext }] = await Promise.all([import('@/lib/studio-bridge/sound-cell'), import('@/lib/studio-bridge/browser-truth')]);
                const sj = soundJobOf(spec.sound);
                if (sj) out[job] = soundOptions(sj, { characters: 1000, seconds: 8 }, browserTruthContext()).filter((o) => o.ready && !o.cellId.startsWith('comfyui|')).map((o) => o.words);
            } catch { /* left out on purpose — never a false "no key" */ }
            continue;
        }
        try {
            const opts = getEditorProviderOptions(ENGINE_JOBS[job].cap);
            // An unreachable local engine (render PC off) is NOT a ready choice: it is named as off,
            // so the AD can say "start the PC" — never offered as if it would work.
            const ready = opts.filter((o) => o.reachable !== false);
            out[job] = [...new Set(ready.map((o) => o.modelName + (o.local ? ' (your computer)' : '')))];
            const off = opts.filter((o) => o.reachable === false).map((o) => o.modelName);
            if (off.length) out[job]!.push(...[...new Set(off)].map((n) => `${n} — OFF: your computer isn't reachable, NOT usable now`));
        } catch { /* left out on purpose — see above */ }
    }
    return out;
}
