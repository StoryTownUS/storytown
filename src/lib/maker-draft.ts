/* ═══════════════════════════════════════════════════════════════
   maker-draft — a take made in the MAKER's own draft mode (UPRES LADDER, owner 2026-12-08).

   Seedance 2.5 (`draft: true` → `draft_id`, finishable 14 days, same fal account) and FLUX 3 (`/draft` endpoints →
   `draft_cache` URL, no published lifetime) answer a draft with what their finish door needs. The take KEEPS that in
   its own settings (durable: saved with the project, never memory only) — these rows — and the "Finish" row reads it
   back with `makerDraftOf`. Pure + client-safe. Lock: upres-ladder-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

/** What a manifest returns in `metadata.makerDraft` (fal-seedance-2.5.ts / fal-flux3.ts). */
export type MakerDraftAnswer =
    | { keeps: 'draft_id' | 'draft_cache_url'; value: string; deployment?: 'us' | 'main'; videoInputSeconds?: number }
    | { missing: true };

/** The take-settings rows (plain words shown on the take's Settings list). */
export const DRAFT_ROW = 'Maker draft';
const ID_ROW = 'Draft id';
const CACHE_ROW = 'Draft cache';
const MADE_ROW = 'Draft made';
const DEPLOY_ROW = 'Draft deployment';
const INPUT_ROW = 'Draft video input';
const ENGINE_ROW = 'Draft engine';

/** The rows a draft take keeps. `pick` = the engine's GRID menu id (`manifestId|modelId`). */
export function makerDraftRows(answer: unknown, pick: string | undefined, now = Date.now()): Record<string, string> {
    const a = answer as MakerDraftAnswer | undefined;
    if (!a || typeof a !== 'object') return {};
    if ('missing' in a) return { [DRAFT_ROW]: 'asked, but the maker sent nothing to finish it with — Upscale it instead' };
    if (!a.value) return {};
    return {
        [DRAFT_ROW]: 'yes',
        ...(a.keeps === 'draft_id' ? { [ID_ROW]: a.value } : { [CACHE_ROW]: a.value }),
        [MADE_ROW]: new Date(now).toISOString(),
        ...(pick ? { [ENGINE_ROW]: pick } : {}),
        ...(a.deployment ? { [DEPLOY_ROW]: a.deployment } : {}),
        ...(a.videoInputSeconds ? { [INPUT_ROW]: `${a.videoInputSeconds} s` } : {}),
    };
}

export interface MakerDraftFact {
    /** The draft engine's GRID menu id (`fal-seedance-2.5|seedance-2.5`). */
    pick?: string;
    draftId?: string;
    draftCacheUrl?: string;
    madeAt?: number;
    deployment?: 'us' | 'main';
    videoInputSeconds?: number;
}

/** The kept draft facts on a take, or null when the take is not a finishable maker draft. */
export function makerDraftOf(settings: Record<string, string> | null | undefined): MakerDraftFact | null {
    if (settings?.[DRAFT_ROW] !== 'yes') return null;
    const draftId = settings[ID_ROW]?.trim();
    const draftCacheUrl = settings[CACHE_ROW]?.trim();
    if (!draftId && !draftCacheUrl) return null;
    const madeAt = Date.parse(settings[MADE_ROW] ?? '');
    const input = Number(settings[INPUT_ROW]?.replace(/\s*s$/, ''));
    const dep = settings[DEPLOY_ROW];
    return {
        ...(settings[ENGINE_ROW] ? { pick: settings[ENGINE_ROW] } : {}),
        ...(draftId ? { draftId } : {}),
        ...(draftCacheUrl ? { draftCacheUrl } : {}),
        ...(Number.isFinite(madeAt) ? { madeAt } : {}),
        ...(dep === 'us' || dep === 'main' ? { deployment: dep } : {}),
        ...(input > 0 ? { videoInputSeconds: input } : {}),
    };
}

/** Plain words when a draft can no longer be finished (validDays from the manifest's `draft.validDays`), else null.
 *  No documented lifetime → null here; the maker's own refusal is mapped to plain words by the finish door. */
export function draftExpiredWords(fact: MakerDraftFact, validDays: number | undefined, engineName: string, now = Date.now()): string | null {
    if (!validDays || !fact.madeAt) return null;
    const until = fact.madeAt + validDays * 86_400_000;
    if (now < until) return null;
    const day = new Date(fact.madeAt).toISOString().slice(0, 10);
    return `This draft was made on ${day} — ${engineName} keeps a draft finishable for ${validDays} days, so it can't be finished now. Upscale this take instead, or make the shot again.`;
}

/** The draft's age in plain words for the Finish menu foot and the DRAFT tag (owner GO 2026-12-08 mockups):
 *  "Draft made 2 days ago · 12 days left to finish", or `expired` past the maker's valid days. No made-at / no
 *  documented lifetime → only what is known (never a guessed number of days). */
export function draftAge(fact: MakerDraftFact, validDays: number | undefined, now = Date.now()): { made?: string; daysLeft?: number; expired: boolean } {
    if (!fact.madeAt) return { expired: false };
    const ago = Math.max(0, Math.floor((now - fact.madeAt) / 86_400_000));
    const made = ago === 0 ? 'Draft made today' : `Draft made ${ago} day${ago === 1 ? '' : 's'} ago`;
    if (!validDays) return { made, expired: false };
    const daysLeft = Math.ceil((fact.madeAt + validDays * 86_400_000 - now) / 86_400_000);
    return daysLeft <= 0 ? { made, daysLeft: 0, expired: true } : { made, daysLeft, expired: false };
}
