'use client';
/* FINISH vs UPSCALE rows (owner GO 2026-12-08 mockups) — the "Finish…" and "Upscale…" rows of the Finishing tools group,
   each opening IN PLACE (the menus' own pattern: a fly-out inside a scrolling menu gets clipped). The timeline clip
   menu, the shot card's menu and the Properties Tools tab pass their OWN row look (`item` / `head` / `note`) — no new
   styles; the data comes from finish-choices (`finishMenu`, `upscaleMenu`) and every click goes through ONE door
   (`runFinish` → the runner's upscale4k; `addUpscaleCard`). */
import React from 'react';
import { useToastStore } from '@/stores/toast-store';
import { appToast } from '@/hooks/use-app-toast';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { upscaleMenu, addUpscaleCard, runFinish, UPSCALE_NOTE, type FinishMenu, type ClipFacts } from './finish-choices';

export interface RowLook {
    item: (p: { key: string; label: string; side?: string; hint: string; disabled?: boolean; onClick: () => void }) => React.ReactNode;
    head: (text: string) => React.ReactNode;
    note: (text: string, key?: string) => React.ReactNode;
}

/** "Finish…" — one row; open = FINISH WITH <model>, the plain line, the model's sizes, the draft / limits line. */
export function FinishRows({ menu, segmentId, disabled, close, look, toolName = 'Finish…', hint, open: openProp, onOpen }: { menu: FinishMenu; segmentId: string; disabled?: boolean; close?: () => void; look: RowLook; toolName?: string; hint: string;
    /** Controlled open (the shot panel's footer Finish… opens it); absent = the row keeps its own. */
    open?: boolean; onOpen?: (open: boolean) => void }) {
    const [own, setOwn] = React.useState(false);
    const open = openProp ?? own;
    const setOpen = onOpen ?? setOwn;
    return <>
        {look.item({ key: 'finish', label: toolName, side: open ? '⌄' : '›', hint, disabled, onClick: () => setOpen(!open) })}
        {open && <>
            {look.head(menu.header)}
            {look.note(menu.note, 'finish-note')}
            {menu.rows.map(c => look.item({ key: `finish-${c.label}`, label: c.label, side: c.side, hint: c.off ?? c.hint, disabled: disabled || !!c.off,
                onClick: () => { close?.(); runFinish(segmentId, c.target); } }))}
            {menu.foot && look.note(menu.foot, 'finish-foot')}
        </>}
    </>;
}

/** "Upscale…" — one row; open = UPSCALE, the plain line, the engines (grouped by door) with their top size (no prices — owner rule: cost only in Settings → Usage) per
 *  second; an engine opens its sizes; a size adds an Upscale card with that engine + size (nothing runs). */
export function UpscaleRows({ clipId, clip, aspect, disabled, close, look, toolName = 'Upscale…', hint }: { clipId?: string | null; clip?: ClipFacts; aspect: string; disabled?: boolean; close?: () => void; look: RowLook; toolName?: string; hint: string }) {
    const [open, setOpen] = React.useState(false);
    const [engine, setEngine] = React.useState('');
    const groups = React.useMemo(() => (open ? upscaleMenu({ aspect, clip, ctx: browserTruthContext() }) : []), [open, aspect, clip]);
    const pick = (id: string, w: number, h: number) => {
        close?.();
        const r = clipId ? addUpscaleCard(clipId, { engine: id, w, h }) : { ok: false as const, error: 'Make the shot first — a tool changes a finished clip.' };
        if (r.ok) useToastStore.getState().showToast(r.message, 'success');
        else appToast.error(`Upscale: ${r.error}`, undefined, 'clip menu');   // NO DEAD ROWS: a red toast + the error log
    };
    return <>
        {look.item({ key: 'upscale', label: toolName, side: open ? '⌄' : '›', hint, disabled, onClick: () => setOpen(!open) })}
        {open && <>
            {look.head('Upscale')}
            {look.note(UPSCALE_NOTE, 'upscale-note')}
            {groups.map(g => <React.Fragment key={g.title}>
                {look.head(g.title)}
                {g.engines.map(e => <React.Fragment key={e.id}>
                    {look.item({ key: e.id, label: `${e.name} · up to ${e.top}`, side: undefined, disabled: disabled || !!e.off,
                        hint: e.off ?? `${e.name} — up to ${e.top}. Pick a size: an Upscale card is added with it; nothing runs until Make it on the card.`,
                        onClick: () => setEngine(engine === e.id ? '' : e.id) })}
                    {engine === e.id && !e.off && e.sizes.map(z => look.item({ key: `${e.id}-${z.label}`, label: `  ${z.label}`, side: undefined, disabled,
                        hint: `Add an Upscale card: ${e.name} at ${z.label}. Nothing runs until Make it on the card.`, onClick: () => pick(e.id, z.w, z.h) }))}
                </React.Fragment>)}
            </React.Fragment>)}
        </>}
    </>;
}
