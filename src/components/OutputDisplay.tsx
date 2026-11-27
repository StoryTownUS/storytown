'use client';

import { GeneratedOutput, GeneratedConcept, Shot } from '@/lib/types';
import VisualPromptBuilder from './VisualPromptBuilder';
import { useI18n } from '@/lib/i18n';
import { MunicipalityProfile } from '@/lib/municipalityStore';
import { OutputSkeleton } from './ui/Shimmer';
import EmptyState from './ui/EmptyState';
import { useProjectStore } from '@/stores/project-store';

interface OutputDisplayProps {
    output: GeneratedOutput | null;
    isLoading: boolean;
    error: string | null;
    activeStep: number;
    previewConceptId: number | null;
    selectedConcept: GeneratedConcept | null;
    storySection: import('@/lib/types').StorySection;
    municipalityProfile?: MunicipalityProfile | null;
    platform: string;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    locationContext?: string;
    visualTone?: string;
    timeOfDay?: string;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
    onStateSync?: (data: { shotStates: unknown[]; videoStates: unknown[] }) => void;
    isBreakingDownShots?: boolean;
}

/* ─── Sub-components ─── */

function EditableBeatTable({ shots, onUpdate }: { shots: Shot[]; onUpdate?: (shots: Shot[]) => void }) {
    if (!shots || shots.length === 0) return <div className="sd-beat-list"><p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '24px' }}>No shots available. Generate a new concept to see shot details.</p></div>;
    const handleChange = (index: number, field: keyof Shot, value: string | number) => {
        if (!onUpdate) return;
        const updated = [...shots];
        updated[index] = { ...updated[index], [field]: value };
        onUpdate(updated);
    };

    return (
        <div className="sd-beat-list">
            {shots.map((shot: Shot, i: number) => (
                <div key={i} className="sd-beat-card">
                    <div className="sd-beat-header">
                        <span className="sd-beat-number">{i + 1}</span>
                        <span className={`sd-beat-type sd-beat-type--${shot.beatType}`}>{shot.beatType}</span>
                        <span className="sd-beat-label">{shot.beatLabel}</span>
                        <span className="sd-beat-dur">{shot.durationSeconds}s</span>
                    </div>
                    <div className="sd-beat-body">
                        <div className="sd-field-group">
                            <label className="sd-field-label">Script</label>
                            <div
                                className="sd-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => handleChange(i, 'scriptText', e.currentTarget.textContent || '')}
                            >
                                {shot.scriptText}
                            </div>
                        </div>
                        {shot.voiceover && (
                            <div className="sd-field-group">
                                <label className="sd-field-label">🎤 Voiceover</label>
                                <div
                                    className="sd-editable sd-editable--vo"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => handleChange(i, 'voiceover', e.currentTarget.textContent || '')}
                                >
                                    {shot.voiceover}
                                </div>
                            </div>
                        )}
                        <div className="sd-field-group">
                            <label className="sd-field-label">🎬 Visual Prompt</label>
                            <div
                                className="sd-editable sd-editable--visual"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => handleChange(i, 'visualPrompt', e.currentTarget.textContent || '')}
                            >
                                {shot.visualPrompt}
                            </div>
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

function EditableShotTable({ shots, onUpdate }: { shots: Shot[]; onUpdate?: (shots: Shot[]) => void }) {
    if (!shots || shots.length === 0) return <div className="sd-beat-list"><p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '24px' }}>No shots available. Generate a new concept to see shot details.</p></div>;
    const handleShotChange = (index: number, field: keyof Shot, value: string) => {
        if (!onUpdate) return;
        const updated = [...shots];
        updated[index] = { ...updated[index], [field]: value };
        onUpdate(updated);
    };

    return (
        <div className="sd-shot-list">
            {shots.map((shot: Shot, i: number) => (
                <div key={i} className="sd-shot-card">
                    <div className="sd-shot-header">
                        <span className="sd-shot-number">Shot {shot.shotNumber}</span>
                        <span className="sd-shot-beat">{shot.beatLabel}</span>
                        <span className="sd-beat-dur">{shot.durationSeconds}s</span>
                    </div>
                    <div className="sd-shot-body">
                        <div className="sd-field-row">
                            <div className="sd-field-group sd-field-half">
                                <label className="sd-field-label">Subject</label>
                                <div
                                    className="sd-editable"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => handleShotChange(i, 'subjectDescription', e.currentTarget.textContent || '')}
                                >
                                    {shot.subjectDescription}
                                </div>
                            </div>
                            <div className="sd-field-group sd-field-half">
                                <label className="sd-field-label">Action</label>
                                <div
                                    className="sd-editable"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => handleShotChange(i, 'action', e.currentTarget.textContent || '')}
                                >
                                    {shot.action}
                                </div>
                            </div>
                        </div>
                        <div className="sd-field-row">
                            <div className="sd-field-group sd-field-half">
                                <label className="sd-field-label">Setting</label>
                                <div
                                    className="sd-editable"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => handleShotChange(i, 'setting', e.currentTarget.textContent || '')}
                                >
                                    {shot.setting}
                                </div>
                            </div>
                            <div className="sd-field-group sd-field-half">
                                <label className="sd-field-label">Emotion</label>
                                <div
                                    className="sd-editable"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => handleShotChange(i, 'emotion', e.currentTarget.textContent || '')}
                                >
                                    {shot.emotion}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}

