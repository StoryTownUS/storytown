/* ═══════════════════════════════════════════════════════════════
   FIX S1 (Klotho check 14, KC14-1, 2026-11-18): what a READ step's row says in the director's chat.

   A read's result text is for the AD's brain (tool names, ids, prices, "say a price exactly as written…"). The
   director's row is ONE plain line the app builds here — "Looked at which engines can make Shot 1A — 6 can" — never
   the raw text. The executor puts it in the result's `say` for every `reads: true` tool (ad-executor), so every door
   (the AD loop's step row, a clicked / approved run) shows it; the brain and the AD record keep the full `message`.

   EVERY read tool has a line here — `read-lines-lock.test.tsx` walks AD_TOOLS and fails on a missing one.
   A line uses only plain facts: counts from the result's data, a scene number, a board shot code ("1A"), the
   director's own search words. Never an id, a tool name, a price or an AD-only instruction.
   ═══════════════════════════════════════════════════════════════ */
import type { ADToolResult } from './ad-types';

type Args = Record<string, unknown>;
type ReadLine = (args: Args, res: ADToolResult) => string;

const data = (res: ADToolResult): Record<string, unknown> =>
    res.data && typeof res.data === 'object' && !Array.isArray(res.data) ? res.data as Record<string, unknown> : {};
