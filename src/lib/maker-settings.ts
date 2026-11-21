/**
 * Maker settings: the ONE contract between a recipe's manifest and the app's settings UI / AD.
 * Owner rule (2026-11-14, handoffs/OWNER-RULE-maker-recipes.md): every LTX recipe runs the manufacturer's documented
 * workflow, and every documented setting is visible and choosable, starting at the MAKER'S default. If the maker's
 * Prompt Enhance is on, the user sees the exact words the enhancer fed the model.
 *
 * Data lives in each workflows/<recipe>/manifest.json:
 *   - `settings`: MakerSetting[]: what the user can change, with the maker default and the doc it comes from.
 *   - `effectivePromptNode`: id of the PreviewAny (output node) that shows the words that actually reached the text
 *     encoder (after Prompt Enhance). ComfyUI /history/<id>.outputs[node].text[0].
 *   - `enhancerSystemPrompt`: which built-in system prompt the enhancer uses ('ltx2-t2v' | 'ltx2-i2v'), so the app
 *     can show it (text: ComfyUI core comfy_extras/nodes_textgen.py LTX2_*_SYSTEM_PROMPT).
 *   - `lengthNodes` (maker-length-builds 2026-11-15): PreviewAny ids that report the length that RAN — `seconds` (on Auto
 *     = the duration head's prediction) and `frames` (what was made). Read by `lengthOf`.
 *   - `source` (MakerSource): where the recipe comes from — `basis` 'official' (the LTX / ComfyUI file it matches value by
 *     value), 'node-docs' (no official file: built from the node's own docs + defaults) or 'assembled' (official parts put
 *     together); `note` = the plain words. The app shows ONE line from it: `sourceLine`.
 * Pure + isomorphic: no fetch, no React.
 */

export type MakerSettingKey =
    | 'modelBuild'        // 'bf16' full quality | 'int8' low VRAM
    | 'enhancePrompt'     // boolean
    | 'cfg'
    | 'imageStrength'
    | 'imageCompression'
    | 'loraStrength'
    | 'guideStrength'
    | 'attentionStrength'
    | 'controlType'       // 'depth' | 'canny' | 'pose'
    | 'fps'
    | 'tileSize'          // 'qHD' | 'HD' | 'FullHD'
    | 'outputSize'        // 'FullHD' | '4K' | '8K'
    | 'triggerPhrase'
    | 'negativePrompt'
    | 'speed'
    | 'workingShortSide'
    // maker-length-builds (2026-11-15): length, the Dev build's sampler, Extend / Long shot (node docs).
    | 'lengthMode'        // 'set' | 'auto' (LTX-2.5 duration head)
    | 'minSeconds' | 'maxSeconds'
    | 'seconds' | 'extendSeconds'
    | 'steps' | 'videoCfg' | 'stgScale' | 'cfgRescale' | 'modalityScale'
    | 'frameOverlap' | 'overlapStrength'
    | 'temporalTileSize' | 'temporalOverlap' | 'overlapCondStrength' | 'condImageStrength' | 'adainFactor'
    | 'horizontalTiles' | 'verticalTiles' | 'spatialOverlap';

export type MakerValue = string | number | boolean;

/** One graph write: node `nodeId`, input `fieldName` gets `value` (or the chosen value when value is omitted). */
export interface MakerWrite { nodeId: string; fieldName: string; value?: MakerValue }

export interface MakerOption {
    value: MakerValue;
    /** Plain on-screen words, e.g. "Full quality (BF16)". */
    label: string;
    /** Extra fixed writes this option needs (e.g. a model build swaps 3 file names). */
    writes?: MakerWrite[];
}

