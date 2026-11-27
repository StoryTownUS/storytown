/* ═══════════════════════════════════════════════════════════════
   BrainPicker — LLM provider/model selector
   
   A compact dropdown pill for selecting which LLM brain to use.
   Grammar matches the Muybridge engine pill:
   - Shows current brain (e.g. "Claude Sonnet" or "Auto")
   - Dropdown lists reachable LLM models grouped by provider
   - Unreachable providers greyed with "needs X key"
   - wireVerified:false → "Beta" tag
   - "Auto" default follows the priority table
   - Writes provider:model via setSelectedBrain()
   
   Mount points: Develop chat, AD bar, Write trigger
   
   Step 6: Reads from manifest registry — no hardcoded provider lists.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState, useRef, useEffect, useCallback, useMemo, useSyncExternalStore } from 'react';
import { CircleDollarSign } from 'lucide-react';
import { getProviderConfig } from '@/lib/providerStore';
import { getSelectedBrain, setSelectedBrain } from '@/lib/llm/llm-keys-client';
import { currentBrain as brainNow } from '@/lib/studio-bridge/retired-models';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { brainName } from '@/lib/llm/brain-name';

/** Another tab changed the saved brain → read it again. */
function subscribeBrain(changed: () => void): () => void {
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
}

// fal brain: cost icon (owner 2026-11-03) — exact hover/title text, never reworded.
const FAL_COST_TITLE = 'Costs more per message. A direct key (OpenAI, Anthropic, Google) or OpenRouter is cheaper.';

// OR-4 (owner 2026-11-13): a model that can't use the app's tools is greyed with this one plain line — never hidden,
// never a default. Exact words; the lock test pins them.
export const NO_TOOLS_HINT = "Can't use the app's tools — chat only.";

// ─── Brain Option ───

interface BrainOption {
    id: string;          // e.g. "anthropic:claude-sonnet-4-6"
    provider: string;    // e.g. "Anthropic"
    model: string;       // e.g. "claude-sonnet-4-6"
    label: string;       // e.g. "Claude Sonnet 4.6"
    available: boolean;
    /** The user's key bag holds this maker's key — the "can run now" split (owner 2026-11-16). */
    hasKey: boolean;
    keyHint?: string;    // e.g. "needs Anthropic key"
    isBeta?: boolean;    // wireVerified === false
    /** Plain secondary route text, same convention as the image picker
     *  (e.g. "via fal.ai", "Direct · OpenAI") — never a badge/box. */
    route?: string;
    /** fal brain: cost icon (owner 2026-11-03) — true when route === 'via fal.ai'. */
    viaFal?: boolean;
}

interface BrainGroup {
    provider: string;
    color: string;
    options: BrainOption[];
    /** t_18de244f (owner, brain menu wording): the via-fal group carries one
     *  short cost note under its header — plain text, no badge. */
    note?: string;
}

// t_18de244f (owner, brain menu wording): plain secondary route text per option —
// same convention as the image picker's route labels (no boxes/badges).
// "via fal.ai" for anything served through fal; "Direct · <maker>" otherwise
// (local/Ollama carries no route suffix — it's already labeled "Local").
export function routeFor(envVar: string, organization: string, manifestId: string): string | undefined {
    if (envVar === 'FAL_KEY') return 'via fal.ai';
    if (manifestId === 'ollama-llm') return undefined;
    return `Direct · ${organization}`;
}

// ─── Component ───

interface BrainPickerProps {
    /** Compact mode — smaller pill for inline use */
    compact?: boolean;
    /** CSS class for positioning */
    className?: string;
}

