'use client';
/* ═══════════════════════════════════════════════════════════════
   "LTX tools ▾" (owner GO 2026-11-15, item 18) — ONE button on every take card (the Make box result, the AD drawer
   card, the Muybridge shot card back) → the shared menu: the next steps for THIS take, each with what it makes
   (lib/ltx-next-steps). A row = openGpuToolWindow for THAT take by id → event 'storytown:gpu-tool' →
   use-segment-runner runGpuTool, the SAME runner as every clip menu and the AD's runGpuTool (its read-back of the
   saved file is the honesty check). No GPU → one plain line. Never a money line.
   ═══════════════════════════════════════════════════════════════ */
import React from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { ltxNextSteps, type NextStepRow } from '@/lib/ltx-next-steps';
import { useHasGpu } from '../DraftFinish';
import { getClipKeyReader, getGpuToolRunner } from './muybridge-handle';
import { openGpuToolWindow } from './GpuToolWindow';

type Settings = Record<string, string> | null | undefined;
export const NO_GPU_LINE = 'Needs your cloud GPU';

/** The rows for this take, each blocked with the plain reason when the take can't be run from here. */
export function ltxToolRows(clipId: string | null | undefined, take: number | undefined, settings: Settings): { rows: NextStepRow[]; takeId?: string } {
    const c = clipId ? getClipKeyReader()?.(clipId) : null;
    const t = c?.takes?.find((x) => x.take === take);
    const rows = ltxNextSteps({ settings: settings ?? t?.settings, width: c?.width, height: c?.height, seconds: c?.seconds });
    const blocked = !clipId ? 'This take is not on the timeline — put it in the timeline first; the GPU tools change a timeline clip.'
        : !getGpuToolRunner() || !c ? 'Open Muybridge (the timeline) — the GPU tools run there.'
        : !t?.key ? `Take ${take ?? '?'}'s saved file can't be found (no vault key) — nothing can be sent.`
        : null;
    return { rows: blocked ? rows.map((r) => ({ ...r, disabled: true, reason: blocked })) : rows, ...(t?.key ? { takeId: t.key } : {}) };
}

/** A row's click: THIS take by id → the GPU tool window (LTX's default maker settings) → runGpuTool. */
export function runNextStep(row: NextStepRow, clipId: string, takeId: string, take?: number): void {
    void openGpuToolWindow({ toolId: row.toolId, clipId, takeId, makes: `${take ? `Take ${take}: ` : ''}${row.label}${row.result ? ` ${row.result}` : ''}` });
}

function Rows({ clipId, take, settings }: { clipId?: string | null; take?: number; settings: Settings }) {
    const { rows, takeId } = ltxToolRows(clipId, take, settings);
    return (
        <>
            {rows.map((r, i) => {
                const item = (
                    <DropdownMenuItem key={r.toolId} disabled={r.disabled} data-ltx-tool={r.toolId}
                        onSelect={() => { if (clipId && takeId) runNextStep(r, clipId, takeId, take); }}>
                        {r.label}{r.result ? ` ${r.result}` : ''}
                    </DropdownMenuItem>
                );
                return (
                    <React.Fragment key={r.toolId}>
                        {i > 0 && rows[i - 1].next && !r.next && <DropdownMenuSeparator className="st-ctx-sep" />}
                        {/* a disabled item takes no pointer, so its reason sits on a wrapper */}
                        {r.disabled ? <div title={r.reason}>{item}</div> : item}
                    </React.Fragment>
                );
            })}
        </>
    );
}

export function LtxToolsButton({ clipId, take, settings }: { clipId?: string | null; take?: number; settings?: Settings }) {
    const hasGpu = useHasGpu();
    if (!hasGpu) return <div className="draft-finish nodrag" data-ltx-tools="no-gpu">{NO_GPU_LINE}</div>;
    return (
        <span className="nodrag" data-ltx-tools="" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm">LTX tools ▾</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" collisionPadding={8} style={{ maxHeight: 'var(--radix-dropdown-menu-content-available-height)', overflowY: 'auto' }}>
                    <Rows clipId={clipId} take={take} settings={settings} />
                </DropdownMenuContent>
            </DropdownMenu>
        </span>
    );
}

export default LtxToolsButton;
