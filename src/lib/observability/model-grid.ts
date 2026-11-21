/* ═══════════════════════════════════════════════════════════════
   model-grid — the Models tab's grid, built from the registry (BRIDGE-S10 · 10a).
   PURE (no fetch, no React, no DB): manifests + the proof log in, grid out.
   Server-side use only (the route); the browser gets the JSON — importing
   this into a client component would ship the whole registry.

   Shape: tools (one Bridge capability each, the owner's plain label) →
   cells (one per MODEL, never per door) → doors (who sells it, which key
   opens it, proven on that door or not).

   Rules (owner, card bridge-S10-model-grid.md):
   - The manifests are the ONE list. A model shows under a tool only if its
     manifest declares that capability. In a manifest with several models,
     a model whose supportedFeatures name some of the manifest's TOOL
     capabilities gets ONLY those tools (Runway's Aleph 2.0 is edit-only; OpenRouter's Seedance
     2.0 Fast has no last frame). A one-model manifest uses the manifest list.
   - Same model on several doors = ONE cell. Identity = the official name
     without "(via …)" / "(fal.ai)", the same rule as image-router's
     modelIdentity.
   - Coming-soon stubs, aliases and RETIRED_NO_DOOR picks never show.
   - Price is the manifest's own costPerUnit + unit, as plain text.

   BRIDGE GRID 4c (t_2a44d009, 2026-11-07) — the owner's window, not a second list: the 8
   picture/video tools (text-to-video, image-to-video, keyframed-start-end, keyframed-multi,
   video-to-video, audio-to-video, text-to-image, instruct-edit) now read `GRID`
   (studio-bridge/grid.ts — THE one list since 4b) via `gridModelsFor(job)`, never
   PROVIDERS + the video-router's cross-door fallback table directly. That fallback table is a
   ROUTING table (resolveVideoDoor, video-router.ts), not a menu entry list — a door it names
   that `buildMenuModels` doesn't carry as its own MENU_MODELS entry (e.g. OpenRouter's veo-3.1
   next to fal's) now correctly does NOT appear a second time here; see
   `src/__tests__/models-tab-reads-grid.test.ts` for the full before/after diff. Lip-sync /
   Voice / Music / Sound effects / Writing (`LEGACY_TOOLS`) are untouched by this card — still
   built by walking live manifests directly (sound moves to the grid in a later card).
   ═══════════════════════════════════════════════════════════════ */

import type { Capability, ModelSpec, ProviderManifest } from '@/lib/studio-bridge/types';
import { PROVIDERS, RETIRED_NO_DOOR, getProviderById } from '@/lib/studio-bridge/registry';
import { allKeyKinds } from '@/lib/studio-bridge/key-access';
import { proofsFor } from '@/lib/studio-bridge/proofs';
import { GRID, type GridCell as BridgeGridCell, type GridJob } from '@/lib/studio-bridge/grid';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models-builder';

/** The tools, in the order the owner reads them. One Bridge capability each. */
export const MODEL_TOOLS: { tool: Capability; label: string }[] = [
    { tool: 'text-to-video', label: 'Text to video' },
    { tool: 'image-to-video', label: 'Picture to video' },
    { tool: 'keyframed-start-end', label: 'First + last frame' },
    { tool: 'keyframed-multi', label: 'Several keyframes' },
    { tool: 'video-to-video', label: 'Edit a video' },
    { tool: 'audio-to-video', label: 'Video from sound' },
    { tool: 'text-to-image', label: 'Picture from text' },
    { tool: 'instruct-edit', label: 'Edit a picture' },
    { tool: 'lipsync', label: 'Lip-sync' },
    { tool: 'text-to-speech', label: 'Voice' },
    { tool: 'music-generation', label: 'Music' },
    { tool: 'sound-effects', label: 'Sound effects' },
    { tool: 'llm-chat', label: 'Writing' },
];

const TOOL_IDS = new Set<string>(MODEL_TOOLS.map((t) => t.tool));

