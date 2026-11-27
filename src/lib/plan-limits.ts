/* Plan limits — server-side Free limits, client half (Job 51).
 * The numbers live ONLY in src/lib/plans.ts (planFor). The server reads them from
 * public.plan_limits, whose seed rows are GENERATED here (planLimitsSeedSql) and pinned to
 * supabase/migrations/009_plan_limits.sql by __tests__/plan-limits.test.ts — change plans.ts,
 * the test fails until the migration's seed block is regenerated. Never type a quota in SQL/UI.
 * React-free (media-cloud / supabase-repository import it). */

import { PLANS, ALL_PLANS, PRO_STORAGE_STOPS, planFor, formatBytes, MB, type Plan } from '@/lib/plans';

/** Every user_tiers.tier value the DB allows (008_plans.sql check). Legacy solo/studio = Pro. */
export const DB_TIERS = ['free', 'pro', 'solo', 'studio'] as const;

/** SQL literal for a limit: Infinity → NULL (= unlimited on the server). */
const sqlLimit = (n: number) => (n === Infinity ? 'NULL' : String(Math.round(n)));

/** The plan_limits seed block, generated from plans.ts. The migration must contain it verbatim. */
export function planLimitsSeedSql(): string {
    const rows = DB_TIERS.map(t => {
        const p = planFor(t);
        return `    ('${t}', ${sqlLimit(p.cloudProjects)}, ${sqlLimit(p.bytes)})`;
    });
    return [
        '-- BEGIN GENERATED from src/lib/plans.ts (planLimitsSeedSql) — do not hand-edit',
        'INSERT INTO public.plan_limits (tier, cloud_projects, media_bytes) VALUES',
        rows.join(',\n'),
        'ON CONFLICT (tier) DO UPDATE SET cloud_projects = EXCLUDED.cloud_projects, media_bytes = EXCLUDED.media_bytes;',
        '-- END GENERATED',
    ].join('\n');
}

/** The pro_storage seed block (Job 53, migration 011): stop GB → media bytes, generated from
 *  PRO_STORAGE_STOPS via planFor('pro', gb). The migration must contain it verbatim. */
export function proStorageSeedSql(): string {
    const rows = PRO_STORAGE_STOPS.map(s => `    (${s.gb}, ${sqlLimit(planFor('pro', s.gb).bytes)})`);
    return [
        '-- BEGIN GENERATED from src/lib/plans.ts (proStorageSeedSql) — do not hand-edit',
        'INSERT INTO public.pro_storage (gb, media_bytes) VALUES',
        rows.join(',\n'),
        'ON CONFLICT (gb) DO UPDATE SET media_bytes = EXCLUDED.media_bytes;',
        '-- END GENERATED',
    ].join('\n');
}

/* ─── Cloud projects ─── */

/** Marker the 009 trigger raises: "plan_limit_cloud_projects limit=3 used=3". */
export const CLOUD_PROJECTS_REFUSAL = 'plan_limit_cloud_projects';

/** Parse the trigger's refusal out of a Supabase error message. null = not a plan refusal. */
export function parseCloudProjectRefusal(message: string | null | undefined): { limit: number; used: number } | null {
    const m = /plan_limit_cloud_projects limit=(\d+) used=(\d+)/.exec(message ?? '');
    return m ? { limit: Number(m[1]), used: Number(m[2]) } : null;
}

/** The loud line for a refused cloud project save. `plan` names it; the number is the SERVER's. */
export function cloudProjectRefusalWords(limit: number, plan: Plan = PLANS.free): { message: string; detail: string } {
    return {
        message: `Not saved online: ${plan.name} keeps ${limit} project${limit === 1 ? '' : 's'} in the cloud at a time.`,
        detail: 'This project is safe on this computer — nothing was deleted. Free up a cloud project (Settings → Plan) or upgrade to keep it online.',
    };
}

/* ─── Media quota ─── */

/** What media_quota() returns. limit null = unlimited. */
export interface MediaQuota { used: number; limit: number | null }

