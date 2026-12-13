/* bin-labels (owner 2026-12-08: a badge said "Upscale-video"): a tool's name as the MENUS say it, for a job / recipe
   modifier — 'upscale-video' → "Upscale" (FINISHING_CARDS), 'video-matte' → "Matte", 'grade' → "Grade" (CLIP_TOOLS /
   GRADE_CARD). Never a hand list. Light on purpose (bin-grouping loads it on every Bin read); take-label re-exports it. */
import { CLIP_TOOLS } from './clip-tools';
import { FINISHING_CARDS, FINISHING_KINDS } from '@/components/vpb/finishing-cards';
import { GRADE_CARD } from '@/components/vpb/grade-card';

/** Unknown job → its own words, hyphens out ("skin-realism" → "Skin realism"). */
export function toolWordOf(job: string): string {
    const card = [...FINISHING_KINDS.map((k) => FINISHING_CARDS[k]), GRADE_CARD].find((c) => c.job === job);
    if (card) return card.name;
    const j = job.toLowerCase();
    const tool = CLIP_TOOLS.find((t) => t.id === j || t.id === j.replace(/^video-|-video$/, ''));
    if (tool) return tool.name.replace(/…$/, '').replace(/\s*\(your GPU\)\s*$/i, '');
    const w = job.replace(/[-_]+/g, ' ').trim();
    return w.charAt(0).toUpperCase() + w.slice(1);
}