/** A list's length in the result's data (undefined = not there). */
const count = (res: ADToolResult, key: string): number | undefined => {
    const v = data(res)[key];
    return Array.isArray(v) ? v.length : undefined;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** " — 3 cards" when the count is known, else ''. */
const withCount = (n: number | undefined, one: string, many?: string) => (n === undefined ? '' : ` — ${plural(n, one, many)}`);
/** A scene by its number only ("scene 3"); anything id-like is left out. */
const sceneOf = (args: Args) => {
    const s = args.scene;
    return typeof s === 'number' && Number.isFinite(s) ? ` for scene ${s}` : typeof s === 'string' && /^\d+[A-Z]?$/i.test(s.trim()) ? ` for scene ${s.trim().toUpperCase()}` : '';
};
/** A board shot code the director uses ("1A") → "Shot 1A"; an id → undefined (never said). */
const shotOf = (args: Args): string | undefined => {
    const v = [args.forShot, args.segmentId].find((x) => typeof x === 'string' && /^\d+[A-Z]{1,2}$/i.test(x.trim())) as string | undefined;
    return v ? `Shot ${v.trim().toUpperCase()}` : undefined;
};
const JOB_WORDS: Record<string, string> = {
    'text-to-video': 'a text to video shot', 'image-to-video': 'an image to video shot', 'video-to-video': 'a video to video job',
    'audio-to-video': 'an audio to video shot', 'first-last-frame': 'a first and last frame shot', lipsync: 'a lip-sync', 'reference-to-video': 'a reference to video shot',
};

/** THE one-line rows, one per read tool (key = the tool key). */
export const READ_LINES: Readonly<Record<string, ReadLine>> = {
    listFilmLooks: () => 'Looked at the saved looks',
    listConcepts: () => 'Looked at the story concepts',
    readProject: () => 'Looked at the project',
    readFilmCheck: () => 'Read the Film Check findings',
    // H-RUN-11 (owner lock, script-import-one-door): the scene list itself is on the row (headings, length, who speaks —
    // the app's own list, no ids), so a "here is the map" reply never comes without a map. Paging said in plain words.
    scriptMap: (_a, res) => {
        const map = data(res).map;
        return typeof map === 'string' && map.trim()
            ? `Looked at the script map:\n${map.replace(/\s*—\s*scriptMap startScene=\d+ for the rest/, ' — ask for the rest')}` : 'Looked at the script map';
    },
    readScene: (a) => `Read ${sceneOf(a) ? sceneOf(a).replace(' for ', '') : 'a scene'}`,
    findInScript: (a) => (typeof a.query === 'string' && a.query.trim() ? `Searched the script for "${a.query.trim().slice(0, 60)}"` : 'Searched the script'),
    showCastTiers: (a) => (a.show !== undefined ? 'Set which people the Story Bible shows' : 'Looked at which people the Story Bible shows'),
    bibleStatus: (a, res) => {
        if (typeof a.entry === 'string' && a.entry.trim()) return 'Read a Story Bible card';
        // the app's own count, the same words the result opens with
        const m = /(\d+) of (\d+) cards? still needs? a picture/.exec(res.message);
        if (m) return `Looked at the Story Bible — ${m[1]} of ${m[2]} cards still need a picture`;
        return /every card has a picture|all \d+ cards have a picture/i.test(res.message) ? 'Looked at the Story Bible — every card has a picture' : 'Looked at the Story Bible';
    },
    listPictureModels: (_a, res) => `Looked at the picture models${withCount(count(res, 'models'), 'model')}`,
    // ad-proof-lines (G-15, 2026-11-24): what is ON the timeline = its clips (by their track's kind), never the Muybridge
    // shot slots (`segments` — made or not: live "9 shots" beside 4 clips). One number per question.
    readTimeline: (_a, res) => {
        const clips = data(res).clips;
        if (!Array.isArray(clips)) return 'Read the timeline';
        const tracks = Array.isArray(data(res).tracks) ? data(res).tracks as { id?: unknown; kind?: unknown; name?: unknown }[] : [];
        const kindOf = (c: { trackId?: unknown; kind?: unknown }) => tracks.find((t) => t.id === c.trackId)?.kind ?? c.kind;
        const video = clips.filter((c) => kindOf(c) === 'video').length;
        const sound = clips.filter((c) => kindOf(c) === 'audio').length;
        const split = video + sound === clips.length && clips.length ? ` (${video} video, ${sound} sound)` : '';
        const names = [...new Set(clips.map((c) => (c as { trackName?: unknown }).trackName).filter((n): n is string => typeof n === 'string' && !!n.trim()))];
        return `Read the timeline — ${plural(clips.length, 'clip')}${split}${names.length && names.length <= 4 ? ` on ${names.join(', ')}` : ''}`;
    },
    listBin: (_a, res) => `Looked in the Bin${withCount(count(res, 'rows'), 'item')}`,
    readPlayOrder: () => 'Read the play order',
    listVideoEngines: (a, res) => {
        const engines = data(res).engines;
        const ready = Array.isArray(engines) ? engines.filter((e) => (e as { ready?: unknown })?.ready === true).length : undefined;
        const job = data(res).job;
        const what = shotOf(a) ?? (typeof job === 'string' && JOB_WORDS[job] ? JOB_WORDS[job] : 'a shot');
        return `Looked at which engines can make ${what}${ready === undefined ? '' : ready ? ` — ${ready} can` : ' — none is ready'}`;
    },
    readProjectBudget: () => 'Read the project spending budget',
    readActionLog: () => 'Read my action record',
    lookUpPrice: () => 'Looked up a price',
    readCoverage: (a) => `Read the lined script${sceneOf(a)}`,
    readFloorPlan: (a) => `Read the floor plan${sceneOf(a)}`,
    readRoom: (a) => `Read the room from the 3D set${sceneOf(a)}`,
    describeFloorPlanSide: (a) => `Described a side of the floor plan${sceneOf(a)}`,
    checkCoverageRules: (a) => `Checked the film rules${sceneOf(a)}`,
    explainFilmRule: () => 'Looked up a film rule',
    describeShotPlacement: (a) => `Described where everything is in a shot${sceneOf(a)}`,
    readBackgroundCast: () => 'Read the background groups',
    readLocationSet3D: () => "Read a location's 3D set",
    readShotBackgroundCrop: (a) => `Looked at what background a shot sees${sceneOf(a)}`,
    listProjects: () => 'Looked at the project list',
    listModels: () => 'Looked at the models in the app',
    readToolEngines: () => "Looked at a tool's engines",
    listClipVersions: (_a, res) => `Looked at a clip's versions${withCount(count(res, 'versions'), 'version')}`,
    readStoryboard: (a, res) => {
        const c = data(res).counts as { shots?: number; without?: number } | undefined;
        return `Looked at the Storyboard${sceneOf(a)}${typeof c?.shots === 'number' ? ` — ${plural(c.shots, 'shot')}, ${c.without ?? 0} without a picture` : ''}`;
    },
    readToolCards: (_a, res) => `Read the tool cards on the canvas${withCount(count(res, 'cards'), 'card')}`,
    readCanvas: (_a, res) => {
        const total = data(res).total;
        return `Looked at the canvas${typeof total === 'number' ? withCount(total, 'card') : withCount(count(res, 'cards'), 'card')}`;
    },
    readTrainingStudio: () => 'Read the Training Studio',
    readMakeBox: () => 'Read the Make box',
    cloudGpuStatus: () => 'Checked the cloud GPU',
    readRecipeSettings: () => 'Read the GPU recipe settings',
    readTakeWords: () => 'Read the words a take sent',
    lookAtPicture: () => 'Looked at the picture',
    lookAtTimelineFrame: () => 'Looked at the timeline\'s picture',
};

/** The director's row for a finished read (null = no line for this tool — the lock test keeps that from shipping). */
export function readStepLine(tool: string, args: Args, res: ADToolResult): string | null {
    const line = READ_LINES[tool];
    if (!line) return null;
    try {
        return line(args ?? {}, res);
    } catch (e) {
        console.error(`[AD] the plain line for "${tool}" failed — its row says only that it looked`, e);
        return 'Looked at the app';
    }
}
