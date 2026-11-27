/**
 * Maker-setting CHOICES — the ONE write the panel, the GPU tool window and the AD's setRecipeSetting all call
 * (one action, every door). A shot keeps its choices on the shot (by shot id, per recipe id: `seg.makerChoices`,
 * saved with the project). A clip tool, tool card or the picture box keeps them per clip / card id + recipe, saved with the film (st:maker-choices:<projectId>); the take records what RAN
 * (maker-readback). Refusals are loud and in the maker's own words (resolveMakerValue).
 */
import { makerSettingsOf, resolveMakerValue, type MakerChoices, type MakerSetting, type MakerSettingKey, type MakerValue, type MakerManifestPart } from './maker-settings';
import { checkChoices, valueWords } from './maker-readback';
import { useSegments } from '@/stores/segment-store';
import { getProjectData, setProjectData } from './project-data-store';
import { effectivePick } from '@/components/vpb/ltx/segment-provider-pick';
import type { WorkflowManifest } from './ai/comfyui-loader';

/** Where a recipe's choices live: a shot (saved with it), a clip tool (clip + recipe), or one tool RUN door that has no
 *  shot — a canvas tool card (its card id) or the Make box's picture (`PICTURE_RUN`). */
export type ChoiceTarget = { shotId: string } | { clipId: string } | { runId: string };

