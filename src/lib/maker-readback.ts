/**
 * Maker transparency — what REALLY ran on the GPU, read back from ComfyUI's own /history entry (owner rule 2026-11-14:
 * "the tools need to be transparent to the user; this is the most important part").
 *
 *  - `settingsRanFromGraph` reads every manifest setting out of the graph ComfyUI actually ran (history[id].prompt[2]),
 *    never out of what the app meant to send.
 *  - The final words come from the recipe's effective-prompt node (`effectivePromptOf`, maker-settings contract).
 *    A recipe without one says so (`NOT_REPORTED`) — the typed words are NEVER shown as if they ran.
 *  - `madeWithRows` turns the read-back into the take's record (plain words, stored on the take); `takeWordsOf`
 *    is the ONE reader of those rows (the take panel and the AD's readTakeWords both call it).
 * Isomorphic: browser (comfyui-client runWorkflowRead) and server (Studio Bridge comfyui poll) both use it.
 */
import { makerSettingsOf, resolveMakerValue, effectivePromptOf, lengthOf, actualLengthWords, type MakerManifestPart, type MakerSetting, type MakerValue, type MakerChoices, type MakerSettingKey } from './maker-settings';
import { comfyAuthHeaders } from './studio-bridge/comfy-auth';
import { isSoundLinked } from './segments';

export const NOT_REPORTED = 'this recipe doesn’t report its final words';

/** Take-record keys (plain on-screen words). */
export const WORDS_SENT = 'Words sent to the model';
export const WORDS_TYPED = 'Words you typed';
export const WORDS_APP = 'Words StoryTown sent';
export const APP_REWRITE = 'StoryTown rewrite';
export const ENHANCER_TOLD = 'Enhancer instructions';
/** The length that ran (Auto: LTX's predicted seconds + the actual 8n+1 length). */
export const LENGTH_RAN = 'Length made';
/** The recipe that ran (its manifest id, from the GPU's own record) — machine-read by draft-finish `takeGrade`
 *  (Draft / Final). Kept on the take, never drawn as a row (a code name). */
export const RECIPE_RAN = 'Recipe';
/** take-label (2026-12-08): the job that made a take (Reimagine / Restyle / a finishing card's name) — its label says it. */
export const MADE_WITH = 'Made with';
/** A setting's row key on the take: "Setting · Prompt Enhance". */
export const SETTING_PREFIX = 'Setting · ';

export interface SettingRan {
    key: MakerSettingKey; label: string;
    /** undefined = the setting could not be read from the graph that ran. */
    value?: MakerValue; words: string;
    makerDefault: MakerValue; makerWords: string; changed: boolean;
}

export interface MadeWith {
    recipe: string;
    settings: SettingRan[];
    /** The exact words that reached the text encoder; undefined when not reported / not readable. */
    effectivePrompt?: string;
    /** The recipe has an effective-prompt node. false = it doesn't report its final words. */
    reportsWords: boolean;
    enhancer?: 'ltx2-t2v' | 'ltx2-i2v';
    /** The length that ran, read from the recipe's length PreviewAnys (lengthNodes). `auto` = the duration head picked
     *  `seconds`; `fps` = the frame rate that ran (its fps setting), when the recipe has one. */
    length?: { auto: boolean; seconds?: number; frames?: number; fps?: number };
    /** The read itself failed (history unreadable) — said, never hidden. */
    error?: string;
}

export const MODEL_BUILD_WORDS = { bf16: 'Full quality (BF16)', int8: 'Low memory (INT8)' } as const;

/** A value in plain words: an option's label, On/Off, or the number. */
export function valueWords(s: MakerSetting, v: MakerValue | undefined): string {
    if (v === undefined) return 'not readable';
    if (typeof v === 'string' && !v.trim()) return '(empty)'; // e.g. LTX's empty negative prompt: say it, never a blank
    // Owner words for the model build, whatever the manifest calls it.
    if (s.key === 'modelBuild' && (v === 'bf16' || v === 'int8')) return MODEL_BUILD_WORDS[v];
    const o = s.options?.find((x) => x.value === v);
    if (o) return o.label;
    if (typeof v === 'boolean') return v ? 'On' : 'Off';
    return String(v);
}

/** The user's choices out of an inputs bag (`setting:<key>`) — the same rule submitWorkflowGraph applies. */
export function choicesFromInputs(inputs: Record<string, unknown>): MakerChoices {
    const c: MakerChoices = {};
    for (const [k, v] of Object.entries(inputs)) if (k.startsWith('setting:')) c[k.slice(8) as MakerSettingKey] = v as MakerValue;
    return c;
}

