/* ═══════════════════════════════════════════════════════════════
   OrgCard — One card per provider organization (Phase 3)
   
   Groups all ProviderManifests sharing the same `organization`
   field into a single settings card. Shows:
   - Org name + status dot
   - Deduplicated capability pills across all manifests
   - Single key input (all manifests in one org share the same envVar)
   - Signup link + model count in footer
   - NO cost display (removed per directive)
   
   Replaces per-manifest ProviderCard in SettingsPanel.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useRef } from 'react';
import type { ProviderManifest } from '@/lib/studio-bridge/types';
import { maskKey } from '@/lib/providerStore';

// ─── Organization colors ───

const ORG_COLORS: Record<string, string> = {
    'fal.ai':       'hsl(250, 60%, 55%)',
    'Google':       'hsl(210, 70%, 50%)',
    'OpenAI':       'hsl(170, 55%, 42%)',
    'Anthropic':    'hsl(25, 75%, 50%)',
    'Runway':       'hsl(340, 60%, 50%)',
    'ElevenLabs':   'hsl(280, 55%, 50%)',
    'LTX':          'hsl(195, 65%, 48%)',
    'Kling':        'hsl(30, 70%, 50%)',
    'Replicate':    'hsl(220, 55%, 50%)',
    'OpenRouter':   'hsl(250, 65%, 55%)',
    // Coming Soon
    'Hedra':            'hsl(160, 55%, 45%)',
    'Sync Labs':        'hsl(270, 55%, 55%)',
    'World Labs':       'hsl(200, 60%, 50%)',
    'Suno':             'hsl(340, 65%, 55%)',
    'MiniMax':          'hsl(45, 70%, 50%)',
    'Stability AI':     'hsl(260, 50%, 50%)',
    'WaveSpeed':        'hsl(190, 65%, 48%)',
    'Runware':          'hsl(15, 65%, 50%)',
    'Pixazo':           'hsl(300, 50%, 50%)',
    'Higgsfield':       'hsl(230, 55%, 55%)',
    'Black Forest Labs':'hsl(140, 45%, 40%)',
    'Novita AI':        'hsl(175, 60%, 45%)',
    'Freepik':          'hsl(200, 70%, 45%)',
};

const ORG_INITIALS: Record<string, string> = {
    'fal.ai':       'fal',
    'Google':       'G',
    'OpenAI':       'OAI',
    'Anthropic':    'A',
    'Runway':       'RW',
    'ElevenLabs':   'EL',
    'LTX':          'LTX',
    'Kling':        'K',
    'Replicate':    'R',
    'OpenRouter':   'OR',
    // Coming Soon
    'Hedra':            'H',
    'Sync Labs':        'SL',
    'World Labs':       'WL',
    'Suno':             'SN',
    'MiniMax':          'MM',
    'Stability AI':     'SA',
    'WaveSpeed':        'WS',
    'Runware':          'RW',
    'Pixazo':           'PX',
    'Higgsfield':       'HF',
    'Black Forest Labs':'BFL',
    'Novita AI':        'NV',
    'Freepik':          'FP',
};

// ─── Capability labels ───

const CAPABILITY_LABELS: Record<string, string> = {
    'text-to-image':       'Image',
    'image-edit':          'Image Edit',
    'character-composite': 'Character',
    'character-angle':     'Angles',
    'inpaint':             'Inpaint',
    'upscale':             'Upscale',
    'remove-background':  'Remove BG',
    'outpaint':            'Expand',
    'relight':             'Relight',
    'instruct-edit':       'Change (by instruction)',
    'text-to-video':       'Video',
    'image-to-video':      'Img→Video',
    'video-to-video':      'Vid→Vid',
    'extend-video':        'Extend',
    'motion-control':      'Motion',
    'text-to-speech':      'TTS',
    'voice-clone':         'Voice Clone',
    'sound-effects':       'SFX',
    'music-generation':    'Music',
    'lipsync':             'Lip-Sync',
    'performance-transfer':'Perf Transfer',
    '3d-world':            '3D World',
    'llm-chat':            'LLM',
    'llm-vision':          'Vision',
};

// ─── Per-org "How to get a key" steps ───

const ORG_STEPS: Record<string, string[]> = {
    'OpenAI': [
        'Go to platform.openai.com → API keys',
        'Click "Create new secret key"',
        'Copy and paste above',
    ],
    'Google': [
        'Go to aistudio.google.com → Get API key',
        'Create a key for a new or existing project',
        'Copy and paste above',
    ],
    'Anthropic': [
        'Go to console.anthropic.com → API keys',
        'Click "Create Key"',
        'Copy and paste above',
    ],
    'fal.ai': [
        'Go to fal.ai/dashboard/keys',
        'Create a new API key',
        'Copy and paste above',
    ],
    'Replicate': [
        'Go to replicate.com/account/api-tokens',
        'Create a new token',
        'Copy and paste above',
    ],
    'Runway': [
        'Go to app.runwayml.com → Settings → API',
        'Generate an API key',
        'Copy and paste above',
    ],
    'ElevenLabs': [
        'Go to elevenlabs.io → Profile → API Key',
        'Click "Create API Key"',
        'Copy and paste above',
    ],
    'Kling': [
        'Go to klingai.com → Developer portal',
        'Generate access + secret key pair',
        'Paste as "accessKey:secretKey" above',
    ],
    'LTX': [
        'Go to api.ltx.video → Dashboard',
        'Generate an API key',
        'Copy and paste above',
    ],
    'OpenRouter': [
        'Go to openrouter.ai/keys',
        'Create a new API key',
        'Copy and paste above',
    ],
};

export type ValidationState = 'idle' | 'validating' | 'valid' | 'invalid';

export interface OrgGroup {
    organization: string;
    manifests: ProviderManifest[];
    /** The canonical envVar for key input (first manifest's) */
    envVar: string;
    /** The signup URL (first manifest's) */
    signupUrl: string;
    /** True if this org is an aggregator (one key → many models) */
    aggregator: boolean;
    /** True if all manifests in this group are comingSoon */
    comingSoon: boolean;
    /** Non-manifest key lines (rented cloud GPU): plain words instead of manifest capabilities… */
    blurb?: string;
    /** …and their own key check instead of a manifest's auth.validate. */
    check?: (key: string) => Promise<{ ok: boolean; reason?: string }>;
}

