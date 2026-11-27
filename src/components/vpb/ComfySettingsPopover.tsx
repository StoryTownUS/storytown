'use client';

import { useState, useRef, useEffect } from 'react';
import { getProviderConfig, saveProviderConfig, setComfyMachine } from '@/lib/providerStore';

import { StSelect } from '@/components/ui/select';
/* ─── Speed Presets ─── */
export const SPEED_PRESETS = {
    turbo:    { label: '⚡ Turbo',    quality: 'draft' as const, steps: 4,  upscale: 0, desc: '~1-2 min — fast iteration' },
    fast:     { label: '🏃 Fast',     quality: 'draft' as const, steps: 8,  upscale: 0, desc: '~3-4 min — good draft quality' },
    balanced: { label: '⚖️ Balanced', quality: 'final' as const, steps: 10, upscale: 0, desc: '~8-10 min — refined, no upscale' },
    quality:  { label: '✨ Quality',  quality: 'final' as const, steps: 15, upscale: 0, desc: '~17 min — best quality' },
    ultra:    { label: '💎 Ultra',    quality: 'final' as const, steps: 15, upscale: 2, desc: '~25 min — 2x upscale 1080p' },
} as const;
export type PresetKey = keyof typeof SPEED_PRESETS;

export function detectPreset(quality: string, steps: number, upscale: number): PresetKey | null {
    for (const [key, p] of Object.entries(SPEED_PRESETS)) {
        if (p.quality === quality && p.steps === steps && p.upscale === upscale) return key as PresetKey;
    }
    return null;
}

