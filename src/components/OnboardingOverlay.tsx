'use client';

import { useState, useEffect } from 'react';
import { AppLanguage, SUPPORTED_LANGUAGES, detectBrowserLanguage, setStoredLanguage } from '@/lib/language-store';
import { useI18n } from '@/lib/i18n';
import '@/styles/onboarding.css';

interface OnboardingOverlayProps {
    onComplete: (language: AppLanguage) => void;
}

/**
 * Language-first onboarding overlay.
 * Shows a grid of language chips. Browser language is pre-selected with a "detected" badge.
 * Brand names (Story Town, StoryMakers) always stay in English.
 */
export default function OnboardingOverlay({ onComplete }: OnboardingOverlayProps) {
    const [visible, setVisible] = useState(false);
    const [selected, setSelected] = useState<AppLanguage | null>(null);
    const { setLocale } = useI18n();

    // Fade in + detect browser language
    useEffect(() => {
        const detected = detectBrowserLanguage();
        setSelected(detected);
        requestAnimationFrame(() => setVisible(true));
    }, []);

    const handleContinue = () => {
        if (!selected) return;
        setStoredLanguage(selected);
        setLocale(selected);
        setVisible(false);
        // Wait for fade-out animation
        setTimeout(() => onComplete(selected), 400);
    };

    return (
        <div className={`onboarding-overlay ${visible ? 'onboarding--visible' : ''}`}>
            <div className="onboarding-content">
                {/* Logo / Title */}
                <h1 className="onboarding-title">Story Town</h1>
                <p className="onboarding-subtitle">Choose your language</p>

                {/* Language Grid */}
                <div className="onboarding-lang-grid">
                {SUPPORTED_LANGUAGES.map((lang) => {
                        const isSelected = lang.code === selected;
                        const isEnabled = lang.code === 'en' || lang.code === 'es';
                        return (
                            <button
                                key={lang.code}
                                type="button"
                                className={[
                                    'onboarding-lang-chip',
                                    isSelected ? 'onboarding-lang-chip--active' : '',
                                    !isEnabled ? 'onboarding-lang-chip--disabled' : '',
                                ].filter(Boolean).join(' ')}
                                onClick={() => isEnabled && setSelected(lang.code)}
                                disabled={!isEnabled}
                                dir={lang.direction}
                            >
                                <span className="onboarding-lang-chip__label">{lang.label}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Continue */}
                <button
                    className="onboarding-continue"
                    onClick={handleContinue}
                    disabled={!selected}
                >
                    Continue
                </button>
            </div>
        </div>
    );
}
