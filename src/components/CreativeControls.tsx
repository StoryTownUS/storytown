'use client';

import Slider from './Slider';
import {
    CreativeControls as CreativeControlsType,
    RiskMode,
    EmotionalArc,
} from '@/lib/types';
import { useI18n } from '@/lib/i18n';

interface CreativeControlsProps {
    data: CreativeControlsType;
    onChange: (data: CreativeControlsType) => void;
}

const RISK_MODES: { value: RiskMode; labelKey: string; descKey: string }[] = [
    { value: 'safe', labelKey: 'risk.safe', descKey: 'risk.safeDesc' },
    { value: 'standard', labelKey: 'risk.standard', descKey: 'risk.standardDesc' },
    { value: 'bold', labelKey: 'risk.bold', descKey: 'risk.boldDesc' },
];


const EMOTIONAL_ARCS: { value: EmotionalArc; label: string; icon: string; desc: string }[] = [
    { value: 'hope', label: 'Hope', icon: '🌅', desc: 'Struggle → possibility → brighter future' },
    { value: 'pride', label: 'Pride', icon: '🏆', desc: 'Achievement → celebration → collective strength' },
    { value: 'urgency', label: 'Urgency', icon: '⚡', desc: 'Stakes → tension → immediate action' },
    { value: 'curiosity', label: 'Curiosity', icon: '🔍', desc: 'Mystery → discovery → revelation' },
    { value: 'empathy', label: 'Empathy', icon: '💛', desc: 'Personal story → connection → shared purpose' },
];

export default function CreativeControls({ data, onChange }: CreativeControlsProps) {
    const { t } = useI18n();

    const updateSlider = (key: string, value: number) => {
        onChange({
            ...data,
            sliders: { ...data.sliders, [key]: value },
        });
    };

    return (
        <div className="step-content">
            <div className="step-header">
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="4" y1="21" x2="4" y2="14" />
                        <line x1="4" y1="10" x2="4" y2="3" />
                        <line x1="12" y1="21" x2="12" y2="12" />
                        <line x1="12" y1="8" x2="12" y2="3" />
                        <line x1="20" y1="21" x2="20" y2="16" />
                        <line x1="20" y1="12" x2="20" y2="3" />
                        <circle cx="4" cy="12" r="2" />
                        <circle cx="12" cy="10" r="2" />
                        <circle cx="20" cy="14" r="2" />
                    </svg>
                </div>
                <div>
                    <h2 className="step-title">{t('creative.title')}</h2>
                    <p className="step-description">{t('creative.desc')}</p>
                </div>
            </div>

            <div className="preset-bar">
                <span className="preset-label">{t('preset.label')}</span>
                <div className="preset-grid">
                    <button
                        type="button"
                        className={`preset-btn ${data.sliders.voice === 80 && data.sliders.tension === 20 ? 'active' : ''}`}
                        onClick={() => onChange({
                            ...data,
                            sliders: { voice: 80, tension: 20, poetics: 10, wit: 0, texture: 70 },
                            pacing: 'slow',
                            emotionalArc: 'pride',
                        })}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="18" rx="2" /><path d="M8 7h8M8 12h6M8 17h4" /></svg>
                        {t('preset.corporate')}
                    </button>
                    <button
                        type="button"
                        className={`preset-btn ${data.sliders.voice === 30 && data.sliders.tension === 40 ? 'active' : ''}`}
                        onClick={() => onChange({
                            ...data,
                            sliders: { voice: 30, tension: 40, poetics: 50, wit: 20, texture: 50 },
                            pacing: 'moderate',
                            emotionalArc: 'empathy',
                        })}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                        {t('preset.community')}
                    </button>
                    <button
                        type="button"
                        className={`preset-btn ${data.sliders.tension === 90 && data.sliders.voice === 70 ? 'active' : ''}`}
                        onClick={() => onChange({
                            ...data,
                            sliders: { voice: 70, tension: 90, poetics: 10, wit: 0, texture: 80 },
                            pacing: 'fast',
                            emotionalArc: 'urgency',
                        })}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                        {t('preset.urgent')}
                    </button>
                </div>
            </div>

            {/* ── Emotional Arc ── */}
            <div className="form-group">
                <label className="form-label">Emotional Arc</label>
                <p className="form-hint">What should the audience feel?</p>
                <div className="structure-grid">
                    {EMOTIONAL_ARCS.map((arc) => (
                        <button
                            key={arc.value}
                            type="button"
                            className={`structure-card ${data.emotionalArc === arc.value ? 'active' : ''}`}
                            onClick={() => onChange({ ...data, emotionalArc: arc.value })}
                        >
                            <span className="structure-icon">{arc.icon}</span>
                            <span className="structure-label">{arc.label}</span>
                            <span className="structure-desc">{arc.desc}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* ── Mixing Board (5 sliders) ── */}
            <div className="mixing-board">
                <Slider label="Voice" leftLabel="Intimate" rightLabel="Epic" value={data.sliders.voice} onChange={(v) => updateSlider('voice', v)} />
                <Slider label="Tension" leftLabel="Meditative" rightLabel="Explosive" value={data.sliders.tension} onChange={(v) => updateSlider('tension', v)} />
                <Slider label="Poetics" leftLabel="Raw" rightLabel="Lyrical" value={data.sliders.poetics} onChange={(v) => updateSlider('poetics', v)} />
                <Slider label="Wit" leftLabel="Grave" rightLabel="Irreverent" value={data.sliders.wit} onChange={(v) => updateSlider('wit', v)} />
                <Slider label="Texture" leftLabel="Minimal" rightLabel="Layered" value={data.sliders.texture} onChange={(v) => updateSlider('texture', v)} />
            </div>

            {/* ── Risk Mode ── */}
            <div className="form-group">
                <label className="form-label">{t('creative.riskMode')}</label>
                <div className="risk-selector">
                    {RISK_MODES.map((r) => (
                        <button
                            key={r.value}
                            type="button"
                            className={`risk-button ${data.riskMode === r.value ? 'active' : ''} risk-${r.value}`}
                            onClick={() => onChange({ ...data, riskMode: r.value })}
                        >
                            <span className="risk-label">{t(r.labelKey)}</span>
                            <span className="risk-desc">{t(r.descKey)}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}
