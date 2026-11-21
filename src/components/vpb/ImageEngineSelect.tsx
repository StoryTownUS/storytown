'use client';

/* ═══════════════════════════════════════════════════════════════
   ImageEngineSelect — the ONE model picker, used in both the image
   editor top bar (ImageEditLightbox.tsx) and the storyboard
   (VpbHeader.tsx top bar + VpbShotCard.tsx settings line).

   Alejandro (2026-10-11): "the model … needs to be the same thing
   everywhere … connected to the Studio Bridge, sending the user's key
   to the correct models … just one place, even if seen in different
   places."

   Source of truth for WHICH models are offered: getEditorProviderOptions
   (Studio-Bridge registry + the user's BYOK keys) — never a hand-rolled
   list. Source of truth for the CHOSEN model: useImageEngine
   (byCapability[capability]), shared verbatim with the image editor.
   Default when nothing stored or the stored id isn't offered = the
   option flagged isDefault, else the first option.

   Job 27 (owner, 2026-11-01): "copy the animation from the Muybridge File
   menu, the same way it behaves." It used to be a Radix Select: the list
   jumped so the picked row sat over the button and auto-scrolled when the
   mouse moved up. Now it is a Radix DropdownMenu (ImageModelMenu below) that
   opens straight DOWN under its button like the LTX/Muybridge File menu
   (vendor/ltx-editor/frontend/components/MenuBar.tsx — styling copied, not
   imported): instant open/close, File-menu row height + hover, a line
   between route groups (Local · Direct · via fal.ai), a check on the picked
   one. Still Radix — no native <select>, no hand-rolled div (house law).
   ═══════════════════════════════════════════════════════════════ */

import * as React from 'react';
import { DropdownMenu as DM } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { getEditorProviderOptions, encodeEnginePick, resolveEnginePick, type EditorProviderOption } from '@/components/image-editor-providers';
import type { Capability } from '@/lib/studio-bridge/types';
import { engineMenu, type EngineMenuEntry } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { CAPABILITY_TO_JOB } from '@/lib/menu-models';
import { useImageEngine } from '@/stores/image-engine-store';

export interface ImageEngineSelectProps {
    capability: Capability;
    /** Compact rendering — smaller trigger, model name only (no "Model ·" key label). */
    compact?: boolean;
    className?: string;
}

/** Outside React (e.g. at Generate time): the option the picker is showing right now. */
export function resolveImageEngine(capability: Capability): EditorProviderOption | undefined {
    const options = getEditorProviderOptions(capability);
    const storedId = useImageEngine.getState().byCapability[capability];
    return resolveEnginePick(options, storedId);
}

/** Resolve the effective chosen option for a capability: stored id (if still
 *  offered) → the default option → the first option → undefined (none available). */
export function useImageEngineSelection(capability: Capability): {
    options: EditorProviderOption[];
    selectedProviderId: string;
    selectedEngine: EditorProviderOption | undefined;
    pickEngine: (providerId: string) => void;
} {
    const byCapability = useImageEngine(s => s.byCapability);
    // Recomputed per render so a key added in Settings surfaces without remount.
    const options = React.useMemo(() => getEditorProviderOptions(capability), [capability]);
    const storedId = byCapability[capability];
    const selectedEngine = resolveEnginePick(options, storedId);
    const selectedProviderId = selectedEngine?.providerId || '';
    const pickEngine = React.useCallback((providerId: string) => {
        // `providerId` here is actually the menu's value — the ENCODED "providerId|modelId"
        // pick (encodeEnginePick, see ImageModelMenu) — stored verbatim so Nano Banana 2 vs Pro
        // resolve to the exact model chosen, not just the shared Google provider.
        useImageEngine.getState().setEngine(capability, providerId);
    }, [capability]);
    return { options, selectedProviderId, selectedEngine, pickEngine };
}

/** Route group for the separators: every local route is one group ("Local"), the rest by route
 *  label ("Direct · Google", "via fal.ai", …). Order = first appearance in the option list. */
export function groupEngineOptions(options: EditorProviderOption[]): EditorProviderOption[][] {
    const groups: EditorProviderOption[][] = [];
    const at = new Map<string, number>();
    for (const o of options) {
        const key = (o.route || '').startsWith('Local') ? 'Local' : (o.route || '');
        if (!at.has(key)) { at.set(key, groups.length); groups.push([]); }
        groups[at.get(key)!].push(o);
    }
    return groups;
}

export interface ImageModelMenuProps {
    options: EditorProviderOption[];
    /** The option shown as picked (gets the check mark). */
    selected: EditorProviderOption | undefined;
    /** Receives the ENCODED pick ("providerId|modelId") — store it verbatim (useImageEngine.setEngine). */
    onPick: (pick: string) => void;
    triggerClassName?: string;
    ariaLabel?: string;
    /** The trigger's label content (Model key, model name, route…). */
    children: React.ReactNode;
    /** GRAYED-MENUS lock: the job's capability — every grid model for it that these keys can't reach is listed
     *  under the runnable ones, grayed (not selectable) with what unlocks it. */
    capability?: Capability;
}

