# Shared History editorial components

- `historySeo.ts` — topic-specific search titles, image/social metadata, Article/Breadcrumb JSON-LD and safe serialization; used by articles, index and sitemap.
- `HistoryFigure.tsx` — captioned inline article image with intrinsic dimensions and source/license links.
- `articleImages.ts` — licensed photographs and original illustration metadata.
- `storyCatalog.ts` — typed story listings, image rights metadata, category order; also feeds sitemap.
- `HistoryArticle.tsx` — metadata helper and article layout with image credits, sources, courses and related links.
- `history-magazine.css` — magazine index compositions and article styles scoped with History classes.

## Traps
- `.history-entry` belongs to the magazine; `.history-card` belongs to app history UI.
- Article frames follow intrinsic image proportions; index crops use cover. Never add contain letterboxes.
- Panorama aspect ratio matches the current 1536 × 952 source to reserve lazy-image space.
- Every article has images within its prose, not only above it; diagrams and replicas must be identified.
- Changes to image sources or licenses need independent verification; credits are not decoration.

- Publication/update dates must be actual editorial dates, never build time or the date an image was taken.
- Search images must depict content visible in the article; share cards use raster versions of original SVGs.
