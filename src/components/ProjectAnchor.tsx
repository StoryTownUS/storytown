'use client';

import { useState } from 'react';
import ChipInput from './ChipInput';
import DocumentUpload, { ExtractedDocument } from './DocumentUpload';
import PhotoUpload from './PhotoUpload';
import StoryTypeSelector from './StoryTypeSelector';
import { ProjectAnchor as ProjectAnchorType, HardConstraints as HardConstraintsType, UploadedPhoto, MessageType } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

import { StSelect } from '@/components/ui/select';
interface ProjectAnchorProps {
    data: ProjectAnchorType;
    onChange: (data: ProjectAnchorType) => void;
    /** Callback to also update HardConstraints when document extraction fills cross-step fields */
    onConstraintsUpdate?: (partial: Partial<HardConstraintsType>) => void;
    /** Content type for AI prompt direction */
    messageType?: MessageType;
    onMessageTypeChange?: (type: MessageType) => void;
}

/* ── Story Sparks — creative triggers ── */
const STORY_SPARKS = [
    {
        label: 'First encounter',
        vision: 'Two strangers meet in an unexpected place. A shared glance, a dropped object, a collision of worlds. The beginning of something neither expected.',
    },
    {
        label: 'Chase sequence',
        vision: 'Heart-pounding pursuit through narrow streets, rooftops, or corridors. Quick cuts, heavy breathing, stakes rising with every turn.',
    },
    {
        label: 'The reveal',
        vision: 'A secret unravels. Someone discovers the truth — about themselves, about another person, about the world they thought they knew. The moment everything changes.',
    },
    {
        label: 'Journey home',
        vision: 'A character returns to a place from their past. Familiar sights through changed eyes. Nostalgia, regret, and the weight of time.',
    },
    {
        label: 'Against all odds',
        vision: 'An underdog faces an impossible challenge. Failure seems certain. But determination, ingenuity, and heart push them beyond what anyone thought possible.',
    },
    {
        label: 'Last goodbye',
        vision: 'A farewell that carries the weight of everything unsaid. Two people at a threshold — an airport, a doorway, a bridge. Tender and devastating.',
    },
    {
        label: 'The heist',
        vision: 'A plan comes together. Precision, timing, teamwork. Something valuable must be taken — or protected. Tension builds to a razor-thin margin.',
    },
    {
        label: 'Quiet morning',
        vision: 'Dawn light through a window. Coffee steam, a sleeping city, a character alone with their thoughts before the world demands their attention.',
    },
];

