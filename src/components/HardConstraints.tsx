'use client';

import React from 'react';
import { HardConstraints as HardConstraintsType, Platform } from '@/lib/types';
import { useI18n } from '@/lib/i18n';

interface HardConstraintsProps {
    data: HardConstraintsType;
    onChange: (data: HardConstraintsType) => void;
    campaignMode?: boolean;
}

const PLATFORMS: { value: Platform; label: string; icon: React.ReactNode }[] = [
    { value: 'vertical', label: 'Vertical', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2" width="12" height="20" rx="3" /><line x1="12" y1="18" x2="12" y2="18" /></svg> },
    { value: 'landscape', label: 'Landscape', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="3" /><polygon points="10 9 15 12 10 15 10 9" /></svg> },
];







export default function HardConstraints({ data, onChange, campaignMode = false }: HardConstraintsProps) {
    const { t } = useI18n();

    const handleFactsChange = (text: string) => {
        const facts = text.split('\n');
        onChange({ ...data, mustIncludeFacts: facts });
    };

    return (
        <div className="step-content">
            <div className="step-header">
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <path d="M9 3v18" />
                        <path d="M3 9h18" />
                    </svg>
                </div>
                <div>
                    <h2 className="step-title">{t('constraints.title')}</h2>
                    <p className="step-description">{t('constraints.desc')}</p>
                </div>
            </div>



            <div className="form-group">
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
                    value={data.mustIncludeFacts.join('\n')}
                    onChange={(e) => handleFactsChange(e.target.value)}
                    rows={4}
                />

                {/* Campaign pin toggles — show below textarea when there are facts */}
                {campaignMode && data.mustIncludeFacts.filter(f => f.trim()).length > 0 && (
                    <div style={{ marginTop: '8px' }}>
                        <div style={{
                            fontSize: '0.7rem',
                            color: 'var(--text-tertiary)',
                            marginBottom: '6px',
                            display: 'flex',
                            gap: '12px',
                        }}>
                            <span>Pin = every video</span>
                            <span>↔ = AI distributes</span>
                        </div>
                        {data.mustIncludeFacts.map((fact, i) => {
                            if (!fact.trim()) return null;
                            const isPinned = (data.pinnedFactIndices || []).includes(i);
                            return (
                                <div
                                    key={i}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        padding: '4px 8px',
                                        marginBottom: '3px',
                                        borderRadius: '8px',
                                        background: isPinned
                                            ? 'rgba(var(--accent-orange-rgb, 255,140,50), 0.08)'
                                            : 'var(--bg-input)',
                                        border: `1px solid ${isPinned ? 'var(--accent-orange)' : 'var(--border-default)'}`,
                                        fontSize: '0.78rem',
                                        transition: 'all 0.15s ease',
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const pinned = data.pinnedFactIndices || [];
                                            const newPinned = isPinned
                                                ? pinned.filter((idx) => idx !== i)
                                                : [...pinned, i];
                                            onChange({ ...data, pinnedFactIndices: newPinned });
                                        }}
                                        style={{
                                            background: 'none',
                                            border: 'none',
                                            cursor: 'pointer',
                                            fontSize: '0.9rem',
                                            padding: '2px',
                                            opacity: isPinned ? 1 : 0.4,
                                            transition: 'opacity 0.15s ease',
                                        }}
                                        title={isPinned ? 'Pinned — appears in every video' : 'Click to pin — will appear in every video'}
                                    >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                                    </button>
                                    <span style={{
                                        color: isPinned ? 'var(--text-primary)' : 'var(--text-secondary)',
                                        flex: 1,
                                    }}>
                                        {fact}
                                    </span>
                                    <span style={{
                                        fontSize: '0.65rem',
                                        color: 'var(--text-tertiary)',
                                        whiteSpace: 'nowrap',
                                    }}>
                                        {isPinned ? 'all videos' : 'distributed'}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className="form-group">
                <label className="form-label">{t('constraints.platform')}</label>
                <div className="button-group">
                    {PLATFORMS.map((p) => (
                        <button
                            key={p.value}
                            type="button"
                            className={`selector-button ${data.platform === p.value ? 'active' : ''}`}
                            onClick={() => onChange({ ...data, platform: p.value })}
                        >
                            <span className="selector-icon">{p.icon}</span>
                            <span>{p.label}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}
