'use client';

/* ═══════════════════════════════════════════════════════════════
   STEP 2b — THE script right-click menu, ONE component for Write and Coverage:
     Copy · Paste · Mark as ▸ (the breakdown categories) · Story day… · Remove <mark> · Clear lost marks · Create Shot ▸
   The page hands in its trigger (children) and its handlers; the handlers call the shared actions
   (script-menu-actions.ts) so a mark / shot made from either page is the same item.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import {
    ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuSeparator,
    ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent,
} from '@/components/ui/context-menu';
import { BREAKDOWN_CATEGORIES, BREAKDOWN_LABEL, markText, type BreakdownCategory, type BreakdownMark } from '@/lib/script-breakdown';
import type { Framing } from '@/lib/schema';

export interface ScriptMenuSize { id: string; label: string; framing: Framing }

interface Props {
    /** The trigger: one real DOM box (Radix attaches onContextMenu/ref to it). */
    children: React.ReactElement;
    onOpenChange?: (open: boolean) => void;
    /** Words are selected (Mark as / Create Shot need them). */
    hasTextSelected: boolean;
    onCopy: () => void;
    onPaste: () => void;
    /** Coverage's script is read-only: Paste shows but is off, with why. */
    pasteDisabledReason?: string;
    onMark: (category: BreakdownCategory) => void;
    /** Story day is set on a scene heading only. */
    storyDayEnabled: boolean;
    onStoryDay: () => void;
    marksUnderCursor: BreakdownMark[];
    onRemoveMark: (id: string) => void;
    lostCount: number;
    onClearLost: () => void;
    sizes: readonly ScriptMenuSize[];
    onCreateShot: (framing: Framing) => void;
    /** t_8ca711a6 (Coverage only): "This is the turn" on the line under the cursor. Omit = no item (Write). */
    turn?: { isTurn: boolean; disabledReason?: string; onSet: () => void; onClear: () => void };
    /** Step 3 (Coverage): off while the technical script shows — it has its own line menu. */
    disabled?: boolean;
}

export default function ScriptContextMenu(p: Props) {
    return (
        <ContextMenu onOpenChange={p.onOpenChange}>
            <ContextMenuTrigger asChild disabled={p.disabled}>{p.children}</ContextMenuTrigger>
            <ContextMenuContent className="w-48" data-script-menu="">
                <ContextMenuItem onSelect={p.onCopy}>Copy</ContextMenuItem>
                <ContextMenuItem onSelect={p.onPaste} disabled={!!p.pasteDisabledReason} title={p.pasteDisabledReason}>Paste</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuSub>
                    <ContextMenuSubTrigger disabled={!p.hasTextSelected}>Mark as</ContextMenuSubTrigger>
                    <ContextMenuSubContent className="w-56">
                        {BREAKDOWN_CATEGORIES.map((c) => (
                            <ContextMenuItem key={c.id} onSelect={() => p.onMark(c.id)} title={c.hint}>
                                <span className={`st-bd-swatch st-bd-swatch--${c.id}`} aria-hidden />
                                {c.label}
                            </ContextMenuItem>
                        ))}
                    </ContextMenuSubContent>
                </ContextMenuSub>
                <ContextMenuItem
                    disabled={!p.storyDayEnabled}
                    onSelect={p.onStoryDay}
                    title="The day in the story this scene happens on (Day 1, Day -15, Flashback…) — for wardrobe and makeup continuity"
                >
                    Story day…
                </ContextMenuItem>
                {p.turn && (p.turn.isTurn ? (
                    <ContextMenuItem onSelect={p.turn.onClear} data-script-menu-turn="">Not the turn</ContextMenuItem>
                ) : (
                    <ContextMenuItem disabled={!!p.turn.disabledReason} onSelect={p.turn.onSet} title={p.turn.disabledReason
                        ?? 'The line where the scene turns — "Cover this scene" puts its turn shots here'} data-script-menu-turn="">
                        This is the turn
                    </ContextMenuItem>
                ))}
                {p.marksUnderCursor.map((m) => (
                    <ContextMenuItem key={m.id} onSelect={() => p.onRemoveMark(m.id)}>
                        Remove {BREAKDOWN_LABEL[m.category]} “{markText(m).slice(0, 24)}”
                    </ContextMenuItem>
                ))}
                {p.lostCount > 0 && (
                    <ContextMenuItem onSelect={p.onClearLost}>
                        Clear {p.lostCount} mark{p.lostCount === 1 ? '' : 's'} that lost their words
                    </ContextMenuItem>
                )}
                <ContextMenuSub>
                    <ContextMenuSubTrigger disabled={!p.hasTextSelected}>Create Shot</ContextMenuSubTrigger>
                    <ContextMenuSubContent className="w-56">
                        {p.sizes.map((s) => (
                            <ContextMenuItem key={s.id} onSelect={() => p.onCreateShot(s.framing)}>{s.label}</ContextMenuItem>
                        ))}
                    </ContextMenuSubContent>
                </ContextMenuSub>
            </ContextMenuContent>
        </ContextMenu>
    );
}
