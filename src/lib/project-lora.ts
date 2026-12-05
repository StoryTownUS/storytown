/* PROJECT LoRAs (owner 2026-11-19, docs/ad/project-loras.md). A trained LoRA is a Story Bible entry of type 'lora'
   (`BibleEntity.lora`). ONE resolver — `shotLora(shot, project, pick, onGpu?)` — answers "which LoRA does this shot use"
   for the card, the run, the take's job line and the AD. Entry actions here are the SAME functions the Bible's LoRAs
   panel buttons and the AD tools call (one action, two doors). Lock: src/__tests__/project-loras-lock.test.ts. */
import type { BibleEntity, Project } from '@/lib/schema';
import { runWithLoader } from '@/components/ui/page-loader-store';
import type { Segment } from '@/lib/segments';
import { isDfrModel } from '@/lib/dfr-engine';
import { entityNameKey, findBibleCard } from '@/lib/entity-name-key';
import type { TrainPreset } from '@/lib/training/training-choices';
import {
    COMING_NEXT, KIND_FIELDS, LORA_KINDS, TRIGGER_OK, isLoraKind, isReadyKind, kindName, kindOfPreset, kindWords, presetFor, triggerFrom,
    type KindAnswers, type LoraKind,
} from '@/lib/training/lora-kinds';

/** The pod preset a project LoRA trains with (training-choices.ts) — set from its kind by the "What do you want to
 *  train?" menu (lib/training/lora-kinds.ts `presetFor`). */
export type LoraLearns = TrainPreset;

/** A kept version: a file in the user's training storage (`path`, never a blob:), + where the GPU has it once installed. */
export interface LoraVersion { step: number; path: string; bytes: number; name: string; keptAt: string; jobId?: string; gpuFile?: string }
export interface ProjectLora {
    learns: LoraLearns;
    /** Its kind from the menu (saved, so Train more skips the menu); unset on entries made before it = `kindOfPreset(learns)`. */
    kind?: LoraKind;
    /** Subject only: "This is a real person" (person checks + consent) and "Include their voice?" (false = no). */
    realPerson?: boolean;
    voice?: boolean;
    trigger?: string;
    versions: LoraVersion[];
    /** The step of the version in use; unset = the newest kept. */
    inUse?: number;
    /** "Use on new shots": unset = off; 'all' = every GPU shot in this project; sceneIds = GPU shots in those scenes. */
    useOn?: 'all' | { sceneIds: string[] };
}
export type LoraUse = 'off' | 'all' | { sceneIds: string[] };

/** Lightricks' default LoRA strength (docs.ltx.io/open-source-model/usage-guides/lo-ra: "If a card does not give a
 *  starting value, test at `1.0` first"; ltx-pipelines `--lora <path> [strength]` default 1.0). No universal cap. */
export const STYLE_LORA_DEFAULT_STRENGTH = 1.0;
export const STYLE_LORA_MAX_STRENGTH = 2;

/** The GPU recipes with a LoRA slot (roles style_lora + lora_strength). Pinned to workflows/*\/manifest.json by the lock. */
export const LORA_SLOT_RECIPES: ReadonlySet<string> = new Set([
    'ltx-2.5-i2v-single-stage-distilled', 'ltx-2.5-i2v-single-stage-distilled-draft', 'ltx-2.5-first-last-frame',
    'ltx-2.5-text-image-to-video-v2', 'ltx-2.5-text-image-to-video-v2-draft', 'ltx-2.5-two-stage-hires-v1', 'ltx-2.5-lipsync-v1',
]);
/** Can this engine pick ("manifestId|modelId") take a LoRA AND does its recipe have the slot? */
export function loraSlotOk(pick: string | undefined): boolean {
    const [m, id] = (pick ?? '').split('|');
    return m === 'comfyui' && !isDfrModel(id) && LORA_SLOT_RECIPES.has(id);
}
export const NO_SLOT_LINE = 'This engine can\'t use a LoRA — it will run without it.';
export const GPU_ONLY_HINT = 'Runs on your GPU (LTX). Pick your GPU as the engine to use a LoRA.';

export const BIBLE_LORA = 'bible:';
export const loraRef = (entryId: string) => `${BIBLE_LORA}${entryId}`;
/** A story entity (character / place / prop / wardrobe / makeup) — never a project LoRA. */
export const isStoryEntity = (e: { type: string }) => e.type !== 'lora';
export const projectLoras = (p: Pick<Project, 'bibleEntities'> | null | undefined): BibleEntity[] =>
    (p?.bibleEntities ?? []).filter((e) => e.type === 'lora');
