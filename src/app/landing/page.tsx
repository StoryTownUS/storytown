'use client';

import { useEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PrivacyDialog from './_shared/PrivacyDialog';

/* ── Pipeline step data ── */
const getSteps = (t: any) => [
    { label: t('land.pipe.step1.label'), desc: t('land.pipe.step1.desc') },
    { label: t('land.pipe.step2.label'), desc: t('land.pipe.step2.desc') },
    { label: t('land.pipe.step3.label'), desc: t('land.pipe.step3.desc') },
    { label: t('land.pipe.step4.label'), desc: t('land.pipe.step4.desc') },
    { label: t('land.pipe.step5.label'), desc: t('land.pipe.step5.desc') },
];

export default function LandingPage() {
    const { t, locale, setLocale } = useI18n();
    const STEPS = getSteps(t);
    const comingSoonRef = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('landing-reveal--visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1 });

        document.querySelectorAll('.landing-reveal').forEach((el) => {
            observer.observe(el);
        });

        return () => observer.disconnect();
    }, []);
    return (
        <main className="landing-page">
            {/* ── Background layers ── */}
            <div className="landing-ambient" />
            <div className="landing-grid" />

            {/* Vignette overlay */}
            <div className="landing-vignette" />

            {/* Particles */}
            <div className="landing-particles">
                <span /><span /><span /><span /><span /><span />
            </div>

            {/* ── Nav ── */}
            <nav className="landing-nav">
                <a className="landing-nav__brand" href="/">
                    Story Town
                </a>
                <div className="landing-nav__links">
                    <a className="landing-nav__link" href="/letter">Why Story Town</a>
                    <a className="landing-nav__link" href="/bill-of-rights">Bill of Rights</a>
                    <a className="landing-nav__link" href="/api-keys">API keys</a>
                    <a className="landing-nav__link" href="/faq">FAQ</a>
                    <button
                        className="landing-btn-secondary"
                        style={{ padding: '4px 12px', minWidth: 'auto', fontSize: '11px' }}
                        onClick={() => setLocale(locale === 'en' ? 'es' : 'en')}
                    >
                        {locale === 'en' ? 'ESP' : 'ENG'}
                    </button>
                </div>
                <a className="landing-nav__cta" href="https://app.storytown.us">
                    {t('land.nav.join')}
                </a>
            </nav>

            {/* ── All content sits above shapes ── */}
            <div className="landing-content">

                {/* ── Hero ── */}
                <section className="landing-hero">
                    <div className="landing-hero__content">
                        <p className="landing-hero__eyebrow">
                            {t('land.hero.eyebrow')}
                        </p>

                        <h1 className="landing-hero__title">
                            <span className="landing-hero__prefix">{t('land.hero.prefix1')}</span>{t('land.hero.title1')}
                            <span className="landing-hero__title-line2">
                                <span className="landing-hero__prefix">{t('land.hero.prefix2')}</span>{t('land.hero.title2')}
                            </span>
                        </h1>

                        <p className="landing-hero__sub">
                            {t('land.hero.sub')}
                        </p>

                        <div className="landing-hero__actions">
                            <button className="landing-btn-secondary" onClick={() => comingSoonRef.current?.showModal()}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                    stroke="currentColor" strokeWidth="2"
                                    strokeLinecap="round" strokeLinejoin="round">
                                    <polygon points="5 3 19 12 5 21 5 3" />
                                </svg>
                                {t('land.hero.watch')}
                            </button>
                            <a className="landing-btn-secondary" href="/learn">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                    stroke="currentColor" strokeWidth="2"
                                    strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="7" height="7" />
                                    <rect x="14" y="3" width="7" height="7" />
                                    <rect x="14" y="14" width="7" height="7" />
                                    <rect x="3" y="14" width="7" height="7" />
                                </svg>
                                {t('land.hero.workflow')}
                            </a>
                        </div>
                    </div>
                </section>

                <section className="landing-section" aria-labelledby="value-promise-title">
                    <div className="landing-pipeline">
                        <h2 id="value-promise-title" className="landing-pipeline__title" style={{ scrollMarginTop: 120 }}>
                            {locale === 'es' ? 'Diseñado para respetar tu tiempo y tu presupuesto.' : 'Built to respect your time and your budget.'}
                        </h2>
                        <p className="landing-pipeline__desc">
                            {locale === 'es'
                                ? 'Un flujo de trabajo profesional con IA, tecnología actualizada e ingeniería que reduce las llamadas desperdiciadas y las generaciones innecesarias. No recibimos ninguna comisión por tu gasto en IA. Nuestro negocio crece ayudándote a crear con eficiencia.'
                                : 'A professional AI workflow, current technology, and engineering that reduces wasted calls and unnecessary generations. We take no cut of your AI spending. Our business grows by helping you create efficiently.'}
                        </p>
                    </div>
                </section>

                {/* ── Coming-soon popup (Watch film) ── */}
                <dialog
                    ref={comingSoonRef}
                    className="privacy-dialog"
                    onClick={(e) => { if (e.target === comingSoonRef.current) comingSoonRef.current?.close(); }}
                >
                    <div className="privacy-dialog__inner">
                        <button type="button" className="privacy-dialog__close" aria-label="Close" onClick={() => comingSoonRef.current?.close()}>×</button>
                        <h2 className="privacy-dialog__title">{locale === 'es' ? 'Muy pronto' : 'Coming soon'}</h2>
                        <p>{locale === 'es'
                            ? 'Estamos haciendo la película con cariño y aún no está lista. Viene en camino — preferimos enseñártela cuando valga tu tiempo.'
                            : "We're making the film with love, and it's not ready yet. It's on the way — we'd rather show you when it's worth your time."}</p>
                    </div>
                </dialog>

                {/* ── Bento Grid ── */}
                <section className="landing-section landing-bento-section">
                    <div className="landing-bento landing-reveal">
                        <div className="landing-bento__card landing-bento__card--hero">
                            <h2>{t('land.bento.title')}</h2>
                            <p>
                                {t('land.bento.desc')}
                            </p>
                        </div>

                        <div className="landing-bento__card">
                            <h3>{t('land.bento.card1.title')}</h3>
                            <p>{t('land.bento.card1.desc')}</p>
                        </div>

                        <div className="landing-bento__card">
                            <h3>{t('land.bento.card2.title')}</h3>
                            <p>{t('land.bento.card2.desc')}</p>
                        </div>
                    </div>
                </section>

                {/* ── Pipeline Steps ── */}
                <section className="landing-section">
                    <div className="landing-pipeline landing-reveal">
                        <h2 className="landing-pipeline__title">
                            {t('land.pipe.title')}
                        </h2>

                        <p className="landing-pipeline__desc">
                            {t('land.pipe.desc')}
                        </p>

                        <div className="landing-pipeline__steps">
                            {STEPS.map((step, i) => (
                                <div key={step.label} className="landing-step">
                                    <div className="landing-step__num">0{i + 1}</div>
                                    <div className="landing-step__label">{step.label}</div>
                                    <div className="landing-step__desc">{step.desc}</div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                {/* ── Manifesto ── */}
                <section className="landing-section">
                    <div className="landing-manifesto landing-reveal">
                        <p className="landing-manifesto__text" dangerouslySetInnerHTML={{ __html: t('land.manifesto.text') }} />
                    </div>
                </section>

                {/* ── Final CTA ── */}
                <section className="landing-section">
                    <div className="landing-cta landing-reveal">
                        <div className="landing-cta__card">
                            <h2 className="landing-cta__title">
                                {t('land.cta.title')}
                            </h2>

                            <p className="landing-cta__desc">
                                {t('land.cta.desc')}
                            </p>

                            <a className="landing-btn-primary" href="https://app.storytown.us">
                                {t('land.cta.btn')}
                            </a>
                        </div>
                    </div>
                </section>

                {/* ── Footer ── */}
                <footer className="landing-section">
                    <div className="landing-footer public-footer landing-reveal">
                        <nav className="public-footer__links">
                            <a href="/letter">Why Story Town</a>
                            <span aria-hidden="true">·</span>
                            <a href="/bill-of-rights">Bill of Rights</a>
                            <span aria-hidden="true">·</span>
                            <a href="/api-keys">API keys</a>
                            <span aria-hidden="true">·</span>
                            <a href="/faq">FAQ</a>
                            <span aria-hidden="true">·</span>
                            <a href="/credits">Credits</a>
                            <span aria-hidden="true">·</span>
                            <a href="/history">History</a>
                            <span aria-hidden="true">·</span>
                            <a href="https://app.storytown.us">Open Story Town</a>
                            <span aria-hidden="true">·</span>
                            <PrivacyDialog />
                        </nav>
                        <span className="public-footer__mark">{t('land.footer.text')}</span>
                    </div>
                </footer>
            </div>
        </main>
    );
}