/* ─── Main Component ─── */

export default function OutputDisplay({
    output,
    isLoading,
    error,
    activeStep,
    previewConceptId,
    selectedConcept,
    storySection,
    municipalityProfile,
    platform,
    onToast,
    locationContext,
    visualTone,
    timeOfDay,
    onConceptUpdate,
    onStateSync,
    isBreakingDownShots = false,
}: OutputDisplayProps) {
    const { t } = useI18n();

    // ── Project-store shots — SSoT for export (Phase 2E migration) ──
    const projectShotRows = useProjectStore(s => s.project?.shotRows);

    // ── Error state ──
    if (error) {
        return (
            <div className="output-panel">
                <div className="output-error">
                    <span className="error-icon">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="12" y1="8" x2="12" y2="12" />
                            <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                    </span>
                    <h3>Generation Error</h3>
                    <p>{error}</p>
                </div>
            </div>
        );
    }

    // ── Loading state ──
    if (isLoading) {
        return (
            <div className="output-panel">
                <div className="loading-container">
                    <h3 className="loading-title">{t('loading.title')}</h3>
                    <p className="loading-subtitle">
                        {t('loading.subtitle')}
                    </p>
                    <div className="loading-steps">
                        <div className="loading-step active">{t('loading.step1')}</div>
                        <div className="loading-step">{t('loading.step2')}</div>
                        <div className="loading-step">{t('loading.step3')}</div>
                        <div className="loading-step">{t('loading.step4')}</div>
                    </div>
                    <OutputSkeleton />
                </div>
            </div>
        );
    }

    // ── Empty state (steps 0-2, before generation) ──
    if (!output || activeStep < 3) {
        return (
            <div className="output-panel">
                <EmptyState
                    variant="document"
                    title={t('common.readyTitle')}
                    description={t('common.readyDesc')}
                />
            </div>
        );
    }

    // ── Step 3: Concept Selection — preview the selected/hovered concept ──
    if (activeStep === 3) {
        const conceptToShow = output.concepts.find((c) => c.id === previewConceptId);

        if (!conceptToShow) {
            return (
                <div className="output-panel">
                    <EmptyState
                        variant="concept"
                        title="Select a Concept"
                        description="Click on a concept card to preview its full script here."
                    />
                </div>
            );
        }

        return (
            <div className="output-panel">
                <div className="concept-preview">
                    <div className="concept-preview-header">
                        <span className="concept-preview-badge">{conceptToShow.id === 1 ? '★ Primary' : '⚡ Bold Variant'}</span>
                        <h2 className="concept-preview-title">{conceptToShow.title}</h2>
                        <span className="concept-preview-structure">{conceptToShow.structureUsed}</span>
                    </div>
                    <div className="concept-preview-script">
                        {conceptToShow.script}
                    </div>
                    <div className="concept-preview-meta">
                        <span>{(conceptToShow.storySummary || conceptToShow.script).split(/\s+/).length} words</span>
                        {conceptToShow.scenes?.length ? <span>{conceptToShow.scenes.length} scenes</span> : null}
                    </div>
                </div>
            </div>
        );
    }

    // ── Step 4: Story Development — show content based on storySection ──
    if (activeStep === 4 && selectedConcept) {
        const handleExport = () => {
            // Phase 2E: read from project-store (ShotRow[]) — SSoT for exports.
            // Editable tables still read wizard-store (bidirectional, Phase 4).
            const shotData = (projectShotRows || []).map((row, _i) => ({
                shotNumber: row.order + 1,
                beatLabel: row.beatLabel || row.action?.slice(0, 40) || '',
                beatType: row.beatType || 'body',
                scriptText: row.scriptText || row.action || '',
                voiceover: row.voiceover || '',
                action: row.action || '',
                subjectDescription: row.subjectDescription || row.action || '',
                setting: row.setting || '',
                emotion: row.emotion || '',
                visualPrompt: row.prompt || '',
                durationSeconds: row.durationSeconds || 3,
            }));
            const exportData = {
                title: selectedConcept.title,
                script: selectedConcept.script,
                shots: shotData,
                captions: selectedConcept.captions,
                cta: selectedConcept.cta,
                disclaimer: selectedConcept.disclaimer,
                exportedAt: new Date().toISOString(),
            };
            const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${selectedConcept.title.replace(/\s+/g, '_').toLowerCase()}.json`;
            a.click();
            URL.revokeObjectURL(url);
        };

        const handleExportPdf = () => {
            // Phase 2E: read from project-store (ShotRow[]) — SSoT for exports.
            const rows = projectShotRows || [];
            const city = municipalityProfile?.city || 'Story Town';
            const state = municipalityProfile?.state || '';
            const logoUrl = municipalityProfile?.logoUrl || '';
            const beatsHtml = rows.map((s, i) =>
                `<tr><td style="padding:8px 12px;border-bottom:1px solid #eee;font-weight:600;color:#666;width:40px">${i + 1}</td><td style="padding:8px 12px;border-bottom:1px solid #eee"><strong>${s.beatLabel || s.action?.slice(0, 40) || ''}</strong><br/>${s.scriptText || s.action || ''}</td><td style="padding:8px 12px;border-bottom:1px solid #eee;color:#666">${s.prompt || ''}</td><td style="padding:8px 12px;border-bottom:1px solid #eee;color:#888;font-size:12px">${s.durationSeconds || 3}s</td></tr>`
            ).join('') || '';
            const shotsHtml = rows.map((s) =>
                `<tr><td style="padding:8px 12px;border-bottom:1px solid #eee;font-weight:600;color:#666;width:40px">${s.order + 1}</td><td style="padding:8px 12px;border-bottom:1px solid #eee">${s.action || ''}</td><td style="padding:8px 12px;border-bottom:1px solid #eee;color:#666">${s.subjectDescription || s.action || ''} — ${s.setting || ''}</td><td style="padding:8px 12px;border-bottom:1px solid #eee;color:#666">${s.emotion || ''}</td></tr>`
            ).join('') || '';
            const captionsSection = selectedConcept.captions
                ? `<h2>Social Captions</h2><div style="padding:12px 16px;background:#f8f7f5;border-radius:6px;white-space:pre-wrap">${selectedConcept.captions}</div>`
                : '';

            const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'"><title>${selectedConcept.title} — ${city}</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700&display=swap');
  body{font-family:'DM Sans',sans-serif;color:#2a2522;margin:0;padding:40px 50px;line-height:1.6}
  .header{display:flex;align-items:center;gap:16px;padding-bottom:20px;border-bottom:2px solid #d4a373;margin-bottom:30px}
  .header img{height:50px;width:auto}
  .header-text h1{font-family:'Playfair Display',serif;font-size:22px;margin:0;color:#2a2522}
  .header-text p{font-size:12px;color:#8a7a6e;margin:0;letter-spacing:1px;text-transform:uppercase}
  h2{font-family:'Playfair Display',serif;font-size:18px;color:#2a2522;margin:30px 0 12px;padding-bottom:6px;border-bottom:1px solid #e8e2da}
  .script{white-space:pre-wrap;font-size:14px;line-height:1.8;background:#faf9f7;padding:20px;border-radius:8px;border-left:3px solid #d4a373}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{text-align:left;padding:8px 12px;background:#f5f0ea;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8a7a6e;border-bottom:2px solid #d4a373}
  .cta{margin-top:20px;padding:12px 20px;background:#faf5ef;border-left:3px solid #d4a373;border-radius:4px;font-weight:600}
  .disclaimer{margin-top:12px;padding:10px 16px;background:#f5f0ea;border-radius:4px;font-size:12px;color:#8a7a6e}
  .footer{margin-top:40px;padding-top:16px;border-top:1px solid #e8e2da;font-size:11px;color:#b8a99c;text-align:center}
  @media print{body{padding:20px 30px}}
</style></head><body>
<div class="header">
  ${logoUrl ? `<img src="${logoUrl}" alt="Logo">` : ''}
  <div class="header-text">
    <h1>${selectedConcept.title}</h1>
    <p>${city}${state ? ', ' + state : ''} — Story Town Export</p>
  </div>
</div>
<h2>Script</h2>
<div class="script">${selectedConcept.script}</div>
${selectedConcept.shots?.length ? `<h2>Scene Beats</h2><table><thead><tr><th>#</th><th>Beat / Script</th><th>Visual Prompt</th><th>Duration</th></tr></thead><tbody>${beatsHtml}</tbody></table>` : ''}
${selectedConcept.shots?.length ? `<h2>Shot List</h2><table><thead><tr><th>#</th><th>Action</th><th>Subject & Setting</th><th>Emotion</th></tr></thead><tbody>${shotsHtml}</tbody></table>` : ''}
${captionsSection}
${selectedConcept.cta ? `<div class="cta">CTA: ${selectedConcept.cta}</div>` : ''}
${selectedConcept.disclaimer ? `<div class="disclaimer">⚠️ ${selectedConcept.disclaimer}</div>` : ''}
<div class="footer">Generated by Story Town — Creative System • ${new Date().toLocaleDateString()}</div>
</body></html>`;

            const printWindow = window.open('', '_blank');
            if (printWindow) {
                printWindow.document.write(html);
                printWindow.document.close();
                setTimeout(() => printWindow.print(), 500);
            }
        };

        return (
            <div className="output-panel">
                <div className="story-display">
                    <div className="story-display-header">
                        <h2>{selectedConcept.title}</h2>
                        <div className="story-display-actions">
                            <span className="story-display-section-label">{storySection}</span>
                            <button className="btn-icon export-btn" onClick={handleExport} title={t('common.exportTooltip')}>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="7 10 12 15 17 10" />
                                    <line x1="12" y1="15" x2="12" y2="3" />
                                </svg>
                            </button>
                            <button className="btn-icon export-btn" onClick={handleExportPdf} title="Export as PDF">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="6 9 6 2 18 2 18 9" />
                                    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                                    <rect x="6" y="14" width="12" height="8" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {storySection === 'script' && (
                        <div className="story-display-content">
                            <div className="sd-hint">Click any text to edit it</div>
                            <div
                                className="sd-editable sd-editable--script"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                    if (onConceptUpdate && selectedConcept) {
                                        onConceptUpdate({ ...selectedConcept, script: e.currentTarget.textContent || '' });
                                    }
                                }}
                            >
                                {selectedConcept.script}
                            </div>
                        </div>
                    )}

                    {storySection === 'beats' && (
                        <div className="story-display-content">
                            {isBreakingDownShots ? (
                                <div className="sd-breakdown-loading">
                                    <div className="sd-breakdown-spinner" />
                                    <h3>Breaking down scenes into shots...</h3>
                                    <p>The Shot Breakdown Agent is decomposing scenes into production-ready shots with visual prompts, camera directions, and proper pacing.</p>
                                </div>
                            ) : (
                                <>
                                    <div className="sd-hint">Click any text to edit it</div>
                                    <EditableBeatTable
                                        shots={selectedConcept.shots || []}
                                        onUpdate={(shots) => {
                                            if (onConceptUpdate && selectedConcept) {
                                                onConceptUpdate({ ...selectedConcept, shots });
                                            }
                                        }}
                                    />
                                </>
                            )}
                        </div>
                    )}

                    {storySection === 'shots' && (
                        <div className="story-display-content">
                            {isBreakingDownShots ? (
                                <div className="sd-breakdown-loading">
                                    <div className="sd-breakdown-spinner" />
                                    <h3>Building shot list...</h3>
                                    <p>Generating detailed visual prompts and camera grammar for each shot.</p>
                                </div>
                            ) : (
                                <>
                                    <div className="sd-hint">Click any text to edit it</div>
                                    <EditableShotTable
                                        shots={selectedConcept.shots || []}
                                        onUpdate={(shots) => {
                                            if (onConceptUpdate && selectedConcept) {
                                                onConceptUpdate({ ...selectedConcept, shots });
                                            }
                                        }}
                                    />
                                </>
                            )}
                        </div>
                    )}

                    {storySection === 'captions' && (
                        <div className="story-display-content">
                            <div className="sd-hint">Click any text to edit it</div>
                            <div className="captions-display">
                                <div className="captions-block">
                                    <h4>Social Captions</h4>
                                    <div
                                        className="sd-editable"
                                        contentEditable
                                        suppressContentEditableWarning
                                        onBlur={(e) => {
                                            if (onConceptUpdate && selectedConcept) {
                                                onConceptUpdate({ ...selectedConcept, captions: e.currentTarget.textContent || '' });
                                            }
                                        }}
                                    >
                                        {selectedConcept.captions}
                                    </div>
                                </div>
                                <div className="captions-block">
                                    <h4>Call to Action</h4>
                                    <div
                                        className="sd-editable"
                                        contentEditable
                                        suppressContentEditableWarning
                                        onBlur={(e) => {
                                            if (onConceptUpdate && selectedConcept) {
                                                onConceptUpdate({ ...selectedConcept, cta: e.currentTarget.textContent || '' });
                                            }
                                        }}
                                    >
                                        {selectedConcept.cta}
                                    </div>
                                </div>
                                {selectedConcept.disclaimer && (
                                    <div className="captions-block">
                                        <h4>Disclaimer</h4>
                                        <div
                                            className="sd-editable"
                                            contentEditable
                                            suppressContentEditableWarning
                                            onBlur={(e) => {
                                                if (onConceptUpdate && selectedConcept) {
                                                    onConceptUpdate({ ...selectedConcept, disclaimer: e.currentTarget.textContent || '' });
                                                }
                                            }}
                                        >
                                            {selectedConcept.disclaimer}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {storySection === 'screenplay' && (
                        <div className="story-display-content">
                            {selectedConcept.screenplay ? (
                                <pre className="screenplay-text">{selectedConcept.screenplay}</pre>
                            ) : (
                                <div className="screenplay-loading-display">
                                    <div className="vpb-spinner" />
                                    <p>Generating screenplay...</p>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ── Step 5: Visual Builder — shot card grid ──
    if (activeStep === 5 && selectedConcept) {
        return (
            <div className="output-panel">
                <VisualPromptBuilder
                    shotList={selectedConcept.shots}
                    conceptTitle={selectedConcept.title}
                    concept={selectedConcept}
                    platform={platform}
                    onToast={onToast}
                    locationContext={locationContext}
                    visualTone={visualTone}
                    timeOfDay={timeOfDay}
                    onStateSync={onStateSync}
                    onShotListChange={(updatedShots) => {
                        if (onConceptUpdate && selectedConcept) {
                            onConceptUpdate({ ...selectedConcept, shots: updatedShots });
                        }
                    }}
                />
            </div>
        );
    }

    // Fallback
    return (
        <div className="output-panel">
            <EmptyState
                variant="generic"
                title="No Content"
                description="Select a step to view content here."
            />
        </div>
    );
}
