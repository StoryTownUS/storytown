/**
 * MuybridgeModifierNode.tsx
 *
 * Roster Swap — the unified Modifier shell.
 *
 * One React Flow node component that renders ANY modifier tool from the
 * tool-manifest.ts catalog. The dropdown is driven by the manifest,
 * filtered by the attached card's type (still vs clip).
 *
 * HARD RULES:
 *  - Handle IDs are FROZEN per I/O family so saved wiring never breaks.
 *  - Switching tools swaps the body in place (no delete-and-re-add).
 *  - No emojis — SVG icons only (TOOL_ICONS from modifier-icons.tsx).
 *  - Old saved nodes with `modifierKind` are migrated via LEGACY_KIND_TO_TOOL.
 */

'use client';

import { withLightBox, CARD_W } from './card/light-box';

import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { memo, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { getProviderConfig } from '@/lib/providerStore';
import { appToast } from '@/hooks/use-app-toast';
import { createPortal } from 'react-dom';
import { Handle, Position, useStore, type NodeProps } from '@xyflow/react';
import { useProjectStore } from '@/stores/project-store';
import { applyCables, cablesInto, wiredBibleIds, CABLE_IN, type CableRef } from './canvas-cables';
import { NoPictureHold } from '@/components/bible/MakeItsPicture';
import {
    PromptBody,
    EmotionBody,
    TransitionBody,
    ReframeBody,
    FxBody,
} from './ModifierBodies';
import { ImageEditor } from '@/components/ImageEditor';
import { TOOL_ICONS } from './modifier-icons';
import { TOOLS, TOOL_BY_KEY, LEGACY_KIND_TO_TOOL, nodeKindForTool, type ToolDef } from './tool-manifest';
import PerfReimagineBody from './PerfReimagineBody';
import BlockingPassiveChip from './BlockingPassiveChip';
import StepInsidePassiveChip from './StepInside';
import { toolEnginePicks } from './tool-engine-picks';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';

import { StSelect } from '@/components/ui/select';
/* ─── Legacy modifierKind type (kept for handle resolution) ─── */
export type ModifierKind = 'prompt' | 'emotion' | 'fx' | 'transition' | 'reframe';

/* ponytail: the tool→kind map that lived here was the third hand-maintained copy of
   the same table. It now comes from the manifest (nodeKindForTool), so a tool added to
   tool-manifest.ts gets the right handles without being restated in three files. */

/* ─── Per-kind metadata (frozen handle IDs) ───
   COHESION 3/3: the outer shell is now ONE shared class (muybridge-modifier-shell)
   with a per-kind ACCENT modifier (--prompt / --emotion / --fx / --transition /
   --reframe). Width, header layout, padding and border-radius are identical across
   every tool; only the accent color varies. Handle IDs/positions stay FROZEN so
   saved wiring never breaks. */
const KIND_META: Record<ModifierKind, {
    /** target handle(s) — left side */
    targetHandle: { id: string; title: string; cssClass: string };
    /** source handle(s) — right side */
    sourceHandle: { id: string; title: string; cssClass: string };
}> = {
    prompt: {
        targetHandle: { id: 'prompt-in', title: 'Prompt In', cssClass: 'muybridge-rf-handle muybridge-rf-handle--prompt' },
        sourceHandle: { id: 'prompt-out', title: 'Prompt Out', cssClass: 'muybridge-rf-handle muybridge-rf-handle--prompt' },
    },
    emotion: {
        targetHandle: { id: 'prompt-in', title: 'Chain In', cssClass: 'muybridge-rf-handle muybridge-rf-handle--emotion' },
        sourceHandle: { id: 'prompt-out', title: 'Emotion Out', cssClass: 'muybridge-rf-handle muybridge-rf-handle--emotion' },
    },
    fx: {
        targetHandle: { id: 'fx-in', title: 'FX Input', cssClass: 'muybridge-rf-handle muybridge-rf-handle--fx' },
        sourceHandle: { id: 'prompt-out', title: 'FX Out', cssClass: 'muybridge-rf-handle muybridge-rf-handle--fx' },
    },
    transition: {
        targetHandle: { id: 'sequence-in', title: 'From previous shot', cssClass: 'muybridge-rf-handle muybridge-rf-handle--transition' },
        sourceHandle: { id: 'sequence-out', title: 'To next shot', cssClass: 'muybridge-rf-handle muybridge-rf-handle--transition' },
    },
    reframe: {
        targetHandle: { id: 'image-in', title: 'Image In', cssClass: 'muybridge-rf-handle muybridge-rf-handle--reframe' },
        sourceHandle: { id: 'reframed-out', title: 'Reframed Out', cssClass: 'muybridge-rf-handle muybridge-rf-handle--reframe' },
    },
};

/* The FX card's own header: a look wired into a shot's direction (not a manifest tool). */
const FX_CARD_TOOL = { key: 'fx', label: 'FX', iconKey: 'fx', description: 'A look for the shot it is wired into' } as unknown as (typeof TOOLS)[number];

/* ─── Resolve the tool key from node data (new or legacy) ─── */
function resolveToolKey(data: Record<string, unknown>): string {
    // New-style: toolKey is set directly
    if (typeof data.toolKey === 'string' && TOOL_BY_KEY[data.toolKey]) {
        return data.toolKey;
    }
    // Legacy: map modifierKind → tool key
    const legacyKind = data.modifierKind as string | undefined;
    // FX cards are a LOOK picker (warm grade, film grain…) wired into a shot's direction — their own card,
    // not Variation. LEGACY_KIND_TO_TOOL.fx → 'variation' made every FX card show Variation's controls (2026-10-18).
    if (legacyKind === 'fx') return 'fx';
    if (legacyKind && LEGACY_KIND_TO_TOOL[legacyKind]) {
        return LEGACY_KIND_TO_TOOL[legacyKind];
    }
    // Fallback
    return 'crop';
}

/* ─── Resolve the legacy kind from a tool key (for handles + body) ─── */
function resolveKind(toolKey: string): ModifierKind {
    return nodeKindForTool(toolKey);
}

/* ═══════════════════════════════════════════════════════════════════════
   Coverage-only: pick the multi-cam engine. Qwen 96-pose (consistency) needs a
   fal.ai key; Google Nano Banana (quality) is always available. Both route through
   Studio Bridge (metered). Key-aware: Qwen is disabled with a note if no fal key.
   ═══════════════════════════════════════════════════════════════════════ */
function CoverageEngineRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    const hasFalKey = useMemo(() => {
        if (typeof window === 'undefined') return false;
        try {
            const cfg = getProviderConfig() as unknown as Record<string, string | undefined>;
            return !!(cfg.falKey && cfg.falKey.trim());
        } catch { return false; }
    }, []);
    const effective = value || (hasFalKey ? 'qwen' : 'google');
    return (
        <div className="muybridge-coverage-engine nodrag">
            <label className="muybridge-tool-param-label">Engine</label>
            <div className="muybridge-coverage-engine__opts">
                <button
                    type="button"
                    className={`muybridge-coverage-engine__opt${effective === 'qwen' ? ' is-active' : ''}${!hasFalKey ? ' is-disabled' : ''}`}
                    onClick={() => hasFalKey && onChange('qwen')}
                    disabled={!hasFalKey}
                >
                    <span className="muybridge-coverage-engine__head">
                        <span className="muybridge-coverage-engine__name">Qwen 96-pose</span>
                        <span className="muybridge-coverage-engine__tag">consistency</span>
                    </span>
                    <span className="muybridge-coverage-engine__desc">
                        {hasFalKey
                            ? 'Rotates the camera around a locked subject — same identity across every angle.'
                            : 'Strict spatial consistency across angles. Add a fal.ai key in Settings to unlock.'}
                    </span>
                </button>
                <button
                    type="button"
                    className={`muybridge-coverage-engine__opt${effective === 'google' ? ' is-active' : ''}`}
                    onClick={() => onChange('google')}
                >
                    <span className="muybridge-coverage-engine__head">
                        <span className="muybridge-coverage-engine__name">Nano Banana</span>
                        <span className="muybridge-coverage-engine__tag">quality</span>
                    </span>
                    <span className="muybridge-coverage-engine__desc">
                        Re-imagines each angle on its own — top image quality, but identity can drift between shots.
                    </span>
                </button>
            </div>
        </div>
    );
}

