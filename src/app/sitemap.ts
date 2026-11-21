import type { MetadataRoute } from 'next';
import { historySeo, absoluteImage } from './landing/history/_shared/historySeo';
import { historyCatalog } from './landing/history/_shared/storyCatalog';
import { guides } from './landing/learn/content';

const BASE = 'https://storytown.us';

export default function sitemap(): MetadataRoute.Sitemap {
    const now = new Date();
    return [
        { url: BASE, lastModified: now, changeFrequency: 'weekly', priority: 1 },
        { url: `${BASE}/api-keys`, lastModified: now, changeFrequency: 'monthly', priority: 0.9 },
        { url: `${BASE}/faq`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
        { url: `${BASE}/learn`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
        ...guides.map(g => ({ url: `${BASE}/learn/docs/${g.id}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
        { url: `${BASE}/letter`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
        { url: `${BASE}/bill-of-rights`, lastModified: now, changeFrequency: 'monthly', priority: 0.8 },
        { url: `${BASE}/credits`, changeFrequency: 'monthly', priority: 0.5 },
        { url: `${BASE}/history`, changeFrequency: 'monthly', priority: 0.7 },
        ...historyCatalog.map(story => ({ url: `${BASE}/history/${story.slug}`, changeFrequency: 'yearly' as const, priority: 0.7, images: [absoluteImage(historySeo(story.slug).image)] })),
    ];
}