export interface MakerSetting {
    key: MakerSettingKey;
    /** Plain on-screen label ("Prompt Enhance", "Picture strength"). */
    label: string;
    /** The manufacturer's default, from the official workflow / model card. */
    makerDefault: MakerValue;
    /** Where that default is documented (URL or official workflow file + node). */
    doc: string;
    /** Numeric settings: maker's documented range. */
    min?: number; max?: number; step?: number;
    /** Choice settings. */
    options?: MakerOption[];
    /** Where the chosen value goes (the value itself). Several targets allowed (e.g. CFG in both stages). */
    targets?: MakerWrite[];
    /** One short plain line shown under the control (e.g. "Lower = looser; the maker says 0.5–0.8 for a soft guide"). */
    note?: string;
    /** Shown only while another setting has this value (Auto's min/max seconds; the Dev build's steps / CFG). It still
     *  runs at its value either way — the graph only reads it on that branch. */
    onlyWhen?: { key: MakerSettingKey; value: MakerValue };
}

export interface MakerManifestPart {
    id: string;
    settings?: MakerSetting[];
    effectivePromptNode?: string;
    enhancerSystemPrompt?: 'ltx2-t2v' | 'ltx2-i2v';
    lengthNodes?: { seconds?: string; frames?: string };
    source?: MakerSource;
}

/** manifest.source — the ONE shape (written by scripts/ltx-recipes/maker-diff.ts; lock maker-official-match.test.ts). */
export interface MakerSource {
    /** The vendored file the lock compares against (vendor/ltx-official/…). */
    file: string;
    revision: string;
    /** The doc page that names this file / node for this tool. */
    doc: string;
    /** Absent = 'official'. */
    basis?: 'official' | 'node-docs' | 'assembled';
    /** Plain words for the app (e.g. "built from node docs — no official LTX example"). */
    note?: string;
}

/** The one plain line the app shows about where a recipe comes from. */
export function sourceLine(s: MakerSource | undefined): string | null {
    if (!s) return null;
    if (s.note) return s.note;
    if ((s.basis ?? 'official') === 'official') return `LTX's recipe: ${s.file.split('/').pop()}`;
    throw new Error(`manifest.source (${s.basis}, ${s.file}) has no note — say in plain words where this recipe comes from`);
}

export type MakerChoices = Partial<Record<MakerSettingKey, MakerValue>>;

/** Every setting a recipe exposes, in manifest order. */
export function makerSettingsOf(manifest: MakerManifestPart): MakerSetting[] {
    return manifest.settings ?? [];
}

/** The value that will run: the user's choice, else the maker default. Rejects out-of-range / unknown options loudly. */
export function resolveMakerValue(s: MakerSetting, chosen: MakerValue | undefined): MakerValue {
    if (chosen === undefined) return s.makerDefault;
    if (s.options) {
        if (!s.options.some(o => o.value === chosen)) {
            throw new Error(`${s.label}: "${String(chosen)}" isn't one of ${s.options.map(o => o.label).join(', ')}.`);
        }
        return chosen;
    }
    if (typeof s.makerDefault === 'number') {
        if (typeof chosen !== 'number' || !Number.isFinite(chosen)) throw new Error(`${s.label} must be a number.`);
        if ((s.min !== undefined && chosen < s.min) || (s.max !== undefined && chosen > s.max)) {
            throw new Error(`${s.label} must be between ${s.min} and ${s.max} (you asked ${chosen}).`);
        }
    }
    if (typeof s.makerDefault === 'boolean' && typeof chosen !== 'boolean') throw new Error(`${s.label} is on or off.`);
    return chosen;
}

/**
 * Write every setting (choice or maker default) into the API graph. Loud: a target node missing from the graph throws
 * (a manifest pointing at a removed node must never silently run the graph's baked value).
 * Returns what ran, for the take's record ("settings used") and the AD's read-back.
 */
