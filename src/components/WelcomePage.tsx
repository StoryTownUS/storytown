'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useI18n } from '@/lib/i18n';
import { useAuth, turnstileSiteKey } from '@/lib/auth';
// Cloudflare Turnstile widget — @marsidev/react-turnstile (MIT), https://github.com/marsidev/react-turnstile
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import { getStoredLanguage, SUPPORTED_LANGUAGES } from '@/lib/language-store';
import '@/styles/welcome.css';
import StoryiEntranceArt from '@/components/StoryiEntranceArt';
import SafariSoftStop, { useSafariSoftStop } from '@/components/SafariSoftStop';

interface WelcomePageProps {
    onContinue: () => void;
    onExpert: () => void;
    onChat: () => void;
    onLoad: () => void;
    onChangeLanguage: () => void;
}

/* Cycling verbs per language — typewriter effect */
const VERBS_BY_LANG: Record<string, string[]> = {
    en: ['create', 'dream', 'direct', 'design', 'imagine', 'produce', 'edit', 'craft'],
    es: ['crean', 'sueñan', 'dirigen', 'diseñan', 'imaginan', 'producen', 'editan', 'narran'],
    pt: ['criam', 'sonham', 'dirigem', 'projetam', 'imaginam', 'produzem', 'editam', 'narram'],
    fr: ['créent', 'rêvent', 'dirigent', 'conçoivent', 'imaginent', 'produisent', 'éditent', 'narrent'],
    de: ['erschaffen', 'träumen', 'inszenieren', 'gestalten', 'erdenken', 'produzieren', 'schneiden', 'erzählen'],
    it: ['creano', 'sognano', 'dirigono', 'progettano', 'immaginano', 'producono', 'editano', 'narrano'],
    ja: ['創る', '夢見る', '演出する', 'デザインする', '想像する', '制作する', '編集する', '物語る'],
    ko: ['창작하다', '꿈꾸다', '연출하다', '디자인하다', '상상하다', '제작하다', '편집하다', '이야기하다'],
    zh: ['创作', '梦想', '导演', '设计', '想象', '制作', '剪辑', '叙述'],
    ar: ['يبدعون', 'يحلمون', 'يُخرجون', 'يصمّمون', 'يتخيّلون', 'ينتجون', 'يحرّرون', 'يروون'],
    hi: ['रचते हैं', 'सपने देखते हैं', 'निर्देशित करते हैं', 'डिज़ाइन करते हैं', 'कल्पना करते हैं', 'निर्माण करते हैं', 'संपादित करते हैं', 'गढ़ते हैं'],
};

const TYPE_SPEED   = 80;   // ms per character typing in
const DELETE_SPEED = 50;   // ms per character deleting
const HOLD_TIME    = 1800; // ms to hold the complete word