export interface GridDoor {
    manifestId: string;
    modelId: string;
    /** 'fal' | 'OpenRouter' | the maker ('Google', 'OpenAI', …). */
    label: string;
    /** The key that opens this door, plain ('fal.ai key'). */
    keyNeeded: string;
    /** Date (YYYY-MM-DD) of the newest real run on THIS door, else null. */
    provenOn: string | null;
    /** '$0.40/s' — null when this door's model isn't a manifest model (no price known). */
    price: string | null;
}
export interface GridModel {
    /** Stable key for grades: the identity slug ('veo-3-1-standard'). */
    modelKey: string;
    name: string;
    doors: GridDoor[];
    /** Newest proof date across doors, else null ("Not tested"). */
    provenOn: string | null;
    /** First door's known price. */
    price: string | null;
}
export interface GridTool { tool: Capability; label: string; models: GridModel[] }
export type ModelGrid = GridTool[];

/** image-router's modelIdentity + a trailing door name in brackets ("(fal.ai)"). */
export function modelIdentity(name: string): string {
    return name.toLowerCase()
        .replace(/\((via [^)]*|fal\.ai)\)/g, '')
        .replace(/\bedit\b/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}
export const modelKeyOf = (name: string) => modelIdentity(name).replace(/ /g, '-');
const displayName = (name: string) => name.replace(/\s*\((via [^)]*|fal\.ai)\)/g, '').trim();

const UNIT_TEXT: Record<string, string> = {
    'per-second': '/s', 'per-image': '/picture', 'per-generation': '/run', 'per-1k-chars': '/1k characters',
    'per-1k-tokens': '/1k tokens', 'per-minute': '/minute',
};
/** "$0.16/s", "$0.05/picture", "Free". 0 on a paid unit = the manifest has no price yet. */
export function priceText(m: Pick<ModelSpec, 'costPerUnit' | 'unit'>): string {
    if ((m.unit as string) === 'free') return 'Free';
    if (!m.costPerUnit) return 'No price yet';
    const n = m.costPerUnit;
    const num = n >= 0.1 ? n.toFixed(2) : String(Number(n.toPrecision(2)));
    return `$${num}${UNIT_TEXT[m.unit as string] ?? ` ${m.unit}`}`;
}

/** Door label: fal.ai → 'fal', everyone else by their own name. */
const doorLabel = (m: ProviderManifest) => (m.organization === 'fal.ai' ? 'fal' : m.organization);

function keyNeeded(m: ProviderManifest): string {
    if (m.local || m.auth.type === 'none') return 'your own computer';
    const kind = allKeyKinds().find((k) => k.envVar === m.auth.envVar);
    return `${kind?.label ?? m.organization} key`;
}

/** Live manifests only: no coming-soon stubs, no retired picks. */
export function liveManifests(all: ProviderManifest[] = PROVIDERS): ProviderManifest[] {
    return all.filter((m) => !m.comingSoon && !(m.id in RETIRED_NO_DOOR));
}

/** The capabilities ONE model of a manifest has (see header rule). */
export function capabilitiesOf(manifest: ProviderManifest, model: ModelSpec): Capability[] {
    if (manifest.models.length > 1) {
        // Only the grid's tools count: a feature like 'inpaint' or 'character-composite' on Nano Banana 2
        // is an extra, not "this model can ONLY do that" (else NB2 would drop out of Picture from text).
        const own = (model.supportedFeatures ?? []).filter((f) => (manifest.capabilities as string[]).includes(f) && TOOL_IDS.has(f)) as Capability[];
        if (own.length) return [...own, ...manifest.capabilities.filter((c) => !TOOL_IDS.has(c))];
    }
    return manifest.capabilities;
}

function newest(dates: (string | null)[]): string | null {
    return dates.filter((d): d is string => !!d).sort().pop() ?? null;
}

function makeDoor(manifest: ProviderManifest, modelId: string, spec?: ModelSpec): GridDoor {
    return {
        manifestId: manifest.id,
        modelId,
        label: doorLabel(manifest),
        keyNeeded: keyNeeded(manifest),
        provenOn: proofsFor(manifest.id, modelId)[0]?.date ?? null,
        price: spec ? priceText(spec) : null,
    };
}

/** BRIDGE GRID 4c — the 8 picture/video tools read models straight off `GRID`
 *  (studio-bridge/grid.ts), the ONE list, instead of building their own cells from
 *  PROVIDERS + the video-router's cross-door fallback table. Lip-sync / Voice / Music /
 *  Sound effects / Writing (below) still build their own cells the old way —
 *  unaffected (sound moves in a later card). */
