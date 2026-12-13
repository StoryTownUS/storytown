/* ═══════════════════════════════════════════════════════════════
   change-card-facts — what the PICKED engine of a Change it card takes, read off its manifest (identity by id).
   The card (MuybridgeModifierNode ChangeCardBody) draws a row only when the engine takes it, and Make it
   (run-modifier) sends it only then — ONE answer for both. Pure: no React, no store.
   ═══════════════════════════════════════════════════════════════ */
import { getProviderById } from '@/lib/studio-bridge/registry';
import { videoReferencePlan } from '@/lib/studio-bridge/reference-images';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { toolEnginePicks } from './tool-engine-picks';
import { cardGpuEngines, CLIP_MENU_TOOLS, gpuToolOfEngine, type ChangeCardKey } from '@/lib/clip-tools';
import type { ToolDef } from './tool-manifest';
import type { CardSetting } from '@/lib/studio-bridge/types';

/** The picked engine's model spec (`manifestId|modelId`). */
function modelSpecOf(pick: string) {
    const [m, id] = pick.split('|');
    return m && id ? getProviderById(m)?.models.find(x => x.id === id) : undefined;
}

/** The picked engine's own model name (its manifest) — the words a block line names it by. */
export function engineName(pick: string): string | undefined {
    return modelSpecOf(pick)?.name;
}

/** take-recipe (owner 2026-12-11): WHO made a take, in words — the pick's model name, else its maker's name, else the pick. */
export function engineWords(pick: string): string {
    return engineName(pick) ?? getProviderById(pick.split('|')[0])?.name ?? pick;
}

/** Draft / Final only when the maker has BOTH its own draft and its finish door (ModelSpec.draft + .finish). */
export function engineHasDraft(pick: string): boolean {
    const s = modelSpecOf(pick);
    return !!(s?.draft && s?.finish);
}

/** CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): the PICKED engine's own settings — its manifest ModelSpec.cardSettings,
 *  the ONE list the card, the Expand window, run-modifier (what is sent) and the AD read. [] = none declared. */
export function engineSettings(pick: string): CardSetting[] {
    return modelSpecOf(pick)?.cardSettings ?? [];
}

/** The extra picture slot the PICKED engine takes on this card: Replace Character always carries its character (its job);
 *  Restyle / Replace Background / Relight / Edit Video / VFX take a reference picture only on an engine whose model takes
 *  reference pictures on video-to-video (reference-images `videoReferencePlan`, the ONE reader). null = no slot. */
export function extraPictureSlot(toolKey: string, pick: string): { id: string; label: string } | null {
    // CHANGE-CARDS-SETTINGS: an engine whose own settings carry its pictures (Kling's Reference pictures, Recast's required
    // Characters…) shows THOSE — never a second slot for the same maker field.
    const own = engineSettings(pick).filter(f => f.kind === 'media' && f.media === 'image');
    if (toolKey === 'replace-char') return own.some(f => f.kind === 'media' && f.required) ? null : { id: 'characterImageKey', label: 'Character' };
    if (toolKey === 'performance-reimagine' || own.length) return null;
    const [m, id] = pick.split('|');
    if (!m || !id || !videoReferencePlan(m, id, 'video-to-video', ['the picture'], 1).takes) return null;
    return { id: 'refImageKey', label: toolKey === 'replace-bg-video' ? 'Background picture' : toolKey === 'restyle' ? 'Style picture' : 'Reference picture' };
}

/** LTX-LATEST (owner 2026-12-10): a saved pick whose model its maker retired (ModelSpec.retiringAt passed) → the card's
 *  line ("LTX-2 19B was retired by fal — pick another") + the model's own successor (`replacedBy`) to PRE-PICK — the card
 *  writes it as its engine, never runs it. null = the pick still runs. */
export function retiredPick(pick: string, today = new Date().toISOString().slice(0, 10)): { words: string; next?: string } | null {
    const s = modelSpecOf(pick);
    if (!s?.retiringAt || s.retiringAt.slice(0, 10) > today) return null;
    const door = getProviderById(pick.split('|')[0])?.organization.replace(/\.ai$/, '') ?? 'its maker';
    return { words: `${s.name.replace(/ Video to Video$/, '')} was retired by ${door} — pick another`, ...(s.replacedBy ? { next: s.replacedBy } : {}) };
}

export interface ChangeEngineRow { id: string; label: string; group: string; usable: boolean; reason?: string; selected: boolean }

/** The Model dropdown's rows: the GRID picks for the card (no Auto) + the card's your-GPU recipes, grouped by where they
 *  run. A saved pick no longer on the list stays as its own greyed row (never swapped silently). */
export function changeEngineRows(tool: Pick<ToolDef, 'key' | 'gridJob' | 'gridAbility'>, ctx: TruthContext, saved: string): ChangeEngineRow[] {
    const grid = tool.gridJob ? toolEnginePicks(tool.gridJob, ctx, saved || 'auto', tool.gridAbility ? { ability: tool.gridAbility } : undefined) : [];
    const gpu = cardGpuEngines(tool.key as ChangeCardKey).filter(g => !grid.some(p => p.id === g.engine));
    return [
        ...grid.filter(p => p.id !== 'auto' && !(gpu.some(g => g.engine === p.id) && !p.usable && p.reason === 'not available any more — pick another'))
            .map(p => ({ id: p.id, label: p.label, group: p.doorName ?? 'Saved on this card', usable: p.usable, reason: p.reason, selected: p.selected })),
        ...gpu.map(g => ({ id: g.engine, label: g.name, group: 'Your GPU', usable: g.ready, reason: g.reason, selected: saved === g.engine })),
    ];
}


/** change-it-polish-3 (live 2026-12-10: the AD called the Day to Night card "Relight"): THE name a Change it card shows —
 *  the clip-menu row whose engine the card is on (Day to Night = the Relight card on LTX 2.3 Quality Day to Night or its
 *  your-GPU recipe), else the tool's own label. The card header, the AD, the Go-ahead and the landed take all say this.
 *  Read off the card's picked engine (no saved name: older cards get it too; another engine picked = the tool's label). */
export function changeCardName(toolKey: string, label: string, params?: Record<string, unknown> | null): string {
    const pick = String(params?.preferredProvider ?? '');
    if (!pick) return label;
    const gpu = gpuToolOfEngine(pick);
    return CLIP_MENU_TOOLS.find(t => t.modifier === toolKey && t.name !== label && (t.engine === pick || (!!gpu && t.id === gpu)))?.name ?? label;
}