export const loraOf = (e: BibleEntity): ProjectLora => e.lora ?? { learns: 'look', versions: [] };
export const loraKind = (l: ProjectLora): LoraKind => l.kind ?? kindOfPreset(l.learns);
/** What it learns in plain words (the entry, the AD). */
export const loraKindWords = (l: ProjectLora) => kindWords(loraKind(l), { ...l, preset: l.learns, soundDrives: l.learns === 'music' });
/** The version in use: the picked step, else the newest kept. */
export function versionInUse(e: BibleEntity): LoraVersion | undefined {
    const l = loraOf(e);
    return l.versions.find((v) => v.step === l.inUse) ?? l.versions.at(-1);
}
const fileWords = (f: string) => f.replace(/\\/g, '/').split('/').pop()!.replace(/\.safetensors$/i, '');

export interface ShotLora {
    /** 'shot' = picked on the shot; 'default' = the project's "Use on new shots". */
    from: 'shot' | 'default';
    entryId?: string;
    /** Plain name: the Bible name, else the file's name. */
    name: string;
    /** The GPU file the run sends (only when `sends`). */
    file?: string;
    version?: LoraVersion;
    strength: number;
    /** false = nothing is sent; `line` says why in plain words. */
    sends: boolean;
    line?: string;
    /** What fixes it: install the version on the GPU, train one, or pick again (entry deleted). */
    needs?: 'install' | 'train' | 'gone';
}

type ShotIn = Pick<Segment, 'styleLora' | 'styleLoraStrength' | 'shotRowId'>;
type ProjectIn = Pick<Project, 'bibleEntities'> & Partial<Pick<Project, 'shotRows'>>;

/** THE answer to "which LoRA does this shot use" (pure). `pick` = the shot's engine ("comfyui|<recipe>");
 *  `onGpu` = the GPU's LoRA list when known (a project LoRA's file missing from it → needs 'install').
 *  null = no LoRA (none picked and no default, or the director picked None). */
export function shotLora(shot: ShotIn, project: ProjectIn | null | undefined, pick: string | undefined, onGpu?: readonly string[]): ShotLora | null {
    const s = shot.styleLora?.trim();
    if (s === 'none') return null; // a hand-picked None beats the default
    const strength = shot.styleLoraStrength ?? STYLE_LORA_DEFAULT_STRENGTH;
    const slot = loraSlotOk(pick);
    const loras = projectLoras(project);
    const ofEntry = (e: BibleEntity, from: ShotLora['from']): ShotLora => {
        const v = versionInUse(e);
        const base = { from, entryId: e.id, name: e.name, strength, version: v };
        if (!v) return { ...base, sends: false, needs: 'train', line: `The ${e.name} LoRA has no trained version yet — train it first.` };
        if (!slot) return { ...base, sends: false, line: NO_SLOT_LINE };
        if (!v.gpuFile || (onGpu && !onGpu.includes(v.gpuFile)))
            return { ...base, sends: false, needs: 'install', line: `The ${e.name} LoRA isn't on your GPU yet — install it.` };
        return { ...base, file: v.gpuFile, sends: true };
    };
    if (s?.startsWith(BIBLE_LORA)) {
        const e = loras.find((x) => x.id === s.slice(BIBLE_LORA.length)); // identity by id
        if (!e) return { from: 'shot', name: 'The LoRA picked for this shot', strength, sends: false, needs: 'gone', line: 'The LoRA picked for this shot is no longer in the Story Bible — pick another.' };
        return ofEntry(e, 'shot');
    }
    if (s) { // a GPU file (old shots, the GPU's other style files) — the Bible name when a project LoRA owns it
        const owner = loras.find((e) => loraOf(e).versions.some((v) => v.gpuFile === s));
        const base = { from: 'shot' as const, entryId: owner?.id, name: owner?.name ?? fileWords(s), strength };
        return slot ? { ...base, file: s, sends: true } : { ...base, sends: false, line: NO_SLOT_LINE };
    }
    if (!slot) return null; // a default only rides on shots whose engine can take it
    const sceneId = shot.shotRowId ? project?.shotRows?.find((r) => r.id === shot.shotRowId)?.sceneId : undefined;
    const use = (e: BibleEntity) => loraOf(e).useOn;
    const bySceneOrAll = (sceneId && loras.find((e) => { const u = use(e); return typeof u === 'object' && u.sceneIds.includes(sceneId); }))
        || loras.find((e) => use(e) === 'all');
    return bySceneOrAll ? ofEntry(bySceneOrAll, 'default') : null;
}