// Clip-tool / tool-card / picture-box choices are SAVED WITH THE FILM (maker-length-builds 7b): one JSON map per project
// (`st:maker-choices:<projectId>`, IndexedDB via project-data-store, loaded on open with the shots), keyed by clip id /
// card id + recipe. No project open (a test, the start page) = this page's memory only.
const clipChoices = new Map<string, MakerChoices>();
const sessionKey = (t: { clipId: string } | { runId: string }, recipe: string) => ('clipId' in t ? `${t.clipId}|${recipe}` : `run:${t.runId}|${recipe}`);
export const makerChoicesKey = (projectId: string) => `st:maker-choices:${projectId}`;
function savedMap(projectId: string): Record<string, MakerChoices> {
    try { return JSON.parse(getProjectData(makerChoicesKey(projectId)) ?? '{}') as Record<string, MakerChoices>; } catch { return {}; }
}
function readSession(k: string): MakerChoices | undefined {
    const pid = useSegments.getState().projectId;
    return pid ? savedMap(pid)[k] : clipChoices.get(k);
}
/** Merge-write ONE entry (never the whole map from memory — a door used before the film opened can't wipe its saves). */
function writeSession(k: string, c: MakerChoices) {
    const pid = useSegments.getState().projectId;
    if (!pid) { clipChoices.set(k, c); return; }
    const all = savedMap(pid);
    if (Object.keys(c).length) all[k] = c; else delete all[k];
    setProjectData(makerChoicesKey(pid), JSON.stringify(all));
}
/** Every door redraws when a choice changes at ANY door (the shot store covers shots; this covers the session ones). */
const listeners = new Set<() => void>();
let version = 0;
export function subscribeMakerChoices(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const makerChoicesVersion = () => version;

/** The recipe a shot runs on your GPU (its pick, `gpu:<machine>|` stripped), or null when it is not a GPU shot. */
export function shotRecipeId(seg: Parameters<typeof effectivePick>[0]): string | null {
    const [m, id] = (effectivePick(seg) ?? '').replace(/^gpu:[^|]*\|/, '').split('|');
    return m === 'comfyui' && id ? id : null;
}

/** The recipe a canvas tool card runs on your GPU (its engine `comfyui|<recipe>`), or null. */
export function cardRecipeId(data: Record<string, unknown> | undefined): string | null {
    const e = data?.engine as { manifestId?: string; modelId?: string } | undefined;
    return e?.manifestId === 'comfyui' && e.modelId ? e.modelId : null;
}

/** The recipe a picture engine id (`comfyui|<recipe>`) runs on your GPU, or null. */
export function pictureRecipeId(providerId: string | undefined): string | null {
    const [m, id] = (providerId ?? '').split('|');
    return m === 'comfyui' && id ? id : null;
}

export function choicesFor(t: ChoiceTarget, recipe: string): MakerChoices {
    if (!('shotId' in t)) return { ...(readSession(sessionKey(t, recipe)) ?? {}) };
    return { ...(useSegments.getState().segments.find((s) => s.id === t.shotId)?.makerChoices?.[recipe] ?? {}) };
}

let manifestCache: { at: number; list: WorkflowManifest[] } | null = null;
/** Every installed recipe's manifest (the same /api/comfyui-workflows list the Bridge reads), cached a minute. */
export async function recipeManifests(): Promise<WorkflowManifest[]> {
    if (manifestCache && Date.now() - manifestCache.at < 60_000) return manifestCache.list;
    const res = await fetch('/api/comfyui-workflows');
    if (!res.ok) throw new Error(`The GPU recipe list could not be read (HTTP ${res.status}).`);
    const list = ((await res.json()) as { manifests?: WorkflowManifest[] }).manifests ?? [];
    manifestCache = { at: Date.now(), list };
    return list;
}
export async function recipeManifest(id: string): Promise<WorkflowManifest> {
    const m = (await recipeManifests()).find((x) => x.id === id);
    if (!m) throw new Error(`There is no GPU recipe "${id}" installed.`);
    return m;
}

/** Set one choice (undefined = back to the maker's default). Throws loudly on a setting the recipe doesn't have or a
 *  value it refuses. Returns what the target now holds, read back from where it was written. */
export function setMakerChoice(t: ChoiceTarget, manifest: MakerManifestPart, key: MakerSettingKey, value: MakerValue | undefined): { value: MakerValue; words: string; atMaker: boolean } {
    const s = makerSettingsOf(manifest).find((x) => x.key === key);
    if (!s) throw new Error(`Recipe ${manifest.id} has no setting "${key}" (it has: ${makerSettingsOf(manifest).map((x) => x.key).join(', ') || 'none'}).`);
    const next = choicesFor(t, manifest.id);
    if (value === undefined || value === s.makerDefault) delete next[key];
    else next[key] = resolveMakerValue(s, value);
    checkChoices(manifest, next);
    if (!('shotId' in t)) writeSession(sessionKey(t, manifest.id), next);
    else {
        const seg = useSegments.getState().segments.find((x) => x.id === t.shotId);
        if (!seg) throw new Error(`There is no shot ${t.shotId}.`);
        const all = { ...(seg.makerChoices ?? {}), [manifest.id]: next };
        if (!Object.keys(next).length) delete all[manifest.id];
        useSegments.getState().update(t.shotId, { makerChoices: Object.keys(all).length ? all : undefined });
    }
    version++;
    for (const fn of listeners) fn();
    const now = resolveMakerValue(s, choicesFor(t, manifest.id)[key]);
    return { value: now, words: valueWords(s, now), atMaker: now === s.makerDefault };
}

export interface SettingRow { setting: MakerSetting; value: MakerValue; words: string; makerWords: string; changed: boolean }
/** Every setting of a recipe with what will run now (choice or maker default) — the panel, the window and the AD read this. */
export function settingRowsFor(manifest: MakerManifestPart, choices: MakerChoices): SettingRow[] {
    return makerSettingsOf(manifest).map((s) => {
        const value = resolveMakerValue(s, choices[s.key]);
        return { setting: s, value, words: valueWords(s, value), makerWords: valueWords(s, s.makerDefault), changed: value !== s.makerDefault };
    });
}

/** One plain line per setting for the AD (label, now, maker default, range / choices, doc). */
export function settingRowLine(r: SettingRow): string {
    const s = r.setting;
    const range = s.options ? `choices: ${s.options.map((o) => `${String(o.value)} = ${o.label}`).join(', ')}`
        : typeof s.makerDefault === 'number' ? `range ${s.min ?? '?'}–${s.max ?? '?'}${s.step ? ` step ${s.step}` : ''}`
        : typeof s.makerDefault === 'boolean' ? 'on / off' : 'words';
    return `- ${s.key} "${s.label}": now ${r.words}${r.changed ? ' (changed)' : ''}; maker default ${r.makerWords}; ${range}; doc ${s.doc}${s.note ? `; ${s.note}` : ''}`;
}
