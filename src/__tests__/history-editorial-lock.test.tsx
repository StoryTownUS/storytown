import Article0 from '../app/landing/history/integrated-circuit-two-paths/page';
import Article1 from '../app/landing/history/transistor-small-switch/page';
import Article2 from '../app/landing/history/intel-4004-microprocessor/page';
import Article3 from '../app/landing/history/muybridge-horse-in-motion/page';
import Article4 from '../app/landing/history/guido-van-rossum-python/page';
import Article5 from '../app/landing/history/linux-1991-open-kernel/page';
import Article6 from '../app/landing/history/arch-linux-simplicity/page';
import Article7 from '../app/landing/history/omarchy-opinionated-linux/page';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import HistoryPage from '../app/landing/history/page';
import { historyCatalog } from '../app/landing/history/_shared/storyCatalog';

describe('History editorial contract', () => {
 it('keeps every catalog story reachable with a descriptive reading link', () => {
  const html = renderToStaticMarkup(<HistoryPage />);
  for (const story of historyCatalog) {
   expect(html).toContain(`href="/history/${story.slug}"`);
   expect(html).toContain(`aria-label="Read ${story.title}"`);
  }
 });
 it('uses only catalog photographs and preserves visible source and license credits', () => {
  const html = renderToStaticMarkup(<HistoryPage />);
  const images = historyCatalog.filter(story => story.image).map(story => story.image!);
  expect(html.match(/<img /g)).toHaveLength(images.length);
  for (const image of images) {
   expect(html).toContain(`src="${image.src}"`);
   expect(html).toContain(`href="${image.creditUrl}"`);
   expect(html).toContain(`href="${image.licenseUrl}"`);
   expect(html).toContain(image.credit);
   expect(html).toContain(image.license);
  }
  expect(html).not.toContain('class="history-art" aria-hidden="true"');
  expect(html).not.toContain('class="history-card');
 });
});

const articlePages = {
 'integrated-circuit-two-paths': Article0,
 'transistor-small-switch': Article1,
 'intel-4004-microprocessor': Article2,
 'muybridge-horse-in-motion': Article3,
 'guido-van-rossum-python': Article4,
 'linux-1991-open-kernel': Article5,
 'arch-linux-simplicity': Article6,
 'omarchy-opinionated-linux': Article7,
};
describe('Illustrated article contract', () => {
 it('breaks every catalog story with at least two captioned images inside the prose', () => {
  for (const story of historyCatalog) {
   const page = articlePages[story.slug as keyof typeof articlePages];
   expect(page, story.slug).toBeDefined();
   const html = renderToStaticMarkup(page());
   const prose = html.split('class="history-prose">')[1]?.split('</div>')[0];
   expect(prose, story.slug).toBeDefined();
   expect((prose.match(/class="history-inline-figure/g) ?? []).length, story.slug).toBeGreaterThanOrEqual(2);
   expect(prose).toContain('<figcaption>');
   expect(prose).toContain('creativecommons.org/licenses/');
  }
 });
});

import sharp from 'sharp';
import { join } from 'node:path';
import { articleImages } from '../app/landing/history/_shared/articleImages';
it('ships every image with accurate intrinsic dimensions and usable attribution', async () => {
 for (const image of [...Object.values(articleImages), ...historyCatalog.flatMap(story => story.image ? [story.image] : [])]) {
  const metadata = await sharp(join(process.cwd(), 'public', image.src)).metadata();
  expect(metadata.width, image.src).toBe(image.width);
  expect(metadata.height, image.src).toBe(image.height);
  expect(image.alt.length).toBeGreaterThan(12);
  expect(image.credit.length).toBeGreaterThan(3);
  expect(image.licenseUrl).toMatch(/^https:\/\/creativecommons.org\//);
 }
});

import { readFileSync } from 'node:fs';
it('keeps the magazine free of contain letterboxes and the old capped article frames', () => {
 const css = readFileSync(join(process.cwd(), 'src/app/landing/history/_shared/history-magazine.css'), 'utf8');
 expect(css).not.toMatch(/object-fit\s*:\s*contain/);
 expect(css).not.toMatch(/max-height\s*:\s*520px/);
});
