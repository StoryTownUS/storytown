import type { Metadata } from 'next';
import { articleImages } from './articleImages';
import { historyCatalog } from './storyCatalog';
import type { EditorialImage } from './HistoryFigure';

export const HISTORY_ORIGIN = 'https://storytown.us';
const author = { '@type': 'Organization', name: 'Story Town', url: `${HISTORY_ORIGIN}/letter` };
function catalogImage(slug: string) {
 const image = historyCatalog.find(story => story.slug === slug)?.image;
 if (!image) throw new Error(`History story needs an image: ${slug}`);
 return image;
}
const subjects = [
 { slug: 'integrated-circuit-two-paths', subject: 'Integrated circuits', title: 'Integrated Circuit History: Kilby, Noyce & Fairchild', image: articleImages.kilby },
 { slug: 'transistor-small-switch', subject: 'The transistor', title: 'Transistor History: The People Behind the Tiny Switch', image: articleImages.transistor },
 { slug: 'intel-4004-microprocessor', subject: 'The Intel 4004', title: 'Intel 4004 History: From Calculator to Microprocessor', image: articleImages.processor },
 { slug: 'muybridge-horse-in-motion', subject: 'Muybridge and motion', title: 'Muybridge’s Horse in Motion: The Story Behind the Images', image: catalogImage('muybridge-horse-in-motion') },
 { slug: 'guido-van-rossum-python', subject: 'Guido van Rossum and Python', title: 'Python’s Origins: Guido van Rossum and Readable Code', image: articleImages.guido },
 { slug: 'linux-1991-open-kernel', subject: 'Linus Torvalds and Linux', title: 'Linux History: Linus Torvalds, GNU & a Shared Kernel', image: articleImages.linus },
 { slug: 'arch-linux-simplicity', subject: 'Arch Linux', title: 'Arch Linux History: Judd Vinet, Simplicity & User Choice', image: articleImages.dependencies, shareImage: '/history/social/arch-linux.png', shareWidth: 1200, shareHeight: 600 },
 { slug: 'omarchy-opinionated-linux', subject: 'Omarchy', title: 'Omarchy: DHH, Arch Linux & a Thoughtful Desktop', image: articleImages.workspace, shareImage: '/history/social/omarchy.png', shareWidth: 1200, shareHeight: 636 },
];

export function historySeo(slug: string) {
 const entry = subjects.find(item => item.slug === slug);
 if (!entry) throw new Error(`History story needs search information: ${slug}`);
 return entry;
}
export function historyUrl(slug: string) { return `${HISTORY_ORIGIN}/history/${slug}`; }
export function absoluteImage(image: EditorialImage) { return `${HISTORY_ORIGIN}${image.src}`; }

type SearchStory = {
 slug: string; title: string; description: string; category: string;
 sources: readonly { url: string }[];
 // Set only when actual editorial publication/update dates have been established.
 publishedAt?: string; modifiedAt?: string;
};
export function storyMetadata(story: SearchStory): Metadata {
 const seo = historySeo(story.slug);
 const title = `${seo.title} | Story Town`;
 const url = historyUrl(story.slug);
 const image = { url: `${HISTORY_ORIGIN}${seo.shareImage ?? seo.image.src}`, width: seo.shareWidth ?? seo.image.width, height: seo.shareHeight ?? seo.image.height, alt: seo.image.alt };
 return {
  title, description: story.description, alternates: { canonical: url },
  authors: [{ name: 'Story Town', url: author.url }],
  robots: { googleBot: { 'max-image-preview': 'large' } },
  openGraph: { title, description: story.description, url, siteName: 'Story Town', locale: 'en_US', type: 'article', images: [image], authors: [author.url], section: story.category,
   ...(story.publishedAt ? { publishedTime: story.publishedAt } : {}), ...(story.modifiedAt ? { modifiedTime: story.modifiedAt } : {}) },
  twitter: { card: 'summary_large_image', title, description: story.description, images: [{ url: image.url, alt: image.alt }] },
 };
}
export function storyStructuredData(story: SearchStory) {
 const seo = historySeo(story.slug);
 const url = historyUrl(story.slug);
 return { '@context': 'https://schema.org', '@graph': [
  { '@type': 'Article', '@id': `${url}#article`, headline: story.title, alternativeHeadline: seo.title,
   description: story.description, mainEntityOfPage: { '@type': 'WebPage', '@id': url }, url,
   inLanguage: 'en', articleSection: story.category, author, publisher: author,
   isPartOf: { '@type': 'CollectionPage', '@id': `${HISTORY_ORIGIN}/history`, name: 'Story Town History' },
   image: { '@type': 'ImageObject', url: absoluteImage(seo.image), contentUrl: absoluteImage(seo.image), width: seo.image.width, height: seo.image.height, caption: seo.image.alt, creditText: seo.image.credit, license: seo.image.licenseUrl, ...(seo.image.creditUrl ? { acquireLicensePage: seo.image.creditUrl } : {}) },
   citation: story.sources.map(source => source.url),
   ...(story.publishedAt ? { datePublished: story.publishedAt } : {}), ...(story.modifiedAt ? { dateModified: story.modifiedAt } : {}),
  },
  { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumbs`, itemListElement: [
   { '@type': 'ListItem', position: 1, name: 'History', item: `${HISTORY_ORIGIN}/history` },
   { '@type': 'ListItem', position: 2, name: seo.subject, item: url },
  ] },
 ] };
}
/** Escape HTML delimiters without changing the JSON value after parsing. */
export function structuredDataJson(value: unknown) { return JSON.stringify(value).replace(/</g, '\\u003c'); }
