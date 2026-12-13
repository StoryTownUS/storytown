import type { Metadata } from 'next';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';
import { CREDITS, CREDITS_INTRO, MUST_STAY_LINE, OPEN_SOURCE, AI_MAKERS, MAKER_GUIDES, LEARNED_FROM, BUILT_WITH, type Thanks } from '@/lib/credits';

export const metadata: Metadata = {
    title: 'Credits — Story Town',
    description: 'Credits and acknowledgments for the open-source software, AI makers, research, tools, and people behind Story Town.',
    alternates: { canonical: 'https://storytown.us/credits' },
};

export default function CreditsPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient" />
            <div className="landing-grid" />
            <div className="landing-vignette" />

            <PublicNav />

            <div className="landing-content">
                <section className="landing-section">
                    <article className="letter-wrap">
                        <h1 className="letter-title">Credits</h1>
                        <p className="letter-dek">{CREDITS_INTRO}</p>
                        <p className="letter-dek" data-testid="credits-must-stay">{MUST_STAY_LINE}</p>

                        <div className="letter-body">
                            <ThanksList title="Built with open source" items={OPEN_SOURCE} />
                            <h2>Running inside Storyi, on your computer</h2>
                            {CREDITS.map(c => (
                                <p key={c.what}>
                                    <strong>{c.what}</strong> — {c.by}. {c.usedFor}. Licence: {c.licence}.{' '}
                                    <a href={c.link} target="_blank" rel="noreferrer">Source</a>
                                </p>
                            ))}
                            <ThanksList title="The AI makers our users work with" items={AI_MAKERS} />
                            <ThanksList title="The makers' own prompt guides our AD reads" items={MAKER_GUIDES} />
                            <ThanksList title="We learned from" items={LEARNED_FROM} />
                            <ThanksList title="Built with the help of" items={BUILT_WITH} />
                        </div>
                    </article>
                </section>

                <PublicFooter />
            </div>
        </main>
    );
}

function ThanksList({ title, items }: { title: string; items: Thanks[] }) {
    return (
        <>
            <h2>{title}</h2>
            {items.map(t => (
                <p key={t.who}>
                    <strong>{t.who}</strong> — {t.note}.{t.licence ? <> Licence: {t.licence}.</> : null}{' '}
                    <a href={t.link} target="_blank" rel="noreferrer">Link</a>
                </p>
            ))}
        </>
    );
}