/* Coverage output resolution — user picks, options limited to what the active engine
   supports. (Keep in sync with COVERAGE_RES_SUPPORT in run-modifier.ts.) */
const COVERAGE_RES_BY_ENGINE: Record<'qwen' | 'google', Array<'1K' | '2K' | '4K'>> = {
    qwen: ['1K', '2K'],
    google: ['1K', '2K', '4K'],
};
function CoverageResolutionRow({ engine, value, onChange }: { engine: 'qwen' | 'google'; value: string; onChange: (v: string) => void }) {
    const supported = COVERAGE_RES_BY_ENGINE[engine];
    const effective = supported.includes(value as '1K' | '2K' | '4K') ? value : '2K';
    return (
        <div className="muybridge-coverage-res nodrag">
            <label className="muybridge-tool-param-label">Resolution</label>
            <div className="muybridge-coverage-res__opts">
                {(['1K', '2K', '4K'] as const).map(r => {
                    const ok = supported.includes(r);
                    return (
                        <button
                            key={r}
                            type="button"
                            className={`muybridge-coverage-res__opt${effective === r ? ' is-active' : ''}${!ok ? ' is-disabled' : ''}`}
                            disabled={!ok}
                            title={ok ? `${r} output` : `${r} isn't supported by this engine`}
                            onClick={() => ok && onChange(r)}
                        >
                            {r}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

/* Skin / Face Detail — three engines to compare. All need a fal.ai key. */
const SKIN_ENGINE_NAME: Record<string, string> = {
    recraft: 'Recraft Crisp',
    clarity: 'Clarity',
    faceenh: 'Face Enhance',
};
const SKIN_ENGINES: Array<{ key: string; name: string; tag: string; desc: string }> = [
    { key: 'recraft', name: 'Recraft Crisp', tag: 'natural skin', desc: 'Upscales + sharpens detail while keeping skin texture natural. Cheapest.' },
    { key: 'clarity', name: 'Clarity', tag: 'vivid detail', desc: 'Upscales with vivid surface + eye detail; can finish at 4K. A touch punchier.' },
    { key: 'faceenh', name: 'Face Enhance', tag: 'retouch only', desc: 'Professional face retouch — keeps the same size (no upscale).' },
];
function SkinEngineRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    const hasFalKey = useMemo(() => {
        if (typeof window === 'undefined') return false;
        try {
            const cfg = getProviderConfig() as unknown as Record<string, string | undefined>;
            return !!(cfg.falKey && cfg.falKey.trim());
        } catch { return false; }
    }, []);
    const effective = value || 'recraft';
    return (
        <div className="muybridge-coverage-engine nodrag">
            <label className="muybridge-tool-param-label">Engine</label>
            <div className="muybridge-coverage-engine__opts">
                {SKIN_ENGINES.map(o => (
                    <button
                        key={o.key}
                        type="button"
                        className={`muybridge-coverage-engine__opt${effective === o.key ? ' is-active' : ''}`}
                        onClick={() => onChange(o.key)}
                    >
                        <span className="muybridge-coverage-engine__head">
                            <span className="muybridge-coverage-engine__name">{o.name}</span>
                            <span className="muybridge-coverage-engine__tag">{o.tag}</span>
                        </span>
                        <span className="muybridge-coverage-engine__desc">{o.desc}</span>
                    </button>
                ))}
            </div>
            {!hasFalKey && (
                <div className="muybridge-coverage-engine__desc">All three need a fal.ai key — add one in Settings.</div>
            )}
        </div>
    );
}

/* TOOLS-M2 (owner, 2026-11-08): the ONE engine row for every `ToolDef.gridJob` tool
 * (Restyle, picture Upscale, Extend Video) — pills come straight from
 * `toolEnginePicks(tool.gridJob, ctx, savedId, {ability: tool.gridAbility})`, i.e. straight
 * off the Studio Bridge GRID (grid.ts via tool-engines.ts), same as Recast's own picker
 * (PerfReimagineBody's recastPills) — NEVER a hand-typed list. A saved id matching no
 * current cell renders as its OWN disabled pill reading "not available any more — pick
 * another", selected but un-clickable except to reopen — the project's choice is never
 * silently swapped to Auto or to a different engine. */
function GridEngineRow({ tool, value, onChange }: { tool: ToolDef; value: string; onChange: (v: string) => void }) {
    const ctx = useMemo(() => browserTruthContext(), []);
    const picks = useMemo(
        () => tool.gridJob ? toolEnginePicks(tool.gridJob, ctx, value, tool.gridAbility ? { ability: tool.gridAbility } : undefined) : [],
        [tool.gridJob, tool.gridAbility, ctx, value],
    );
    return (
        <div className="muybridge-coverage-engine nodrag">
            <label className="muybridge-tool-param-label">Engine</label>
            <div className="muybridge-coverage-engine__opts">
                {picks.map(p => (
                    <button
                        key={p.id}
                        type="button"
                        className={`muybridge-coverage-engine__opt${p.selected ? ' is-active' : ''}${!p.usable ? ' is-disabled' : ''}`}
                        title={p.reason}
                        onClick={() => {
                            if (!p.usable) {
                                if (p.reason === 'not available any more — pick another') return;
                                window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'keys' } }));
                                return;
                            }
                            onChange(p.id === 'auto' ? '' : p.id);
                        }}
                    >
                        <span className="muybridge-coverage-engine__head">
                            <span className="muybridge-coverage-engine__name">{p.label}</span>
                        </span>
                    </button>
                ))}
            </div>
        </div>
    );
}

/* VIDEO-GRID (owner 2026-11-11): the Replace Character card shows THE video decider's line — engine · provider ·
 * size · length · price of exactly what Make it sends (run-modifier 'replace-char' asks the decider with the same
 * engine, clip length and size; the server runs only that cell). Same words as the AD's pay card. */
function PerfCellLine({ want, seconds, resolution }: { want: string; seconds?: number; resolution: string }) {
    const [line, setLine] = useState<{ text: string; error: boolean } | null>(null);
    useEffect(() => {
        let live = true;
        void (async () => {
            const { videoCell, videoCellLine } = await import('./ltx/video-cell');
            const c = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want: want || undefined, seconds: seconds && seconds > 0 ? seconds : 5, resolution });
            if (live) setLine('error' in c ? { text: c.error, error: true } : { text: videoCellLine(c) + (seconds ? '' : ' (said for 5 s — the clip\'s own length is what runs)'), error: false });
        })().catch((e) => { if (live) setLine({ text: e instanceof Error ? e.message : String(e), error: true }); });
        return () => { live = false; };
    }, [want, seconds, resolution]);
    return <div className={line?.error ? 'muybridge-tool-param-soon' : 'muybridge-tool-param-desc'} data-testid="perf-cell-line">{line?.text ?? 'Checking the engine…'}</div>;
}