/** GRAYED-MENUS lock (owner 2026-11-11): the grid's cells for this capability that the menu's options don't
 *  already offer and these keys can't reach — shown grayed with their unlock line, never hidden. */
export function lockedImageEngines(capability: Capability | undefined, options: readonly EditorProviderOption[]): EngineMenuEntry[] {
    const job = capability ? CAPABILITY_TO_JOB[capability] : null;
    if (!job) return [];
    const shown = new Set(options.map((o) => `${o.providerId}|${o.modelId}`));
    return engineMenu(job, browserTruthContext()).filter((e) => e.disabled && !shown.has(e.id));
}

/** Same trigger chrome the Radix Select trigger had (ui/select selectTriggerVariants), so every
 *  call site's .iel-engine-trigger CSS keeps applying unchanged. */
const TRIGGER_BASE = 'border-border flex h-7 w-auto cursor-pointer items-center justify-between gap-1 rounded-md border bg-accent px-2.5 text-sm whitespace-nowrap focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1';

/** The ONE model menu look — a File-menu-style dropdown that opens straight DOWN under its button
 *  (side=bottom, align=start, no flip, no item-aligned jump). Shared by ImageEngineSelect (scene
 *  banner, shot card, Muybridge) and the image editor's top bar. */
export function ImageModelMenu({ options, selected, onPick, triggerClassName, ariaLabel = 'Image model', children, capability }: ImageModelMenuProps) {
    const value = selected ? encodeEnginePick(selected) : '';
    const groups = groupEngineOptions(options);
    const locked = React.useMemo(() => lockedImageEngines(capability, options), [capability, options]);
    return (
        <DM.Root modal={false}>
            <DM.Trigger asChild>
                <button type="button" className={`${TRIGGER_BASE} iel-engine-trigger iel-model-menu-trigger ${triggerClassName || ''}`} aria-label={ariaLabel}>
                    <div className="flex items-center gap-1.5">{children}</div>
                    <ChevronDown className="size-4 iel-model-menu-chev" aria-hidden />
                </button>
            </DM.Trigger>
            <DM.Portal>
                <DM.Content
                    className="iel-engine-content iel-model-menu"
                    data-menu-style="file-menu"
                    side="bottom"
                    align="start"
                    sideOffset={0}
                    avoidCollisions={false}
                    onCloseAutoFocus={(e) => e.preventDefault()}
                >
                    <DM.RadioGroup value={value} onValueChange={onPick}>
                        {groups.map((g, gi) => (
                            <React.Fragment key={`g${gi}`}>
                                {gi > 0 && <DM.Separator className="iel-model-menu-sep" />}
                                {g.map(o => (
                                    <DM.RadioItem key={`${o.providerId}:${o.modelId}`} value={encodeEnginePick(o)} className="iel-model-menu-item">
                                        <span className="iel-model-menu-check">
                                            <DM.ItemIndicator><Check size={13} /></DM.ItemIndicator>
                                        </span>
                                        <span className="iel-engine-model">{o.modelName}</span>
                                        <span className="iel-engine-route">{o.route}{o.maxRes ? ` · up to ${o.maxRes}` : ''}{o.untested ? ' · Not yet test-run on StoryTown' : ''}</span>
                                    </DM.RadioItem>
                                ))}
                            </React.Fragment>
                        ))}
                        {locked.length > 0 && <DM.Separator className="iel-model-menu-sep" />}
                        {locked.map(e => (
                            <DM.RadioItem key={e.id} value={`locked:${e.id}`} disabled className="iel-model-menu-item" data-locked style={{ opacity: 0.45 }} title={e.engine.truth.reason}>
                                <span className="iel-model-menu-check" />
                                <span className="iel-engine-model">{e.engine.name}</span>
                                <span className="iel-engine-route">{e.engine.doorName} · {e.unlock}</span>
                            </DM.RadioItem>
                        ))}
                    </DM.RadioGroup>
                </DM.Content>
            </DM.Portal>
        </DM.Root>
    );
}

export default function ImageEngineSelect({ capability, compact, className }: ImageEngineSelectProps) {
    const { options, selectedEngine, pickEngine } = useImageEngineSelection(capability);

    if (options.length === 0) {
        return <span className="iel-engine-empty" title="No verified model for this tool yet">No model yet</span>;
    }

    return (
        <ImageModelMenu options={options} selected={selectedEngine} onPick={pickEngine} triggerClassName={className} capability={capability}>
            {!compact && <span className="iel-engine-k">Model</span>}
            <span className="iel-engine-val">
                <span className="iel-engine-model">{selectedEngine?.modelName || 'Model'}</span>
                {!compact && selectedEngine?.route && <span className="iel-engine-route">{selectedEngine.route}{selectedEngine.untested ? ' · Not yet test-run on StoryTown' : ''}</span>}
            </span>
        </ImageModelMenu>
    );
}
