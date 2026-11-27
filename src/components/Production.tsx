'use client';

import React, { useState } from 'react';
import Slider from './Slider';
import {
    Turtle, Music, Zap, Shuffle,
    Building2, Users, Clapperboard,
    Camera, Film, Briefcase, HeartHandshake,
    Shield, Crosshair, Flame,
} from 'lucide-react';
import {
    ProductionSettings,
    Platform,
    SliderValues,
    RiskMode,
    PacingMode,
    VisualTone,
    CreativeControls as CreativeControlsType,
} from '@/lib/types';
import { useI18n } from '@/lib/i18n';

interface ProductionProps {
    production: ProductionSettings;
    creative: CreativeControlsType;
    visualTone?: VisualTone;
    onProductionChange: (data: ProductionSettings) => void;
    onCreativeChange: (data: CreativeControlsType) => void;
    onVisualToneChange: (tone: VisualTone) => void;
    campaignMode?: boolean;
}

const PLATFORMS: { value: Platform; label: string; icon: React.ReactNode; desc: string }[] = [
    {
        value: 'vertical', label: 'Vertical', desc: '9:16 — Reels, TikTok, Stories',
        icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2" width="12" height="20" rx="3" /><line x1="12" y1="18" x2="12" y2="18" /></svg>,
    },
    {
        value: 'landscape', label: 'Landscape', desc: '16:9 — YouTube, Cinema',
        icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="3" /><polygon points="10 9 15 12 10 15 10 9" /></svg>,
    },
];



const RISK_MODES: { value: RiskMode; label: string; icon: React.ReactNode; desc: string }[] = [
    { value: 'safe', label: 'Safe', icon: <Shield size={16} />, desc: 'Measured. No surprises.' },
    { value: 'standard', label: 'Standard', icon: <Crosshair size={16} />, desc: 'Clear and engaging.' },
    { value: 'bold', label: 'Bold', icon: <Flame size={16} />, desc: 'Edgy and scroll-stopping.' },
];

const PACING_MODES: { value: PacingMode; label: string; icon: React.ReactNode; desc: string }[] = [
    { value: 'slow', label: 'Breathing', icon: <Turtle size={16} />, desc: 'Sparse events. Let moments land.' },
    { value: 'moderate', label: 'Balanced', icon: <Music size={16} />, desc: 'Natural event density. Room to breathe.' },
    { value: 'fast', label: 'Compressed', icon: <Zap size={16} />, desc: 'Dense events. Tight rhythm.' },
    { value: 'mixed', label: 'Dynamic', icon: <Shuffle size={16} />, desc: 'Varied density. AI distributes.' },
];

const VISUAL_TONES: { value: VisualTone; label: string; icon: React.ReactNode; desc: string }[] = [
    { value: 'documentary', label: 'Documentary', icon: <Camera size={16} />, desc: 'Raw, authentic. Real-world visual language.' },
    { value: 'cinematic', label: 'Cinematic', icon: <Film size={16} />, desc: 'Film-grade lighting and composition.' },
    { value: 'corporate', label: 'Corporate', icon: <Briefcase size={16} />, desc: 'Clean, professional. Brand-safe.' },
    { value: 'warm-community', label: 'Heartfelt', icon: <HeartHandshake size={16} />, desc: 'Warm tones. Human connection.' },
];

/* ── Slider presets for quick one-click tone ── */
const SLIDER_PRESETS: { label: string; icon: React.ReactNode; sliders: SliderValues; pacing: PacingMode }[] = [
    { label: 'Corporate', icon: <Building2 size={14} />, sliders: { voice: 80, tension: 20, poetics: 10, wit: 0, texture: 70 }, pacing: 'slow' },
    { label: 'Community', icon: <Users size={14} />, sliders: { voice: 30, tension: 40, poetics: 50, wit: 20, texture: 50 }, pacing: 'moderate' },
    { label: 'Urgent', icon: <Zap size={14} />, sliders: { voice: 70, tension: 90, poetics: 10, wit: 0, texture: 80 }, pacing: 'fast' },
    { label: 'Cinematic', icon: <Clapperboard size={14} />, sliders: { voice: 60, tension: 50, poetics: 90, wit: 10, texture: 90 }, pacing: 'moderate' },
];