export default function WelcomePage({ onExpert, onChat, onLoad, onChangeLanguage }: WelcomePageProps) {
    const { t, locale } = useI18n();
    const { user, loading: authLoading, signInWithGoogle, signInWithEmail, signUpWithEmail } = useAuth();
    const verbs = VERBS_BY_LANG[locale] || VERBS_BY_LANG.en;
    const [visible, setVisible] = useState(false);
    const [displayText, setDisplayText] = useState('');
    const verbIndexRef = useRef(0);
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    // Auth form state
    const [showEmailForm, setShowEmailForm] = useState(false);
    const [isSignUp, setIsSignUp] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [authError, setAuthError] = useState<string | null>(null);
    const [authSubmitting, setAuthSubmitting] = useState(false);
    const [signUpSuccess, setSignUpSuccess] = useState(false);
    // Robot check (Turnstile): only when the site key is set and not the personal copy. A token is single-use.
    const captchaKey = turnstileSiteKey();
    const captchaRef = useRef<TurnstileInstance | undefined>(undefined);
    const [captchaToken, setCaptchaToken] = useState<string | null>(null);
    /* ═══════════════════════════════════════════════════════════════
       Canvas-based water simulation — spring-mass model
       24 points along the surface, wave propagation from impact
       ═══════════════════════════════════════════════════════════════ */
    const waterBtnRef = useRef<HTMLButtonElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const waterState = useRef({
        points: [] as { pos: number; vel: number }[],
        baseLevel: 0.18,      // resting fill (18%)
        targetLevel: 0.18,
        hovered: false,
        raf: 0,
    });

    // Initialise water points
    useEffect(() => {
        const NUM = 24;
        waterState.current.points = Array.from({ length: NUM }, () => ({
            pos: 0, vel: 0,
        }));

        const canvas = canvasRef.current;
        const btn = waterBtnRef.current;
        if (!canvas || !btn) return;

        const SPRING = 0.012;    // stiffness — lower = slower oscillation
        const DAMPING = 0.985;   // energy decay — higher = longer waves
        const SPREAD = 0.08;     // propagation speed between points

        let running = true;

        function animate() {
            if (!running) return;
            const ctx = canvas!.getContext('2d');
            if (!ctx || !btn) return;

            const w = btn.offsetWidth;
            const h = btn.offsetHeight;
            canvas!.width = w * 2;   // 2x for retina
            canvas!.height = h * 2;
            ctx.scale(2, 2);

            const state = waterState.current;
            const pts = state.points;
            const N = pts.length;

            // Ease base level toward target — slow and smooth
            state.baseLevel += (state.targetLevel - state.baseLevel) * 0.03;

            // Spring physics — each point pulled toward 0 (equilibrium)
            for (let i = 0; i < N; i++) {
                pts[i].vel += -SPRING * pts[i].pos;
                pts[i].vel *= DAMPING;
            }

            // Propagation — spread displacement to neighbours
            for (let pass = 0; pass < 4; pass++) {
                for (let i = 0; i < N; i++) {
                    if (i > 0) {
                        const diff = pts[i].pos - pts[i - 1].pos;
                        pts[i - 1].vel += SPREAD * diff;
                    }
                    if (i < N - 1) {
                        const diff = pts[i].pos - pts[i + 1].pos;
                        pts[i + 1].vel += SPREAD * diff;
                    }
                }
            }

            // Integrate
            for (let i = 0; i < N; i++) {
                pts[i].pos += pts[i].vel;
            }

            // Draw water
            const fillH = state.baseLevel * h;
            const waterTop = h - fillH;

            // Gradient fill
            const grad = ctx.createLinearGradient(0, waterTop, 0, h);
            grad.addColorStop(0, '#fb923c');
            grad.addColorStop(0.3, '#f97316');
            grad.addColorStop(0.6, '#ea580c');
            grad.addColorStop(1, '#c2410c');

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(0, h); // bottom-left

            // Draw wavy surface through all points
            for (let i = 0; i <= N; i++) {
                const x = (i / N) * w;
                const ptIdx = Math.min(i, N - 1);
                const displacement = pts[ptIdx].pos;
                const y = waterTop + displacement;

                if (i === 0) {
                    ctx.lineTo(x, y);
                } else {
                    // Smooth curve through points
                    const prevX = ((i - 1) / N) * w;
                    const prevY = waterTop + pts[Math.max(0, i - 1)].pos;
                    const cpX = (prevX + x) / 2;
                    ctx.quadraticCurveTo(cpX, prevY, x, y);
                }
            }

            ctx.lineTo(w, h); // bottom-right
            ctx.closePath();
            ctx.fill();

            // Subtle highlight on water surface
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let i = 0; i <= N; i++) {
                const x = (i / N) * w;
                const ptIdx = Math.min(i, N - 1);
                const y = waterTop + pts[ptIdx].pos;
                if (i === 0) ctx.moveTo(x, y);
                else {
                    const prevX = ((i - 1) / N) * w;
                    const prevY = waterTop + pts[Math.max(0, i - 1)].pos;
                    ctx.quadraticCurveTo((prevX + x) / 2, prevY, x, y);
                }
            }
            ctx.stroke();

            waterState.current.raf = requestAnimationFrame(animate);
        }

        animate();

        return () => {
            running = false;
            cancelAnimationFrame(waterState.current.raf);
        };
    }, []);

    const handleWaterEnter = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        const btn = waterBtnRef.current;
        if (!btn) return;
        const rect = btn.getBoundingClientRect();
        const xNorm = (e.clientX - rect.left) / rect.width;
        const pts = waterState.current.points;
        const N = pts.length;
        // Apply impulse at entry point — spreading outward
        const centerIdx = Math.floor(xNorm * N);
        const IMPULSE = -10; // negative = push water UP (gentler)
        for (let i = 0; i < N; i++) {
            const dist = Math.abs(i - centerIdx);
            const falloff = Math.exp(-dist * 0.4);
            pts[i].vel += IMPULSE * falloff;
        }
        // Raise the base level
        waterState.current.targetLevel = 1.0;
        waterState.current.hovered = true;
    }, []);

    const handleWaterLeave = useCallback(() => {
        // Drop back to resting level
        waterState.current.targetLevel = 0.18;
        waterState.current.hovered = false;
        // Add a small settling disturbance
        const pts = waterState.current.points;
        for (let i = 0; i < pts.length; i++) {
            pts[i].vel += (Math.random() - 0.5) * 3;
        }
    }, []);

    // Fade in
    useEffect(() => {
        requestAnimationFrame(() => setVisible(true));
    }, []);

    // Typewriter engine
    useEffect(() => {
        let cancelled = false;

        function typeWord(word: string, charIndex: number) {
            if (cancelled) return;
            if (charIndex <= word.length) {
                setDisplayText(word.slice(0, charIndex));
                timeoutRef.current = setTimeout(() => typeWord(word, charIndex + 1), TYPE_SPEED);
            } else {
                // Word fully typed — hold, then delete
                timeoutRef.current = setTimeout(() => deleteWord(word, word.length), HOLD_TIME);
            }
        }

        function deleteWord(word: string, charIndex: number) {
            if (cancelled) return;
            if (charIndex >= 0) {
                setDisplayText(word.slice(0, charIndex));
                timeoutRef.current = setTimeout(() => deleteWord(word, charIndex - 1), DELETE_SPEED);
            } else {
                // Deleted — advance to next word
                verbIndexRef.current = (verbIndexRef.current + 1) % verbs.length;
                timeoutRef.current = setTimeout(() => typeWord(verbs[verbIndexRef.current], 0), 200);
            }
        }

        // Start typing the first word
        verbIndexRef.current = 0;
        typeWord(verbs[0], 0);

        return () => {
            cancelled = true;
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
        };
    }, [verbs]);

    // Handle email form submission
    const handleEmailSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setAuthError(null);
        setAuthSubmitting(true);

        try {
            if (isSignUp) {
                const { error } = await signUpWithEmail(email, password, captchaToken ?? undefined);
                if (error) {
                    setAuthError(error);
                } else {
                    setSignUpSuccess(true);
                }
            } else {
                const { error } = await signInWithEmail(email, password, captchaToken ?? undefined);
                if (error) {
                    setAuthError(error);
                }
            }
        } finally {
            setAuthSubmitting(false);
            if (captchaKey) { setCaptchaToken(null); captchaRef.current?.reset(); } // used up — ask again
        }
    };

    // If user is authenticated, show the normal welcome with "Start a Story"
    const isAuthenticated = !!user;
    const [safariStop, continueInSafari] = useSafariSoftStop();

    return (
        <div className={`welcome-environment ${visible ? 'welcome--visible' : ''}`}>
            {/* Perspective grid */}
            <div className="welcome-grid" />

            {/* Floating gold particles */}
            <div className="welcome-particles">
                <span /><span /><span /><span />
            </div>

            {/* Content */}
            <div className="welcome-content">
                <h1 className="storyi-visually-hidden">{t('welcome.title')}</h1>
                <StoryiEntranceArt label={t('welcome.title')} />

                {/* Animated tagline: "where StoryMakers [verb]" with typewriter */}
                <p className="welcome-tagline">
                    <span className="welcome-tagline__static">{t('welcome.tagline')}</span>
                    {' '}
                    <span className="welcome-tagline__verb">
                        {displayText}
                        <span className="welcome-tagline__cursor">|</span>
                    </span>
                </p>

                {/* ── Auth Gate ── */}
                {authLoading ? (
                    <div className="welcome-auth-loading">
                        <div className="welcome-auth-spinner" />
                    </div>
                ) : isAuthenticated ? (
                    /* ── Signed In: show normal flow ── */
                    <>
                        <div className="welcome-signed-in">
                            {user?.user_metadata?.avatar_url && (
                                <img
                                    src={user.user_metadata.avatar_url}
                                    alt=""
                                    className="welcome-avatar"
                                />
                            )}
                            <span className="welcome-signed-in__name">
                                {user?.user_metadata?.full_name || user?.email}
                            </span>
                        </div>

                        <button
                            ref={waterBtnRef}
                            className="welcome-cta welcome-cta--chat"
                            onClick={onChat}
                            onMouseEnter={handleWaterEnter}
                            onMouseLeave={handleWaterLeave}
                        >
                            <canvas
                                ref={canvasRef}
                                className="welcome-water-canvas"
                            />
                            <span className="welcome-cta-label">Tell Your Story</span>
                        </button>

                        <div className="welcome-expert-block">
                            <button className="welcome-expert-link" onClick={onExpert}>
                                {t('welcome.expert')}
                            </button>
                        </div>

                        <div className="welcome-expert-block">
                            <button
                                className="welcome-expert-link"
                                onClick={() => { window.location.href = '/muybridge'; }}
                            >
                                generation studio
                            </button>
                        </div>

                        <div className="welcome-load-block">
                            <button className="welcome-load-link" onClick={onLoad}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                                </svg>
                                {t('welcome.load')}
                            </button>
                        </div>
                    </>
                ) : safariStop ? (
                    /* ── Desktop Safari: "use Chrome" note first (Continue anyway → the sign-in options) ── */
                    <SafariSoftStop onContinue={continueInSafari} />
                ) : (
                    /* ── Not Signed In: show auth options ── */
                    <div className="welcome-auth-gate">
                        {/* Google sign-in — primary */}
                        <button className="welcome-google-btn" onClick={signInWithGoogle}>
                            <svg width="16" height="16" viewBox="0 0 24 24">
                                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="currentColor" opacity="0.9"/>
                                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="currentColor" opacity="0.7"/>
                                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="currentColor" opacity="0.5"/>
                                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="currentColor" opacity="0.8"/>
                            </svg>
                            {t('auth.continueGoogle')}
                        </button>

                        {/* Divider */}
                        <div className="welcome-auth-divider">
                            <span>{t('auth.or')}</span>
                        </div>

                        {/* Email toggle */}
                        {!showEmailForm ? (
                            <button className="welcome-email-toggle" onClick={() => setShowEmailForm(true)}>
                                {t('auth.useEmail')}
                            </button>
                        ) : signUpSuccess ? (
                            <div className="welcome-auth-success">
                                <p>{t('auth.checkEmail')}</p>
                                <button className="welcome-email-toggle" onClick={() => { setSignUpSuccess(false); setIsSignUp(false); }}>
                                    {t('auth.backToSignIn')}
                                </button>
                            </div>
                        ) : (
                            <form className="welcome-email-form" onSubmit={handleEmailSubmit}>
                                <input
                                    type="email"
                                    placeholder={t('auth.email')}
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="welcome-email-input"
                                    required
                                    autoComplete="email"
                                />
                                <input
                                    type="password"
                                    placeholder={t('auth.password')}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="welcome-email-input"
                                    required
                                    minLength={6}
                                    autoComplete={isSignUp ? 'new-password' : 'current-password'}
                                />

                                {captchaKey && (
                                    <Turnstile
                                        ref={captchaRef}
                                        siteKey={captchaKey}
                                        options={{ theme: 'dark', size: 'flexible' }}
                                        onSuccess={setCaptchaToken}
                                        onExpire={() => setCaptchaToken(null)}
                                        onError={() => { setCaptchaToken(null); setAuthError('The robot check could not load. Refresh the page and try again.'); }}
                                    />
                                )}

                                {authError && (
                                    <p className="welcome-auth-error">{authError}</p>
                                )}

                                <button
                                    type="submit"
                                    className="welcome-email-submit"
                                    disabled={authSubmitting || (!!captchaKey && !captchaToken)}
                                >
                                    {authSubmitting
                                        ? '...'
                                        : isSignUp ? t('auth.createAccount') : t('auth.signIn')}
                                </button>

                                <button
                                    type="button"
                                    className="welcome-auth-switch"
                                    onClick={() => { setIsSignUp(!isSignUp); setAuthError(null); }}
                                >
                                    {isSignUp ? t('auth.hasAccount') : t('auth.noAccount')}
                                </button>
                            </form>
                        )}
                    </div>
                )}

                {/* Language switcher — small subtle link */}
                <div className="welcome-lang-switch">
                    <button className="welcome-lang-switch__btn" onClick={onChangeLanguage}>
                        {SUPPORTED_LANGUAGES.find(l => l.code === getStoredLanguage())?.label || 'English'}
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    );
}