/** The take's / job line's words for the LoRA that rode (or didn't). */
export function shotLoraWords(L: ShotLora | null): string | null {
    if (!L) return null;
    const v = L.version ? ` (${L.version.name})` : '';
    return L.sends ? `${L.name}${v} at ${L.strength}${L.from === 'default' ? ' — the project default' : ''}` : `${L.name} — not used: ${L.line}`;
}

function useWords(p: Pick<Project, 'scenes'> | null | undefined, l: ProjectLora): string {
    if (!l.useOn) return 'off';
    if (l.useOn === 'all') return 'all GPU shots';
    const scenes = [...(p?.scenes ?? [])].sort((a, b) => a.order - b.order);
    return `GPU shots in ${l.useOn.sceneIds.map((id) => { const i = scenes.findIndex((s) => s.id === id); return i < 0 ? 'a deleted scene' : `scene ${i + 1}`; }).join(', ')}`;
}
/** The project's LoRAs in plain lines (the AD's Bible read, the Settings → Training list). No ids. */
export function loraLines(p: (Pick<Project, 'bibleEntities'> & Partial<Pick<Project, 'scenes'>>) | null | undefined): string[] {
    return projectLoras(p).map((e) => {
        const l = loraOf(e);
        const inUse = versionInUse(e);
        const vs = l.versions.length ? l.versions.map((v) => `${v.name} (step ${v.step}${v === inUse ? ', in use' : ''}${v.gpuFile ? ', on your GPU' : ''})`).join(', ') : 'none yet — not trained';
        return `- ${e.name} — learns ${loraKindWords(l)}${l.trigger ? ` · trigger word ${l.trigger}` : ''} · versions: ${vs} · use on new shots: ${useWords(p as Pick<Project, 'scenes'>, l)}`;
    });
}

/** /training for this entry (the Train / Train more button and the AD's openTraining). */
export const trainingHref = (e: Pick<BibleEntity, 'id'> & { lora?: ProjectLora }) =>
    `/training?entity=${encodeURIComponent(e.id)}&kind=${loraOf(e as BibleEntity).learns}`;

/** What the studio trains for a Bible entry (the /training page's target): a LoRA entry = its saved kind (the menu is
 *  never asked again — Train more goes straight in); a character's "Train this actor" = Subject + a real person + voice. */
export function trainTargetOf(e: Pick<BibleEntity, 'type'> & { lora?: ProjectLora }, asked: TrainPreset): { kind: TrainPreset; person: boolean; voice?: boolean; trigger?: string } {
    const l = e.type === 'lora' ? e.lora : undefined;
    const kind = l?.learns ?? asked;
    return { kind, person: l ? kind === 'actor' && !!l.realPerson : kind === 'actor', voice: l?.voice, trigger: l?.trigger };
}

/* ── Actions (the panel's buttons and the AD tools call these; each reads the entry back by id) ── */
type Result<T = BibleEntity> = { ok: true; entry: T } | { ok: false; error: string };
async function project() { return (await import('@/stores/project-store')).useProjectStore; }
/** Training is Pro (planFor().trainingStudio): on Free the LoRAs group is read-only — every write says so plainly. */
async function proLine(): Promise<string | null> {
    const { hasTrainingStudio, PAID_ONLY } = await import('@/stores/training-store');
    return hasTrainingStudio() ? null : `Project LoRAs are trained in the Training Studio. ${PAID_ONLY}`;
}
const entryBy = (p: Pick<Project, 'bibleEntities'> | null | undefined, id: string) => projectLoras(p).find((e) => e.id === id);

export type NewLoraAnswers = KindAnswers & { trigger?: string };
/** "What do you want to train?" → a named, empty entry (the menu's form and the AD's newProjectLora call THIS). The kind
 *  is saved with its answers, so Train / Train more never asks again. Voice / Sound and Control: COMING_NEXT, nothing
 *  made. Same name twice is refused (ONE name rule). Answers a kind does not ask are dropped (never stored). */
export async function createProjectLora(name: string, kind: unknown, answers: NewLoraAnswers = {}): Promise<Result> {
    // A slow plan / project read shows the horse (owner 2026-11-29) — here, so the menu AND the AD's newProjectLora get it.
    return runWithLoader('Creating the LoRA…', () => makeProjectLora(name, kind, answers));
}