const GRID_TOOLS = new Set<Capability>([
    'text-to-video', 'image-to-video', 'keyframed-start-end', 'keyframed-multi',
    'video-to-video', 'audio-to-video', 'text-to-image', 'instruct-edit',
]);

/** One GRID cell → one door of the model-grid shape. Price/keyNeeded/provenOn are read the
 *  SAME way `makeDoor` reads them for the legacy tools below — never invented from the cell's
 *  own (narrower) fields. */
function gridDoorFor(cell: BridgeGridCell): GridDoor {
    const manifest = getProviderById(cell.door.manifestId);
    const model = manifest?.models.find((m) => m.id === cell.doorModelId);
    return {
        manifestId: cell.door.manifestId,
        modelId: cell.doorModelId,
        label: cell.door.doorName === 'fal.ai' ? 'fal' : cell.door.doorName,
        keyNeeded: manifest ? keyNeeded(manifest) : `${cell.door.keyField} key`,
        provenOn: proofsFor(cell.door.manifestId, cell.doorModelId)[0]?.date ?? null,
        price: model ? priceText(model) : null,
    };
}

/** One GridModel per GRID row that has a cell whose jobs include this tool's menu Job —
 *  doors = that row's cells for that job. The grid IS the list; nothing here re-derives a
 *  model's abilities — it only reads what `buildGrid`/`buildMenuModels` already decided. */
function gridModelsFor(job: GridJob): GridModel[] {
    const out: GridModel[] = [];
    for (const row of GRID) {
        const cells = row.cells.filter((c) => c.jobs.includes(job));
        if (!cells.length) continue;
        const doors = cells.map(gridDoorFor);
        out.push({
            modelKey: modelKeyOf(row.name),
            name: row.name,
            doors,
            provenOn: newest(doors.map((d) => d.provenOn)),
            price: doors.find((d) => d.price)?.price ?? null,
        });
    }
    out.sort((a, b) => Number(!!b.provenOn) - Number(!!a.provenOn) || a.name.localeCompare(b.name));
    return out;
}

/** The 5 tools that stay on today's code path (lip-sync, voice, music, sound effects, writing —
 *  none of them is ever a GRID_TOOLS member, so the video-router's cross-door fallback table
 *  never enters their build). */
const LEGACY_TOOLS = new Set<Capability>(['lipsync', 'text-to-speech', 'music-generation', 'sound-effects', 'llm-chat']);

/** Build the whole grid. Every tool appears, also with no models (the owner sees the gap). */
export function buildModelGrid(all: ProviderManifest[] = PROVIDERS): ModelGrid {
    const live = liveManifests(all);
    // tool → identity → { name, doors } — only ever populated for LEGACY_TOOLS now.
    const byTool = new Map<Capability, Map<string, { name: string; doors: GridDoor[] }>>();
    const add = (tool: Capability, name: string, door: GridDoor) => {
        if (!byTool.has(tool)) byTool.set(tool, new Map());
        const cells = byTool.get(tool)!;
        const id = modelIdentity(name);
        const cell = cells.get(id) ?? { name: displayName(name), doors: [] };
        // One door per manifest in a cell ("Nano Banana Pro" + "Nano Banana Pro Edit" on fal = one fal door).
        if (!cell.doors.some((d) => d.manifestId === door.manifestId)) cell.doors.push(door);
        cells.set(id, cell);
    };

    for (const manifest of live) {
        for (const model of manifest.models) {
            const caps = capabilitiesOf(manifest, model).filter((c) => LEGACY_TOOLS.has(c));
            for (const tool of caps) add(tool, model.name, makeDoor(manifest, model.id, model));
        }
    }

    return MODEL_TOOLS.map(({ tool, label }) => {
        if (GRID_TOOLS.has(tool)) {
            const job = CAPABILITY_TO_JOB[tool] as GridJob;
            return { tool, label, models: gridModelsFor(job) };
        }
        const cells = [...(byTool.get(tool)?.values() ?? [])].map((c): GridModel => ({
            modelKey: modelKeyOf(c.name),
            name: c.name,
            doors: c.doors,
            provenOn: newest(c.doors.map((d) => d.provenOn)),
            price: c.doors.find((d) => d.price)?.price ?? null,
        }));
        // Proven first, then A→Z.
        cells.sort((a, b) => Number(!!b.provenOn) - Number(!!a.provenOn) || a.name.localeCompare(b.name));
        return { tool, label, models: cells };
    });
}
