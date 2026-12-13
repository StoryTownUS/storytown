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
import { Handle, Position, useStore, useReactFlow, type NodeProps } from '@xyflow/react';
import { useProjectStore } from '@/stores/project-store';
import { applyCables, cablesInto, wiredBibleIds, CABLE_IN, type CableRef } from './canvas-cables';
import { CHANGE_HANDLES } from './muybridge-connect';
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
import { cardGpuEngines, type ChangeCardKey } from '@/lib/clip-tools';
import BlockingPassiveChip from './BlockingPassiveChip';
import StepInsidePassiveChip from './StepInside';
import { toolEnginePicks } from './tool-engine-picks';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';

import { StSelect } from '@/components/ui/select';
import { bell } from '@/stores/error-log-store';
import { useSegments } from '@/stores/segment-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { getClipKeyReader } from './ltx/muybridge-handle';
import { measuredSourceSize, SIZE_UNREAD } from './ltx/source-size';
import type { ChangeSizes } from './run-modifier';
import ToolExpandOverlay from './ToolExpandOverlay';
import { guideFramesOf } from '@/lib/studio-bridge/grid';
import { engineHasDraft, extraPictureSlot, changeEngineRows, engineSettings, retiredPick, changeCardName } from './change-card-facts';
import type { CardSetting } from '@/lib/studio-bridge/types';
import { sliderCentre, cardSettingsMissing } from '@/lib/studio-bridge/card-settings';
import GuideFramesStrip from './GuideFramesTimeline';
import { guidePinsOf, guideBlock, stripSettingKeys, pinsForSpec, type GuidePin } from '@/lib/studio-bridge/guide-frames';
import { strengthToPos, posToStrength } from '@/lib/picture-settings';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { cardSourceTake, wireCardTake, sourceTakeWords } from './card-source-take';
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

/** A failed run's ONE line: the card's name + the engine's own reason (owner 2026-12-09, live: the Bell said only
 *  "Restyle failed" — the reason sat in a detail the AD never read). The reason rides IN the line, always. */
export function failLine(label: string, why: string): string {
    return `${label} failed: ${why.trim() || 'the run failed and gave no reason.'}`;
}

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
        () => {
            const grid = tool.gridJob ? toolEnginePicks(tool.gridJob, ctx, value, tool.gridAbility ? { ability: tool.gridAbility } : undefined) : [];
            // CHANGE-IT CARDS: the your-GPU recipes that are engines of THIS card (clip-tools cardGpuEngines, read from the
            // ONE GPU table) — one the GRID already lists (same `comfyui|<recipe>` id) is not repeated.
            const gpu = cardGpuEngines(tool.key as ChangeCardKey).filter(g => !grid.some(p => p.id === g.engine))
                .map(g => ({ id: g.engine, label: g.name, usable: g.ready, reason: g.reason, selected: value === g.engine }));
            // a saved GPU pick the grid list didn't know shows as an extra "not available any more" pill — drop that one
            return [...grid.filter(p => !(gpu.some(g => g.id === p.id) && p.reason === 'not available any more — pick another')), ...gpu];
        },
        [tool.gridJob, tool.gridAbility, tool.key, ctx, value],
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

/* CHANGE-CARDS-HONEST (owner 2026-12-08, live: Restyle said "Resolution 720p", Replace Character's line said 1280×720 for a
 * 1472 × 624 clip): a Change it card's Size row lists the REAL pixels the PICKED engine makes from THIS clip — THE video
 * decider's answer (run-modifier `changeCardSizes`, the SAME ask Make it sends) — and says a shape change against the
 * clip's MEASURED size (ltx/source-size `measuredSourceSize`: the take's stored pixels, else the file's probe). Engine
 * changes → the list changes. Below it, the decider's line (engine · door · length · size · price) for the row sent. */
function useClipSize(nodeId: string, videoUrl: string | undefined, sent?: { width?: number; height?: number } | null): { w: number; h: number } | null {
    const shot = useStore(st => st.edges.find(e => e.target === nodeId && e.targetHandle === 'image-in')?.source ?? '');
    const clipId = useSegments(st => st.segments.find(x => `segment-${x.id}` === shot)?.clipId);
    const [src, setSrc] = useState<{ w: number; h: number } | null>(null);
    useEffect(() => {
        let live = true;
        // the SENT take's own row when the caller knows it; else (a card with no shot take) the clip's record
        const rec = sent !== undefined ? sent : clipId ? getClipKeyReader()?.(clipId) : null;
        void measuredSourceSize(rec, async () => (videoUrl ? (await import('./ltx/clip-ai')).probeMedia(videoUrl, 'video') : {}))
            .then(r => { if (live) setSrc('error' in r ? null : r); });
        return () => { live = false; };
    }, [clipId, videoUrl, sent?.width, sent?.height]); // eslint-disable-line react-hooks/exhaustive-deps
    return src;
}

/** LTX-FIX (2026-12-10): the card's clip length — run-modifier `changeCardSeconds`, the ONE reader the AD's price and Make
 *  it use (the card's saved length, else its wired clip probed). */