interface OrgCardProps {
    group: OrgGroup;
    currentKey: string | undefined;
    onKeyChange: (key: string | undefined) => void;
    validationState: ValidationState;
    onValidate: (key: string) => void;
}

export default function OrgCard({
    group,
    currentKey,
    onKeyChange,
    validationState,
    onValidate,
}: OrgCardProps) {
    // ── Coming Soon: muted display-only card ──
    if (group.comingSoon) {
        const badgeColor = ORG_COLORS[group.organization] || 'hsl(0, 0%, 45%)';
        const badgeInitials = ORG_INITIALS[group.organization] || group.organization.slice(0, 3);
        const allCaps = new Set<string>();
        for (const m of group.manifests) { for (const c of m.capabilities) { allCaps.add(c); } }
        return (
            <div className="provider-card provider-card--coming-soon">
                <div className="provider-card__header">
                    <span className="provider-card__status-dot provider-card__status-dot--coming-soon" />
                    <span
                        className="provider-card__badge provider-card__badge--muted"
                        style={{ backgroundColor: badgeColor }}
                    >
                        {badgeInitials}
                    </span>
                    <div className="provider-card__identity">
                        <div className="provider-card__name-row">
                            <span className="provider-card__name">{group.organization}</span>
                            <span className="provider-card__coming-soon-badge">Coming Soon</span>
                            <div className="provider-card__capabilities">
                                {Array.from(allCaps).map(cap => (
                                    <span key={cap} className="capability-pill capability-pill--muted">
                                        {CAPABILITY_LABELS[cap] || cap}
                                    </span>
                                ))}
                            </div>
                        </div>
                        <span className="provider-card__description">
                            {group.manifests[0]?.description || ''}
                        </span>
                    </div>
                </div>
            </div>
        );
    }
    const [showKey, setShowKey] = useState(false);
    const [localKey, setLocalKey] = useState(currentKey || '');
    const [showSteps, setShowSteps] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const steps = ORG_STEPS[group.organization];

    // ── Status ──
    const getStatusClass = (): string => {
        if (!currentKey) return 'no-key';
        switch (validationState) {
            case 'valid': return 'valid';
            case 'invalid': return 'invalid';
            case 'validating': return 'validating';
            default: return 'valid'; // key saved → green
        }
    };

    // ── Deduplicated capabilities across all manifests ──
    const allCaps = new Set<string>();
    for (const m of group.manifests) {
        for (const c of m.capabilities) {
            allCaps.add(c);
        }
    }


    // ── Organization colors ──
    const badgeColor = ORG_COLORS[group.organization] || 'hsl(0, 0%, 45%)';
    const badgeInitials = ORG_INITIALS[group.organization] || group.organization.slice(0, 3);

    // ── Handlers ──
    const handleKeyBlur = useCallback(() => {
        if (localKey && localKey !== currentKey) {
            onKeyChange(localKey);
            onValidate(localKey);
        }
    }, [localKey, currentKey, onKeyChange, onValidate]);

    const handleKeySubmit = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleKeyBlur();
    }, [handleKeyBlur]);

    const handleClearKey = useCallback(() => {
        setLocalKey('');
        onKeyChange(undefined);
    }, [onKeyChange]);

    return (
        <div className="provider-card">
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
                    <div className="provider-card__name-row">
                        <span className="provider-card__name">{group.organization}</span>
                        <div className="provider-card__capabilities">
                            {Array.from(allCaps).map(cap => (
                                <span key={cap} className="capability-pill">
                                    {CAPABILITY_LABELS[cap] || cap}
                                </span>
                            ))}
                        </div>
                    </div>
                    <span className="provider-card__description">
                        {group.manifests.map(m => m.name).join(' · ')}
                    </span>
                </div>
            </div>

            {/* Key input */}
            <div className="provider-card__key-area">
                <div className={`provider-card__key-wrap provider-card__key-wrap--${validationState}`}>
                    <input
                        ref={inputRef}
                        className="provider-card__key-input"
                        type={showKey ? 'text' : 'password'}
                        value={showKey ? localKey : (localKey ? maskKey(localKey) : '')}
                        onChange={(e) => setLocalKey(e.target.value)}
                        onFocus={() => {
                            setShowKey(true);
                            if (inputRef.current) inputRef.current.value = localKey;
                        }}
                        onBlur={() => {
                            setShowKey(false);
                            handleKeyBlur();
                        }}
                        onKeyDown={handleKeySubmit}
                        placeholder={`Paste ${group.organization} API key...`}
                    />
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

            {/* How to get a key — expandable steps (shown when no key) */}
            {steps && !currentKey && (
                <div className="provider-card__steps-area">
                    <button
                        className="provider-card__steps-toggle"
                        onClick={() => setShowSteps(!showSteps)}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                        </svg>
                        How to get a key
                        <svg
                            width="10" height="10" viewBox="0 0 24 24" fill="none"
                            stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                            style={{ transform: showSteps ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s', marginLeft: 'auto' }}
                        >
                            <polyline points="6 9 12 15 18 9" />
                        </svg>
                    </button>
                    {showSteps && (
                        <ol className="provider-card__steps-list">
                            {steps.map((step, i) => (
                                <li key={i} className="provider-card__step">
                                    <span className="provider-card__step-num">{i + 1}</span>
                                    {step}
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            )}

            {/* Footer: signup */}
            <div className="provider-card__footer">
                <a
                    className="provider-card__signup-link"
                    href={group.signupUrl}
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
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Helper: Group manifests by organization
   ═══════════════════════════════════════════════════════════════ */

export function groupManifestsByOrg(manifests: ProviderManifest[]): OrgGroup[] {
    const map = new Map<string, ProviderManifest[]>();
    for (const m of manifests) {
        // Directive #68: local providers (ComfyUI) have no API key — they get the
        // "Run Locally" section + LOCAL coverage pill, not a key-input card.
        if (m.local) continue;
        const existing = map.get(m.organization) || [];
        existing.push(m);
        map.set(m.organization, existing);
    }
    const groups = Array.from(map.entries()).map(([org, ms]) => ({
        organization: org,
        manifests: ms,
        envVar: ms[0].auth.envVar,
        signupUrl: ms[0].auth.signupUrl,
        aggregator: ms.some(m => m.aggregator),
        comingSoon: ms.every(m => m.comingSoon),
    }));
    // Sort: Google → active aggregators → active alphabetical → coming-soon last
    groups.sort((a, b) => {
        // Coming soon always last
        if (a.comingSoon !== b.comingSoon) return a.comingSoon ? 1 : -1;
        // Google pinned first — the recommended free starter (free Gemini tier)
        const aGoogle = a.organization === 'Google';
        const bGoogle = b.organization === 'Google';
        if (aGoogle !== bGoogle) return aGoogle ? -1 : 1;
        // Among the rest: aggregators first
        if (a.aggregator !== b.aggregator) return a.aggregator ? -1 : 1;
        return a.organization.localeCompare(b.organization);
    });
    return groups;
}
