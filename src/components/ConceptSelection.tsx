'use client';

import { GeneratedConcept, ValidationResult } from '@/lib/types';
import { useI18n } from '@/lib/i18n';

interface ConceptSelectionProps {
    concepts: GeneratedConcept[];
    validationResults: ValidationResult[];
    selectedConceptId: number | null;
    selectedConceptIds?: number[];
    campaignMode?: boolean;
    isGeneratingMore?: boolean;
    onPreview: (conceptId: number) => void;
    onSelect: (conceptId: number) => void;
    onConfirmCampaign?: () => void;
    onGenerateMore?: () => void;
}

export default function ConceptSelection({
    concepts,
    validationResults,
    selectedConceptId,
    selectedConceptIds = [],
    campaignMode = false,
    isGeneratingMore = false,
    onPreview,
    onSelect,
    onConfirmCampaign,
    onGenerateMore,
}: ConceptSelectionProps) {
    const { t } = useI18n();
    const selectedCount = campaignMode ? selectedConceptIds.length : (selectedConceptId ? 1 : 0);
    const canConfirmCampaign = campaignMode && selectedCount >= 2 && selectedCount <= 3;

    return (
        <div className="step-content">
            <div className="step-header">
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="2" width="20" height="20" rx="2.18" />
                        <line x1="7" y1="2" x2="7" y2="22" />
                        <line x1="17" y1="2" x2="17" y2="22" />
                        <line x1="2" y1="12" x2="22" y2="12" />
                        <line x1="2" y1="7" x2="7" y2="7" />
                        <line x1="2" y1="17" x2="7" y2="17" />
                        <line x1="17" y1="7" x2="22" y2="7" />
                        <line x1="17" y1="17" x2="22" y2="17" />
                    </svg>
                </div>
                <div>
                    <h2 className="step-title">
                        {campaignMode ? t('concept.campaignBuilder') : t('concept.conceptSelection')}
                    </h2>
                    <p className="step-description">
                        {campaignMode
                            ? `${t('concept.campaignPickDesc')} ${selectedCount > 0 ? `${selectedCount} ${t('concept.selected')}` : t('concept.tapToSelect')}`
                            : t('concept.reviewDesc')}
                    </p>
                </div>
            </div>

            <div className="concept-selection-list">
                {concepts.map((concept) => {
                    const validation = validationResults.find((v) => v.conceptId === concept.id);
                    const isSelected = campaignMode
                        ? selectedConceptIds.includes(concept.id)
                        : selectedConceptId === concept.id;
                    const wordCount = (concept.storySummary || concept.script).split(/\s+/).length;
                    const sceneCount = concept.scenes?.length || 0;

                    return (
                        <div
                            key={concept.id}
                            className={`concept-select-card ${isSelected ? 'selected' : ''}`}
                            onClick={() => onPreview(concept.id)}
                        >
                            <div className="concept-select-header">
                                <span className="concept-select-num">{concept.id === 1 ? t('concept.primary') : t('concept.boldVariant')}</span>
                                {validation && validation.passed && (
                                    <span className={`concept-select-badge pass`}>
                                        {'✓'}
                                    </span>
                                )}
                            </div>
                            <h3 className="concept-select-title">{concept.title}</h3>
                            <p className="concept-select-structure">{concept.structureUsed}</p>
                            <p className="concept-select-excerpt">
                                {concept.script}
                            </p>
                            <div className="concept-select-meta">
                                <span>{wordCount} {t('concept.words')}</span>
                                {sceneCount > 0 && <span>{sceneCount} {t('concept.scenes')}</span>}
                            </div>
                            <button
                                className={`btn concept-select-btn ${isSelected ? 'btn-selected' : 'btn-primary'}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onSelect(concept.id);
                                }}
                            >
                                {isSelected ? (
                                    <>
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                        {campaignMode ? t('concept.inCampaign') : t('concept.selectedLabel')}
                                    </>
                                ) : campaignMode ? (
                                    selectedCount >= 3 ? t('concept.max3') : t('concept.addToCampaign')
                                ) : (
                                    t('concept.selectThis')
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>

            {/* Generate More button */}
            {onGenerateMore && (
                <div style={{ marginTop: '12px', textAlign: 'center' }}>
                    <button
                        type="button"
                        className="btn"
                        disabled={isGeneratingMore}
                        onClick={onGenerateMore}
                        style={{
                            padding: '8px 20px',
                            fontSize: '0.82rem',
                            borderRadius: '10px',
                            border: '1px dashed var(--border-default)',
                            background: 'transparent',
                            color: 'var(--text-secondary)',
                            cursor: isGeneratingMore ? 'wait' : 'pointer',
                            opacity: isGeneratingMore ? 0.6 : 1,
                            transition: 'all 0.15s ease',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                        }}
                    >
                        {isGeneratingMore ? (
                            <>
                                <span style={{
                                    width: '14px', height: '14px',
                                    border: '2px solid var(--border-default)',
                                    borderTopColor: 'var(--accent-orange)',
                                    borderRadius: '50%',
                                    animation: 'spin 0.8s linear infinite',
                                    display: 'inline-block',
                                }} />
                                Generating more...
                            </>
                        ) : (
                            <>{t('concept.generateMore')}</>
                        )}
                    </button>
                </div>
            )}

            {/* Campaign confirm button */}
            {campaignMode && (
                <div style={{ marginTop: '12px', textAlign: 'center' }}>
                    <button
                        className="btn btn-primary"
                        disabled={!canConfirmCampaign}
                        onClick={onConfirmCampaign}
                        style={{
                            padding: '12px 32px',
                            fontSize: '0.9rem',
                            borderRadius: '12px',
                            opacity: canConfirmCampaign ? 1 : 0.4,
                        }}
                    >
                        {selectedCount < 2
                            ? `Select at least 2 concepts (${selectedCount}/3)`
                            : `🎬 Develop ${selectedCount}-Video Campaign`}
                    </button>
                </div>
            )}
        </div>
    );
}