async function makeProjectLora(name: string, kind: unknown, answers: NewLoraAnswers): Promise<Result> {
    const n = name.trim();
    if (!isLoraKind(kind)) return { ok: false, error: `What do you want to train: ${LORA_KINDS.map((k) => k.name).join(', ')}? Nothing was made.` };
    if (!isReadyKind(kind)) return { ok: false, error: `${kindName(kind)}: ${COMING_NEXT} Nothing was made.` };
    if (!n) return { ok: false, error: 'Give the LoRA a name (e.g. "Orchestra"). Nothing was made.' };
    const trigger = answers.trigger?.trim() || triggerFrom(n);
    if (!TRIGGER_OK.test(trigger)) return { ok: false, error: `The trigger word must be 2–32 letters, digits or _ (e.g. ${triggerFrom(n)}). Nothing was made.` };
    const pro = await proLine();
    if (pro) return { ok: false, error: pro };
    const asks = KIND_FIELDS[kind];
    const lora: ProjectLora = { kind, learns: presetFor(kind, answers), trigger, versions: [],
        ...(asks.includes('realPerson') ? { realPerson: !!answers.realPerson } : {}),
        ...(asks.includes('voice') ? { voice: !!answers.voice } : {}) };
    const store = await project();
    const p = store.getState().project;
    if (!p) return { ok: false, error: 'No project is open.' };
    if (projectLoras(p).some((e) => entityNameKey('lora', e.name) === entityNameKey('lora', n)))
        return { ok: false, error: `This project already has a LoRA called ${n}. Nothing was made.` };
    const made = store.getState().addBibleEntity('lora', n, '', { source: 'user', lora });
    const back = entryBy(store.getState().project, made.id);
    return back ? { ok: true, entry: back } : { ok: false, error: `The ${n} LoRA did not land in the Story Bible.` };
}

async function writeLora(entryId: string, change: (l: ProjectLora, all: BibleEntity[]) => ProjectLora | string): Promise<Result> {
    const pro = await proLine();
    if (pro) return { ok: false, error: pro };
    const store = await project();
    const p = store.getState().project;
    const e = entryBy(p, entryId);
    if (!e) return { ok: false, error: 'That LoRA is not in this project\'s Story Bible.' };
    const next = change(loraOf(e), projectLoras(p));
    if (typeof next === 'string') return { ok: false, error: next };
    store.getState().updateBibleEntity(entryId, { lora: next });
    const back = entryBy(store.getState().project, entryId);
    return back && JSON.stringify(back.lora) === JSON.stringify(next) ? { ok: true, entry: back } : { ok: false, error: `The change to the ${e.name} LoRA did not stick.` };
}

/** Choose the version in use (by step). */
export const setLoraVersion = (entryId: string, step: number) => writeLora(entryId, (l) =>
    l.versions.some((v) => v.step === step) ? { ...l, inUse: step }
        : `No kept version at step ${step}. Kept: ${l.versions.map((v) => `${v.name} (step ${v.step})`).join(', ') || 'none yet'}.`);

/** "Use on new shots": off / all GPU shots / GPU shots in these scenes. One LoRA per scene and one "all": taking it
 *  here releases it from any other LoRA entry (said back by the caller from the result). */
export async function setLoraUse(entryId: string, use: LoraUse): Promise<Result> {
    const pro = await proLine();
    if (pro) return { ok: false, error: pro };
    const store = await project();
    const p = store.getState().project;
    if (!entryBy(p, entryId)) return { ok: false, error: 'That LoRA is not in this project\'s Story Bible.' };
    if (typeof use === 'object') {
        const known = new Set((p?.scenes ?? []).map((s) => s.id));
        const bad = use.sceneIds.filter((id) => !known.has(id));
        if (!use.sceneIds.length || bad.length) return { ok: false, error: 'Those scenes are not in this project. Nothing changed.' };
    }
    for (const other of projectLoras(p).filter((e) => e.id !== entryId)) {
        const u = loraOf(other).useOn;
        if (use === 'all' && u === 'all') store.getState().updateBibleEntity(other.id, { lora: { ...loraOf(other), useOn: undefined } });
        if (typeof use === 'object' && typeof u === 'object') {
            const left = u.sceneIds.filter((id) => !use.sceneIds.includes(id));
            if (left.length !== u.sceneIds.length) store.getState().updateBibleEntity(other.id, { lora: { ...loraOf(other), useOn: left.length ? { sceneIds: left } : undefined } });
        }
    }
    return writeLora(entryId, (l) => ({ ...l, useOn: use === 'off' ? undefined : use }));
}

/** A kept training version → the entry that opened the studio (training-store keepVersion). */
export const keepLoraVersion = (entryId: string, v: LoraVersion, trigger?: string) =>
    writeLora(entryId, (l) => ({ ...l, trigger: trigger ?? l.trigger, versions: [...l.versions, v], inUse: v.step }));

