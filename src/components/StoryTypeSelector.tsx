'use client';

import type { SequenceMode } from '@/lib/schema';
import { useI18n } from '@/lib/i18n';

interface StoryTypeSelectorProps {
    value: SequenceMode;
    onChange: (mode: SequenceMode) => void;
}

export default function StoryTypeSelector({ value, onChange }: StoryTypeSelectorProps) {
    const { t } = useI18n();

    return (
        <div className="form-group">
            <label className="form-label">
                {t('anchor.storyMode')}
                <span className="form-hint">{t('anchor.storyModeHint')}</span>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: '12px', padding: '4px' }}>
                <button
                    type="button"
                    className={`segment ${value === 'narrative' ? 'active' : ''}`}
                    onClick={() => onChange('narrative')}
                    style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                >
                    {t('anchor.dramaticScenes')}
                </button>
                <button
                    type="button"
                    className={`segment ${value === 'freeform' ? 'active' : ''}`}
                    onClick={() => onChange('freeform')}
                    style={{ fontSize: '0.8rem', padding: '8px 4px', borderRadius: '8px', textAlign: 'center' }}
                >
                    {t('anchor.narrativeMontage')}
                </button>
            </div>
        </div>
    );
}
