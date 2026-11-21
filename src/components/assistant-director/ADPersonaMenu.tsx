'use client';

/* AD-P2 · The AD chat header picker. The personality NAME in the header ("Pyotr · Assistant Director")
   is the button (no new icon); it opens a small list: the 4 personalities with their taglines, Plain AD,
   a divider, "Edit personalities…" (Settings → AD). Picking calls switchADPersonality — the SAME switch
   as Settings → AD and the AD's switchPersonality tool (one action, three doors, refusals too). On Free,
   the personalities the plan refuses carry a small "Pro" word; clicking one says why in plain words and
   opens Settings → Plan. Theme: the popover's own light/dark tokens (bg-popover, border, muted). */

import React, { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AD_PERSONA_PRESETS } from '@/lib/assistant-director/ad-persona-presets';
import {
    PLAIN_AD_ID, PLAIN_AD_LABEL, currentPersonalityId, personaLocked, switchADPersonality,
    usePersonaAccountStore, type PersonaSwitchResult,
} from '@/lib/assistant-director/ad-persona-switch';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useToastStore } from '@/stores/toast-store';
import type { SettingsTab } from '@/lib/settings-tabs';

/** Open Settings on one tab (the one-shot tab SettingsPanel reads on open, like the header's ₿ → Authorship). */
export function openSettingsOn(tab: SettingsTab): void {
    try { sessionStorage.setItem('storytown-settings-tab', tab); } catch { /* private mode: opens on the first tab */ }
    const ui = usePipelineUIStore.getState();
    if (ui.showSettings) {
        // Already open: close and reopen so it lands on the asked tab.
        ui.setShowSettings(false);
        setTimeout(() => usePipelineUIStore.getState().setShowSettings(true), 0);
    } else {
        ui.setShowSettings(true);
    }
}

/** What a door does with the switch's answer: a refusal is SAID (toast) and, for Pro, opens Settings → Plan.
 *  Shared by the header picker and Settings → AD, so the refusal looks the same on both. */
export function showSwitchOutcome(r: PersonaSwitchResult): void {
    const toast = useToastStore.getState().showToast;
    if (!r.ok) {
        toast(r.reason, 'error');
        if (r.needsPro) openSettingsOn('plan');
        return;
    }
    if (r.saveProblem) toast(r.saveProblem, 'error');
}

/** The header door: pick one → the shared switch → the outcome. */
export async function pickPersonaFromHeader(id: string): Promise<PersonaSwitchResult> {
    const r = await switchADPersonality(id);
    showSwitchOutcome(r);
    return r;
}

export interface PersonaRow { id: string; label: string; tagline: string; locked: boolean; on: boolean }

/** The rows of the list, in order: the 4 personalities, then Plain AD. */
export function personaRows(currentId: string, locked: (id: string) => boolean): PersonaRow[] {
    return [
        ...AD_PERSONA_PRESETS.map((p) => ({ id: p.id, label: p.label, tagline: p.tagline, locked: locked(p.id), on: currentId === p.id })),
        { id: PLAIN_AD_ID, label: PLAIN_AD_LABEL, tagline: 'Plain words, no character', locked: false, on: currentId === PLAIN_AD_ID },
    ];
}

const rowStyle = (on: boolean): React.CSSProperties => ({
    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, width: '100%',
    textAlign: 'left', padding: '6px 8px', borderRadius: 6, cursor: 'pointer', border: 'none',
    background: on ? 'color-mix(in srgb, var(--accent, #f97316) 12%, transparent)' : 'transparent',
    color: 'inherit',
});
const proWord: React.CSSProperties = {
    fontSize: 10, fontWeight: 600, marginLeft: 6, padding: '0 5px', borderRadius: 4,
    border: '1px solid var(--border)', color: 'var(--muted-foreground, #8b909a)',
};

/** The list itself (pure: renders headless, the tests read it). */
export function ADPersonaMenuList({ rows, onPick, onEdit }: {
    rows: PersonaRow[]; onPick: (id: string) => void; onEdit: () => void;
}) {
    return (
        <div role="menu" aria-label="AD personality" data-testid="ad-persona-menu" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {rows.map((r) => (
                <button key={r.id} type="button" role="menuitemradio" aria-checked={r.on} data-persona={r.id}
                    style={rowStyle(r.on)} onClick={() => onPick(r.id)}
                    title={r.locked ? 'Switching AD personalities is part of Pro' : undefined}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: r.on ? 'var(--accent, #f97316)' : undefined }}>
                        {r.label}{r.locked && <span style={proWord} data-testid="persona-pro">Pro</span>}
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--muted-foreground, #8b909a)', lineHeight: 1.35 }}>{r.tagline}</span>
                </button>
            ))}
            <div role="separator" style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
            <button type="button" role="menuitem" data-persona="edit" style={rowStyle(false)} onClick={onEdit}>
                <span style={{ fontSize: 13 }}>Edit personalities…</span>
            </button>
        </div>
    );
}

/** The header's name + "· Assistant Director", as the button that opens the list. */
export function ADPersonaHeaderButton({ name }: { name: string }) {
    const [open, setOpen] = useState(false);
    // Re-render when the personality or the account (plan, pick) changes.
    useADSettingsStore((s) => s.personalityNotes);
    usePersonaAccountStore((s) => s.account);
    const rows = personaRows(currentPersonalityId(), personaLocked);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button" className="ad-head-persona" aria-label={`${name}, Assistant Director. Change the AD personality`}
                    onMouseDown={(e) => e.stopPropagation()}
                    style={{ display: 'inline-flex', alignItems: 'baseline', gap: 4, background: 'transparent', border: 'none', padding: 0, color: 'inherit', cursor: 'pointer', font: 'inherit' }}>
                    <span className="ad-head-name">{name}</span>
                    <span className="ad-head-role">· Assistant Director</span>
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="z-[400] w-72 p-1.5" onMouseDown={(e) => e.stopPropagation()}>
                <ADPersonaMenuList rows={rows}
                    onPick={(id) => { setOpen(false); void pickPersonaFromHeader(id); }}
                    onEdit={() => { setOpen(false); openSettingsOn('ad'); }} />
            </PopoverContent>
        </Popover>
    );
}