/** Put the version in use on the SHOTS GPU (from storage, `putVersionOnShotsGpu`), then read the GPU's LoRA list back.
 *  The card's "install it" fix and the run's pre-send gate call this. */
export async function installLoraVersion(entryId: string): Promise<Result<{ file: string; name: string }>> {
    const store = await project();
    const e = entryBy(store.getState().project, entryId);
    if (!e) return { ok: false, error: 'That LoRA is not in this project\'s Story Bible.' };
    const v = versionInUse(e);
    if (!v) return { ok: false, error: `The ${e.name} LoRA has no trained version yet — train it first.` };
    if (!v.jobId) return { ok: false, error: `The ${e.name} LoRA isn't on your GPU yet, and this version can't be put there from here (it was kept before installs were remembered). Open the Training Studio for ${e.name} and use "Put on my GPU".` };
    try {
        const [{ putVersionOnShotsGpu }, { refreshLoras, listLoras }] = await Promise.all([
            import('@/stores/training-store'), import('@/lib/ai/comfyui-client')]);
        const lora_name = await putVersionOnShotsGpu({ jobId: v.jobId, step: v.step, path: v.path }); // from storage → the shots GPU
        refreshLoras();
        if (!(await listLoras()).includes(lora_name)) return { ok: false, error: `The GPU took the ${e.name} LoRA but does not list it (${lora_name}) — try again in a moment.` };
        const r = await writeLora(entryId, (l) => ({ ...l, versions: l.versions.map((x) => (x.step === v.step && x.path === v.path ? { ...x, gpuFile: lora_name } : x)) }));
        return r.ok ? { ok: true, entry: { file: lora_name, name: e.name } } : r;
    } catch (err) {
        return { ok: false, error: `The ${e.name} LoRA isn't on your GPU yet — install it. (${(err as Error).message})` };
    }
}

/** The run's gate, right before a shot is sent: the shot's LoRA through `shotLora` with the GPU's list; a project LoRA
 *  that is not on the GPU is installed first, else the run STOPS with the plain line. Never sends without it silently.
 *  Returns the answer the run sends (or null = no LoRA / this engine can't take one — the card says so). */
export async function readyShotLora(seg: ShotIn, pick: string | undefined): Promise<ShotLora | null> {
    const [store, { listLoras, refreshLoras }] = await Promise.all([project(), import('@/lib/ai/comfyui-client')]);
    const proj = store.getState().project;
    const first = shotLora(seg, proj, pick);
    if (!first || !first.entryId || first.needs === undefined && !first.sends) return first;
    if (first.needs === 'train' || first.needs === 'gone') throw new Error(first.line);
    let L = shotLora(seg, proj, pick, await listLoras());
    if (L?.needs === 'install') { refreshLoras(); L = shotLora(seg, store.getState().project, pick, await listLoras()); }
    if (L?.needs === 'install' && L.entryId) {
        const r = await installLoraVersion(L.entryId);
        if (!r.ok) throw new Error(r.error);
        L = shotLora(seg, store.getState().project, pick, await listLoras());
    }
    if (L && L.needs) throw new Error(L.line);
    return L;
}

/** The AD's words for a shot's Style LoRA → the value the slot stores (words first): "none" → the director's None;
 *  "default" / "project default" / "clear" → back to the project default (null); a project LoRA by its Bible NAME
 *  (the ONE finder, LoRAs only — two that fit = a plain refusal); else a GPU file name (…/x.safetensors). */
export function loraAskFromWords(p: Pick<Project, 'bibleEntities'> | null | undefined, words: unknown): { lora: string | null } | { error: string } {
    const w = String(words ?? '').trim();
    if (!w || /^(clear|default|project default|the project default|reset)$/i.test(w)) return { lora: null };
    if (/^(none|no lora|off)$/i.test(w)) return { lora: 'none' };
    if (w.startsWith(BIBLE_LORA)) return { lora: w };
    if (/\.safetensors$/i.test(w)) return { lora: w };
    const found = findBibleCard(projectLoras(p), w.replace(/\s+lora$/i, ''), { kinds: ['lora'] });
    if ('entry' in found) return { lora: loraRef(found.entry.id) };
    const names = projectLoras(p).map((e) => e.name);
    return { error: /could be/.test(found.refusal) ? found.refusal
        : `No project LoRA is called "${w}". ${names.length ? `This project's LoRAs: ${names.join(', ')}.` : 'This project has no LoRAs yet (Story Bible → LoRAs → + New LoRA).'} Nothing changed.` };
}