export class OverQuotaError extends Error {
    readonly overQuota = true;
    constructor(readonly key: string, readonly size: number, readonly quota: MediaQuota) {
        super(`[media-cloud] Over cloud storage quota: ${key} (${formatBytes(size)}) not uploaded — ${formatBytes(quota.used)} of ${formatBytes(quota.limit ?? 0)} used.`);
        this.name = 'OverQuotaError';
    }
}

export const isOverQuotaError = (e: unknown): e is OverQuotaError =>
    !!e && typeof e === 'object' && (e as { overQuota?: unknown }).overQuota === true;

/** Would this upload go over? Replacing a file the cloud already has counts only the growth. */
export function wouldExceed(q: MediaQuota, size: number, replacingBytes = 0): boolean {
    if (q.limit == null) return false;
    return q.used - replacingBytes + size > q.limit;
}

/** The ONE loud line for a refused upload (Job 51 spec wording; numbers from the plan the server
 *  enforced — matched by quota, so the words can't disagree with the server). */
export function overQuotaWords(q: MediaQuota): { message: string; detail: string } {
    const plan = ALL_PLANS.find(p => p.bytes === q.limit) ?? PLANS.free; // Pro at 10/50/100 GB too (Job 53)
    const upsell = plan.id === 'free' ? ', or go Pro' : '';
    return {
        message: `Your cloud is full (${formatBytes(q.limit ?? plan.bytes)} on ${plan.name}). Free up space in Settings → Plan${upsell}.`,
        detail: `This file was NOT uploaded — ${formatBytes(q.used)} of ${formatBytes(q.limit ?? plan.bytes)} used. It is safe on this computer and nothing was deleted; it uploads on its own once there is room.`,
    };
}

/* ─── Per-file cloud limit (owner 2026-11-13) ─── */

/** Biggest single file the 'media' bucket takes. The bucket sets no file_size_limit of its own (no migration
 *  creates it with one), so Supabase's PROJECT-WIDE upload limit applies: Dashboard → Storage → Settings
 *  (Free plan ceiling 50 MB). The browser can't read that setting, so it lives here — change it when the
 *  dashboard changes. The server's own "exceeded the maximum allowed size" is honored too (isTooBigServerError). */
export const CLOUD_FILE_LIMIT_BYTES = 50 * MB;

/** A file over the per-file limit: NOT uploaded, NOT queued — it stays on this computer. */
export class TooBigForCloudError extends Error {
    readonly tooBigForCloud = true;
    constructor(readonly key: string, readonly size: number, readonly limit: number | null) {
        super(`[media-cloud] Too big for cloud backup: ${key} (${formatBytes(size)}${limit ? `, limit ${formatBytes(limit)}` : ''}) — kept on this computer only.`);
        this.name = 'TooBigForCloudError';
    }
}

export const isTooBigForCloudError = (e: unknown): e is TooBigForCloudError =>
    !!e && typeof e === 'object' && (e as { tooBigForCloud?: unknown }).tooBigForCloud === true;

/** Supabase Storage's per-file refusal (HTTP 413, "The object exceeded the maximum allowed size"). */
export function isTooBigServerError(e: { message?: string; statusCode?: unknown; status?: unknown } | null | undefined): boolean {
    if (!e) return false;
    return /exceeded the maximum allowed size/i.test(e.message ?? '') || String(e.statusCode) === '413' || String(e.status) === '413';
}

/** A plain name for a media key the director never sees ("finishing:grade:…:exr", "cas:…"). */
export function cloudFileName(key: string, type = ''): string {
    if (/:exr$/.test(key)) return 'The HDR EXR frames (zip)';
    if (type.startsWith('video/')) return 'A video file';
    if (type.startsWith('image/')) return 'A picture';
    if (type.startsWith('audio/')) return 'A sound file';
    return 'A file';
}

/** The ONE bell line for a file over the per-file limit. limit null = the server refused without a number. */
export function tooBigWords(name: string, size: number, limit: number | null): string {
    const lim = limit ? `, limit ${formatBytes(limit)}` : '';
    return `${name} is too big for cloud backup (${formatBytes(size)}${lim}) — it stays on this computer.`;
}
