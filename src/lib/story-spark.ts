/* ═══════════════════════════════════════════════════════════════
   story-spark — "Surprise me" (Hole 16, 2026-10-23)

   The retired old centre chat (src/components/StoryChat.tsx, no longer
   rendered) was the only caller of /api/spark-random. Its last two tools
   move here/D into the AD, and this is the ONE shared implementation —
   the AD tool and the old chat's handleSurpriseMe both call
   `fetchSpark`, never a copy.

   The route (/api/spark-random) is READ-ONLY and FREE: it fetches a
   random Wikipedia summary or Met Museum artwork from the public APIs
   and returns { title, vision }. No money, no GPU, no LLM — so the AD
   tool must NOT go through the ask-first gate.

   House laws:
     - Loud errors: a failed or empty fetch throws with a plain reason
       (never a silent undefined the caller can mistake for a spark).
     - BYOK: nothing here needs a user key; it is a public API.
     - Identity by id: the source is a typed enum, never a free string.
   ═══════════════════════════════════════════════════════════════ */

import { getAuthHeaders } from '@/lib/getAuthHeaders';

/** Where a spark comes from — the two the old chat's plus-menu offered. */
export type SparkSource = 'wikipedia' | 'met';

/** What the route returns (and what /api/spark-random builds server-side). */
export interface Spark {
    /** The idea's name as the source gives it (article title / artwork title). */
    title: string;
    /** The prose spark to talk about — the article extract or artwork blurb. */
    vision: string;
    /** Where the spark came from. */
    source: SparkSource;
}

/** The human word for a source, for a tool's message ("a random Wikipedia article"). */
export const SPARK_SOURCE_LABEL: Record<SparkSource, string> = {
    wikipedia: 'a random Wikipedia article',
    met: 'a random artwork from the Met',
};

/** The route's own shape (server builds `vision`; older callers also send `text`). */
interface SparkRouteResponse {
    title?: string;
    vision?: string;
    text?: string;
    error?: string;
}

/**
 * Fetch ONE random spark from the app's own /api/spark-random route.
 *
 * The fetch + parse that lived inline in StoryChat.handleSurpriseMe is
 * exactly what this does, so the AD and the (retired) chat share ONE door.
 *
 * Throws loudly on any failure — a non-ok response, a non-JSON body, or
 * an empty spark. Never returns a half-built idea.
 */
export async function fetchSpark(source: SparkSource = 'wikipedia'): Promise<Spark> {
    const authHeaders = await getAuthHeaders();
    const res = await fetch(`/api/spark-random?source=${source}`, { headers: authHeaders });
    if (!res.ok) {
        throw new Error(`The spark service answered with ${res.status}. Try again in a moment.`);
    }
    let data: SparkRouteResponse;
    try {
        data = (await res.json()) as SparkRouteResponse;
    } catch {
        throw new Error('The spark service sent back something I could not read.');
    }
    if (data.error) throw new Error(data.error);
    const title = String(data.title ?? '').trim();
    const vision = String(data.vision ?? data.text ?? '').trim();
    if (!title && !vision) {
        throw new Error('The spark service came back empty — no idea to talk about.');
    }
    return { title: title || 'Untitled', vision, source };
}

/** The one-line idea a caller drops into a composer (title first, then the prose). */
export function sparkToPrompt(spark: Spark): string {
    return spark.vision || spark.title;
}
