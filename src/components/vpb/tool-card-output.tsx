'use client';

import React from 'react';
import type { ToolCardGroup, ToolCardRow } from './ToolCardShell';
import {
    MAKER_DEFAULT, applyOutputPick, currentPick, isProRes, outputSummary, proResNote,
    type OutputField, type OutputPick, type OutputPlan,
} from './tool-output';

import { StSelect } from '@/components/ui/select';
/* ═══════════════════════════════════════════════════════════════
   toolOutputGroup — TOOLS-B8: the folded OUTPUT section (a `ToolCardGroup` for the
   shared `ToolCardShell`). Rows: Format / Quality / Tier (only when the maker names
   tiers) / Size (real pixels) / Price (the Bridge's own quote) / the ProRes note.
   Options the engine can't do are DISABLED <option>s "<label> — not offered by
   <engine>" (never hidden); `applyOutputPick` refuses them too, so a forced pick of
   a greyed option writes nothing. The plan + rules live in `tool-output.ts`.
   ═══════════════════════════════════════════════════════════════ */

export interface ToolOutputGroupArgs {
    plan: OutputPlan;
    settings: Record<string, unknown>;
    /** Write the card's whole new `settings`. */
    onSettings(next: Record<string, unknown>): void;
    /** The card's own Size row (finishing cards' real-pixel picker) — replaces the plan's sizes. */
    sizeRow?: ToolCardRow;
    /** Real pixels shown for Size in the summary + used for the ProRes note; null = unknown. */
    size: { w: number; h: number } | null;
    /** Words for an unknown size (e.g. "same as the clip in"). */
    sizeText?: string;
    /** TOPAZ-TRIO: the engine's words when it can't make the exact picked size (cardSizeNote) — a Note row. */
    sizeNote?: string | null;
}

function OutputSelect({ field, label, picks, plan, settings, onSettings }: {
    field: OutputField; label: string; picks: OutputPick[]; plan: OutputPlan;
    settings: Record<string, unknown>; onSettings(next: Record<string, unknown>): void;
}) {
    const cur = currentPick(plan, settings, field);
    const anyOffered = picks.some(p => p.offered);
    return (
        <StSelect variant="text"
            aria-label={label} data-tc-output={field}
            value={cur?.id ?? MAKER_DEFAULT}
            onChange={e => {
                const next = applyOutputPick(plan, settings, field, e.target.value);
                if (next) onSettings(next);
            }}
        >
            <option value={MAKER_DEFAULT}>{anyOffered ? 'Maker default' : `— (${picks[0]?.why ?? `not offered by ${plan.engineName}`})`}</option>
            {picks.map(p => (
                <option key={p.id} value={p.id} disabled={!p.offered} title={p.why}>{p.label}</option>  /* a greyed row shows its reason as a second line */
            ))}
        </StSelect>
    );
}

export function toolOutputGroup(a: ToolOutputGroupArgs): ToolCardGroup {
    const { plan, settings, onSettings } = a;
    const rows: ToolCardRow[] = [
        { key: 'output-format', label: 'Format', value: <OutputSelect field="format" label="Format" picks={plan.formats} plan={plan} settings={settings} onSettings={onSettings} /> },
        { key: 'output-quality', label: 'Quality', value: <OutputSelect field="quality" label="Quality" picks={plan.quality} plan={plan} settings={settings} onSettings={onSettings} /> },
    ];
    if (plan.tiers.length) {
        rows.push({ key: 'output-tier', label: 'Tier', value: <OutputSelect field="tier" label="Tier" picks={plan.tiers} plan={plan} settings={settings} onSettings={onSettings} /> });
    }
    let sizeLabel: string;
    if (a.sizeRow) {
        rows.push(a.sizeRow);
        sizeLabel = a.size ? `${a.size.w} × ${a.size.h}` : (a.sizeText ?? '—');
    } else if (plan.sizes.length) {
        // The engine's own published sizes, real pixels (the card has no size pick of its own).
        const words = plan.sizes.map(s => s.label).join(' / ');
        rows.push({ key: 'output-size', label: 'Size', value: words });
        sizeLabel = a.sizeText ?? words;
    } else {
        sizeLabel = a.size ? `${a.size.w} × ${a.size.h}` : (a.sizeText ?? 'same as the clip in');
        rows.push({ key: 'output-size', label: 'Size', value: sizeLabel });
    }
    if (a.sizeNote) rows.push({ key: 'output-size-note', label: 'Note', value: <span className="tool-card__note" data-tc-output="size-note">{a.sizeNote}</span> });
    // NO-PRICES lock (owner 2026-11-11): no Price row on a tool card — Usage records what a run cost.
    const fmt = currentPick(plan, settings, 'format');
    if (isProRes(fmt)) {
        rows.push({ key: 'output-note', label: 'Note', value: <span className="tool-card__note" data-tc-output="note">{proResNote(a.size)}</span> });
    }
    return { heading: 'Output', rows, summary: outputSummary(plan, settings, sizeLabel) };
}
