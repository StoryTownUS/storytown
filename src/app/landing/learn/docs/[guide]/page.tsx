import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import { guides, topicsWithGuides, docHref, REFERENCE_LINKS } from '../../content';
import { LearnShot } from '../../LearnShot';

export function generateStaticParams() {
    return guides.map(g => ({ guide: g.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ guide: string }> }): Promise<Metadata> {
    const { guide: id } = await params;
    const g = guides.find(x => x.id === id);
    if (!g) return { title: 'Guide not found — Story Town' };
    const url = `https://storytown.us${docHref(g)}`;
    return {
        title: `${g.title} — Learn — Story Town`,
        description: g.summary,
        alternates: { canonical: url },
        openGraph: { title: `${g.title} — Story Town`, description: g.summary, url, siteName: 'Story Town', type: 'article' },
    };
}

// One Docs page (shaped like martini.film/docs/...): sidebar of topics left, one ~720px column, no right column.
export default async function DocPage({ params }: { params: Promise<{ guide: string }> }) {
    const { guide: id } = await params;
    const g = guides.find(x => x.id === id);
    if (!g) notFound();
    const topics = topicsWithGuides();
    const order = topics.flatMap(t => t.guides);
    const i = order.findIndex(x => x.id === g.id);
    const prev = order[i - 1];
    const next = order[i + 1];
    const related = order.filter(x => x.topic === g.topic && x.id !== g.id);
    return (
        <div className="learn-docs">
            <aside className="learn-side" aria-label="Docs">
                <p className="learn-label">Using Story Town</p>
                {topics.map(t => (
                    <details key={t.topic} open={t.topic === g.topic}>
                        <summary>{t.topic}</summary>
                        {t.guides.map(x => (
                            <a key={x.id} href={docHref(x)} aria-current={x.id === g.id ? 'page' : undefined}>{x.title}</a>
                        ))}
                    </details>
                ))}
                <p className="learn-label">Reference</p>
                {REFERENCE_LINKS.map(l => <a key={l.href} className="learn-side__plain" href={l.href}>{l.title}</a>)}
            </aside>
            <article className="learn-main">
                <p className="learn-label">{g.topic}</p>
                <h1 className="learn-title">{g.title}</h1>
                <p className="learn-sub">{g.summary}</p>
                <div className="faq-prose learn-prose"><ReactMarkdown>{g.intro}</ReactMarkdown></div>
                <ol className="learn-steps">
                    {g.steps.map(step => (
                        <li key={step.title} className="learn-step">
                            <h2>{step.title}</h2>
                            <div className="faq-prose learn-prose"><ReactMarkdown>{step.text}</ReactMarkdown></div>
                            {step.image && (
                                <LearnShot src={step.image} alt={step.title} />
                            )}
                        </li>
                    ))}
                </ol>
                {g.tips.map(c => (
                    <aside key={c.text} className={`learn-callout learn-callout--${c.kind}`}>
                        <p className="learn-label">{c.kind === 'tip' ? 'Tip' : 'Note'}</p>
                        <div className="faq-prose learn-prose"><ReactMarkdown>{c.text}</ReactMarkdown></div>
                    </aside>
                ))}
                {related.length > 0 && (
                    <section>
                        <h2 className="learn-related">Related pages</h2>
                        <div className="learn-grid">
                            {related.map(x => (
                                <a key={x.id} className="learn-box" href={docHref(x)}><h3>{x.title}</h3><p>{x.summary}</p></a>
                            ))}
                        </div>
                    </section>
                )}
                {(prev || next) && <nav className="learn-pager" aria-label="Previous and next">
                    {prev ? <a href={docHref(prev)}><span className="learn-label">Previous</span>{prev.title}</a> : <span />}
                    {next && <a className="learn-pager__next" href={docHref(next)}><span className="learn-label">Next</span>{next.title}</a>}
                </nav>}
            </article>
        </div>
    );
}