/** Refuse loudly BEFORE anything runs: a choice for a setting this recipe doesn't have, or a value the maker's range /
 *  options refuse (resolveMakerValue's own words). Never a silently dropped choice. */
export function checkChoices(manifest: MakerManifestPart, choices: MakerChoices): void {
    const list = makerSettingsOf(manifest);
    for (const [k, v] of Object.entries(choices)) {
        const s = list.find((x) => x.key === k);
        if (!s) throw new Error(`Recipe ${manifest.id} has no setting "${k}" (it has: ${list.map((x) => x.key).join(', ') || 'none'}).`);
        resolveMakerValue(s, v);
    }
}

type Graph = Record<string, { inputs?: Record<string, unknown> } | undefined>;

/** One setting's value as it sits in the graph that RAN: its first chosen-value target, else the option whose fixed
 *  writes all match. undefined = not readable (said so on the take). */
function readOne(s: MakerSetting, graph: Graph): MakerValue | undefined {
    const t = s.targets?.find((x) => x.value === undefined);
    if (t) {
        const v = graph[t.nodeId]?.inputs?.[t.fieldName];
        return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined;
    }
    const hit = s.options?.find((o) => o.writes?.length && o.writes.every((w) => graph[w.nodeId]?.inputs?.[w.fieldName] === w.value));
    return hit?.value;
}

const same = (a: MakerValue | undefined, b: MakerValue) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);

export function settingsRanFromGraph(manifest: MakerManifestPart, graph: Graph | undefined): SettingRan[] {
    return makerSettingsOf(manifest).map((s) => {
        const value = graph ? readOne(s, graph) : undefined;
        return { key: s.key, label: s.label, value, words: valueWords(s, value), makerDefault: s.makerDefault,
            makerWords: valueWords(s, s.makerDefault), changed: value !== undefined && !same(value, s.makerDefault) };
    });
}

/** ComfyUI /history entry: prompt = [number, id, graph, extra, outputs]. */
export interface HistoryEntry { prompt?: unknown[]; outputs?: Record<string, { text?: unknown } | undefined> }

export function madeWithFromHistory(manifest: MakerManifestPart, entry: HistoryEntry | undefined): MadeWith {
    const graph = Array.isArray(entry?.prompt) ? entry!.prompt[2] as Graph : undefined;
    const settings = settingsRanFromGraph(manifest, graph);
    const len = lengthOf(manifest, entry?.outputs);
    const fps = settings.find((x) => x.key === 'fps')?.value;
    return {
        recipe: manifest.id,
        settings,
        ...(len ? { length: { auto: settings.find((x) => x.key === 'lengthMode')?.value === 'auto', ...len, ...(typeof fps === 'number' ? { fps } : {}) } } : {}),
        effectivePrompt: effectivePromptOf(manifest, entry?.outputs),
        reportsWords: !!manifest.effectivePromptNode,
        ...(manifest.enhancerSystemPrompt ? { enhancer: manifest.enhancerSystemPrompt } : {}),
        ...(!entry ? { error: 'the GPU’s record of this run could not be read' } : {}),
    };
}

/** Read the finished run's /history once more and build its read-back. Never throws: a failed read is SAID on the take. */
export async function readMadeWith(baseUrl: string, promptId: string, manifest: MakerManifestPart, token?: string): Promise<MadeWith> {
    try {
        const res = await fetch(`${baseUrl}/history/${promptId}`, { headers: comfyAuthHeaders(token) });
        if (!res.ok) return { ...madeWithFromHistory(manifest, undefined), error: `the GPU’s record of this run could not be read (HTTP ${res.status})` };
        const all = await res.json() as Record<string, HistoryEntry>;
        return madeWithFromHistory(manifest, all[promptId]);
    } catch (e) {
        return { ...madeWithFromHistory(manifest, undefined), error: `the GPU’s record of this run could not be read (${e instanceof Error ? e.message : String(e)})` };
    }
}

/** The length that ran in plain words: "Auto — LTX picked 6.31 s · actual: 6.38 s (153 frames)". */
export function lengthWords(l: NonNullable<MadeWith['length']>): string {
    const actual = l.frames !== undefined ? (l.fps ? actualLengthWords(l.frames, l.fps) : `${l.frames} frames`) : 'frames not reported';
    if (l.auto) return `Auto — LTX picked ${l.seconds !== undefined ? `${l.seconds.toFixed(2)} s` : '(not reported)'} · ${actual}`;
    return l.seconds !== undefined ? `Set ${l.seconds} s · ${actual}` : actual;
}

/** What the APP did to the words before sending (Enhance prompt, the beat line…) — said, never silent. */
export interface AppWords { typed: string; sent: string; rewrites: string[] }