/* ═══════════════════════════════════════════════════════════════════════
   Step 4: ToolParamBody — generic param-driven body for manifest tools.
   Renders each ToolParam as the appropriate control.
   ═══════════════════════════════════════════════════════════════════════ */

function ToolParamBody({ tool, nodeId, data, runAsToolKey }: { tool: ToolDef; nodeId: string; data: Record<string, unknown>; runAsToolKey?: string }) {
    // Store param values locally, seeded from data.toolParams or defaults
    const [values, setValues] = useState<Record<string, string | number>>(() => {
        const saved = data.toolParams as Record<string, string | number> | undefined;
        const defaults: Record<string, string | number> = {};
        for (const p of tool.params ?? []) {
            defaults[p.id] = saved?.[p.id] ?? p.default ?? '';
        }
        return defaults;
    });

    const handleChange = useCallback((paramId: string, value: string | number) => {
        // Compute the merged params ONCE, then both setValues and notify the parent.
        // The parent notify must NOT live inside the setValues updater — React runs that
        // updater during render, and calling the parent's setNodes there is a
        // "setState while rendering" violation (the MuybridgeGraph/ToolParamBody error).
        const next = { ...values, [paramId]: value };
        setValues(next);
        const onToolParamsChange = data.onToolParamsChange as ((nodeId: string, params: Record<string, string | number>) => void) | undefined;
        onToolParamsChange?.(nodeId, next);
    }, [nodeId, data, values]);

    const stopPointer = useCallback((e: React.PointerEvent | React.MouseEvent) => {
        e.stopPropagation();
    }, []);

    // Two-step engine tools (Coverage, Skin): show the big engine buttons until one is
    // picked, then the node morphs into the settings. "Change" reopens the picker.
    const isCoverage = tool.key === 'coverage';
    const isSkin = tool.key === 'skin';
    const isEngineTool = isCoverage || isSkin;
    const [enginePicking, setEnginePicking] = useState<boolean>(
        () => isEngineTool && !((data.toolParams as Record<string, unknown> | undefined)?.engine),
    );
    const showEnginePicker = isEngineTool && enginePicking;

    // ── Run button (Lane B) — every client/byok tool can be activated here ──
    const [runStatus, setRunStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
    const [runMsg, setRunMsg] = useState<string | null>(null);
    const canRun = tool.runState === 'client' || tool.runState === 'byok';

    const handleRun = useCallback(async () => {
        type RunFn = (nodeId: string, params: Record<string, unknown>, toolKeyOverride?: string) => Promise<{ ok: boolean; error?: string; needsKey?: { provider: string; url: string } }>;
        const onModifierRun = data.onModifierRun as RunFn | undefined;
        // No fallback (owner rule): if the run callback is genuinely missing, say so
        // plainly rather than silently rerouting. A reload re-wires it via the graph's
        // backfill; if it persists, that's a real bug to fix, not to mask.
        if (!onModifierRun) {
            setRunStatus('error');
            setRunMsg('Run is not wired for this tool yet.');
            return;
        }
        setRunStatus('running');
        setRunMsg(null);
        try {
            const outcome = await onModifierRun(nodeId, values, runAsToolKey);
            if (outcome.ok) {
                setRunStatus('done');
                window.setTimeout(() => setRunStatus('idle'), 1600);
            } else if (outcome.needsKey) {
                const m = `Add your ${outcome.needsKey.provider} key in Settings to run this.`;
                setRunStatus('error'); setRunMsg(m);
                appToast.error(`${tool.label} — ${m}`, undefined, 'VPB · ' + tool.label);
            } else {
                const m = outcome.error || 'Run failed.';
                setRunStatus('error'); setRunMsg(m);
                appToast.error(`${tool.label} failed`, m, 'VPB · ' + tool.label);
            }
        } catch (e) {
            const m = e instanceof Error ? e.message : 'Run failed.';
            setRunStatus('error'); setRunMsg(m);
            appToast.error(`${tool.label} failed`, m, 'VPB · ' + tool.label);
        }
    }, [data, nodeId, values, runAsToolKey, tool.label]);

    return (
        <div className="muybridge-tool-param-body nodrag" onPointerDown={stopPointer}>
            {/* Description (engine tools show it up in the header instead, to save space) */}
            {!isEngineTool && tool.description && (
                <div className="muybridge-tool-param-desc">{tool.description}</div>
            )}

            {/* Run state badge */}
            {tool.runState === 'soon' && (
                <div className="muybridge-tool-param-soon">Coming soon — engine not yet wired</div>
            )}

            {/* Step 1 — big engine buttons fill the node until one is picked */}
            {showEnginePicker && isCoverage && (
                <CoverageEngineRow
                    value={String(values.engine ?? '')}
                    onChange={(v) => { handleChange('engine', v); setEnginePicking(false); }}
                />
            )}
            {showEnginePicker && isSkin && (
                <SkinEngineRow
                    value={String(values.engine ?? '')}
                    onChange={(v) => { handleChange('engine', v); setEnginePicking(false); }}
                />
            )}

            {/* Step 2 — compact active-engine chip with a way back to the picker */}
            {isEngineTool && !showEnginePicker && (
                <button
                    type="button"
                    className="muybridge-coverage-active nodrag"
                    onClick={() => setEnginePicking(true)}
                    title="Change engine"
                >
                    <span className="muybridge-coverage-active__label">Engine</span>
                    <span className="muybridge-coverage-active__name">
                        {isSkin
                            ? (SKIN_ENGINE_NAME[String(values.engine ?? 'recraft')] ?? 'Recraft Crisp')
                            : (String(values.engine ?? 'qwen') === 'google' ? 'Nano Banana' : 'Qwen 96-pose')}
                    </span>
                    <span className="muybridge-coverage-active__change">change</span>
                </button>
            )}

            {/* Coverage output resolution — clamped to the active engine's support */}
            {isCoverage && !showEnginePicker && (
                <CoverageResolutionRow
                    engine={String(values.engine ?? '') === 'google' ? 'google' : 'qwen'}
                    value={String(values.outputRes ?? '2K')}
                    onChange={(v) => handleChange('outputRes', v)}
                />
            )}

            {/* Skin: Clarity finishes at a chosen resolution (Recraft/Face-Enhance don't take one) */}
            {isSkin && !showEnginePicker && String(values.engine ?? 'recraft') === 'clarity' && (
                <div className="muybridge-coverage-res nodrag">
                    <label className="muybridge-tool-param-label">Finish</label>
                    <div className="muybridge-coverage-res__opts">
                        {(['2K', '4K'] as const).map(r => (
                            <button
                                key={r}
                                type="button"
                                className={`muybridge-coverage-res__opt${String(values.outputRes ?? '4K') === r ? ' is-active' : ''}`}
                                onClick={() => handleChange('outputRes', r)}
                            >
                                {r}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* TOOLS-M2: Restyle / picture Upscale / Extend Video — Engine row off the GRID,
               never a hand-typed list (gridJob is set on the manifest row). */}
            {tool.gridJob && (
                <GridEngineRow
                    tool={tool}
                    value={String(values.preferredProvider ?? '')}
                    onChange={(v) => handleChange('preferredProvider', v)}
                />
            )}
            {tool.key === 'replace-char' && (
                <PerfCellLine
                    want={String(values.preferredProvider ?? '')}
                    seconds={(data.clipDuration as number | undefined) ?? (data.sourceClipDuration as number | undefined)}
                    resolution={String(values.resolution || '720p')}
                />
            )}

            {/* Param controls (hidden while the picker shows; Skin uses its own engine UI) */}
            {!showEnginePicker && !isSkin && (tool.params ?? []).map(p => (
                <div key={p.id} className="muybridge-tool-param-row">
                    <label className="muybridge-tool-param-label">{p.label}</label>
                    {p.type === 'slider' && (
                        <div className="muybridge-tool-param-slider-wrap">
                            <input
                                type="range"
                                className="muybridge-tool-param-slider"
                                min={p.min ?? 0}
                                max={p.max ?? 100}
                                step={p.step ?? 1}
                                value={values[p.id] ?? p.default ?? 0}
                                onChange={e => handleChange(p.id, Number(e.target.value))}
                            />
                            <span className="muybridge-tool-param-value">{values[p.id] ?? p.default}</span>
                        </div>
                    )}
                    {p.type === 'select' && (
                        <StSelect
                            value={String(values[p.id] ?? p.default ?? '')}
                            onChange={e => handleChange(p.id, e.target.value)}
                        >
                            {(p.options ?? []).map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                            ))}
                        </StSelect>
                    )}
                    {p.type === 'text' && (
                        <input
                            type="text"
                            className="muybridge-tool-param-text"
                            placeholder={p.label}
                            value={String(values[p.id] ?? '')}
                            onChange={e => handleChange(p.id, e.target.value)}
                            spellCheck
                            // Let the browser's native spell-correct menu show on right-click
                            // instead of ReactFlow's node context menu (stopPropagation only).
                            onContextMenu={e => e.stopPropagation()}
                        />
                    )}
                    {p.type === 'number' && (
                        <input
                            type="number"
                            className="muybridge-tool-param-number"
                            min={p.min}
                            max={p.max}
                            step={p.step}
                            value={Number(values[p.id] ?? p.default ?? 0)}
                            onChange={e => handleChange(p.id, Number(e.target.value))}
                        />
                    )}
                </div>
            ))}

            {/* Run button — the activate control for every client/byok tool */}
            {!showEnginePicker && canRun && (
                <div className="muybridge-tool-run-wrap">
                    <button
                        type="button"
                        className={`muybridge-tool-run-btn nodrag${runStatus === 'running' ? ' is-busy' : ''}${runStatus === 'done' ? ' is-done' : ''}`}
                        onClick={handleRun}
                        disabled={runStatus === 'running' || runStatus === 'done'}
                    >
                        {runStatus === 'done' ? '✓ Added to Bin' : runStatus === 'running' ? 'Running…' : '▶ Run'}
                    </button>
                    {runStatus === 'error' && runMsg && (
                        <div className="muybridge-tool-run-error">{runMsg}</div>
                    )}
                </div>
            )}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════════
   Phase D: Passive Chip / Active Canvas — Crop tool.
   D1: Compact chip in-node (icon + aspect + thumbnail + Run).
   D2: Click chip → portal overlay with full ReframeBody at large scale.
   ═══════════════════════════════════════════════════════════════════════ */

/** Resolve the correct portal target (fullscreen element or body) */
function usePortalTarget(): Element {
    const [target, setTarget] = useState<Element>(() =>
        (typeof document !== 'undefined' ? (document.fullscreenElement ?? document.body) : null) as Element
    );
    useEffect(() => {
        const update = () => setTarget(document.fullscreenElement ?? document.body);
        document.addEventListener('fullscreenchange', update);
        update();
        return () => document.removeEventListener('fullscreenchange', update);
    }, []);
    return target ?? document.body;
}

/** Width÷height of the crop chip's picture = the CROPPED region's real pixel shape. Source size known → exact
 *  (crop.w·W)/(crop.h·H) — right for "free" too; before the picture loads → the aspect label ("16:9"), else 16:9. */
export function cropFrameRatio(
    crop: { w?: number; h?: number } | undefined, aspect: string, nat: { w: number; h: number } | null,
): number {
    if (nat && nat.w > 0 && nat.h > 0) return ((crop?.w || 1) * nat.w) / ((crop?.h || 1) * nat.h);
    const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(aspect);
    return m && +m[2] > 0 ? +m[1] / +m[2] : 16 / 9;
}

export function CropPassiveChip({ nodeId, data }: { nodeId: string; data: Record<string, unknown> }) {
    const [active, setActive] = useState(false);
    useCloseWhenCanvasHidden(active, useCallback(() => setActive(false), []));   // crop saves as you drag
    const portalTarget = usePortalTarget();

    const crop = data.crop as { aspectRatio?: string; x?: number; y?: number; w?: number; h?: number } | undefined;
    const sourceUrl = data.sourceImageUrl as string | undefined;
    const aspect = crop?.aspectRatio || '16:9';
    const croppedMediaKey = data.croppedMediaKey as string | undefined;
    const [nat, setNat] = useState<{ w: number; h: number } | null>(null);

    // Keyboard: ESC to close overlay
    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setActive(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [active]);

    // Passive chip — the CROPPED picture fills the card body width at its crop ratio (2026-11-10, owner: "the image
    // should fill the whole node"; it was a 64×40 thumb + lots of empty card). Ratio · status · ✎ ride as a small overlay.
    // Double-click opens the crop canvas; single drag moves the card.
    const ratio = cropFrameRatio(crop, aspect, nat);
    const c = { x: crop?.x ?? 0, y: crop?.y ?? 0, w: crop?.w || 1, h: crop?.h || 1 };
    const chip = (
        <div
            className="muybridge-crop-chip"
            onDoubleClick={(e) => { e.stopPropagation(); setActive(true); }}
            title="Double-click to open crop canvas"
        >
            <div className="muybridge-crop-chip__frame" data-crop-frame="" style={{ aspectRatio: String(ratio) }}>
                {sourceUrl ? (
                    <img src={sourceUrl} alt="" className="muybridge-crop-chip__img" draggable={false}
                        onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                        style={{
                            width: `${100 / c.w}%`, height: `${100 / c.h}%`,
                            left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%`,
                        }} />
                ) : (
                    <div className="muybridge-crop-chip__empty">No source</div>
                )}
                <div className="muybridge-crop-chip__info">
                    <span className="muybridge-crop-chip__aspect">{aspect}</span>
                    {croppedMediaKey
                        ? <span className="muybridge-crop-chip__status muybridge-crop-chip__status--done">Cropped</span>
                        : <span className="muybridge-crop-chip__status">Ready</span>
                    }
                    <button
                        type="button"
                        className="muybridge-crop-chip__edit nodrag"
                        onClick={(e) => { e.stopPropagation(); setActive(true); }}
                        onPointerDown={(e) => e.stopPropagation()}
                        title="Edit crop"
                        aria-label="Edit crop"
                    >
                        ✎
                    </button>
                </div>
            </div>
        </div>
    );

    // Active overlay — full ReframeBody at comfortable scale
    const overlay = active && createPortal(
        <div
            className="muybridge-crop-overlay"
            onClick={() => setActive(false)}
            role="dialog"
        >
            <div
                className="muybridge-crop-overlay__content"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                {/* Header (title · pills · resolution · Done) now lives inside ReframeBody so it's one bar. */}
                <div className="muybridge-crop-overlay__body">
                    <ReframeBody nodeId={nodeId} data={{ ...(data as any), onCropDone: () => setActive(false) }} />
                </div>
            </div>
        </div>,
        portalTarget,
    );

    return (
        <>
            {chip}
            {overlay}
        </>
    );
}

/* ImageLabBody — RETIRED (DIRECTIVE_UNIFY_IMAGE_EDITOR Lane B).
 * The overlay now renders <ImageEditor> directly. */

/* ═══════════════════════════════════════════════════════════════════════
   Edit tool — passive chip in-node → portal overlay with the Image Lab.
   Same shape as CropPassiveChip: double-click / button opens the full Edit
   Image surface (mode rail: Edit · Recreate · Upscale · …).
   ═══════════════════════════════════════════════════════════════════════ */
function EditPassiveChip({ nodeId, data }: { nodeId: string; data: Record<string, unknown> }) {
    const [active, setActive] = useState(false);
    const portalTarget = usePortalTarget();

    const sourceUrl = data.sourceImageUrl as string | undefined;
    const savedParams = data.toolParams as Record<string, string | number> | undefined;
    const promptPreview = String(savedParams?.prompt ?? '').trim();
    // Job 4: Story Bible / camera cables into this card (canvas-cables) — read live; on open they join the words as the
    // SAME @mentions the @ list makes (→ References in the editor). A removed entry / camera = a plain warning here.
    const cableSig = useStore(st => JSON.stringify(cablesInto(nodeId, st.nodes, st.edges)));
    const cables = useMemo(() => JSON.parse(cableSig) as CableRef[], [cableSig]);
    const cableProject = useProjectStore(st => (cables.length ? st.project : null));
    const cableRun = useMemo(() => (cables.length && cableProject ? applyCables(promptPreview, [], cables, cableProject) : null), [cables, cableProject, promptPreview]);

    // REFERENCE PICTURES (owner 2026-11-13 follow-up): the editor OPENS normally (all its tools work); only a run that
    // would SEND a wired no-picture Bible card is held, inside the editor (heldRefIds), with the same line + "Make its picture".
    const openEditor = () => setActive(true);

    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setActive(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [active]);

    // The EDIT node is a doorway — it never holds a result image.
    // Results live in their own output node cards.
    const chip = (
        <div
            className="muybridge-edit-chip"
            onDoubleClick={(e) => { e.stopPropagation(); openEditor(); }}
            title="Open the Edit Image canvas"
        >
            <button
                className="muybridge-edit-open nodrag"
                onClick={(e) => { e.stopPropagation(); openEditor(); }}
                onPointerDown={(e) => e.stopPropagation()}
                disabled={!sourceUrl}
                title={sourceUrl ? 'Open the Edit Image canvas' : 'Wire an image into this node first'}
            >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
                Open editor
            </button>
            {promptPreview
                ? <span className="muybridge-edit-chip__last" title={promptPreview}>Last: {promptPreview.slice(0, 44)}</span>
                : <span className="muybridge-edit-chip__hint">{sourceUrl ? 'Describe · mask · recreate · expand · upscale' : 'Wire an image to edit'}</span>}
        </div>
    );

    /* ── onResult: land the edited image via the existing onModifierRun → Bin path ── */
    const handleEditorResult = useCallback((newUrl: string, meta?: { recipe?: unknown }) => {
        const onModifierRun = data.onModifierRun as
            | ((nodeId: string, params: Record<string, unknown>, toolKeyOverride?: string) => Promise<{ ok: boolean; error?: string }>)
            | undefined;
        // Do NOT store the result in this node — it goes to its own output card.
        if (onModifierRun) {
            const recipe = (meta?.recipe as Record<string, unknown> | undefined) ?? {};
            onModifierRun(nodeId, { ...recipe, imageUrl: newUrl }, 'edit');
        }
    }, [data, nodeId]);

    // NO wrapper of our own: ImageEditor → ImageEditLightbox already portals to <body> and
    // paints its own full-screen `.iel-backdrop` (fixed, z 10000) + Escape/onClose contract.
    // A second fixed `.muybridge-crop-overlay` (rgba(0,0,0,.82)) painted a doubled black
    // dimmer and collapsed to a 2px "line" behind the editor (bug t_cd8b3bd3).
    const overlay = active && sourceUrl && createPortal(
        <ImageEditor
            sourceUrl={sourceUrl}
            context="muybridge"
            initialPrompt={cableRun?.text || promptPreview || undefined}
            initialMentions={cableRun?.links}
            heldRefIds={wiredBibleIds(cables)}
            onResult={handleEditorResult}
            onClose={() => setActive(false)}
        />,
        portalTarget,
    );

    return (
        <>
            {chip}
            {cableRun?.adds.map(a => <div key={a} className="bm-sends nodrag">{a}</div>)}
            {cableRun?.warnings.map(w => <div key={w} className="bm-sends__warn nodrag" role="alert">{w}</div>)}
            {cableRun?.refused && <div className="bm-sends__warn nodrag"><NoPictureHold ids={wiredBibleIds(cables)} testId="cable-refused" /></div>}
            {overlay}
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════
   PerfReimaginePassiveChip — the NODE is just a door. A compact "Open tool"
   card; clicking it pops the full Performance Reimagination power window in a
   modal overlay (same pattern as the Edit node → image editor). All the
   controls (engine pill, prompt, preservation, fine controls, keyframe
   timeline, delivery, Run) live in the pop-up, NEVER inside the node.
   ═══════════════════════════════════════════════════════════════════════ */
function PerfReimaginePassiveChip({ nodeId, data }: {
    nodeId: string;
    data: Record<string, unknown>;
}) {
    const [active, setActive] = useState(false);
    useCloseWhenCanvasHidden(active, useCallback(() => setActive(false), []));   // params save as you change them
    const portalTarget = usePortalTarget();

    // Performance Reimagination consumes the source shot's MOTION VIDEO, which the
    // wiring resolver lands on `sourceVideoUrl`. The still (`sourceImageUrl`) is only a
    // poster — playing it as a video errors, so require the real clip here.
    const sourceClipUrl = data.sourceVideoUrl as string | undefined;
    const sourceClipDuration = (data.clipDuration as number | undefined) ?? (data.sourceClipDuration as number | undefined);
    const savedParams = (data.toolParams as Record<string, unknown>) || {};
    const promptPreview = String((savedParams.prompt as string) ?? '').trim();

    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setActive(false); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [active]);

    // Latest params, so two changes in one tick (an "@" pick writes the words, then its link) both land.
    const latestParams = useRef(savedParams);
    latestParams.current = savedParams;
    const handleParamChange = useCallback((paramId: string, value: unknown) => {
        const onToolParamsChange = data.onToolParamsChange as ((nodeId: string, params: Record<string, string | number>) => void) | undefined;
        const next = { ...latestParams.current, [paramId]: value };
        latestParams.current = next;
        onToolParamsChange?.(nodeId, next as Record<string, string | number>);
    }, [data, nodeId]);

    const handleRun = useCallback(() => {
        const onModifierRun = data.onModifierRun as
            | ((nodeId: string, params: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>) | undefined;
        if (onModifierRun) onModifierRun(nodeId, (data.toolParams as Record<string, unknown>) || {});
    }, [data, nodeId]);

    const chip = (
        <div
            className="muybridge-edit-chip"
            onDoubleClick={(e) => { e.stopPropagation(); setActive(true); }}
            title="Open Performance Reimagination"
        >
            <button
                className="muybridge-edit-open nodrag"
                onClick={(e) => { e.stopPropagation(); setActive(true); }}
                onPointerDown={(e) => e.stopPropagation()}
                disabled={!sourceClipUrl}
                title={sourceClipUrl ? 'Open the reimagination tool' : 'Wire a clip into this node first'}
            >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M15 9h.01M17.8 6.2 19 5M3 21l9-9M12.2 6.2 11 5" />
                </svg>
                Open tool
            </button>
            {promptPreview
                ? <span className="muybridge-edit-chip__last" title={promptPreview}>Last: {promptPreview.slice(0, 44)}</span>
                : <span className="muybridge-edit-chip__hint">{sourceClipUrl ? 'Reimagine the performance — new world, same motion' : 'Wire a clip to reimagine'}</span>}
        </div>
    );

    const overlay = active && createPortal(
        <div className="muybridge-crop-overlay" onClick={() => setActive(false)} role="dialog">
            <div
                className="muybridge-crop-overlay__content muybridge-perf-overlay__content"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <button
                    className="muybridge-perf-overlay__close nodrag"
                    onClick={() => setActive(false)}
                    title="Close (Esc)"
                    aria-label="Close"
                >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
                <PerfReimagineBody
                    nodeId={nodeId}
                    params={savedParams}
                    onParamChange={handleParamChange}
                    sourceClipUrl={sourceClipUrl}
                    sourceClipDuration={sourceClipDuration}
                    sourceLabel={(data.sourceLabel as string) || (data.shotLabel as string) || undefined}
                    onRun={handleRun}
                    disabled={data.running as boolean | undefined}
                    running={data.running as boolean | undefined}
                />
            </div>
        </div>,
        portalTarget,
    );

    return (
        <>
            {chip}
            {overlay}
        </>
    );
}

/* ─── The shell component ─── */
const MuybridgeModifierNode = memo(function MuybridgeModifierNode({ id, data }: NodeProps) {
    const d = data as Record<string, unknown>;

    // Resolve the active tool and its legacy kind (for handles/body)
    const toolKey = resolveToolKey(d);
    const tool = toolKey === 'fx' ? FX_CARD_TOOL : (TOOL_BY_KEY[toolKey] || TOOLS[0]);
    const kind = resolveKind(toolKey);

    const meta = KIND_META[kind];

    // Sequence-carrying tools (transition: sequence-in → sequence-out) wear their
    // gold dots on the SIDES, matching the shot/import/output cards (t_b6b33bef).
    const isSequence = kind === 'transition';

    // Shared stop-propagation
    const stopPointer = useCallback((e: React.PointerEvent | React.MouseEvent) => {
        e.stopPropagation();
    }, []);

    // DIRECTIVE_MODIFIER_LIFECYCLE Step 3 — when the graph marks this ephemeral node
    // __poofing (after its recipe persisted), the body plays the recycling-bin "pfft".
    const isPoofing = (d as Record<string, unknown>).__poofing === true;

    return (
        <div className={`muybridge-modifier-shell muybridge-modifier-shell--${kind}${isPoofing ? ' muybridge-node-poof' : ''}${(toolKey === 'coverage' || toolKey === 'skin') ? ' is-coverage' : ''}`}>
            {/* ─── Target Handle ───
                SEQUENCE handles live on the SIDES ("what comes next" = story order,
                owner rule t_b6b33bef): transition sequence-in is LEFT, sequence-out
                RIGHT, both vertically centred. Every other kind stays TOP in /
                BOTTOM out ("belongs to"). Handle IDs are FROZEN — saved wiring
                never breaks. */}
            <Handle
                type="target"
                position={isSequence ? Position.Left : Position.Top}
                id={meta.targetHandle.id}
                title={meta.targetHandle.title}
                className={meta.targetHandle.cssClass}
                style={isSequence ? { top: '50%' } : (kind === 'prompt' || kind === 'emotion' ? { left: '50%' } : undefined)}
            />

            {/* ─── Header (one shared layout: icon + label + optional inline description) ─── */}
            <div
                className="muybridge-modifier-header nodrag"
                onPointerDown={stopPointer}
            >
                <span className="muybridge-modifier-header-icon">{TOOL_ICONS[tool.iconKey] || null}</span>
                <span className="muybridge-modifier-header-label">{tool.label}</span>
                {/* Engine tools (Coverage, Skin): description rides INLINE on the header to save space */}
                {(toolKey === 'coverage' || toolKey === 'skin') && tool.description && (
                    <span className="muybridge-coverage-headerdesc">{tool.description}</span>
                )}
            </div>



            {/* ─── Body (Step 4: tool-specific routing) ─── */}
            {toolKey === 'prompt'  && <PromptBody     nodeId={id} data={d as any} />}
            {toolKey === 'emotion' && <EmotionBody    nodeId={id} data={d as any} />}
            {toolKey === 'crop'    && <CropPassiveChip nodeId={id} data={d} />}
            {toolKey === 'edit'    && <EditPassiveChip nodeId={id} data={d} />}
            {toolKey === 'motion'  && <TransitionBody nodeId={id} data={d as any} />}
            {toolKey === 'fx'      && <FxBody         nodeId={id} data={d as any} />}
            {toolKey === 'performance-reimagine' && (
                <PerfReimaginePassiveChip nodeId={id} data={d} />
            )}
            {toolKey === 'blocking' && (
                <BlockingPassiveChip nodeId={id} data={d} />
            )}
            {toolKey === 'step-inside' && (
                <StepInsidePassiveChip nodeId={id} data={d} />
            )}
            {/* All other tools: render params from the manifest */}
            {!['prompt','emotion','fx','crop','edit','motion','performance-reimagine','blocking','step-inside'].includes(toolKey) && tool.params && (
                <ToolParamBody tool={tool} nodeId={id} data={d} />
            )}
            {!['prompt','emotion','fx','crop','edit','motion','performance-reimagine','blocking','step-inside'].includes(toolKey) && !tool.params && (
                <div className="muybridge-tool-body-placeholder">
                    <span style={{ opacity: 0.5, fontSize: '0.75rem' }}>{tool.description || 'No parameters'}</span>
                </div>
            )}

            {/* Job 4: the Edit card takes Story Bible / camera cables (canvas-cables CABLE_IN) — they go in as @mentions */}
            {toolKey === 'edit' && <Handle type="target" position={Position.Top} id={CABLE_IN} className="muybridge-rf-handle muybridge-rf-handle--prompt" style={{ left: '75%' }} title="Story Bible / camera — sent as an @mention" />}

            {/* ─── Source Handle ─── see Target Handle note above. */}
            <Handle
                type="source"
                position={isSequence ? Position.Right : Position.Bottom}
                id={meta.sourceHandle.id}
                title={meta.sourceHandle.title}
                className={meta.sourceHandle.cssClass}
                style={isSequence ? { top: '50%' } : (kind === 'prompt' || kind === 'emotion' ? { left: '50%' } : undefined)}
            />
        </div>
    );
});

/** LIGHT BOX (light-size round 2): the modifier shell is a FIXED box — the shared width × `--card-h` (muybridge-nodes.css
 *  "Uniform Modifier Footprint"; its body scrolls inside). The Coverage / Skin tool sizes to its content on purpose
 *  (`.is-coverage`: "Run is never clipped") → not a fixed box → measured fallback. */
export default withLightBox(MuybridgeModifierNode, ({ data }) => {
    const key = resolveToolKey(data);
    if (key === 'coverage' || key === 'skin') return null;
    return { w: CARD_W, rows: 0, h: { css: 'var(--card-h, 270px)', px: h => h } };
});
