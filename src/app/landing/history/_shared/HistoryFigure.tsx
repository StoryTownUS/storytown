import type { StoryListing } from './storyCatalog';

export type EditorialImage = NonNullable<StoryListing['image']> & {
 width: number; height: number;
};

export function HistoryFigure({ image, caption, compact = false }: {
 image: EditorialImage; caption: string; compact?: boolean;
}) {
 return <figure className={`history-inline-figure${compact ? ' history-inline-figure--compact' : ''}`}>
  <a href={image.src} target="_blank" rel="noopener noreferrer" aria-label={`Open full-size image: ${image.alt}`}><img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy"/></a>
  <figcaption><span className="history-figure-caption">{caption}</span><span className="history-figure-credit">
   {image.creditUrl ? <a href={image.creditUrl} target="_blank" rel="noopener noreferrer">{image.credit}</a> : image.credit}
   {' · '}<a href={image.licenseUrl} target="_blank" rel="noopener noreferrer">{image.license}</a>
  </span></figcaption>
 </figure>;
}