export function applyMakerSettings(
    manifest: MakerManifestPart,
    workflow: Record<string, { inputs?: Record<string, unknown> } | undefined>,
    choices: MakerChoices = {},
): Record<string, MakerValue> {
    const used: Record<string, MakerValue> = {};
    for (const s of makerSettingsOf(manifest)) {
        const v = resolveMakerValue(s, choices[s.key]);
        used[s.key] = v;
        const writes: MakerWrite[] = [
            ...(s.targets ?? []).map(t => ({ ...t, value: t.value ?? v })),
            ...(s.options?.find(o => o.value === v)?.writes ?? []),
        ];
        for (const w of writes) {
            const node = workflow[w.nodeId];
            if (!node) throw new Error(`Recipe ${manifest.id}: setting "${s.label}" points at node ${w.nodeId}, which isn't in the graph.`);
            node.inputs ??= {};
            node.inputs[w.fieldName] = w.value as unknown;
        }
    }
    return used;
}

/**
 * The exact words that reached the model, read from a finished ComfyUI history entry's outputs.
 * undefined = this recipe has no effective-prompt node (the app must then say "not reported by this recipe",
 * never pretend the typed words were what ran).
 */
export function effectivePromptOf(
    manifest: MakerManifestPart,
    outputs: Record<string, { text?: unknown } | undefined> | undefined,
): string | undefined {
    const id = manifest.effectivePromptNode;
    if (!id || !outputs) return undefined;
    const t = outputs[id]?.text;
    if (Array.isArray(t)) return t.map(String).join('');
    return typeof t === 'string' ? t : undefined;
}

/** A PreviewAny's one number (ComfyUI /history outputs[node].text = ["6.31"]). undefined = not reported / not a number. */
function previewNumber(outputs: Record<string, { text?: unknown } | undefined> | undefined, id: string | undefined): number | undefined {
    if (!id || !outputs) return undefined;
    const t = outputs[id]?.text;
    const n = Number(Array.isArray(t) ? t.join('') : t);
    return typeof t !== 'undefined' && Number.isFinite(n) ? n : undefined;
}

/** The length that RAN, read from the recipe's length PreviewAnys: seconds (on Auto = LTX's prediction) + frames made. */
export function lengthOf(
    manifest: MakerManifestPart,
    outputs: Record<string, { text?: unknown } | undefined> | undefined,
): { seconds?: number; frames?: number } | undefined {
    if (!manifest.lengthNodes) return undefined;
    const seconds = previewNumber(outputs, manifest.lengthNodes.seconds);
    const frames = previewNumber(outputs, manifest.lengthNodes.frames);
    return seconds === undefined && frames === undefined ? undefined : { ...(seconds !== undefined ? { seconds } : {}), ...(frames !== undefined ? { frames } : {}) };
}

/** Frames an LTX-2.5 template makes for `seconds` at `fps`: its own node 5561 `1 + floor(fps*sec/8)*8` (8n+1). */
export function ltxFramesFor(seconds: number, fps: number): number {
    return 1 + 8 * Math.floor((fps * seconds) / 8 + 1e-9);
}

/** "actual: 5.04 s (121 frames)" — the 8n+1 rule said, never hidden. */
export function actualLengthWords(frames: number, fps: number): string {
    return `actual: ${(frames / fps).toFixed(2)} s (${frames} frames)`;
}

/** LTXVExtendSampler's frame count (easy_samplers.py): the clip is trimmed to 1 + 8k, the sampler's window = the overlap
 *  it re-makes + the new frames (8·ceil(N/8) at the clip's fps), blended back over the overlap — so
 *  total = old + window − overlap. */
export function extendFrames(oldFrames: number, newSeconds: number, fps: number, overlap = 16): { old: number; added: number; window: number; total: number } {
    const old = 1 + 8 * Math.floor((Math.max(1, Math.round(oldFrames)) - 1) / 8);
    const added = 8 * Math.ceil((newSeconds * fps) / 8 - 1e-9);
    const window = overlap + added;
    return { old, added, window, total: old + window - overlap };
}

/** The user's choices as entries of a recipe's inputs bag (`setting:<key>`), read by submitWorkflowGraph. */
export function toSettingInputs(choices: MakerChoices = {}): Record<string, MakerValue> {
    const out: Record<string, MakerValue> = {};
    for (const [k, v] of Object.entries(choices)) if (v !== undefined) out[`setting:${k}`] = v;
    return out;
}
