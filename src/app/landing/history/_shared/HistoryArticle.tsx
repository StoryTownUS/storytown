import type { ReactNode } from 'react';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import './history-magazine.css';
import PublicNav from '../../_shared/PublicNav';
import PublicFooter from '../../_shared/PublicFooter';
import { historyCatalog } from './storyCatalog';
import { historySeo, storyStructuredData, structuredDataJson } from './historySeo';
export { storyMetadata } from './historySeo';

export type HistorySource = { title: string; url: string; note: string };
export type HistoryCourse = { title: string; url: string; note: string };
export type HistoryStory = {
 slug: string; title: string; description: string; category: string;
 dek: string; body: ReactNode; sources: HistorySource[]; courses?: HistoryCourse[];
 related?: { title: string; slug: string }[];
 publishedAt?: string; modifiedAt?: string;
};
export function HistoryArticle({ story }: { story: HistoryStory }) {
 const illustration = historyCatalog.find(item => item.slug === story.slug)?.image;
 const seo = historySeo(story.slug);
 const schema = storyStructuredData(story);
 return <main className="landing-page history-magazine">
  <div className="landing-ambient" aria-hidden="true"/><div className="landing-grid" aria-hidden="true"/><div className="landing-vignette" aria-hidden="true"/>
  <PublicNav/>
  <div className="landing-content">
   <div className="history-shell">
    <article className="history-story">
     <script type="application/ld+json" dangerouslySetInnerHTML={{__html:structuredDataJson(schema)}}/>
     <nav className="history-breadcrumb" aria-label="Breadcrumb"><a href="/history">← All stories</a><span aria-hidden="true">/</span><span>{seo.subject}</span></nav>
     <header>
      <p className="history-kicker">{story.category} / {seo.subject}</p>
      <h1>{story.title}</h1>
      <p className="history-story-dek">{story.dek}</p>
      <p className="history-byline">By <a href="/letter" rel="author">Story Town</a></p>
     </header>
     {illustration ? <figure className="history-story-figure"><img src={illustration.src} alt={illustration.alt} width={illustration.width} height={illustration.height} referrerPolicy="no-referrer"/><figcaption>{illustration.alt}. Image: <a href={illustration.creditUrl} target="_blank" rel="noopener noreferrer">{illustration.credit}</a> · <a href={illustration.licenseUrl} target="_blank" rel="noopener noreferrer">{illustration.license}</a></figcaption></figure> : <hr className="history-rule"/>}
     <div className="history-prose">{story.body}</div>
     <section className="history-resources" aria-labelledby="history-sources-title">
      <p className="history-kicker">The evidence behind the story</p>
      <h2 id="history-sources-title">Sources & further reading</h2>
      <p>Explore the historical records and research that informed this story.</p>
      <ul className="history-resource-list">{story.sources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title} ↗</a><span>{s.note}</span></li>)}</ul>
     </section>
     {story.courses?.length ? <section className="history-resources" aria-labelledby="history-courses-title">
      <p className="history-kicker">For the curious</p>
      <h2 id="history-courses-title">Go deeper</h2>
      <p>Want to learn more? These independent educational resources are not Story Town courses.</p>
      <ul className="history-resource-list">{story.courses.map(c=><li key={c.url}><a href={c.url} target="_blank" rel="noopener noreferrer">{c.title} ↗</a><span>{c.note}</span></li>)}</ul>
     </section> : null}
     <nav className="history-next" aria-label="Continue exploring">
      <p className="history-kicker">The story continues</p>
      <h2>Follow your curiosity</h2>
      {story.related?.length ? <div className="history-next-list">{story.related.map(s=><a key={s.slug} href={`/history/${s.slug}`}>{s.title} <span aria-hidden="true">↗</span></a>)}</div> : <p>Every discovery leads somewhere unexpected.</p>}
      <a className="history-back" href="/history">← Back to all stories</a>
     </nav>
    </article>
   </div>
   <PublicFooter/>
  </div>
 </main>;
}
