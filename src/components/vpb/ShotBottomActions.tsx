'use client';

import type { ShotImageState } from '@/lib/imageTypes';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { useI18n } from '@/lib/i18n';

interface ShotBottomActionsProps {
    shot: ShotDisplayInput;
    index: number;
    state: ShotImageState;
    hasActiveProvider: boolean;
    generatingAll: boolean;
    onGenerateImage: (shotIndex: number) => void;
    onTryAgain: () => void;
    onOpenLightbox?: (index: number) => void;
}

export default function ShotBottomActions({
    shot, index: i, state, generatingAll,
    onGenerateImage, onTryAgain, onOpenLightbox,
}: ShotBottomActionsProps) {
    const { t } = useI18n();
    const isGenerating = state.status === 'generating';
    // storyboard-cleanup (owner 2026-11-25): Approve / Unlock retired — "Keep selected" is the approval. An OLD
    // project's approved shot loads like a made one (Edit · Try again), its ✓ comes from isShotKept on the card.
    const isGenerated = state.status === 'generated' || state.status === 'approved';

    return (
        <div className="vpb-bottom-actions">
            {/* State: idle / error / rejected → Generate button */}
            {(state.status === 'idle' || state.status === 'error' || state.status === 'rejected') && shot.assetSource !== 'photo' && (
                <button
                    className="vpb-action-btn vpb-action-generate-full"
                    onClick={() => onGenerateImage(i)}
                    disabled={generatingAll}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                    <span>{t('shot.generate')}</span>
                </button>
            )}
            {/* Photo-backed shot — no AI generation needed */}
            {shot.assetSource === 'photo' && (state.status === 'idle' || state.status === 'error') && (
                <div className="vpb-action-locked-row">
                    <div className="vpb-action-locked" style={{ opacity: 0.7 }}>
                        <span>📷 Using event photo</span>
                    </div>
                </div>
            )}

            {/* State: generating → spinner */}
            {isGenerating && (
                <div className="vpb-action-generating">
                    <div className="vpb-spinner-sm" />
                    <span>{t('shot.generating')}</span>
                </div>
            )}

            {/* State: generated → Edit + Try Again */}
            {isGenerated && (
                <>
                    <button className="vpb-action-btn vpb-action-edit" onClick={() => onOpenLightbox?.(i)}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                        <span className="vpb-action-text">{t('shot.edit')}</span>
                    </button>
                    <button className="vpb-action-btn vpb-action-tryagain" onClick={onTryAgain}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
                        <span className="vpb-action-text">{t('shot.tryAgain')}</span>
                    </button>
                </>
            )}


        </div>
    );
}