function useChangeCardSeconds(data: Record<string, unknown>): number | undefined {
    const saved = (data.clipDuration as number | undefined) ?? (data.sourceClipDuration as number | undefined);
    const url = data.sourceVideoUrl as string | undefined;
    const [probed, setProbed] = useState<number | undefined>(undefined);
    useEffect(() => {
        let live = true;
        if (saved || !url) { setProbed(undefined); return; }
        void import('./run-modifier').then(m => m.changeCardSeconds({ sourceVideoUrl: url })).then(s => { if (live) setProbed(s); })
            .catch(e => console.warn('[change card] the clip length could not be read — the card and the AD say so', e)); // unread = said (lengthNote), never a guess
        return () => { live = false; };
    }, [saved, url]);
    return saved ?? probed;
}

function ChangeSizeRows({ tool, nodeId, data, values, onPick }: { tool: ToolDef; nodeId: string; data: Record<string, unknown>; values: Record<string, string | number>; onPick: (setting: string) => void }) {
    const src = useClipSize(nodeId, data.sourceVideoUrl as string | undefined);
    const seconds = useChangeCardSeconds(data);
    const [sizes, setSizes] = useState<ChangeSizes | null>(null);
    const engine = String(values.preferredProvider ?? ''), picked = String(values.resolution ?? '');
    useEffect(() => {
        let live = true;
        setSizes(null);
        import('./run-modifier')
            .then(m => m.changeCardSizes(tool.key, { preferredProvider: engine, resolution: picked }, seconds, src))
            .then(r => { if (live) setSizes(r); })
            .catch((e) => {
                const m = e instanceof Error ? e.message : String(e);
                if (live) setSizes({ rows: [], error: m });
                bell(`${tool.label}: could not read the engine's sizes — ${m}`, 'error', undefined, 'VPB · ' + tool.label);
            });
        return () => { live = false; };
    }, [tool.key, tool.label, engine, picked, seconds, src?.w, src?.h]); // eslint-disable-line react-hooks/exhaustive-deps
    const shown = sizes?.rows.find(r => r.setting === sizes.shown) ?? sizes?.rows[0];
    return (
        <>
            <div className="muybridge-tool-param-row">
                <label className="muybridge-tool-param-label">Size</label>
                {!sizes ? <span className="muybridge-tool-param-desc">Checking the engine…</span>
                    : sizes.error ? <span className="muybridge-tool-param-soon" role="alert">{sizes.error}</span>
                    : (
                        <StSelect value={shown?.setting ?? ''} onChange={e => onPick(e.target.value)} data-testid="change-size">
                            {sizes.rows.map(r => <option key={r.label} value={r.setting}>{r.label}{src && r.w === src.w && r.h === src.h ? ' — same as source' : ''}</option>)}
                        </StSelect>
                    )}
            </div>
            {/* CHANGE-CARDS-ONE-FACE: the clip's own size is on the source row; the decider's line (it carries the price) is
                NOT on the card — prices live only in Settings → Usage (owner). */}
        </>
    );
}

/* The Character picture (Replace Character) — the SAME picture slot the shot panel's frames use (SegmentSettings FramesRow
 * Slot): click = the Bin's pick mode (`requestBinPick`), or drop a Bin picture. Stored as its Bin MediaKey, never a typed
 * URL or a blob: (a Story Bible character's picture is in the Bin too). */
function PictureSlot({ label, value, onChange, role = 'image' }: { label: string; value: string; onChange: (key: string) => void; role?: 'image' | 'video' | 'audio' }) {
    const [url, setUrl] = useState<string | null>(null);
    const [over, setOver] = useState(false);
    useEffect(() => {
        let live = true;
        if (!value) { setUrl(null); return; }
        resolveMediaUrl(value).then(u => { if (live) setUrl(u ?? null); })
            .catch((e) => { if (live) setUrl(null); bell(`${label} picture could not be read from the Bin: ${e instanceof Error ? e.message : String(e)}`, 'error', undefined, 'VPB'); });
        return () => { live = false; };
    }, [value, label]);
    const pick = async () => {
        const got = await usePipelineUIStore.getState().requestBinPick({ role });
        if (got[0]?.mediaKey) onChange(got[0].mediaKey);
    };
    return (
        <span className={`dv-frame${url ? '' : ' is-empty'}${over ? ' is-over' : ''}`} data-testid="picture-slot"
            title={url ? `${label} — click to change` : `Click to pick from the Bin, or drag ${role === 'image' ? 'a picture' : role === 'video' ? 'a clip' : 'a sound'} here`}
            role="button" tabIndex={0}
            onClick={() => void pick()}
            onDragOver={e => { if (e.dataTransfer.types.includes('application/x-bin-asset')) { e.preventDefault(); setOver(true); } }}
            onDragLeave={() => setOver(false)}
            onDrop={e => {
                setOver(false);
                const raw = e.dataTransfer.getData('application/x-bin-asset');
                if (!raw) return;
                e.preventDefault();
                try { const p = JSON.parse(raw) as { mediaKey?: string }; if (p.mediaKey) onChange(p.mediaKey); }
                catch { appToast.error(`${label}: that is not a Bin picture`, undefined, 'VPB'); }
            }}>
            {url && role === 'image' && <img src={url} alt="" />}
            {url && role === 'video' && <video src={url} muted preload="metadata" />}
            <span>{url && role === 'audio' ? `♪ ${label}` : label}</span>
            {value && <button type="button" className="dv-frame__x" title="Remove" onClick={e => { e.stopPropagation(); onChange(''); }}>×</button>}
        </span>
    );
}

