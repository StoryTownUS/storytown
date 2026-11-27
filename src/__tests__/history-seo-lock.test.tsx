import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { join } from 'node:path';
import sharp from 'sharp';
import * as Circuit from '../app/landing/history/integrated-circuit-two-paths/page';
import * as Transistor from '../app/landing/history/transistor-small-switch/page';
import * as Intel from '../app/landing/history/intel-4004-microprocessor/page';
import * as Muybridge from '../app/landing/history/muybridge-horse-in-motion/page';
import * as Python from '../app/landing/history/guido-van-rossum-python/page';
import * as Linux from '../app/landing/history/linux-1991-open-kernel/page';
import * as Arch from '../app/landing/history/arch-linux-simplicity/page';
import * as Omarchy from '../app/landing/history/omarchy-opinionated-linux/page';
import HistoryIndex from '../app/landing/history/page';
import sitemap from '../app/sitemap';
import robots from '../app/robots';
import { historyCatalog } from '../app/landing/history/_shared/storyCatalog';
import { HISTORY_ORIGIN, historySeo, historyUrl, structuredDataJson } from '../app/landing/history/_shared/historySeo';

const pages = [Circuit, Transistor, Intel, Muybridge, Python, Linux, Arch, Omarchy];
function schemaFrom(html: string) {
 const text = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
 expect(text).toBeDefined();
 return JSON.parse(text!);
}
describe('Search-readable History pages', () => {
 it('ships unique topical titles, summaries, canonicals, large share images and source-backed article markup for every story', async () => {
  const titles = new Set(); const summaries = new Set();
  for (const listing of historyCatalog) {
   const page = pages.find(candidate => candidate.metadata.alternates?.canonical === historyUrl(listing.slug))!;
   expect(page, listing.slug).toBeDefined(); const meta = page.metadata;
   const seo = historySeo(listing.slug); const url = historyUrl(listing.slug);
   expect(meta.title).toBe(`${seo.title} | Story Town`);
   expect(meta.description).toBeTruthy();
   expect(meta.alternates?.canonical).toBe(url);
   expect(meta.twitter).toMatchObject({ card: 'summary_large_image' });
   const og = meta.openGraph as { url: string; images: { url: string; width: number; height: number; alt: string }[] };
   expect(og.url).toBe(url);
   const image = og.images[0];
   expect(image.url).toMatch(/^https:\/\/storytown\.us\/history\//);
   expect(image.width).toBeGreaterThanOrEqual(1200);
   const pixels = await sharp(join(process.cwd(), 'public', new URL(image.url).pathname)).metadata();
   expect(pixels.width).toBe(image.width); expect(pixels.height).toBe(image.height);
   expect(image.alt).toBeTruthy();
   const html = renderToStaticMarkup(page.default());
   expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
   expect(html).toContain('rel="author"');
   const graph = schemaFrom(html)['@graph'];
   const article = graph.find((item: { '@type': string }) => item['@type'] === 'Article');
   expect(article.mainEntityOfPage['@id']).toBe(url);
   expect(article.author).toMatchObject({ name: 'Story Town', url: `${HISTORY_ORIGIN}/letter` });
   expect(article.image.width).toBeGreaterThan(0);
   expect(html).toContain(new URL(article.image.contentUrl).pathname);
   expect(article.citation.length).toBeGreaterThanOrEqual(2);
   for (const source of article.citation) expect(html).toContain(`href="${source.replaceAll('&', '&amp;')}"`);
   // These remain editorial drafts: never fabricate a publication date to satisfy a search recommendation.
   expect(article.datePublished).toBeUndefined(); expect(article.dateModified).toBeUndefined();
   expect(graph.find((item: { '@type': string }) => item['@type'] === 'BreadcrumbList').itemListElement.at(-1).item).toBe(url);
   titles.add(meta.title); summaries.add(meta.description);
  }
  expect(titles.size).toBe(historyCatalog.length); expect(summaries.size).toBe(historyCatalog.length);
 });
 it('connects the crawlable collection and image sitemap to the same story URLs', () => {
  const collection = schemaFrom(renderToStaticMarkup(<HistoryIndex />));
  const urls = collection.mainEntity.itemListElement.map((item: { url: string }) => item.url);
  const entries = sitemap();
  for (const story of historyCatalog) {
   const url = historyUrl(story.slug);
   expect(urls).toContain(url);
   expect(entries.find(entry => entry.url === url)?.images?.[0]).toBe(`${HISTORY_ORIGIN}${historySeo(story.slug).image.src}`);
  }
  expect(robots().rules).toMatchObject({ allow: '/' });
 });
 it('escapes script delimiters while preserving the original data', () => {
  const value = { headline: '</script><script>untrusted</script>' };
  const encoded = structuredDataJson(value);
  expect(encoded).not.toContain('<');
  expect(JSON.parse(encoded)).toEqual(value);
 });
});
