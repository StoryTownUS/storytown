/**
 * Hybrid message classifier — Layer 1: instant keyword matching.
 * Covers both civic/government topics AND general storytelling categories.
 * Falls back to 'narrative' if no keywords match.
 * Layer 2 (LLM fallback) runs once at wizard submit time.
 *
 * Pure function — no React, no store.
 */

import type { MessageType } from '@/lib/types';

export function classifyMessageType(topic: string): MessageType {
    const lower = topic.toLowerCase();

    // ── Civic / Government (high specificity) ──
    if (/\b(emergency|crisis|active shooter|evacuati|shelter.?in.?place|critical alert|amber alert)\b/.test(lower)) return 'crisis';
    if (/\b(flood|boil water|safety|closure|closed|hazard|warning|storm|fire|outage|sewage|contamina|danger|caution|road.?clos)\b/.test(lower)) return 'public-safety';
    if (/\b(construct|infrastructure|road work|paving|utility|water.?line|sewer|bridge|repair|project update|improvement|phase|progress)\b/.test(lower)) return 'infrastructure';
    if (/\b(mayor|council|ordinance|resolution|press conference|official|statement|budget|policy|proclamation|city manager|commission)\b/.test(lower)) return 'official-statement';
    if (/\b(event|festival|celebrate|parade|volunteer|open house|ribbon.?cut|inaugurat|ceremony|workshop|fair|gathering|concert)\b/.test(lower)) return 'community-event';

    // ── General storytelling ──
    if (/\b(brand|product|launch|company|startup|business|marketing|campaign|promo|advertis|commercial|rebrand|logo)\b/.test(lower)) return 'brand';
    if (/\b(tutorial|how.?to|explain|learn|teach|training|course|lesson|guide|step.?by.?step|education|demo|walkthrough)\b/.test(lower)) return 'educational';
    if (/\b(testimonial|customer|review|interview|case study|success story|experience|feedback|recommend|endorsement|client)\b/.test(lower)) return 'testimonial';
    if (/\b(comedy|drama|sketch|music video|short film|horror|thriller|romance|action|fantasy|sci.?fi|animation|webseries|entertainment|skit)\b/.test(lower)) return 'entertainment';

    // ── Default: narrative storytelling ──
    return 'narrative';
}