/* CHANGE-CARDS-SETTINGS (owner GO 2026-12-09): the PICKED engine's own settings — its manifest ModelSpec.cardSettings,
 * every option the maker allows (never hidden "until proven"): main rows on the card, the rest under "More settings".
 * Plain labels from the maker's own terms; a slider sits CENTRED on the maker's default (picture-settings maths, the same
 * as the finishing cards); untouched = nothing sent (the maker's default runs). Media = Bin slots (pick / drop). No prices. */
function EngineSettingRows({ fields, values, onChange, disabled }: { fields: readonly CardSetting[]; values: Record<string, unknown>; onChange: (key: string, v: unknown) => void;
    /** GUIDE FRAMES: rows greyed with the maker's reason (Ray 3.2's First frame look while guide frames are pinned). */
    disabled?: Record<string, string> }) {
    const row = (f: CardSetting) => {
        const v = values[f.key];
        let control: React.ReactNode;
        if (disabled?.[f.key]) return (
            <div key={f.key} className="muybridge-tool-param-row is-off" data-row="settings" data-setting={f.key} data-off="guide-frames">
                <label className="muybridge-tool-param-label">{f.label}</label>
                <span className="muybridge-tool-param-soon">{disabled[f.key]}</span>
            </div>
        );
        switch (f.kind) {
            case 'slider': {
                const centre = sliderCentre(f);
                const set = typeof v === 'number';
                const s = { min: f.min, max: f.max, step: f.step, def: centre };
                control = (
                    <span className="change-card__slider">
                        <input type="range" className="nodrag" aria-label={f.label} min={0} max={100} step={1} value={strengthToPos(set ? v as number : centre, s)}
                            onChange={e => { const nv = posToStrength(Number(e.target.value), s); onChange(f.key, f.def !== undefined && Math.abs(nv - f.def) < 1e-9 ? undefined : nv); }} />
                        <em>{set ? String(+(v as number).toFixed(3)) : f.def !== undefined ? String(f.def) : 'maker default'}</em>
                    </span>
                );
                break;
            }
            case 'choice': {
                const at = f.choices.findIndex(c => c.value === (v === undefined ? f.def : v));
                control = (
                    <StSelect variant="text" aria-label={f.label} value={at < 0 ? '' : String(at)}
                        onChange={e => { const c = f.choices[Number(e.target.value)]; onChange(f.key, e.target.value === '' || !c || c.value === f.def ? undefined : c.value); }}>
                        {f.def === undefined && <option value="">Maker default</option>}
                        {f.choices.map((c, i) => <option key={String(c.value)} value={String(i)}>{c.label}</option>)}
                    </StSelect>
                );
                break;
            }
            case 'switch': {
                const on = v === undefined ? f.def : v === true;
                control = (
                    <span className="change-card__seg2" role="group" aria-label={f.label}>
                        {[true, false].map(b => <button key={String(b)} type="button" className={on === b ? 'is-on' : ''} onClick={() => onChange(f.key, b === f.def ? undefined : b)}>{b ? 'On' : 'Off'}</button>)}
                    </span>
                );
                break;
            }
            case 'number':
                control = <input type="number" className="tool-card__text nodrag" aria-label={f.label} placeholder={f.def !== undefined ? String(f.def) : 'maker default'} step={f.integer ? 1 : 'any'}
                    value={typeof v === 'number' ? v : ''} onChange={e => onChange(f.key, e.target.value === '' ? undefined : Number(e.target.value))} />;
                break;
            case 'text':
                control = <input type="text" className="tool-card__text nodrag" aria-label={f.label} placeholder={f.placeholder ?? 'maker default'}
                    value={typeof v === 'string' ? v : ''} onChange={e => onChange(f.key, e.target.value === '' ? undefined : e.target.value)} />;
                break;
            case 'media': {
                const keys = (Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : []) as string[];
                const put = (i: number, k: string) => { const next = [...keys]; if (k) next[i] = k; else next.splice(i, 1); onChange(f.key, next.length ? next : undefined); };
                const word = f.media === 'image' ? 'Picture' : f.media === 'video' ? 'Clip' : 'Sound';
                control = (
                    <span className="change-card__media">
                        {keys.map((k, i) => <PictureSlot key={`${k}-${i}`} role={f.media} label={f.max > 1 ? `${i + 1}` : word} value={k} onChange={nk => put(i, nk)} />)}
                        {keys.length < f.max && <PictureSlot role={f.media} label={`+ ${word}`} value="" onChange={nk => put(keys.length, nk)} />}
                    </span>
                );
                break;
            }
        }
        return (
            <div key={f.key} className="muybridge-tool-param-row" data-row="settings" data-setting={f.key}>
                <label className="muybridge-tool-param-label">{f.label}{f.kind === 'media' && f.required ? ' *' : ''}</label>
                {control}
            </div>
        );
    };
    const main = fields.filter(f => !f.advanced);
    const more = fields.filter(f => f.advanced);
    return (
        <>
            {main.map(row)}
            {more.length > 0 && (
                <details className="change-card__more" data-row="settings" data-testid="change-more">
                    <summary>More settings ({more.length})</summary>
                    {more.map(row)}
                </details>
            )}
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════════
   CHANGE-CARDS-ONE-FACE (owner GO 2026-12-09, mockup v1 "Yes, that is perfect"): EVERY Change it card (Restyle,
   Reimagine, Replace Character, Relight / Day to Night, Replace Background, Edit Video / Clean Plate, VFX / Water,
   Layout to Render) draws ONE face, top→bottom:
     source row (thumb · "Shot 1A · Take 4" · real pixels · length) → "Model <official name ▾> · <door>" (ONE StSelect,
     grouped by where it runs, unusable rows greyed with the reason, NO Auto — starts on the decider's best) → the words
     → the picked engine's own settings (manifest `onlyFor`, e.g. Reimagine on Luma Ray) → Size (the picked engine's real sizes, ChangeSizeRows) → Draft / Final (only an engine with the maker's own draft
     + finish) → extra pictures (only an engine that takes them) → foot "result → new take on 1A" · Make it.
   NO price on the card (owner: costs only in Settings → Usage). ⤢ Expand = the SAME body big (ToolExpandOverlay) —
   rendered by THIS component, so card and window are one state; the card GROWS to fit (`--change` shell, never the fixed
   modifier box — in it the Model row, `overflow: hidden`, shrank to 0 and vanished); the values live in the node's `toolParams` (the AD's
   setParams writes there too, so the AD fills the same fields).
   ═══════════════════════════════════════════════════════════════════════ */

/** A Change it card = a clip tool on the GRID's video-to-video job (read off the manifest — never a hand list). */
export function isChangeCard(tool: Pick<ToolDef, 'inputMedia' | 'gridJob' | 'runState'>): boolean {
    return tool.inputMedia === 'video' && tool.gridJob === 'video-to-video' && tool.runState === 'byok';
}

/** The ROW ORDER every Change it card draws (lock: change-cards-one-face-lock). */
export const CHANGE_CARD_ROWS = ['source', 'model', 'words', 'settings', 'size', 'quality', 'inputs', 'foot'] as const;

/** The wired shot + the take the card SENDS: "Shot 1A · Take 4" — its recorded take by id (card-source-take), else the
 *  shown one (take-no-switch). card-source-take-2: + every take of the shot (the Source pick) and the pick itself. */
function useSourceTake(nodeId: string, recorded: unknown) {
    const shotNode = useStore(st => st.edges.find(e => e.target === nodeId && e.targetHandle === 'image-in')?.source ?? '');
    const segs = useSegments(st => st.segments);
    const seg = segs.find(x => `segment-${x.id}` === shotNode);
    const rec = seg?.clipId ? getClipKeyReader()?.(seg.clipId) : null;
    const pick = seg ? cardSourceTake(rec, seg.id, recorded) : null;
    const take = pick ? ('error' in pick ? null : pick.take ?? 1) : rec ? rec.takes?.find(t => t.active)?.take ?? 1 : null;
    return { shot: seg ? shotName(seg.id, segs) : null, take, pick, segId: seg?.id ?? null, rec, takes: rec?.takes ?? [] };
}

type RunOutcome = { ok: boolean; error?: string; needsKey?: { provider: string; url: string }; note?: string };

/** GUIDE-FRAMES leftover (owner 2026-12-09, mockup "Leo — space-suit look"): the Bin picture of the PICTURE card wired into
 *  this Change it card's picture slot (`CHANGE_HANDLES.pictureIn`, muybridge-connect) — an import card's own MediaKey, a
 *  storyboard picture card's shot-row picture. null = nothing wired (or the wired card has no durable picture). */
function useWiredPicture(nodeId: string): { key: string; label: string } | null {
    const src = useStore(st => {
        const e = st.edges.find(x => x.target === nodeId && x.targetHandle === CHANGE_HANDLES.pictureIn);
        const n = e ? st.nodes.find(x => x.id === e.source) : undefined;
        if (!n) return '';
        const d = (n.data ?? {}) as Record<string, unknown>;
        return JSON.stringify([n.type, d.mediaKey ?? '', d.mediaType ?? '', d.shotRowId ?? '', d.label ?? d.name ?? '']);
    });
    const rows = useProjectStore(st => st.project?.shotRows);
    if (!src) return null;
    const [type, mediaKey, mediaType, rowId, label] = JSON.parse(src) as string[];
    const key = type === 'importNode' ? (mediaType === 'image' || !mediaType ? mediaKey : '')
        : mediaKey || (rowId ? rows?.find(r => r.id === rowId)?.media?.imageRef ?? '' : '');
    return key && !key.startsWith('blob:') ? { key, label: label || 'wired picture' } : null;
}

function ChangeCardBody({ tool, nodeId, data, expanded, setExpanded }: { tool: ToolDef; nodeId: string; data: Record<string, unknown>; expanded: boolean; setExpanded: (v: boolean) => void }) {
    const params = (data.toolParams as Record<string, unknown> | undefined) ?? {};
    // Latest params, so two changes in one tick both land (copied from PerfReimaginePassiveChip).
    const latest = useRef(params);
    latest.current = params;
    const set = useCallback((patch: Record<string, unknown>) => {
        const next = { ...latest.current, ...patch };
        latest.current = next;
        (data.onToolParamsChange as ((id: string, p: Record<string, unknown>) => void) | undefined)?.(nodeId, next);
    }, [data, nodeId]);
    const values = params as Record<string, string | number>;

    const engine = String(params.preferredProvider ?? '') === 'auto' ? '' : String(params.preferredProvider ?? '');
    const ctx = useMemo(() => browserTruthContext(), []);
    const rows = useMemo(() => changeEngineRows(tool, ctx, engine), [tool, ctx, engine]);
    const picked = rows.find(r => r.id === engine);
    const seconds = useChangeCardSeconds(data);
    const videoUrl = data.sourceVideoUrl as string | undefined;
    const { shot, take, pick, segId, rec: shotRec, takes } = useSourceTake(nodeId, data.sourceTake);
    // the SENT take's pixels (its own take row), else its file probed — never the shown take's (card-source-take-2)
    const src = useClipSize(nodeId, videoUrl, pick && !('error' in pick) ? pick.measured : undefined);
    const { updateNodeData } = useReactFlow();
    const [wireErr, setWireErr] = useState<string | null>(null);
    // THE one action (card-source-take wireCardTake) — the AD's setToolCard `take` writes the SAME `sourceTake`
    const wireTake = (n: number) => {
        if (!segId) return;
        const w = wireCardTake(shotRec, segId, n);
        if ('error' in w) { setWireErr(w.error); appToast.error(w.error, undefined, 'VPB · ' + tool.label); return; }
        setWireErr(null);
        updateNodeData(nodeId, { sourceTake: w.sourceTake });
    };

    // NO Auto (owner 2026-12-09): a card with no engine starts on THE decider's best usable engine for this job — the same
    // answer Auto used to run — written onto the card so what it shows is what Make it sends.
    const [seedErr, setSeedErr] = useState<string | null>(null);
    useEffect(() => {
        if (engine) return;
        let live = true;
        import('./run-modifier').then(m => m.changeCardCell(tool.key, {}, seconds))
            .then(c => { if (!live) return; if ('error' in c) setSeedErr(c.error); else { setSeedErr(null); set({ preferredProvider: c.pick }); } })
            .catch(e => { if (live) setSeedErr(e instanceof Error ? e.message : String(e)); });
        return () => { live = false; };
    }, [engine, tool.key, seconds, set]);

    // LTX-LATEST (owner 2026-12-10): a saved pick its maker retired → the successor is PRE-PICKED (written, never run) and
    // the card says why, until the director picks a model themselves.
    useEffect(() => {
        const r = engine ? retiredPick(engine) : null;
        if (r) set({ preferredProvider: r.next ?? '', retiredNote: r.words });
    }, [engine, set]);
    const retiredNote = typeof params.retiredNote === 'string' ? params.retiredNote : '';

    const draftable = engine ? engineHasDraft(engine) : false;
    // CHANGE-CARDS-SETTINGS: the picked engine's own settings (its manifest) — values in toolParams.settings, keyed by the
    // setting's key; only the PICKED engine's keys are ever sent (run-modifier changeCardSettings).
    const own = useMemo(() => engineSettings(engine), [engine]);
    const settings = (params.settings as Record<string, unknown> | undefined) ?? {};
    // GUIDE FRAMES (owner GO 2026-12-09): the strip follows the PICKED model (ModelSpec.guideFrames): pinned / Start + End /
    // none. Pins live on the card (`toolParams.guidePins`, by id, Bin MediaKeys) — the AD reads and writes the same list.
    const guide = guideFramesOf(engine);
    const pins = guidePinsOf(params.guidePins);
    const setPins = useCallback((next: GuidePin[]) => set({ guidePins: next }), [set]);
    const pinned = pinsForSpec(guide, pins);
    const missing = cardSettingsMissing(own, settings) ?? guideBlock(guide, pins, settings, picked?.label);
    const stripKeys = stripSettingKeys(guide);
    const sizeOwn = own.find(f => f.kind === 'choice' && f.size);
    const offRows = guide?.kind === 'pinned' && guide.excludes && pinned.length ? { [guide.excludes]: 'Guide frames are in use' } : undefined;
    const slot = extraPictureSlot(tool.key, engine);
    // a picture card on the slot's cable fills the slot (the SAME field the picker writes — the run and the AD read it)
    const wired = useWiredPicture(nodeId);
    useEffect(() => { if (slot && wired && latest.current[slot.id] !== wired.key) set({ [slot.id]: wired.key }); }, [slot?.id, wired?.key, set]); // eslint-disable-line react-hooks/exhaustive-deps

    // the PICKED engine's own settings (Reimagine on Luma Ray: Preservation, Pose…) — from the manifest, only for the door
    // that reads them (`onlyFor`); never sent to another engine.
    const door = engine.split('|')[0];
    const offEngine = (tool.params ?? []).filter(p => p.onlyFor && p.onlyFor !== door).map(p => p.id);
    // ── Make it (the card's own Run — buildOnModifierRun; the reason of a failure is in the line, always) ──
    const [run, setRun] = useState<{ state: 'idle' | 'running' | 'done' | 'error'; msg?: string }>({ state: 'idle' });
    const [fitNote, setFitNote] = useState<string | null>(null);
    const makeIt = useCallback(async () => {
        const onModifierRun = data.onModifierRun as ((id: string, p: Record<string, unknown>) => Promise<RunOutcome>) | undefined;
        const fail = (m: string) => { setRun({ state: 'error', msg: m }); appToast.error(failLine(tool.label, m), undefined, 'VPB · ' + tool.label); };
        if (!onModifierRun) { fail('Make it is not wired for this card — reload the page, then try again.'); return; }
        setRun({ state: 'running' });
        try {
            const sent: Record<string, unknown> = { ...latest.current };
            for (const id of offEngine) delete sent[id];
            const r = await onModifierRun(nodeId, sent);
            // TAKE SHAPE FIT: the fit line stays on the card (fitted, or "couldn't fit … kept …") — never only a green flash.
            setFitNote(r.ok ? r.note ?? null : null);
            if (r.ok) { setRun({ state: 'done' }); window.setTimeout(() => setRun({ state: 'idle' }), 1600); }
            else fail(r.needsKey ? `Add your ${r.needsKey.provider} key in Settings to run this.` : (r.error || 'the run failed and gave no reason.'));
        } catch (e) { fail(e instanceof Error && e.message ? e.message : String(e)); }
    }, [data, nodeId, tool.label, offEngine.join()]); // eslint-disable-line react-hooks/exhaustive-deps

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();
    const promptParam = tool.params?.find(p => p.id === 'prompt');
    const sizeParam = tool.params?.find(p => p.type === 'size');
    const extraSelects = (tool.params ?? []).filter(p => p.type === 'select' && !offEngine.includes(p.id));
    const resultUrl = useResolvedKey(data.resultMediaKey as string | undefined);
    const where = shot ? `new take on ${shot.replace(/^Shot /, '')}` : 'a new clip';

    const setSetting = (k: string, v: unknown) => { const next = { ...((latest.current.settings as Record<string, unknown> | undefined) ?? {}) }; if (v === undefined) delete next[k]; else next[k] = v; set({ settings: next }); };
    // the strip owns its pictures + strengths (Start + End) and the Size slot owns the maker's size words — never twice
    const rowsShown = own.filter(f => f !== sizeOwn && !stripKeys.includes(f.key));
    const strengthRow = (k: string | undefined) => { const f = k ? own.find(x => x.key === k) : undefined; return f ? <EngineSettingRows fields={[f]} values={settings} onChange={setSetting} /> : null; };
    const sourceWords = shot ? `${shot}${take ? ` · Take ${take}` : ''}` : undefined;
    const fields = (big: boolean) => (
        <>
            <div className="change-card__src" data-row="source" data-testid="change-src">
                {!big && (data.sourceImageUrl ? <img src={data.sourceImageUrl as string} alt="" />
                    : videoUrl ? <video src={videoUrl} muted preload="metadata" /> : <span className="change-card__src-empty" />)}
                <span className="change-card__src-t">
                    <b>{shot ?? (videoUrl ? 'Wired clip' : 'No clip wired in')}</b>
                    {shot && takes.length > 1 ? (
                        <> · <StSelect variant="text" aria-label={`${tool.label} source take`} data-testid="change-src-take" value={String(take ?? '')}
                            onChange={e => wireTake(Number(e.target.value))}>
                            {take === null && <option value="">pick a take</option>}
                            {takes.map(t => <option key={t.take} value={String(t.take)} disabled={!t.key} title={t.key ? undefined : 'no saved file'}>
                                {`Take ${t.take}${t.width && t.height ? ` · ${t.width} × ${t.height}` : ''}${t.active ? ' (on the timeline)' : ''}`}</option>)}
                        </StSelect></>
                    ) : null}<br />
                    <span data-testid="change-src-line">{shot ? (sourceTakeWords(pick && !('error' in pick) && src ? { ...pick, measured: { width: src.w, height: src.h } } : pick) ?? '') : src ? `${src.w} × ${src.h}` : SIZE_UNREAD}</span>
                    {seconds ? ` · ${seconds.toFixed(1)} s` : ''}
                    {wireErr && <><br /><span className="muybridge-tool-param-soon">{wireErr}</span></>}
                </span>
            </div>
            <div className="change-card__engine" data-row="model">
                Model{' '}
                {rows.length === 0 ? <span className="muybridge-tool-param-soon">no engine can do this card&apos;s job</span> : (
                    <StSelect variant="text" aria-label={`${tool.label} model`} value={engine} data-testid="change-model"
                        onChange={e => set({ preferredProvider: e.target.value, retiredNote: undefined })}>
                        {!engine && <option value="">{seedErr ? 'pick one' : 'finding the best…'}</option>}
                        {[...new Set(rows.map(r => r.group))].map(g => (
                            <optgroup key={g} label={g}>
                                {rows.filter(r => r.group === g).map(r => <option key={r.id} value={r.id} disabled={!r.usable} title={r.usable ? undefined : r.reason}>{r.label}</option>)}
                            </optgroup>
                        ))}
                    </StSelect>
                )}
                {picked && <em> · {picked.group}</em>}
            </div>
            {seedErr && !engine && <div className="muybridge-tool-param-soon" role="alert">{seedErr}</div>}
            {retiredNote && <div className="muybridge-tool-param-soon" role="status" data-testid="change-retired">{retiredNote}{picked ? ` (${picked.label} picked — Make it when ready)` : ''}</div>}
            <textarea className={`change-card__words nodrag${big ? ' is-big' : ''}`} data-row="words" data-testid="change-words"
                value={String(params.prompt ?? '')} placeholder={promptParam?.label ?? 'Say the change…'} spellCheck
                rows={big ? 5 : 2} onChange={e => set({ prompt: e.target.value })} onContextMenu={stop} onPointerDown={stop} />
            {extraSelects.map(p => (
                <div key={p.id} className="muybridge-tool-param-row" data-row="settings">
                    <label className="muybridge-tool-param-label">{p.label}</label>
                    <StSelect value={String(params[p.id] ?? p.default ?? '')} onChange={e => set({ [p.id]: e.target.value })}>
                        {(p.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                    </StSelect>
                </div>
            ))}
            {rowsShown.length > 0 && <EngineSettingRows fields={rowsShown} values={settings} onChange={setSetting} disabled={offRows} />}
            {sizeOwn ? (
                <div data-row="size" data-testid="change-size-maker">
                    <EngineSettingRows fields={[sizeOwn]} values={settings} onChange={setSetting} />
                    <div className="muybridge-tool-param-desc">The maker&apos;s own size words — it publishes no pixel size; the exact size shows after the first take.</div>
                </div>
            ) : sizeParam && engine && (
                <div data-row="size"><ChangeSizeRows tool={tool} nodeId={nodeId} data={data} values={values} onPick={(v) => set({ [sizeParam.id]: v })} /></div>
            )}
            {draftable && (
                <div className="muybridge-tool-param-row" data-row="quality">
                    <label className="muybridge-tool-param-label">Quality</label>
                    <span className="change-card__seg2" data-testid="change-quality">
                        {(['draft', 'final'] as const).map(q => (
                            <button key={q} type="button" className={(params.quality ?? 'final') === q ? 'is-on' : ''} onClick={() => set({ quality: q })}>{q === 'draft' ? 'Draft' : 'Final'}</button>
                        ))}
                    </span>
                </div>
            )}
            {guide && !big && (
                <div data-row="inputs"><GuideFramesStrip spec={guide} pins={pins} onChange={setPins} engineName={picked?.label ?? 'This model'} prompt={String(params.prompt ?? '')} /></div>
            )}
            {/* the picture slot's port: an anchor at the slot row's own height (static position), on the card's left edge —
                outside the row so the 20 px port never squeezes it (change-cards-real-layout) */}
            {slot && !big && (
                <span aria-hidden className="change-card__port" style={{ position: 'absolute', left: 0, width: 0, height: 28 }}>
                    <Handle type="target" position={Position.Left} id={CHANGE_HANDLES.pictureIn} className="muybridge-rf-handle muybridge-rf-handle--input"
                        title={`${slot.label} — wire a picture card here`} data-testid="change-picture-in" />
                </span>
            )}
            {slot && (
                <div className={`muybridge-tool-param-row${big ? ' picture-slot--big' : ''}`} data-row="inputs">
                    <label className="muybridge-tool-param-label">{slot.label}</label>
                    <PictureSlot label={wired && params[slot.id] === wired.key ? `${slot.label} · ${wired.label}` : slot.label} value={String(params[slot.id] ?? '')} onChange={(v) => set({ [slot.id]: v })} />
                </div>
            )}
            {run.state === 'error' && run.msg && <div className="muybridge-tool-run-error" role="alert" data-testid="change-error">{run.msg}</div>}
            {fitNote && <div className={/couldn't/.test(fitNote) ? 'muybridge-tool-run-error' : 'muybridge-tool-param-desc'} role={/couldn't/.test(fitNote) ? 'alert' : undefined} data-testid="change-fit-note">{fitNote}</div>}
        </>
    );
    const foot = (
        <div className="change-card__foot" data-row="foot">
            <span className="change-card__foot-t">{missing ? <span role="alert" data-testid="change-missing">{missing}</span> : <>result → {where}</>}</span>
            <button type="button" className="tool-card__go nodrag" title={missing ?? undefined}
                onClick={makeIt} disabled={run.state === 'running' || run.state === 'done' || !engine || !!missing}>
                {run.state === 'done' ? '✓ New take made' : run.state === 'running' ? 'Making…' : 'Make it'}
            </button>
        </div>
    );
    return (
        <div className="muybridge-tool-param-body change-card nodrag" onPointerDown={stop} data-testid="change-card">
            {fields(false)}
            {foot}
            {expanded && (
                <ToolExpandOverlay name={changeCardName(tool.key, tool.label, params)} onClose={() => setExpanded(false)} sourceUrl={videoUrl}
                    sourceLabel={sourceWords} resultUrl={resultUrl ?? undefined} durationSec={seconds}
                    guide={guide ? (monitor) => (
                        <GuideFramesStrip spec={guide} pins={pins} onChange={setPins} engineName={picked?.label ?? 'This model'} prompt={String(params.prompt ?? '')}
                            sourceLabel={sourceWords} monitor={monitor}
                            startExtra={guide.kind === 'start-end' ? strengthRow(guide.startStrength) : undefined}
                            endExtra={guide.kind === 'start-end' ? strengthRow(guide.endStrength) : undefined} />
                    ) : undefined} foot={foot}>
                    {fields(true)}
                </ToolExpandOverlay>
            )}
        </div>
    );
}

/** A vault key → a playable URL (display only; the key is the durable thing). */
function useResolvedKey(key: string | undefined): string | null {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        if (!key) { setUrl(null); return; }
        resolveMediaUrl(key).then(u => { if (live) setUrl(u ?? null); })
            .catch(e => { if (live) setUrl(null); bell(`The card's result could not be read from the Bin: ${e instanceof Error ? e.message : String(e)}`, 'error', undefined, 'VPB'); });
        return () => { live = false; };
    }, [key]);
    return url;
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
                const m = outcome.error || 'the run failed and gave no reason.';
                setRunStatus('error'); setRunMsg(m);
                appToast.error(failLine(tool.label, m), undefined, 'VPB · ' + tool.label);
            }
        } catch (e) {
            const m = e instanceof Error && e.message ? e.message : String(e) || 'the run failed and gave no reason.';
            setRunStatus('error'); setRunMsg(m);
            appToast.error(failLine(tool.label, m), undefined, 'VPB · ' + tool.label);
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

            {/* Param controls (hidden while the picker shows; Skin uses its own engine UI) */}
            {!showEnginePicker && !isSkin && (tool.params ?? []).map(p => p.type === 'size' ? (
                <ChangeSizeRows key={p.id} tool={tool} nodeId={nodeId} data={data} values={values} onPick={(v) => handleChange(p.id, v)} />
            ) : (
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
                    {p.type === 'picture' && (
                        <PictureSlot label={p.label} value={String(values[p.id] ?? '')} onChange={(v) => handleChange(p.id, v)} />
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
                        {runStatus === 'done' ? '✓ Added to Bin' : runStatus === 'running' ? 'Making…' : 'Make it'}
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

    // ⤢ EXPAND (owner GO 2026-12-09): the window's open/closed lives in the card's data (`expanded`) — the AD's card door
    // opens/closes the SAME window (one action, two doors). Not saved as a reason to reopen: a hidden canvas closes it.
    const change = isChangeCard(tool);
    const { updateNodeData } = useReactFlow();
    const expanded = change && d.expanded === true;
    const setExpanded = useCallback((v: boolean) => updateNodeData(id, { expanded: v }), [id, updateNodeData]);
    useCloseWhenCanvasHidden(expanded, useCallback(() => setExpanded(false), [setExpanded]));

    return (
        <div className={`muybridge-modifier-shell muybridge-modifier-shell--${kind}${change ? ' muybridge-modifier-shell--change' : ''}${isPoofing ? ' muybridge-node-poof' : ''}${(toolKey === 'coverage' || toolKey === 'skin') ? ' is-coverage' : ''}`}>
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
            {/* A CLIP tool (tool.inputMedia 'video': Restyle, Relight, Edit Video…) is fed on 'image-in' — what the card's + dial
                and the timeline's Change-it rows write and what the source resolver reads. Its kind's own frozen id above stays
                for saved wires; without this one React Flow dropped the clip cable (error 008), so the card looked unwired. */}
            {tool.inputMedia === 'video' && meta.targetHandle.id !== 'image-in' && (
                <Handle type="target" position={Position.Top} id="image-in" title="Clip in" className={meta.targetHandle.cssClass} />
            )}

            {/* ─── Header (one shared layout: icon + label + optional inline description) ─── */}
            <div
                className="muybridge-modifier-header nodrag"
                onPointerDown={stopPointer}
            >
                <span className="muybridge-modifier-header-icon">{TOOL_ICONS[tool.iconKey] || null}</span>
                <span className="muybridge-modifier-header-label">{change ? changeCardName(tool.key, tool.label, d.toolParams as Record<string, unknown> | undefined) : tool.label}</span>
                {change && <span className="tool-card__kind">tool</span>}
                {change && Array.isArray(d.results) && (d.results as string[]).length > 0 && (
                    <StSelect variant="text" aria-label={`${tool.label} version`} value={String(d.resultMediaKey ?? '')}
                        onChange={e => updateNodeData(id, { resultMediaKey: e.target.value })}>
                        {(d.results as string[]).map((k, i) => <option key={k} value={k}>{`v${i + 1}`}</option>)}
                    </StSelect>
                )}
                {change && (
                    <button type="button" className="tool-card__expand nodrag" data-testid="tool-expand-btn" title="Open this card big (Esc closes)"
                        onClick={(e) => { e.stopPropagation(); setExpanded(true); }}>⤢ Expand</button>
                )}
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
            {change && <ChangeCardBody tool={tool} nodeId={id} data={d} expanded={expanded} setExpanded={setExpanded} />}
            {toolKey === 'blocking' && (
                <BlockingPassiveChip nodeId={id} data={d} />
            )}
            {toolKey === 'step-inside' && (
                <StepInsidePassiveChip nodeId={id} data={d} />
            )}
            {/* All other tools: render params from the manifest */}
            {!change && !['prompt','emotion','fx','crop','edit','motion','performance-reimagine','blocking','step-inside'].includes(toolKey) && tool.params && (
                <ToolParamBody tool={tool} nodeId={id} data={d} />
            )}
            {!change && !['prompt','emotion','fx','crop','edit','motion','performance-reimagine','blocking','step-inside'].includes(toolKey) && !tool.params && (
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
    // A Change it card grows to fit its rows (nothing hidden) → not a fixed box → measured fallback.
    const t = TOOL_BY_KEY[key];
    if (t && isChangeCard(t)) return null;
    return { w: CARD_W, rows: 0, h: { css: 'var(--card-h, 270px)', px: h => h } };
});
