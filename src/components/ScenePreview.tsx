/* ═══════════════════════════════════════════════════════════════
   ScenePreview — Structured Extraction Review + Approve

   Shows a scrollable list of extracted scenes with shots, timecodes,
   and dialogue. The user reviews and either:
     - "Activate Project" → fires the structured commit handler
     - "Talk through it first" → returns to chat with a seeded summary

   Phase B — see implementation_plan.md §5.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useMemo } from 'react';
import type { StructuredDocumentExtraction } from '@/lib/ai-chat/handlers/develop-commit';
import '@/styles/scene-preview.css';

interface ScenePreviewProps {
    extraction: StructuredDocumentExtraction;
    onActivate: () => void;
    onTalkThrough: (summary: string) => void;
    onBack: () => void;
    isCommitting?: boolean;
}

/* ─── Helpers ─── */

function formatTimecode(seconds?: number): string {
    if (seconds == null) return '';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatDuration(startSec?: number, endSec?: number): string {
    if (startSec == null || endSec == null) return '';
    return `${formatTimecode(startSec)} - ${formatTimecode(endSec)}`;
}

function buildSeedMessage(extraction: StructuredDocumentExtraction): string {
    const lines: string[] = [];
    lines.push(`I uploaded a document with ${extraction.scenes.length} scenes. Here's the overview:`);
    lines.push('');
    for (const scene of extraction.scenes) {
        const timecode = formatDuration(scene.timeStartSec, scene.timeEndSec);
        const tc = timecode ? ` (${timecode})` : '';
        const shotCount = scene.shots?.length || 0;
        const shotLabel = shotCount === 1 ? '1 shot' : `${shotCount} shots`;
        lines.push(`${scene.order}. ${scene.heading}${tc} — ${shotLabel}`);
        if (scene.description) {
            lines.push(`   ${scene.description}`);
        }
    }
    lines.push('');
    lines.push('What do you think? Should we adjust anything?');
    return lines.join('\n');
}

/* ─── Component ─── */

export default function ScenePreview({
    extraction,
    onActivate,
    onTalkThrough,
    onBack,
    isCommitting = false,
}: ScenePreviewProps) {

    const totalDuration = useMemo(() => {
        const scenes = extraction.scenes;
        if (!scenes.length) return '';
        const lastScene = scenes[scenes.length - 1];
        const endSec = lastScene.timeEndSec ?? 0;
        if (endSec <= 0) return '';
        const m = Math.floor(endSec / 60);
        const s = Math.floor(endSec % 60);
        if (m === 0) return `${s}s`;
        return s > 0 ? `${m}m ${s}s` : `${m}m`;
    }, [extraction.scenes]);

    const seedMessage = useMemo(
        () => buildSeedMessage(extraction),
        [extraction],
    );

    const totalShots = useMemo(
        () =>
            extraction.scenes.reduce(
                (acc, sc) => acc + (sc.shots?.length || 0),
                0,
            ),
        [extraction.scenes],
    );

    return (
        <div className="sp-root" id="scene-preview-root">
            {/* ─── Header ─── */}
            <div className="sp-header">
                <button
                    className="sp-back-btn"
                    onClick={onBack}
                    id="scene-preview-back"
                    type="button"
                >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path
                            d="M10 12L6 8L10 4"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                    Back to conversation
                </button>

                <div className="sp-header-info">
                    <h2 className="sp-title" id="scene-preview-title">
                        {extraction.projectName || 'Untitled Project'}
                    </h2>
                    <div className="sp-meta">
                        <span className="sp-badge sp-badge--scenes">
                            {extraction.scenes.length}{' '}
                            {extraction.scenes.length === 1 ? 'scene' : 'scenes'}
                        </span>
                        {totalShots > 0 && (
                            <span className="sp-badge sp-badge--shots">
                                {totalShots} {totalShots === 1 ? 'shot' : 'shots'}
                            </span>
                        )}
                        {totalDuration && (
                            <span className="sp-badge sp-badge--duration">
                                {totalDuration}
                            </span>
                        )}
                        {extraction.characters?.length ? (
                            <span className="sp-badge sp-badge--entities">
                                {extraction.characters.length}{' '}
                                {extraction.characters.length === 1
                                    ? 'character'
                                    : 'characters'}
                            </span>
                        ) : null}
                    </div>
                    {extraction.storyVision && (
                        <p className="sp-vision">{extraction.storyVision}</p>
                    )}
                </div>
            </div>

            {/* ─── Scene Cards ─── */}
            <div className="sp-scene-list" id="scene-preview-list">
                {extraction.scenes.map((scene, idx) => (
                    <div
                        key={`scene-${idx}`}
                        className="sp-scene-card"
                        id={`scene-preview-card-${idx}`}
                    >
                        <div className="sp-scene-header">
                            <span className="sp-scene-order">{scene.order || idx + 1}</span>
                            <span className="sp-scene-heading">{scene.heading}</span>
                            {(scene.timeStartSec != null || scene.timeEndSec != null) && (
                                <span className="sp-timecode">
                                    {formatDuration(scene.timeStartSec, scene.timeEndSec)}
                                </span>
                            )}
                        </div>

                        {scene.description && (
                            <p className="sp-scene-description">{scene.description}</p>
                        )}

                        {scene.shots?.length > 0 && (
                            <div className="sp-shot-list">
                                {scene.shots.map((shot, shotIdx) => (
                                    <div
                                        key={`shot-${idx}-${shotIdx}`}
                                        className="sp-shot-row"
                                        id={`scene-preview-shot-${idx}-${shotIdx}`}
                                    >
                                        <span className="sp-shot-index">
                                            {shotIdx + 1}
                                        </span>
                                        <div className="sp-shot-content">
                                            <span className="sp-shot-action">
                                                {shot.action}
                                            </span>
                                            {shot.framing && (
                                                <span className="sp-shot-framing">
                                                    {shot.framing}
                                                </span>
                                            )}
                                            {shot.dialogue && (
                                                <div className="sp-shot-dialogue">
                                                    <span className="sp-label">DLG</span>
                                                    {shot.dialogue}
                                                </div>
                                            )}
                                            {shot.voiceover && (
                                                <div className="sp-shot-voiceover">
                                                    <span className="sp-label">VO</span>
                                                    {shot.voiceover}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {/* ─── Action Bar ─── */}
            <div className="sp-action-bar" id="scene-preview-actions">
                <button
                    className="sp-talk-btn"
                    onClick={() => onTalkThrough(seedMessage)}
                    id="scene-preview-talk"
                    type="button"
                >
                    Talk through it first
                </button>
                <button
                    className="sp-activate-btn"
                    onClick={onActivate}
                    disabled={isCommitting}
                    id="scene-preview-activate"
                    type="button"
                >
                    {isCommitting
                        ? 'Activating...'
                        : `Activate Project (${extraction.scenes.length} scenes)`}
                </button>
            </div>
        </div>
    );
}
