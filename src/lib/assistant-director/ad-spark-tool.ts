/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the "Surprise me" door (Hole 16, 2026-10-23)
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS. The retired old centre chat (StoryChat.tsx,
   no longer rendered) had a "Surprise me" button that pulled a random
   idea from /api/spark-random. That is the LAST tool of that chat the
   AD did not have — so StoryChat.tsx could not be deleted. This gives
   the AD the SAME door, backed by the SAME implementation.

     surpriseMe({source}) → fetchSpark() → a spark (title, prose, source)

   The fetch + parse that used to live inline in StoryChat.handleSurpriseMe
   now lives in `@/lib/story-spark` (`fetchSpark`); this tool and the old
   chat call it, never a copy.

   Classification: REVERSIBLE and FREE. The route only calls public
   read-only APIs (Wikipedia / the Met) — no money, no GPU, no LLM — so a
   spark must NOT hit the ask-first cost gate.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import { fetchSpark, SPARK_SOURCE_LABEL, type SparkSource } from '@/lib/story-spark';

const SOURCES: readonly SparkSource[] = ['wikipedia', 'met'];

export const surpriseMe: ADTool = {
    key: 'surpriseMe',
    area: 'story',
    label: 'Surprise me with an idea',
    description:
        'Pull ONE random idea out of the world to talk about — a random Wikipedia article or a random ' +
        'artwork from the Met — and return it (title, the prose idea, and where it came from). The SAME ' +
        '"Surprise me" the old chat had. Read-only and FREE (public APIs, no LLM, no money/GPU), so it is ' +
        'never gated. Use it when the director says SURPRISE ME, or wants an unexpected starting point, ' +
        'then talk about the idea it returns rather than treating it as a finished story.',
    classification: 'reversible',
    menu: { group: 'Bring in', label: 'Surprise me', starter: 'Surprise me with an idea', icon: 'sparkles', order: 3 },
    params: [
        {
            id: 'source',
            type: 'enum',
            options: SOURCES,
            required: false,
            description: "Where to pull from: 'wikipedia' (default) or 'met' (The Metropolitan Museum of Art).",
        },
    ],
    run: async (args) => {
        const raw = String(args.source ?? '').trim().toLowerCase();
        const source: SparkSource = raw === 'met' ? 'met' : 'wikipedia';
        try {
            const spark = await fetchSpark(source);
            return {
                ok: true,
                message:
                    `Here's a spark — ${SPARK_SOURCE_LABEL[source]}: "${spark.title}". ` +
                    `${spark.vision}`.trim(),
                data: { title: spark.title, text: spark.vision, source: spark.source },
            };
        } catch (err) {
            // Loud: a bare failure, never a silent empty idea.
            const message = err instanceof Error ? err.message : 'Could not fetch a spark.';
            return { ok: false, message };
        }
    },
};