export default function Production({
    production, creative, visualTone,
    onProductionChange, onCreativeChange, onVisualToneChange,
    campaignMode = false,
}: ProductionProps) {
    const { t } = useI18n();
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [tonePickerOpen, setTonePickerOpen] = useState(false);
    const [pacingPickerOpen, setPacingPickerOpen] = useState(false);
    const [riskPickerOpen, setRiskPickerOpen] = useState(false);

    const updateSlider = (key: keyof SliderValues, value: number) => {
        onCreativeChange({ ...creative, sliders: { ...creative.sliders, [key]: value } });
    };

    const handleFactsChange = (text: string) => {
        const facts = text.split('\n');
        onProductionChange({ ...production, mustIncludeFacts: facts });
    };

    return (
        <div className="step-content">
            <div className="step-header">
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="2" y="2" width="20" height="20" rx="2.18" /><line x1="7" y1="2" x2="7" y2="22" /><line x1="17" y1="2" x2="17" y2="22" /><line x1="2" y1="12" x2="22" y2="12" /><line x1="2" y1="7" x2="7" y2="7" /><line x1="2" y1="17" x2="7" y2="17" /><line x1="17" y1="7" x2="22" y2="7" /><line x1="17" y1="17" x2="22" y2="17" />
                    </svg>
                </div>
                <div>
                    <h2 className="step-title">{t('step.production')}</h2>
                    <p className="step-description">{t('anchor.productionDesc')}</p>
                </div>
            </div>

            {/* ── 1. Platform ── */}
            <div className="form-group">
                <label className="form-label">{t('constraints.platform')}</label>
                <div className="button-group">
                    {PLATFORMS.map((p) => (
                        <button
                            key={p.value}
                            type="button"
                            className={`selector-button ${production.platform === p.value ? 'active' : ''}`}
                            onClick={() => onProductionChange({ ...production, platform: p.value })}
                        >
                            <span className="selector-icon">{p.icon}</span>
                            <span>{p.label}</span>
                            <span style={{ fontSize: '0.65rem', color: 'var(--text-tertiary)', fontWeight: 400 }}>{p.desc}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* ── 2. Visual Tone — floating action menu ── */}
            <div className="form-group">
                <label className="form-label">
                    {t('anchor.visualTone')}
                    <span className="form-hint">{t('anchor.visualToneHint')}</span>
                </label>

                {/* STATE A: Picker open → show tone cards */}
                {tonePickerOpen && (
                    <div className="spring-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                        {VISUAL_TONES.map((tone, i) => {
                            const isActive = visualTone === tone.value;
                            return (
                                <button
                                    key={tone.value}
                                    type="button"
                                    className={`voice-card spring-in delay-${i} ${isActive ? 'active' : ''}`}
                                    onClick={() => {
                                        onVisualToneChange(tone.value);
                                        setTonePickerOpen(false);
                                    }}
                                    style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center',
                                        gap: '3px', padding: '8px 4px', borderRadius: '8px', cursor: 'pointer',
                                        border: `1px solid ${isActive ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                        background: isActive
                                            ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.15)'
                                            : 'var(--bg-input)',
                                        color: 'var(--text-primary)',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <span style={{ color: isActive ? 'var(--accent-orange)' : 'var(--text-secondary)' }}>{tone.icon}</span>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 500, color: isActive ? 'var(--accent-orange)' : undefined }}>{tone.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* STATE B: Tone selected + picker closed → show badge */}
                {!tonePickerOpen && (() => {
                    const selected = VISUAL_TONES.find(t => t.value === visualTone) || VISUAL_TONES[1];
                    return (
                        <button
                            type="button"
                            className="spring-in"
                            onClick={() => setTonePickerOpen(true)}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                                padding: '10px 14px', borderRadius: '10px', cursor: 'pointer',
                                border: '1px solid var(--accent-orange)',
                                background: 'rgba(var(--accent-orange-rgb, 255,140,50), 0.1)',
                                color: 'var(--text-primary)', textAlign: 'left',
                                transition: 'all 0.2s ease',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 255,140,50), 0.18)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 255,140,50), 0.1)';
                            }}
                        >
                            <span style={{ color: 'var(--accent-orange)' }}>{selected.icon}</span>
                            <div style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{selected.label}</span>
                                <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>{selected.desc}</p>
                            </div>
                            <span style={{ fontSize: '0.62rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>change</span>
                        </button>
                    );
                })()}
            </div>

            {/* ── 4. Story Density — floating action menu ── */}
            <div className="form-group">
                <label className="form-label">
                    Story Density
                    <span className="form-hint">How many events the AI packs into the story</span>
                </label>

                {/* STATE A: Picker open → show pacing cards */}
                {pacingPickerOpen && (
                    <div className="spring-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                        {PACING_MODES.map((p, i) => {
                            const isActive = creative.pacing === p.value;
                            return (
                                <button
                                    key={p.value}
                                    type="button"
                                    className={`voice-card spring-in delay-${i} ${isActive ? 'active' : ''}`}
                                    onClick={() => {
                                        onCreativeChange({ ...creative, pacing: p.value });
                                        setPacingPickerOpen(false);
                                    }}
                                    style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center',
                                        gap: '3px', padding: '8px 4px', borderRadius: '8px', cursor: 'pointer',
                                        border: `1px solid ${isActive ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                        background: isActive
                                            ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.15)'
                                            : 'var(--bg-input)',
                                        color: 'var(--text-primary)',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <span style={{ color: isActive ? 'var(--accent-orange)' : 'var(--text-secondary)' }}>{p.icon}</span>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 500, color: isActive ? 'var(--accent-orange)' : undefined }}>{p.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* STATE B: Pacing selected + picker closed → show badge */}
                {!pacingPickerOpen && (() => {
                    const selected = PACING_MODES.find(p => p.value === creative.pacing) || PACING_MODES[1];
                    return (
                        <button
                            type="button"
                            className="spring-in"
                            onClick={() => setPacingPickerOpen(true)}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                                padding: '10px 14px', borderRadius: '10px', cursor: 'pointer',
                                border: '1px solid var(--accent-orange)',
                                background: 'rgba(var(--accent-orange-rgb, 255,140,50), 0.1)',
                                color: 'var(--text-primary)', textAlign: 'left',
                                transition: 'all 0.2s ease',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 255,140,50), 0.18)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 255,140,50), 0.1)';
                            }}
                        >
                            <span style={{ color: 'var(--accent-orange)' }}>{selected.icon}</span>
                            <div style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{selected.label}</span>
                                <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>{selected.desc}</p>
                            </div>
                            <span style={{ fontSize: '0.62rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>change</span>
                        </button>
                    );
                })()}
            </div>

            {/* ── 5. Mixing Board (5 cinematic sliders) ── */}
            <div className="form-group">
                <label className="form-label">
                    Mixing Board
                    <span className="form-hint">Fine-tune the tonal qualities of your story</span>
                </label>

                {/* Quick presets */}
                <div className="preset-bar" style={{ marginBottom: '12px' }}>
                    <span className="preset-label">{t('preset.label')}</span>
                    <div className="preset-grid">
                        {SLIDER_PRESETS.map((preset) => {
                            const isActive = JSON.stringify(creative.sliders) === JSON.stringify(preset.sliders);
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    className={`preset-btn ${isActive ? 'active' : ''}`}
                                    onClick={() => onCreativeChange({ ...creative, sliders: preset.sliders, pacing: preset.pacing })}
                                >
                                    <span style={{ marginRight: '4px' }}>{preset.icon}</span>
                                    {preset.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="mixing-board">
                    <Slider label="Voice" leftLabel="Intimate" rightLabel="Epic" value={creative.sliders.voice} onChange={(v) => updateSlider('voice', v)} />
                    <Slider label="Tension" leftLabel="Meditative" rightLabel="Explosive" value={creative.sliders.tension} onChange={(v) => updateSlider('tension', v)} />
                    <Slider label="Poetics" leftLabel="Raw" rightLabel="Lyrical" value={creative.sliders.poetics} onChange={(v) => updateSlider('poetics', v)} />
                    <Slider label="Wit" leftLabel="Grave" rightLabel="Irreverent" value={creative.sliders.wit} onChange={(v) => updateSlider('wit', v)} />
                    <Slider label="Texture" leftLabel="Minimal" rightLabel="Layered" value={creative.sliders.texture} onChange={(v) => updateSlider('texture', v)} />
                </div>
            </div>

            {/* ── 6. Risk Mode — floating action menu ── */}
            <div className="form-group">
                <label className="form-label">{t('creative.riskMode')}</label>

                {/* STATE A: Picker open → show risk cards */}
                {riskPickerOpen && (
                    <div className="spring-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                        {RISK_MODES.map((r, i) => {
                            const isActive = creative.riskMode === r.value;
                            return (
                                <button
                                    key={r.value}
                                    type="button"
                                    className={`voice-card spring-in delay-${i} ${isActive ? 'active' : ''}`}
                                    onClick={() => {
                                        onCreativeChange({ ...creative, riskMode: r.value });
                                        setRiskPickerOpen(false);
                                    }}
                                    style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center',
                                        gap: '3px', padding: '8px 4px', borderRadius: '8px', cursor: 'pointer',
                                        border: `1px solid ${isActive ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                        background: isActive
                                            ? 'rgba(var(--accent-orange-rgb, 249,115,22), 0.15)'
                                            : 'var(--bg-input)',
                                        color: 'var(--text-primary)',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <span style={{ color: isActive ? 'var(--accent-orange)' : 'var(--text-secondary)' }}>{r.icon}</span>
                                    <span style={{ fontSize: '0.68rem', fontWeight: 500, color: isActive ? 'var(--accent-orange)' : undefined }}>{r.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* STATE B: Risk selected + picker closed → show badge */}
                {!riskPickerOpen && (() => {
                    const selected = RISK_MODES.find(r => r.value === creative.riskMode) || RISK_MODES[1];
                    return (
                        <button
                            type="button"
                            className="spring-in"
                            onClick={() => setRiskPickerOpen(true)}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                                padding: '10px 14px', borderRadius: '10px', cursor: 'pointer',
                                border: '1px solid var(--accent-orange)',
                                background: 'rgba(var(--accent-orange-rgb, 249,115,22), 0.1)',
                                color: 'var(--text-primary)', textAlign: 'left',
                                transition: 'all 0.2s ease',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 249,115,22), 0.18)';
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 249,115,22), 0.1)';
                            }}
                        >
                            <span style={{ color: 'var(--accent-orange)' }}>{selected.icon}</span>
                            <div style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>{selected.label}</span>
                                <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.4 }}>{selected.desc}</p>
                            </div>
                            <span style={{ fontSize: '0.62rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>change</span>
                        </button>
                    );
                })()}
            </div>

            {/* ── Advanced Disclosure ── */}
            <div className="form-group" style={{ marginTop: '8px' }}>
                <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    style={{
                        display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                        padding: '8px 0', background: 'transparent', border: 'none',
                        color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.82rem',
                        fontWeight: 500, transition: 'color 0.15s',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--text-primary)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-secondary)'; }}
                >
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"
                        style={{ transform: showAdvanced ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
                        <path d="M5 8l5 5 5-5" />
                    </svg>
                    Advanced Production
                </button>

                {showAdvanced && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '8px' }}>
                        {/* ── Must-Include Facts ── */}
                        <div>
                            <label className="form-label" htmlFor="facts">
                                {t('constraints.facts')}
                                <span className="form-hint">
                                    {campaignMode
                                        ? 'Pin facts that must appear in EVERY video — others get distributed'
                                        : t('constraints.factsHint')}
                                </span>
                            </label>
                            <textarea
                                id="facts"
                                className="form-textarea"
                                placeholder={t('constraints.factsPlaceholder')}
                                value={production.mustIncludeFacts.join('\n')}
                                onChange={(e) => handleFactsChange(e.target.value)}
                                rows={3}
                            />

                            {/* Campaign pin toggles */}
                            {campaignMode && production.mustIncludeFacts.filter(f => f.trim()).length > 0 && (
                                <div style={{ marginTop: '8px' }}>
                                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginBottom: '6px', display: 'flex', gap: '12px' }}>
                                        <span>Pin = every video</span>
                                        <span>↔ = AI distributes</span>
                                    </div>
                                    {production.mustIncludeFacts.map((fact, i) => {
                                        if (!fact.trim()) return null;
                                        const isPinned = (production.pinnedFactIndices || []).includes(i);
                                        return (
                                            <div
                                                key={i}
                                                style={{
                                                    display: 'flex', alignItems: 'center', gap: '6px',
                                                    padding: '4px 8px', marginBottom: '3px', borderRadius: '8px',
                                                    background: isPinned ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.08)' : 'var(--bg-input)',
                                                    border: `1px solid ${isPinned ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                                    fontSize: '0.78rem', transition: 'all 0.15s ease',
                                                }}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const pinned = production.pinnedFactIndices || [];
                                                        const newPinned = isPinned ? pinned.filter((idx) => idx !== i) : [...pinned, i];
                                                        onProductionChange({ ...production, pinnedFactIndices: newPinned });
                                                    }}
                                                    style={{
                                                        background: 'none', border: 'none', cursor: 'pointer',
                                                        fontSize: '0.9rem', padding: '2px', opacity: isPinned ? 1 : 0.4,
                                                        transition: 'opacity 0.15s ease',
                                                    }}
                                                    title={isPinned ? 'Pinned — appears in every video' : 'Click to pin'}
                                                >
                                                    📌
                                                </button>
                                                <span style={{ color: isPinned ? 'var(--text-primary)' : 'var(--text-secondary)', flex: 1 }}>
                                                    {fact}
                                                </span>
                                                <span style={{ fontSize: '0.65rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                                                    {isPinned ? 'all videos' : 'distributed'}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
