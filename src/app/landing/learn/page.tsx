import type { Metadata } from 'next';
import { BookOpen, PlayCircle, ArrowRight } from 'lucide-react';
import { topicsWithGuides, docHref } from './content';

export const metadata: Metadata = {
    title: 'Learn — Story Town',
    description: 'Written guides and video lessons for Story Town, step by step with real screenshots.',
    alternates: { canonical: 'https://storytown.us/learn' },
    openGraph: {
        title: 'Learn — Story Town',
        description: 'Written guides and video lessons for Story Town, step by step with real screenshots.',
        url: 'https://storytown.us/learn',
        siteName: 'Story Town',
        type: 'website',
    },
};

// Learn home (shaped like martini.film/learn): big Docs/Tutorials cards, quick links, browse by topic.
// ponytail: no Keyboard shortcuts / Glossary quick links — the shortcuts list is an in-app modal (no public URL) whose
// list is out of date (old Wizard / Visual Builder keys, no Muybridge keys; see docs/how-to GAPS), and no glossary
// content exists yet; add the cards when either gets a true public page.
export default function LearnHome() {
    return (
        <article className="landing-section learn-home">
            <header>
                <h1 className="learn-title">Learn Story Town</h1>
                <p className="learn-sub">Written guides and video lessons, from your first idea to the finished film.</p>
            </header>
            <div className="learn-grid learn-grid--2">
                <a className="learn-box learn-box--big" href="/learn/docs">
                    <BookOpen className="learn-box__icon" aria-hidden />
                    <ArrowRight className="learn-box__arrow" aria-hidden />
                    <h2>Docs</h2>
                    <p>Written guides for every part of Story Town, step by step with real screenshots.</p>
                </a>
                <a className="learn-box learn-box--big" href="/learn/tutorials">
                    <PlayCircle className="learn-box__icon" aria-hidden />
                    <ArrowRight className="learn-box__arrow" aria-hidden />
                    <h2>Tutorials</h2>
                    <p>Short video lessons that walk through the work, one task at a time.</p>
                </a>
            </div>
            <h2 className="learn-label learn-home__head">Quick links</h2>
            <div className="learn-grid">
                <a className="learn-box" href="/learn/what-is-story-town">
                    <h3>What is Story Town</h3>
                    <p>What it is, why it&rsquo;s different, and where others are ahead.</p>
                </a>
                <a className="learn-box" href="/credits">
                    <h3>Credits</h3>
                    <p>The open-source projects and AI makers Story Town is built on.</p>
                </a>
            </div>
            <h2 className="learn-label learn-home__head">Browse by topic</h2>
            <div className="learn-grid">
                {topicsWithGuides().map(t => (
                    <a key={t.topic} className="learn-box" href={docHref(t.guides[0])}>
                        <h3>{t.topic}</h3>
                        <p>{t.guides.length} {t.guides.length === 1 ? 'page' : 'pages'}</p>
                    </a>
                ))}
            </div>
        </article>
    );
}
