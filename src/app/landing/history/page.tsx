import type { Metadata } from 'next';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import './_shared/history-magazine.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';
import { HISTORY_ORIGIN, historyUrl, structuredDataJson } from './_shared/historySeo';
import { historyCatalog, historyCategories } from './_shared/storyCatalog';

export const metadata: Metadata = {
 title: 'History of Computing & Moving Images | Story Town',
 description: 'Human stories behind the discoveries, inventions and collaborations that made modern storytelling and computing possible.',
 alternates: { canonical: 'https://storytown.us/history' },
 twitter: { card: 'summary_large_image', title: 'Story Town History', description: 'The people and discoveries behind computing and moving images.', images: [{ url: 'https://storytown.us/history/horse-in-motion.webp', alt: 'Muybridge’s photographic sequence of a galloping horse' }] },
 openGraph: { images: [{ url: 'https://storytown.us/history/horse-in-motion.webp', width: 1536, height: 952, alt: 'Muybridge’s photographic sequence of a galloping horse' }], title: 'History of Computing & Moving Images | Story Town', description: 'A town built for stories, with room for the stories that built the town.', url: 'https://storytown.us/history', type: 'website' }
};

export default function HistoryPage() {
 return <main className="landing-page history-magazine">
  <div className="landing-ambient" aria-hidden="true"/><div className="landing-grid" aria-hidden="true"/><div className="landing-vignette" aria-hidden="true"/>
  <script type="application/ld+json" dangerouslySetInnerHTML={{__html:structuredDataJson({
   '@context':'https://schema.org', '@type':'CollectionPage', '@id':`${HISTORY_ORIGIN}/history`,
   name:'Story Town History', description:'Human stories behind computing and moving images.', inLanguage:'en',
   mainEntity:{'@type':'ItemList',numberOfItems:historyCatalog.length,itemListElement:historyCatalog.map((story,index)=>({
    '@type':'ListItem',position:index+1,url:historyUrl(story.slug),name:story.title
   }))}
  })}}/>
  <PublicNav/>
  <div className="landing-content">
   <div className="history-shell">
    <header className="history-masthead">
     <p className="history-kicker">Story Town / An illustrated history of human ingenuity</p>
     <h1 className="history-headline">History<span aria-hidden="true">.</span></h1>
     <p className="history-lede">A town built for stories, with room for the stories that built the town.</p>
     <p className="history-introduction">Every extraordinary thing stands on something that came before it. Behind a photograph, a computer, or a story on a screen are people who wondered, struggled, experimented, and shared. This is a place to meet them—and to thank the people whose work makes places like Story Town possible. Pick a doorway and see where curiosity takes you.</p>
    </header>
    <hr className="history-rule"/>
    {historyCategories.map((category,index)=>{
      const stories=historyCatalog.filter(story=>story.category===category);
      if(!stories.length)return null;
      const id=`history-section-${index}`;
      const composition = {
       'Inside the machine': 'origins',
       'Capturing the world': 'panorama',
       'Giving machines a language': 'interlude',
       'The machines beneath our feet': 'perspectives',
      }[category];
      return <section key={category} aria-labelledby={id} className={`history-chapter history-chapter--${composition}`}>
       <div className="history-section-head"><h2 id={id}>{category}</h2><span className="history-kicker">{String(index+1).padStart(2,'0')} / {String(stories.length).padStart(2,'0')} {stories.length === 1 ? 'story' : 'stories'}</span></div>
       <ul className="history-grid">{stories.map((story,i)=><li className={`history-entry${story.image ? ' history-entry--illustrated' : ' history-entry--text'}`} key={story.slug}>
        {story.image ? <figure className="history-entry-figure">
         <a href={`/history/${story.slug}`} aria-label={`Read ${story.title}`} className="history-art history-art-photo">
          <img src={story.image.src} alt={story.image.alt} width={story.image.width} height={story.image.height} loading="lazy" referrerPolicy="no-referrer"/>
         </a>
         <figcaption className="history-image-credit">Image: <a href={story.image.creditUrl} target="_blank" rel="noopener noreferrer">{story.image.credit}</a> · <a href={story.image.licenseUrl} target="_blank" rel="noopener noreferrer">{story.image.license}</a> · Cropped to frame</figcaption>
        </figure> : null}
        <div className="history-entry-heading">
         <span className="history-kicker">Story {String(i+1).padStart(2,'0')}</span>
         <h3><a href={`/history/${story.slug}`}>{story.title}</a></h3>
        </div>
        <div className="history-entry-copy">
         <p>{story.invitation}</p>
         <a className="history-entry-link" href={`/history/${story.slug}`} aria-label={`Read ${story.title}`}>Read the story <span aria-hidden="true">↗</span></a>
        </div>
       </li>)}</ul>
      </section>;
    })}
    <hr className="history-rule"/>
    <p className="history-lede">There is always another story behind the story.</p>
   </div>
   <PublicFooter/>
  </div>
 </main>;
}