/* ─── ComfyUI Settings Popover (bottom toolbar) ─── */
export default function ComfySettingsPopover({
    quality, fidelity, steps, seed, loraStrength, upscale, fp8,
    onQualityChange, onFidelityChange, onStepsChange, onSeedChange, onLoraStrengthChange, onUpscaleChange, onFp8Change,
}: {
    quality: 'draft' | 'final';
    fidelity: number;
    steps: number;
    seed?: number;
    loraStrength: number;
    upscale: number;
    fp8: boolean;
    onQualityChange: (v: 'draft' | 'final') => void;
    onFidelityChange: (v: number) => void;
    onStepsChange: (v: number) => void;
    onSeedChange: (v: number | undefined) => void;
    onLoraStrengthChange: (v: number) => void;
    onUpscaleChange: (v: number) => void;
    onFp8Change: (v: boolean) => void;
}) {
    const [open, setOpen] = useState(false);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // ── Directive #68: user's own ComfyUI server URL (BYO-server) ──
    const [comfyUrl, setComfyUrl] = useState('');
    const [urlStatus, setUrlStatus] = useState<'idle' | 'checking' | 'connected' | 'unreachable'>('idle');
    useEffect(() => {
        setComfyUrl(getProviderConfig().comfyUrl || '');
    }, []);

    const saveAndCheckUrl = async () => {
        const trimmed = comfyUrl.trim();
        // Persist first — the URL survives reloads even if the server is off right now
        // Edits the machine in use (render box or cloud GPU) — Settings → Run locally picks which.
        const cfg = getProviderConfig();
        saveProviderConfig(setComfyMachine(cfg, cfg.comfyActive ?? 'local', { url: trimmed }));
        setUrlStatus('checking');
        try {
            // Probe runs on the Next server (it can reach localhost/tailnet URLs)
            const q = trimmed ? `?url=${encodeURIComponent(trimmed)}` : '';
            // GPU-APP-FIXES: the machine's token rides in the header (a gated GPU answers 401 without it).
            const { comfyKeyHeaders } = await import('@/lib/ai/comfyui-client');
            const res = await fetch(`/api/providers${q}`, { headers: comfyKeyHeaders() });
            const data = await res.json();
            setUrlStatus(data?.comfyui?.connected ? 'connected' : 'unreachable');
        } catch {
            setUrlStatus('unreachable');
        }
    };

    const activePreset = detectPreset(quality, steps, upscale);
    const presetLabel = activePreset ? SPEED_PRESETS[activePreset].label : '🔧 Custom';

    // Close on outside click
    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as globalThis.Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    const applyPreset = (key: PresetKey) => {
        const p = SPEED_PRESETS[key];
        onQualityChange(p.quality);
        onStepsChange(p.steps);
        onUpscaleChange(p.upscale);
    };

    return (
        <div className="comfy-popover-anchor" ref={ref}>
            <button
                className={`muybridge-rf-toolbar-btn ${open ? 'muybridge-rf-toolbar-btn--active' : ''}`}
                onClick={() => setOpen(!open)}
                title="Local GPU render settings"
            >
                <span className="muybridge-rf-toolbar-icon">⚙️</span>
                {presetLabel}
            </button>

            {open && (
                <div className="comfy-popover" style={{ width: 280 }}>
                    <div className="comfy-popover-title">Local GPU Settings</div>
                    <div className="comfy-settings-body">

                        {/* Server URL — point Story Town at your own ComfyUI (Directive #68) */}
                        <div className="comfy-setting-row">
                            <label>Server URL</label>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                <input
                                    type="text"
                                    className="comfy-seed-input"
                                    style={{ flex: 1, fontSize: 11 }}
                                    value={comfyUrl}
                                    placeholder="http://localhost:8188"
                                    onChange={e => { setComfyUrl(e.target.value); setUrlStatus('idle'); }}
                                    onKeyDown={e => { if (e.key === 'Enter') saveAndCheckUrl(); }}
                                />
                                <button
                                    className="comfy-toggle-btn"
                                    style={{ padding: '4px 8px', fontSize: 11 }}
                                    onClick={saveAndCheckUrl}
                                    disabled={urlStatus === 'checking'}
                                >
                                    {urlStatus === 'checking' ? '…' : 'Save'}
                                </button>
                            </div>
                            <div style={{ fontSize: 10, marginTop: 2, opacity: urlStatus === 'idle' ? 0.5 : 0.9 }}>
                                {urlStatus === 'connected' && <span style={{ color: 'var(--gold)' }}>connected ✓</span>}
                                {urlStatus === 'unreachable' && <span style={{ color: '#e5534b' }}>unreachable — is ComfyUI running?</span>}
                                {urlStatus === 'checking' && 'checking…'}
                                {urlStatus === 'idle' && 'Your ComfyUI address — Tailscale (*.ts.net) or localhost'}
                            </div>
                        </div>

                        {/* Speed Presets — one-click optimization */}
                        <div className="comfy-setting-row">
                            <label style={{ marginBottom: 4 }}>Speed Preset</label>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {(Object.entries(SPEED_PRESETS) as [PresetKey, typeof SPEED_PRESETS[PresetKey]][]).map(([key, p]) => (
                                    <button
                                        key={key}
                                        className={`comfy-toggle-btn ${activePreset === key ? 'active' : ''}`}
                                        onClick={() => applyPreset(key)}
                                        title={p.desc}
                                        style={{ textAlign: 'left', padding: '5px 8px', fontSize: 12 }}
                                    >
                                        {p.label}
                                        <span style={{ float: 'right', opacity: 0.5, fontSize: 10 }}>{p.desc.split('—')[0]}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* FP8 Quantization toggle */}
                        <div className="comfy-setting-row">
                            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                                <input type="checkbox"
                                    checked={fp8}
                                    onChange={e => onFp8Change(e.target.checked)}
                                    style={{ accentColor: 'var(--gold)' }}
                                />
                                ⚡ FP8 Quantization
                            </label>
                            <div style={{ fontSize: 10, opacity: 0.5, marginTop: 2, lineHeight: 1.4 }}>
                                ~50% less VRAM, slightly lower fidelity. Requires FP8 model variant downloaded.
                            </div>
                        </div>

                        {/* Advanced toggle */}
                        <div className="comfy-setting-row" style={{ marginTop: 6 }}>
                            <button
                                onClick={() => setShowAdvanced(!showAdvanced)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 11, padding: 0, display: 'flex', alignItems: 'center', gap: 4 }}
                            >
                                {showAdvanced ? '▾' : '▸'} Advanced Controls
                            </button>
                        </div>

                        {showAdvanced && (
                            <>
                                {/* Fidelity slider */}
                                <div className="comfy-setting-row">
                                    <label>Fidelity <span className="comfy-setting-value">{fidelity.toFixed(1)}</span></label>
                                    <input type="range" min="0" max="1" step="0.1"
                                        value={fidelity} onChange={e => onFidelityChange(parseFloat(e.target.value))}
                                        className="comfy-slider" title="0 = pixel-perfect first frame, 1 = creative freedom"
                                    />
                                    <div className="comfy-slider-labels"><span>Pixel-perfect</span><span>Creative</span></div>
                                </div>

                                {/* Steps */}
                                <div className="comfy-setting-row">
                                    <label>Steps <span className="comfy-setting-value">{steps}</span></label>
                                    <input type="range" min="4" max="30" step="1"
                                        value={steps} onChange={e => onStepsChange(parseInt(e.target.value))}
                                        className="comfy-slider" title="More steps = better quality, slower"
                                    />
                                </div>

                                {/* Seed */}
                                <div className="comfy-setting-row">
                                    <label>Seed</label>
                                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                        <input type="number" value={seed ?? ''} placeholder="Random"
                                            onChange={e => onSeedChange(e.target.value ? parseInt(e.target.value) : undefined)}
                                            className="comfy-seed-input" title="Leave empty for random seed"
                                        />
                                        <button className="comfy-seed-dice"
                                            onClick={() => onSeedChange(Math.floor(Math.random() * 999999))}
                                            title="Roll random seed"
                                        >🎲</button>
                                    </div>
                                </div>

                                {/* LoRA Strength */}
                                <div className="comfy-setting-row">
                                    <label>LoRA Strength <span className="comfy-setting-value">{loraStrength.toFixed(2)}</span></label>
                                    <input type="range" min="0" max="1" step="0.05"
                                        value={loraStrength} onChange={e => onLoraStrengthChange(parseFloat(e.target.value))}
                                        className="comfy-slider" title="Distilled LoRA strength — higher = faster but less precise"
                                    />
                                </div>

                                {/* Resolution / Upscale */}
                                <div className="comfy-setting-row">
                                    <label>Resolution</label>
                                    <StSelect style={{ width: '100%' }}
                                        value={upscale}
                                        onChange={e => onUpscaleChange(parseFloat(e.target.value))}
                                        disabled={quality === 'draft'}
                                        title={quality === 'draft' ? 'Upscale only available in Final mode' : 'Output resolution (base is 960×544)'}
                                    >
                                        <option value={0}>540p (960×544) — native</option>
                                        <option value={2}>1080p (1920×1088) — neural 2x ✨</option>
                                    </StSelect>
                                    {quality === 'draft' && <div style={{ fontSize: 10, opacity: 0.4 }}>Final mode only</div>}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