/** The beat-sync line. Rehearsal 2 (G2, 2026-11-27): it rode on shots NOT linked to music ("beatSync" defaults on).
 *  It is added ONLY when the shot is really made from a sound clip on the timeline (by id, `isSoundLinked`). */
export const BEAT_LINE = 'The music drives the motion — every action lands exactly on the beat, in time with the music.';
export function withBeatLine(seg: Parameters<typeof isSoundLinked>[0] & { beatSync?: boolean }, words: string): string {
    return seg.beatSync !== false && isSoundLinked(seg) ? `${words}\n${BEAT_LINE}` : words;
}

/** NEVER SILENT: what the app did to the shot's typed words before sending (names filled in, Enhance prompt, the beat
 *  line). Recorded on the take (madeWithRows) and returned to the AD. */
export function appWordsOf(seg: { prompt?: string; enhancePrompt?: boolean }, composed: string, sent: string): AppWords {
    const typed = (seg.prompt ?? '').trim();
    const rewrites = [
        ...(composed.trim() !== typed ? ['@names and wired words filled in'] : []),
        ...(seg.enhancePrompt ? ['Enhance prompt (StoryTown rewrote the words)'] : []),
        // Read back from the words really sent — never from the setting (G2).
        ...(sent.includes('The music drives the motion') ? ['Beat sync line added'] : []),
    ];
    return { typed, sent, rewrites };
}

/** The take's record of the words + settings that ran. Stored in the take's `settings` (durable, with the take). */
export function madeWithRows(m: MadeWith | undefined, app: AppWords): Record<string, string> {
    const rows: Record<string, string> = {};
    const typed = app.typed.trim(), sent = app.sent.trim();
    if (app.rewrites.length) { rows[APP_REWRITE] = app.rewrites.join(' + '); rows[WORDS_APP] = sent; }
    if (m) {
        rows[RECIPE_RAN] = m.recipe;
        rows[WORDS_SENT] = m.effectivePrompt?.trim()
            || (m.error ? `not known — ${m.error}` : m.reportsWords ? 'not known — the recipe reported no words for this run' : NOT_REPORTED);
        if (m.enhancer) rows[ENHANCER_TOLD] = m.enhancer;
        if (m.length) rows[LENGTH_RAN] = lengthWords(m.length);
        for (const s of m.settings) rows[`${SETTING_PREFIX}${s.label}`] = s.changed ? `${s.words} (changed; maker: ${s.makerWords})` : s.value === undefined ? 'not readable from the run' : `${s.words} (maker default)`;
    } else {
        rows[WORDS_SENT] = sent; // a cloud engine: the app's send IS what reached the maker (its own rewrite is the Prompt rewrite row)
    }
    if (typed && rows[WORDS_SENT] !== typed) rows[WORDS_TYPED] = typed;
    return rows;
}

/** THE one reader of a take's words record (take panel + AD readTakeWords). */
export function takeWordsOf(settings: Record<string, string> | null | undefined): { sent?: string; typed?: string; app?: string; rewrite?: string; enhancer?: 'ltx2-t2v' | 'ltx2-i2v'; length?: string; settings: Array<[string, string]> } {
    const s = settings ?? {};
    const enh = s[ENHANCER_TOLD];
    return {
        sent: s[WORDS_SENT], typed: s[WORDS_TYPED], app: s[WORDS_APP], rewrite: s[APP_REWRITE],
        ...(s[LENGTH_RAN] ? { length: s[LENGTH_RAN] } : {}),
        ...(enh === 'ltx2-t2v' || enh === 'ltx2-i2v' ? { enhancer: enh } : {}),
        settings: Object.entries(s).filter(([k]) => k.startsWith(SETTING_PREFIX)).map(([k, v]) => [k.slice(SETTING_PREFIX.length), v]),
    };
}

/** One line per setting that ran, for the AD's run read-back. */
export function madeWithLine(m: MadeWith | undefined): string {
    if (!m) return '';
    const set = m.settings.map((s) => `${s.label} ${s.words}${s.changed ? ` (maker: ${s.makerWords})` : ''}`).join('; ');
    const words = m.effectivePrompt?.trim() ? `words sent to the model: "${m.effectivePrompt.trim()}"` : m.error ? `final words not known (${m.error})` : NOT_REPORTED;
    return `Recipe ${m.recipe}${set ? ` ran with: ${set}` : ' has no maker settings'}; ${m.length ? `length: ${lengthWords(m.length)}; ` : ''}${words}.`;
}

/** A request body's choices, kept only when they are plain string / number / boolean values (the trust boundary). */
export function makerChoicesOf(raw: unknown): MakerChoices | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out: MakerChoices = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (/^\w{1,40}$/.test(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) out[k as MakerSettingKey] = v;
    }
    return Object.keys(out).length ? out : undefined;
}