export default function BrainPicker({ compact, className }: BrainPickerProps) {
    const [open, setOpen] = useState(false);
    // G-31: the brain is read from the saved pick on EVERY render (the same `getSelectedBrain()` each AD call reads) —
    // never a copy kept from mount (live: "Gemini 3.6 Flash" shown while every call went to Inkling 2 Small).
    // useSyncExternalStore: no hydration mismatch (server snapshot = Auto); `storage` = another tab changed it.
    const saved = useSyncExternalStore(subscribeBrain, () => getSelectedBrain(), () => undefined);
    // RETIRED-MODELS-SWAP: a saved brain its maker retired opens on the replacement and SAYS so (never silently).
    const { brain, note: retiredNote } = brainNow(saved); // the resolvers run the same replacement (llmClient / llm-resolver)
    const [, repaint] = useState(0);
    const ref = useRef<HTMLDivElement>(null);

    // Close on outside click
    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    // Build options from manifest registry — single source of truth
    // §2: Memoized so this work doesn't re-run on every render (opens, closes, etc.)
    const config = typeof window !== 'undefined' ? getProviderConfig() : {};
    const groups: BrainGroup[] = useMemo(() => {
        const llmManifests = PROVIDERS
            .filter(m => m.capabilities.includes('llm-chat'))
            .sort((a, b) => a.priority - b.priority);

        // Group by organization
        const orgMap = new Map<string, typeof llmManifests>();
        for (const m of llmManifests) {
            const org = m.organization;
            if (!orgMap.has(org)) orgMap.set(org, []);
            orgMap.get(org)!.push(m);
        }

        return Array.from(orgMap.entries()).map(([org, manifests]) => {
            const color = manifests[0].brandColor || 'var(--text-muted)';
            const options: BrainOption[] = [];

            for (const m of manifests) {
                const hasKey = !!(config as Record<string, unknown>)[m.auth.clientField];
                const providerId = m.id.replace(/-llm$/, '');
                const route = routeFor(m.auth.envVar, m.organization, m.id);

                for (const model of m.models) {
                    const tools = model.toolCalling !== false;
                    options.push({
                        id: `${providerId}:${model.id}`,
                        provider: org,
                        model: model.id,
                        label: model.name,
                        available: hasKey && tools,
                        hasKey,
                        keyHint: !hasKey ? `add ${/^[AEIOU]/i.test(org) ? 'an' : 'a'} ${org} key` // GRAYED-MENUS: grayed, never hidden, with what unlocks it
                            : tools ? undefined : NO_TOOLS_HINT,
                        isBeta: !m.wireVerified,
                        route,
                        viaFal: route === 'via fal.ai',
                    });
                }
            }

            // t_18de244f (owner, brain menu wording): the via-fal group gets one
            // short cost note — plain text under the group header, no badge.
            const note = manifests.some(m => m.auth.envVar === 'FAL_KEY')
                ? "Costs more per use than the maker's own key — add an Anthropic / OpenAI / Google key in Settings to pay less."
                : undefined;

            return { provider: org, color, options, note };
        });
    }, [config]);

    // Owner 2026-11-16: what the user's keys can run goes on top (all makers), then "Needs a key".
    // Same `hasKey` the rows already use; maker + model order kept inside each part. Chat-only rows stay in their group.
    const [runnable, needsKey] = useMemo(() => {
        const part = (want: boolean) => groups
            .map(g => ({ ...g, options: g.options.filter(o => o.hasKey === want) }))
            .filter(g => g.options.length > 0);
        return [part(true), part(false)];
    }, [groups]);

    const activeRef = useRef<HTMLButtonElement>(null);
    // The chosen model is always visible on open.
    useEffect(() => {
        if (open) activeRef.current?.scrollIntoView?.({ block: 'nearest' });
    }, [open]);

    const allOptions = useMemo(() => groups.flatMap(g => g.options), [groups]);
    const currentBrain = allOptions.find(o => o.id === brain);
    const currentLabel = brainName(brain); // G-31: a brain with no row shows its real id, never another model's name
    const currentColor = currentBrain
        ? groups.find(g => g.options.includes(currentBrain))?.color || 'var(--text-muted)'
        : 'var(--text-muted)';

    const handleSelect = useCallback((id: string | undefined) => {
        setSelectedBrain(id);
        repaint((n) => n + 1);
        setOpen(false);
    }, []);

    const renderGroup = (group: BrainGroup, keyPart: string) => (
        <div key={`${keyPart}-${group.provider}`} className="brain-picker__group">
            <span className="brain-picker__group-label">{group.provider}</span>
            {group.note && (
                <span className="brain-picker__group-note">{group.note}</span>
            )}
            {group.options.map(opt => (
                <button
                    key={opt.id} ref={brain === opt.id ? activeRef : undefined} type="button" role="option" aria-selected={brain === opt.id}
                    className={`brain-picker__option ${brain === opt.id ? 'brain-picker__option--active' : ''} ${!opt.available ? 'brain-picker__option--disabled' : ''}`}
                    onClick={() => { if (opt.available) handleSelect(opt.id); }}
                    disabled={!opt.available}
                >
                    <span
                        className="brain-picker__option-dot"
                        style={{ backgroundColor: opt.available ? group.color : 'var(--border-subtle)' }}
                    />
                    <span className="brain-picker__option-label">
                        {opt.label}
                        {opt.isBeta && (
                            <span className="brain-picker__beta-tag">Beta</span>
                        )}
                        {opt.route && (
                            <span className="brain-picker__option-route"> — {opt.route}</span>
                        )}
                        {opt.viaFal && (
                            <span className="brain-picker__cost-icon-wrap" title={FAL_COST_TITLE}>
                                <CircleDollarSign
                                    className="brain-picker__cost-icon"
                                    size={12}
                                    aria-label="Costs more per message"
                                />
                            </span>
                        )}
                    </span>
                    {opt.keyHint && (
                        <span className="brain-picker__option-hint">{opt.keyHint}</span>
                    )}
                </button>
            ))}
        </div>
    );

    return (
        <div ref={ref} className={`brain-picker ${compact ? 'brain-picker--compact' : ''} ${className || ''}`}>
            {/* ─── Trigger Pill ─── */}
            <button
                className="brain-picker__trigger"
                onClick={() => setOpen(!open)}
                title={retiredNote ?? 'Select LLM brain'}
                type="button"
            >
                <span
                    className="brain-picker__dot"
                    style={{ backgroundColor: brain ? currentColor : 'var(--text-muted)' }}
                />
                <span className="brain-picker__label">{currentLabel}</span>
                <svg
                    className="brain-picker__chevron"
                    width="10" height="10" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" strokeWidth="2"
                    strokeLinecap="round"
                    style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
                >
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>

            {/* ─── Dropdown ─── */}
            {open && (
                <div className="brain-picker__dropdown st-ctx" role="listbox" aria-label="Brain">
                    {retiredNote && <span className="brain-picker__group-note" role="note">{retiredNote}</span>}
                    {/* Auto option */}
                    <button
                        type="button" role="option" aria-selected={!brain}
                        className={`brain-picker__option brain-picker__option--auto ${!brain ? 'brain-picker__option--active' : ''}`}
                        onClick={() => handleSelect(undefined)}
                    >
                        <span className="brain-picker__option-dot" style={{ backgroundColor: 'var(--text-muted)' }} />
                        <span className="brain-picker__option-label">Auto</span>
                        <span className="brain-picker__option-hint">Best available</span>
                    </button>

                    <div className="brain-picker__divider" />

                    {runnable.map(g => renderGroup(g, 'run'))}
                    {needsKey.length > 0 && (
                        <>
                            <div className="brain-picker__divider" />
                            <span className="brain-picker__group-label">Needs a key</span>
                            {needsKey.map(g => renderGroup(g, 'key'))}
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
