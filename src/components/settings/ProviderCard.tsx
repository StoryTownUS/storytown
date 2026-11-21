/* ═══════════════════════════════════════════════════════════════
   ProviderCard — Registry-driven provider key card
   
   Replaces the hardcoded ProviderRow component in SettingsPanel.
   Each card renders from a ProviderManifest, showing:
   - Status dot (green/yellow/red/grey)
   - Capability pills
   - Cost info from costEstimator
   - Key input with validation
   - Signup link from manifest
   
   Data source: Individual ProviderManifest from the registry
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useRef } from 'react';
import type { ProviderManifest } from '@/lib/studio-bridge/types';
import { maskKey } from '@/lib/providerStore';

// ─── Provider Badge Colors (text-only, no logos) ───

const PROVIDER_BADGE_COLORS: Record<string, string> = {
    'fal.ai':       'hsl(250, 60%, 55%)',
    'Google':       'hsl(210, 70%, 50%)',
    'OpenAI':       'hsl(170, 55%, 42%)',
    'Anthropic':    'hsl(25, 75%, 50%)',
    'Runway':       'hsl(340, 60%, 50%)',
    'ElevenLabs':   'hsl(280, 55%, 50%)',
    'LTX':          'hsl(195, 65%, 48%)',
    'Kling':        'hsl(30, 70%, 50%)',
    'Replicate':    'hsl(220, 55%, 50%)',
};

const PROVIDER_INITIALS: Record<string, string> = {
    'fal.ai':       'fal',
    'Google':       'G',
    'OpenAI':       'OAI',
    'Anthropic':    'A',
    'Runway':       'RW',
    'ElevenLabs':   'EL',
    'LTX':          'LTX',
    'Kling':        'K',
    'Replicate':    'R',
};

// ─── Capability display names ───

const CAPABILITY_LABELS: Record<string, string> = {
    'text-to-image':       'Text to Image',
    'image-edit':          'Image Edit',
    'character-composite': 'Character Composite',
    'character-angle':     'Character Angle',
    'inpaint':             'Inpaint',
    'upscale':             'Upscale',
    'remove-background':  'Remove Background',
    'outpaint':            'Expand',
    'relight':             'Relight',
    'instruct-edit':       'Change (by instruction)',
    'text-to-video':       'Text to Video',
    'image-to-video':      'Image to Video',
    'video-to-video':      'Video to Video',
    'extend-video':        'Extend Video',
    'motion-control':      'Motion Control',
    'text-to-speech':      'Text to Speech',
    'voice-clone':         'Voice Clone',
    'sound-effects':       'Sound Effects',
    'music-generation':    'Music Generation',
    'lipsync':             'Lip-Sync',
    'performance-transfer':'Perf Transfer',
    '3d-world':            '3D World',
    'llm-chat':            'LLM Chat',
    'llm-vision':          'LLM Vision',
};

export type ValidationState = 'idle' | 'validating' | 'valid' | 'invalid';

interface ProviderCardProps {
    manifest: ProviderManifest;
    currentKey: string | undefined;
    onKeyChange: (key: string | undefined) => void;
    validationState: ValidationState;
    onValidate: (key: string) => void;
    highlighted?: boolean;
}

export default function ProviderCard({
    manifest,
    currentKey,
    onKeyChange,
    validationState,
    onValidate,
    highlighted,
}: ProviderCardProps) {
    const [showKey, setShowKey] = useState(false);
    const [localKey, setLocalKey] = useState(currentKey || '');
    const [showModels, setShowModels] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    // Determine status dot color
    const getStatusClass = (): string => {
        if (!currentKey) return 'no-key';
        switch (validationState) {
            case 'valid': return 'valid';
            case 'invalid': return 'invalid';
            case 'validating': return 'validating';
            default: return 'unvalidated';
        }
    };

    // Badge color for this provider
    const badgeColor = PROVIDER_BADGE_COLORS[manifest.organization] || 'hsl(0, 0%, 45%)';
    const badgeInitials = PROVIDER_INITIALS[manifest.organization] || manifest.organization.slice(0, 3);

    const handleKeyBlur = useCallback(() => {
        if (localKey && localKey !== currentKey) {
            onKeyChange(localKey);
            onValidate(localKey);
        }
    }, [localKey, currentKey, onKeyChange, onValidate]);

    const handleKeySubmit = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            handleKeyBlur();
        }
    }, [handleKeyBlur]);

    const handleClearKey = useCallback(() => {
        setLocalKey('');
        onKeyChange(undefined);
    }, [onKeyChange]);

    return (
        <div className={`provider-card ${highlighted ? 'provider-card--highlighted' : ''}`}>
            {/* Header row */}
            <div className="provider-card__header">
                <span className={`provider-card__status-dot provider-card__status-dot--${getStatusClass()}`} />
                <span
                    className="provider-card__badge"
                    style={{ backgroundColor: badgeColor }}
                >
                    {badgeInitials}
                </span>
                <div className="provider-card__identity">
                    <span className="provider-card__name">{manifest.name}</span>
                    {manifest.description && (
                        <span className="provider-card__description">{manifest.description}</span>
                    )}
                </div>
            </div>

            {/* Capability pills */}
            <div className="provider-card__capabilities">
                {manifest.capabilities.map(cap => (
                    <span key={cap} className="capability-pill">
                        {CAPABILITY_LABELS[cap] || cap}
                    </span>
                ))}
            </div>

            {/* Key input */}
            <div className="provider-card__key-area">
                <div className={`provider-card__key-wrap provider-card__key-wrap--${validationState}`}>
                    <input
                        ref={inputRef}
                        className="provider-card__key-input"
                        type={showKey ? 'text' : 'password'}
                        value={showKey ? localKey : (localKey ? maskKey(localKey) : '')}
                        onChange={(e) => {
                            setLocalKey(e.target.value);
                            if (showKey) {
                                // Live update only when visible
                            }
                        }}
                        onFocus={() => {
                            setShowKey(true);
                            // Show real key on focus
                            if (inputRef.current) {
                                inputRef.current.value = localKey;
                            }
                        }}
                        onBlur={() => {
                            setShowKey(false);
                            handleKeyBlur();
                        }}
                        onKeyDown={handleKeySubmit}
                        placeholder={`Paste ${manifest.organization} API key...`}
                    />
                    {/* Status indicator */}
                    {validationState === 'validating' && (
                        <span className="provider-card__key-spinner" />
                    )}
                    {validationState === 'valid' && (
                        <svg className="provider-card__key-icon provider-card__key-icon--valid" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                            <polyline points="22 4 12 14.01 9 11.01" />
                        </svg>
                    )}
                    {validationState === 'invalid' && (
                        <svg className="provider-card__key-icon provider-card__key-icon--invalid" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="15" y1="9" x2="9" y2="15" />
                            <line x1="9" y1="9" x2="15" y2="15" />
                        </svg>
                    )}
                    {currentKey && (
                        <button
                            className="provider-card__key-clear"
                            onClick={handleClearKey}
                            title="Remove key"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                            </svg>
                        </button>
                    )}
                </div>
                {validationState === 'invalid' && (
                    <span className="provider-card__key-error">Invalid API key — check and try again</span>
                )}
            </div>

            {/* Models + signup link row */}
            <div className="provider-card__footer">
                {manifest.models.length > 1 && (
                    <button
                        className="provider-card__models-toggle"
                        onClick={() => setShowModels(!showModels)}
                    >
                        {manifest.models.length} models
                        <svg
                            width="10" height="10" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                            style={{ transform: showModels ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}
                        >
                            <polyline points="6 9 12 15 18 9" />
                        </svg>
                    </button>
                )}
                <a
                    className="provider-card__signup-link"
                    href={manifest.auth.signupUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    Get key
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                        <polyline points="15 3 21 3 21 9" />
                        <line x1="10" y1="14" x2="21" y2="3" />
                    </svg>
                </a>
            </div>

            {/* Expandable models list */}
            {showModels && (
                <div className="provider-card__models-list">
                    {manifest.models.map(model => (
                        <div key={model.id} className="provider-card__model-row">
                            <span className="provider-card__model-name">{model.name}</span>
                            {/* NO-PRICES lock (owner 2026-11-11): no rates here — Settings → Usage holds the money. */}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