export default function ProjectAnchor({ data, onChange, onConstraintsUpdate, messageType, onMessageTypeChange }: ProjectAnchorProps) {
    const { t } = useI18n();
    const [isSmartFilling, setIsSmartFilling] = useState(false);
    const [smartFillDone, setSmartFillDone] = useState(false);
    const [isExtractingKeywords, setIsExtractingKeywords] = useState(false);

    /* ── Silent keyword extraction on vision blur ── */
    const handleVisionBlur = async (vision: string) => {
        if (!vision || vision.trim().length < 20) return;
        if (data.keywords && data.keywords.length > 0) return; // already has keywords
        setIsExtractingKeywords(true);
        try {
            const res = await fetch('/api/analyze-vision', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ vision, locationContext: data.topic ? `Topic: ${data.topic}` : undefined }),
            });
            if (!res.ok) return;
            const suggestions = await res.json();
            if (suggestions.keywords?.length) {
                onChange({ ...data, keywords: suggestions.keywords });
            }
        } catch {
            // silent fail — keywords are helpful, not critical
        } finally {
            setIsExtractingKeywords(false);
        }
    };

    /* ── Handle document extraction results ── */
    const handleDocumentExtracted = (extracted: ExtractedDocument) => {
        // Update ProjectAnchor fields
        const anchorUpdate: Partial<ProjectAnchorType> = {};
        if (extracted.projectName) anchorUpdate.projectName = extracted.projectName;
        if (extracted.topic) anchorUpdate.topic = extracted.topic;
        if (extracted.storyVision) anchorUpdate.storyVision = extracted.storyVision;
        if (extracted.visualTone) anchorUpdate.visualTone = extracted.visualTone as ProjectAnchorType['visualTone'];
        if (extracted.keywords?.length) anchorUpdate.keywords = extracted.keywords;
        if (extracted.antiKeywords?.length) anchorUpdate.antiKeywords = extracted.antiKeywords;

        onChange({ ...data, ...anchorUpdate });

        // Update HardConstraints fields if callback provided
        if (onConstraintsUpdate) {
            const constraintsUpdate: Partial<HardConstraintsType> = {};
            if (extracted.mustIncludeFacts?.length) constraintsUpdate.mustIncludeFacts = extracted.mustIncludeFacts;
            if (extracted.suggestedPlatform) constraintsUpdate.platform = extracted.suggestedPlatform as HardConstraintsType['platform'];
            if (extracted.timeOfDay) constraintsUpdate.timeOfDay = extracted.timeOfDay as HardConstraintsType['timeOfDay'];

            onConstraintsUpdate(constraintsUpdate);
        }

        setSmartFillDone(true);
        setTimeout(() => setSmartFillDone(false), 3000);
    };

    /* ── Smart Fill — analyze vision text and suggest settings ── */
    const handleSmartFill = async () => {
        if (!data.storyVision || data.storyVision.trim().length < 5) return;

        setIsSmartFilling(true);
        try {
            const res = await fetch('/api/analyze-vision', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    vision: data.storyVision,
                    locationContext: data.topic ? `Topic: ${data.topic}` : undefined,
                }),
            });

            if (!res.ok) {
                const err = await res.json();
                console.error('Smart Fill error:', err);
                return;
            }

            const suggestions = await res.json();

            // Apply suggestions ONLY to fields that are still at defaults
            const updates: Partial<ProjectAnchorType> = {};
            if (suggestions.suggestedTopic && !data.topic) updates.topic = suggestions.suggestedTopic;
            if (suggestions.visualTone && !data.visualTone) updates.visualTone = suggestions.visualTone;
            if (suggestions.keywords?.length && data.keywords.length === 0) updates.keywords = suggestions.keywords;
            if (suggestions.antiKeywords?.length && data.antiKeywords.length === 0) updates.antiKeywords = suggestions.antiKeywords;

            onChange({ ...data, ...updates });

            // Update constraints ONLY for unset fields
            if (onConstraintsUpdate) {
                const constraintsUpdate: Partial<HardConstraintsType> = {};
                if (suggestions.timeOfDay) constraintsUpdate.timeOfDay = suggestions.timeOfDay;
                if (suggestions.suggestedPlatform) constraintsUpdate.platform = suggestions.suggestedPlatform;
                onConstraintsUpdate(constraintsUpdate);
            }

            setSmartFillDone(true);
            setTimeout(() => setSmartFillDone(false), 3000);
        } catch (err) {
            console.error('Smart Fill failed:', err);
        } finally {
            setIsSmartFilling(false);
        }
    };

    return (
        <div className="step-content">
            <div className="step-header">
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="16" />
                        <line x1="8" y1="12" x2="16" y2="12" />
                    </svg>
                </div>
                <div>
                    <h2 className="step-title">{t('anchor.title')}</h2>
                    <p className="step-description">{t('anchor.desc')}</p>
                </div>
            </div>

            {/* ── 1. Project Name ── */}
            <div className="form-group">
                <label className="form-label" htmlFor="project-name">{t('anchor.projectName')}</label>
                <input
                    id="project-name"
                    type="text"
                    className="form-input"
                    placeholder={t('anchor.projectPlaceholder')}
                    value={data.projectName}
                    onChange={(e) => onChange({ ...data, projectName: e.target.value })}
                />
            </div>

            {/* ── 2. Topic ── */}
            <div className="form-group">
                <label className="form-label" htmlFor="topic">{t('constraints.topic')}</label>
                <input
                    id="topic"
                    type="text"
                    className="form-input"
                    placeholder={t('constraints.topicPlaceholder')}
                    value={data.topic}
                    onChange={(e) => onChange({ ...data, topic: e.target.value })}
                />
            </div>

            {/* ── Story World — optional macro setting ── */}
            <div className="form-group">
                <label className="form-label" htmlFor="storyWorld">
                    {t('anchor.storyWorld')}
                    <span className="form-hint">{t('anchor.storyWorldHint')}</span>
                </label>
                <input
                    id="storyWorld"
                    type="text"
                    className="form-input"
                    placeholder={t('anchor.storyWorldPlaceholder')}
                    value={data.storyWorld || ''}
                    onChange={(e) => onChange({ ...data, storyWorld: e.target.value })}
                />
            </div>

            {/* ── 3. Content Type ── */}
            <div className="form-group">
                <label className="form-label">
                    {t('anchor.contentType')}
                    <span className="form-hint">{t('anchor.contentTypeHint')}</span>
                </label>
                <StSelect style={{ width: '100%' }}
                    value={messageType || 'narrative'}
                    onChange={(e) => onMessageTypeChange?.(e.target.value as MessageType)}
                >
                    <option value="narrative">Narrative</option>
                    <option value="entertainment">Entertainment</option>
                    <option value="visual-essay">Visual Essay / Mood Film</option>
                    <option value="brand">Brand Story</option>
                    <option value="educational">Educational</option>
                    <option value="testimonial">Testimonial</option>
                    <option value="public-safety">Public Safety</option>
                    <option value="infrastructure">Infrastructure</option>
                </StSelect>
            </div>

            {/* ── 4. Sequence Mode ── */}
            <StoryTypeSelector
                value={(() => {
                    // Map legacy storyMode → sequenceMode
                    if ((data as any).sequenceMode) return (data as any).sequenceMode;
                    if (data.storyMode === 'montage') return 'freeform';
                    return 'narrative';
                })()}
                onChange={(mode) => onChange({ ...data, storyMode: undefined, sequenceMode: mode } as any)}
            />

            {/* ── Voiceover checkbox — below Script Format ── */}
            <label style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginTop: '-4px',
                marginBottom: '8px',
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
            }}>
                <input
                    type="checkbox"
                    checked={data.includeVoiceover || false}
                    onChange={(e) => onChange({ ...data, includeVoiceover: e.target.checked })}
                    style={{
                        width: '14px',
                        height: '14px',
                        accentColor: 'var(--accent-orange)',
                    }}
                />
                {t('anchor.includeVoiceover')}
            </label>

            {/* ── 5. Story Vision ── */}
            <div className="form-group">
                <label className="form-label" htmlFor="storyVision">
                    {t('anchor.storyVision')}
                    <span className="form-hint">{data.storyVision ? t('anchor.storyVisionEditing') : t('anchor.storyVisionHint')}</span>
                </label>

                {/* ── Story Sparks — only show when vision is empty ── */}
                {!data.storyVision && (
                    <div style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '6px',
                        marginBottom: '10px',
                    }}>
                        {STORY_SPARKS.map((spark) => (
                            <button
                                key={spark.label}
                                type="button"
                                onClick={() => onChange({ ...data, storyVision: spark.vision })}
                                style={{
                                    fontSize: '0.72rem',
                                    padding: '4px 10px',
                                    borderRadius: '20px',
                                    border: '1px solid var(--border-default)',
                                    background: 'var(--bg-input)',
                                    color: 'var(--text-secondary)',
                                    cursor: 'pointer',
                                    transition: 'all 0.15s ease',
                                    whiteSpace: 'nowrap',
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.borderColor = 'var(--accent-orange)';
                                    e.currentTarget.style.color = 'var(--text-primary)';
                                    e.currentTarget.style.background = 'rgba(var(--accent-orange-rgb, 255,140,50), 0.08)';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.borderColor = 'var(--border-default)';
                                    e.currentTarget.style.color = 'var(--text-secondary)';
                                    e.currentTarget.style.background = 'var(--bg-input)';
                                }}
                            >
                                {spark.label}
                            </button>
                        ))}
                    </div>
                )}

                <div style={{ position: 'relative' }}>
                    <textarea
                        id="storyVision"
                        className="form-textarea"
                        placeholder="e.g. A jazz musician in 1950s Havana discovers a melody that can unlock memories. We follow her through smoky clubs and moonlit rooftops as she pieces together a forgotten love story."
                        value={data.storyVision || ''}
                        onChange={(e) => onChange({ ...data, storyVision: e.target.value })}
                        onBlur={(e) => handleVisionBlur(e.target.value)}
                        rows={3}
                    />

                    {/* ── Smart Fill Button ── */}
                    {data.storyVision && data.storyVision.trim().length >= 5 && (
                        <button
                            type="button"
                            onClick={handleSmartFill}
                            disabled={isSmartFilling}
                            style={{
                                position: 'absolute',
                                bottom: '8px',
                                right: '8px',
                                fontSize: '0.72rem',
                                padding: '4px 12px',
                                borderRadius: '16px',
                                border: 'none',
                                background: smartFillDone
                                    ? 'var(--accent-teal)'
                                    : 'var(--accent-orange)',
                                color: '#fff',
                                cursor: isSmartFilling ? 'wait' : 'pointer',
                                opacity: isSmartFilling ? 0.7 : 1,
                                transition: 'all 0.2s ease',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                            }}
                        >
                            {isSmartFilling ? (
                                <>
                                    <span style={{
                                        width: '12px',
                                        height: '12px',
                                        border: '2px solid rgba(255,255,255,0.3)',
                                        borderTopColor: '#fff',
                                        borderRadius: '50%',
                                        animation: 'spin 0.8s linear infinite',
                                        display: 'inline-block',
                                    }} />
                                    {t('anchor.analyzing')}
                                </>
                            ) : smartFillDone ? (
                                t('anchor.done')
                            ) : (
                                t('anchor.smartFill')
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* ── 5. Source Mode + Document Upload + Photos ── */}
            <div className="form-group">
                <label className="form-label">
                    {t('anchor.sourceMode')}
                    <span className="form-hint">{t('anchor.sourceModeHint')}</span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: '12px', padding: '4px' }}>
                    <button
                        type="button"
                        className={`segment ${(data.sourceMode || 'scratch') === 'scratch' ? 'active' : ''}`}
                        onClick={() => onChange({ ...data, sourceMode: 'scratch' })}
                        style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                    >
                        {t('anchor.fromScratch')}
                    </button>
                    <button
                        type="button"
                        className={`segment ${data.sourceMode === 'photos' ? 'active' : ''}`}
                        onClick={() => onChange({ ...data, sourceMode: 'photos' })}
                        style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                    >
                        {t('anchor.fromPhotos')}
                    </button>
                </div>

                {/* Hybrid checkbox */}
                <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    marginTop: '8px',
                    fontSize: '0.78rem',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                }}>
                    <input
                        type="checkbox"
                        checked={data.hybridMode || false}
                        onChange={(e) => onChange({ ...data, hybridMode: e.target.checked })}
                        style={{
                            width: '14px',
                            height: '14px',
                            accentColor: 'var(--accent-orange)',
                        }}
                    />
                    {t('anchor.hybridMode')}
                </label>
            </div>

            {/* Document Upload (only in Scratch mode) */}
            {(data.sourceMode || 'scratch') === 'scratch' && (
                <DocumentUpload onExtracted={handleDocumentExtracted} />
            )}

            {/* Photos mode: PhotoUpload */}
            {data.sourceMode === 'photos' && (
                <PhotoUpload
                    photos={data.uploadedPhotos || []}
                    onPhotosChanged={(photos: UploadedPhoto[]) => onChange({ ...data, uploadedPhotos: photos })}
                    onSummaryReady={(summary: string, topic?: string, keywords?: string[], tone?: string) => {
                        const updates: Partial<ProjectAnchorType> = {
                            storyVision: summary,
                            photoSummary: summary,
                        };
                        if (topic) updates.topic = topic;
                        if (keywords?.length) updates.keywords = keywords;
                        if (tone) updates.visualTone = tone as ProjectAnchorType['visualTone'];
                        onChange({ ...data, ...updates, uploadedPhotos: data.uploadedPhotos });
                    }}
                />
            )}

            {/* AI-generated summary (Photos mode) */}
            {data.sourceMode === 'photos' && data.photoSummary && (
                <div className="form-group">
                    <div style={{
                        padding: '12px 14px',
                        background: 'rgba(var(--accent-orange-rgb, 255,140,50), 0.06)',
                        border: '1px solid rgba(var(--accent-orange-rgb, 255,140,50), 0.2)',
                        borderRadius: '10px',
                        fontSize: '0.82rem',
                        color: 'var(--text-primary)',
                        lineHeight: 1.5,
                    }}>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '4px', fontWeight: 500 }}>
                            {t('anchor.aiSummary')}
                        </div>
                        {data.photoSummary}
                    </div>
                </div>
            )}

            {/* ── 6. Visual Tone ── */}
            <div className="form-group">
                <label className="form-label">
                    {t('anchor.visualTone')}
                    <span className="form-hint">{t('anchor.visualToneHint')}</span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: '12px', padding: '4px' }}>
                    {([
                        ['documentary', t('anchor.toneDocumentary')],
                        ['cinematic', t('anchor.toneCinematic')],
                        ['corporate', t('anchor.toneCorporate')],
                        ['warm-community', t('anchor.toneHeartfelt')],
                    ] as const).map(([value, label]) => (
                        <button
                            key={value}
                            type="button"
                            className={`segment ${data.visualTone === value ? 'active' : ''}`}
                            onClick={() => onChange({ ...data, visualTone: value })}
                            style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>

            {/* ── 7. Project Mode (demoted — smaller) ── */}
            <div className="form-group">
                <label className="form-label">
                    {t('anchor.projectMode')}
                    <span className="form-hint">{t('anchor.projectModeHint')}</span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: '12px', padding: '4px' }}>
                    <button
                        type="button"
                        className={`segment ${(data.projectMode || 'single') === 'single' ? 'active' : ''}`}
                        onClick={() => onChange({ ...data, projectMode: 'single' })}
                        style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                    >
                        {t('anchor.singleVideo')}
                    </button>
                    <button
                        type="button"
                        className={`segment ${data.projectMode === 'campaign' ? 'active' : ''}`}
                        onClick={() => onChange({ ...data, projectMode: 'campaign' })}
                        style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                    >
                        {t('anchor.campaign')}
                    </button>
                </div>
            </div>

            {/* ── 8. Keywords & Anti-keywords ── */}
            {/* Keywords hint when extracting */}
            {isExtractingKeywords && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '-4px', marginBottom: '8px' }}>
                    ✨ Extracting keywords from your vision…
                </div>
            )}
            <ChipInput
                label={t('anchor.keywords')}
                sublabel={t('anchor.keywordsSub')}
                chips={data.keywords}
                onChange={(keywords) => onChange({ ...data, keywords })}
                min={3}
                max={7}
                placeholder={t('anchor.keywordsPlaceholder')}
                accentColor="var(--accent-teal)"
            />

            <ChipInput
                label={t('anchor.antiKeywords')}
                sublabel={t('anchor.antiKeywordsSub')}
                chips={data.antiKeywords}
                onChange={(antiKeywords) => onChange({ ...data, antiKeywords })}
                min={0}
                max={10}
                placeholder={t('anchor.antiKeywordsPlaceholder')}
                accentColor="var(--accent-red)"
            />
        </div>
    );
}
