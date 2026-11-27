import type { Metadata } from 'next';
import ReactMarkdown from 'react-markdown';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import './faq.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';
import { sections } from './content';

export const metadata: Metadata = {
    title: 'FAQ — Story Town',
    description: 'Why we build Story Town. Questions about filmmaking, AI, pricing, proof of authorship, and the choices behind the tool.',
    alternates: { canonical: 'https://storytown.us/faq' },
    openGraph: {
        title: 'FAQ — Story Town',
        description: 'Why we build Story Town, and answers about the tool, authorship, and our business model.',
        url: 'https://storytown.us/faq',
        siteName: 'Story Town',
        type: 'article',
    },
};

export default function FaqPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--letter" />
            <div className="landing-grid" />
            <div className="landing-vignette" />
            <PublicNav />
            <div className="landing-content">
                <article className="landing-section faq-wrap">
                    <header>
                        <p className="faq-eyebrow">Story Town</p>
                        <h1 className="letter-title">Frequently asked questions</h1>
                        <p className="letter-date"><time dateTime="2026-10-09">Oct 9, 2026</time></p>
                    </header>
                    <nav className="faq-index" aria-label="FAQ sections">
                        {sections.map(section => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
                    </nav>
                    {sections.map(section => (
                        <section key={section.id} id={section.id} className="faq-section" aria-labelledby={`${section.id}-title`}>
                            {section.intro ? (
                                <details className="faq-item faq-intro">
                                    <summary><h2 id={`${section.id}-title`}>{section.title}</h2><span className="faq-toggle" aria-hidden="true" /></summary>
                                    <div className="faq-prose faq-answer"><ReactMarkdown>{section.intro}</ReactMarkdown></div>
                                </details>
                            ) : <h2 id={`${section.id}-title`}>{section.title}</h2>}
                            {section.questions.map((item, index) => (
                                <details className="faq-item" key={item.question} id={`${section.id}-${index + 1}`}>
                                    <summary><h3>{item.question}</h3><span className="faq-toggle" aria-hidden="true" /></summary>
                                    <div className="faq-prose faq-answer"><ReactMarkdown>{item.answer}</ReactMarkdown></div>
                                </details>
                            ))}
                        </section>
                    ))}
                </article>
                <PublicFooter />
            </div>
        </main>
    );
}
