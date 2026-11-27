/* Make box — the ENGINE + QUALITY chips' rows (owner 2026-11-12). Every row comes from the grid; nothing is hidden:
   a cell these keys can't reach is listed GRAYED with its unlock line (GRAYED-MENUS lock). NO prices (NO-PRICES lock).
   - Video: the SAME ranked list the video decider (videoCell) picks from — rankModels over the grid's menu rows,
     each with its cellTruth; cells another module sends (`wireOwner`) are left out exactly as videoCell does.
     The row id = the shot's `modelPick` ("manifest|model"), so picking a row writes the same field the card's menu does.
   - Picture: the Image tool's own runnable list (pictureEngine — the list pictureCell decides from), then every other
     text-to-image grid cell grayed (`engineMenu`) — the Generate sheet's exact rule.
   - QUALITY on video exists only where the engine FAMILY has a choice: LTX on your GPU = Standard | Fidelity (DFR).
     Picking Fidelity selects the DFR row (DFR_PICK) — the same engine row, not a second path. Pure, no JSX. */
import type { RankedModel } from '@/lib/capability-map';
import { gridCellByMenuId } from '@/lib/studio-bridge/grid';
import { NOT_WIRED_NOTE } from '@/lib/menu-models';
import { rowWords } from '@/components/vpb/ltx/video-cell';
import { DFR_PICK, isDfrModel } from '@/lib/dfr-engine';
import type { EngineMenuEntry } from '@/lib/studio-bridge/tool-engines';

export interface EngineRow { id: string; label: string; disabled: boolean; unlock?: string }

const idOf = (r: RankedModel) => `${r.model.manifestId}|${r.model.modelId}`;

export function videoEngineRows(ranked: readonly RankedModel[]): EngineRow[] {
    return ranked.filter((r) => !gridCellByMenuId(idOf(r))?.wireOwner).map((r) => {
        const off = !r.unlocked || r.model.wired === false;
        const unlock = !off ? undefined : r.model.wired === false ? NOT_WIRED_NOTE : (r.truth.unlock ?? r.truth.reason);
        return { id: idOf(r), label: rowWords(r), disabled: off, ...(unlock ? { unlock } : {}) };
    });
}

/** "gpu:local|comfyui|ltx-…" / "fal-ltx|…" → "comfyui|ltx-…" (the GPU machine prefix the panel adds is not the cell). */
export const bareCell = (pick: string | undefined) => String(pick ?? '').replace(/^gpu:[^|]*\|/, '');

const isLtxGpu = (id: string) => /^comfyui\|ltx/i.test(id);

export interface QualityChoice { id: 'standard' | 'fidelity'; label: string; pick: string; disabled: boolean; unlock?: string }

/** LTX on your GPU: Standard (the LTX GPU row in use, else the first one) | Fidelity (DFR). [] = no choice here. */
export function videoQualityChoices(rows: readonly EngineRow[], current: string | undefined): QualityChoice[] {
    const cur = bareCell(current);
    if (!isLtxGpu(cur)) return [];
    const dfr = rows.find((r) => r.id === DFR_PICK);
    const standard = rows.find((r) => r.id === cur && !isDfrModel(cur.split('|')[1])) ?? rows.find((r) => isLtxGpu(r.id) && r.id !== DFR_PICK);
    if (!dfr || !standard) return [];
    return [
        { id: 'standard', label: 'Standard', pick: standard.id, disabled: standard.disabled, ...(standard.unlock ? { unlock: standard.unlock } : {}) },
        { id: 'fidelity', label: 'Fidelity (DFR)', pick: dfr.id, disabled: dfr.disabled, ...(dfr.unlock ? { unlock: dfr.unlock } : {}) },
    ];
}

/** Picture rows: the runnable list first (cell id + "Model · route"), then every other grid cell grayed with its unlock line. */
export function pictureEngineRows(runnable: ReadonlyArray<{ id: string; label: string }>, menu: readonly EngineMenuEntry[]): EngineRow[] {
    const can = new Set(runnable.map((r) => r.id));
    return [
        ...runnable.map((r) => ({ id: r.id, label: r.label, disabled: false })),
        ...menu.filter((e) => e.disabled && !can.has(e.id)).map((e) => ({ id: e.id, label: e.label, disabled: true, ...(e.unlock ? { unlock: e.unlock } : {}) })),
    ];
}
