/**
 * Job 51 — server-side Free limits. One source: src/lib/plans.ts.
 *  • the 009 migration's plan_limits seed is EXACTLY planLimitsSeedSql() (generated from planFor),
 *    and no other quota number is typed in the SQL;
 *  • the trigger's refusal parses back to the server's limit; the bell words say "safe, nothing deleted";
 *  • the upload pre-check refuses a file that would cross the quota; unlimited never refuses;
 *  • the client sends is_real (isRealProject) and over-quota keeps files queued (no retry burn).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FREE, PRO, PRO_STORAGE_STOPS, PRO_DEFAULT_STOP, planFor, MB, formatBytes } from '@/lib/plans';
import {
    planLimitsSeedSql, proStorageSeedSql, parseCloudProjectRefusal, cloudProjectRefusalWords,
    wouldExceed, OverQuotaError, isOverQuotaError, overQuotaWords, DB_TIERS,
} from '@/lib/plan-limits';

const root = process.cwd();
const sql = readFileSync(join(root, 'supabase/migrations/009_plan_limits.sql'), 'utf8');
const src = (p: string) => readFileSync(join(root, p), 'utf8');

describe('009 seed = plans.ts', () => {
    it('contains the generated seed block verbatim (regenerate it if plans.ts changed)', () => {
        expect(sql).toContain(planLimitsSeedSql());
    });
    it('seed rows carry planFor numbers for every DB tier; Infinity → NULL', () => {
        const seed = planLimitsSeedSql();
        for (const t of DB_TIERS) {
            const p = planFor(t);
            const proj = p.cloudProjects === Infinity ? 'NULL' : String(p.cloudProjects);
            const bytes = p.bytes === Infinity ? 'NULL' : String(p.bytes);
            expect(seed).toContain(`('${t}', ${proj}, ${bytes})`);
        }
        expect(seed).toContain(`('free', ${FREE.cloudProjects}, ${FREE.bytes})`);
        expect(seed).toContain(`('pro', NULL, ${PRO.bytes})`);
    });
    it('no quota number is typed outside the generated block', () => {
        const outside = sql.replace(planLimitsSeedSql(), '');
        for (const n of [FREE.bytes, PRO.bytes]) expect(outside).not.toContain(String(n));
        expect(outside).not.toMatch(/\b\d+\s*\*\s*1024\b|\bMB\b.*\d|\d+\s*GB\b/);
        // No literal project count compared in logic (the trigger reads plan_limits).
        expect(outside).not.toMatch(/>=\s*\d|>\s*\d/);
    });
    it('is write-only, restrictive on storage, and counts only real projects', () => {
        expect(sql).toMatch(/WRITE ONLY/);
        expect(sql).toMatch(/AS RESTRICTIVE FOR INSERT/);
        expect(sql).toMatch(/AS RESTRICTIVE FOR UPDATE/);
        expect(sql).toMatch(/WHERE user_id = NEW\.user_id AND is_real AND id <> NEW\.id/);
        expect(sql).toMatch(/plan_limit_cloud_projects limit=% used=%/);
        expect(sql).toMatch(/FUNCTION public\.user_quota_bytes\(p_uid uuid\)/);
        expect(sql).toMatch(/media_bytes_used\(auth\.uid\(\)\) \+ p_new_bytes <= public\.user_quota_bytes/);
        expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    });
});

describe('cloud project refusal', () => {
    it('parses the trigger message and reads the SERVER limit', () => {
        const msg = `plan_limit_cloud_projects limit=${FREE.cloudProjects} used=${FREE.cloudProjects}`;
        expect(parseCloudProjectRefusal(msg)).toEqual({ limit: FREE.cloudProjects, used: FREE.cloudProjects });
        expect(parseCloudProjectRefusal('duplicate key')).toBeNull();
        expect(parseCloudProjectRefusal(undefined)).toBeNull();
    });
    it('words: loud, safe on this computer, nothing deleted, number from the server', () => {
        const w = cloudProjectRefusalWords(FREE.cloudProjects);
        expect(w.message).toBe(`Not saved online: Free keeps ${FREE.cloudProjects} projects in the cloud at a time.`);
        expect(w.detail).toMatch(/safe on this computer/);
        expect(w.detail).toMatch(/nothing was deleted/);
        expect(cloudProjectRefusalWords(1).message).toMatch(/keeps 1 project in/);
    });
});

describe('media quota pre-check', () => {
    const q = { used: FREE.bytes - 10 * MB, limit: FREE.bytes };
    it('refuses a file that would cross the quota, allows one that fits', () => {
        expect(wouldExceed(q, 11 * MB)).toBe(true);
        expect(wouldExceed(q, 10 * MB)).toBe(false);
        expect(wouldExceed(q, 11 * MB, 5 * MB)).toBe(false); // replacing counts only the growth
    });
    it('unlimited (NULL) never refuses', () => {
        expect(wouldExceed({ used: 10 ** 15, limit: null }, 10 ** 12)).toBe(false);
    });
    it('OverQuotaError is recognisable and says nothing was uploaded', () => {
        const e = new OverQuotaError('shot-img:p:s1', 11 * MB, q);
        expect(isOverQuotaError(e)).toBe(true);
        expect(isOverQuotaError(new Error('x'))).toBe(false);
        expect(e.message).toMatch(/not uploaded/);
        const w = overQuotaWords(q);
        expect(w.message).toBe(`Your cloud is full (${formatBytes(FREE.bytes)} on Free). Free up space in Settings → Plan, or go Pro.`);
        expect(w.detail).toMatch(/NOT uploaded/);
        expect(w.detail).toMatch(/nothing was deleted/);
        expect(w.detail).toContain(`of ${formatBytes(FREE.bytes)} used`);
        const pro = overQuotaWords({ used: PRO.bytes, limit: PRO.bytes });
        expect(pro.message).toBe(`Your cloud is full (${formatBytes(PRO.bytes)} on Pro). Free up space in Settings → Plan.`);
    });
    it.each(PRO_STORAGE_STOPS.map(s => s.gb))('Pro on %s GB: full-cloud words name Pro at that size, no upsell', (gb) => {
        const p = planFor('pro', gb);
        const w = overQuotaWords({ used: p.bytes, limit: p.bytes });
        expect(w.message).toBe(`Your cloud is full (${gb} GB on Pro). Free up space in Settings → Plan.`);
    });
});

describe('011 Pro storage stops (Job 53)', () => {
    const mig = readFileSync(join(root, 'supabase/migrations/011_pro_storage.sql'), 'utf8');
    it('contains the generated pro_storage seed block verbatim, one row per stop', () => {
        expect(mig).toContain(proStorageSeedSql());
        for (const s of PRO_STORAGE_STOPS) expect(proStorageSeedSql()).toContain(`(${s.gb}, ${planFor('pro', s.gb).bytes})`);
    });
    it('pro_storage_gb: int, default the minimum stop, check = exactly the stops', () => {
        expect(mig).toMatch(new RegExp(`ADD COLUMN IF NOT EXISTS pro_storage_gb integer NOT NULL DEFAULT ${PRO_DEFAULT_STOP.gb};`));
        expect(mig).toContain(`CHECK (pro_storage_gb IN (${PRO_STORAGE_STOPS.map(s => s.gb).join(', ')}))`);
    });
    it('users can read but never write it', () => {
        expect(mig).not.toMatch(/GRANT\s+(INSERT|UPDATE)[^;]*pro_storage_gb/i);
        expect(mig).not.toMatch(/GRANT\s+(INSERT|UPDATE|ALL)[^;]*ON public\.user_tiers/i);
        expect(mig).toMatch(/REVOKE UPDATE \(pro_storage_gb\) ON public\.user_tiers FROM anon, authenticated/);
        expect(mig).not.toMatch(/POLICY[^;]*ON public\.user_tiers/i);
    });
    it('the server quota (user_quota_bytes) uses the stop for Pro; Free / unlimited unchanged', () => {
        expect(mig).toMatch(/CREATE OR REPLACE FUNCTION public\.user_quota_bytes\(p_uid uuid\)/);
        expect(mig).toMatch(/JOIN public\.pro_storage s ON s\.gb = t\.pro_storage_gb/);
        expect(mig).toMatch(/WHEN l\.media_bytes IS NULL OR l\.tier = 'free' THEN l\.media_bytes/);
        expect(mig).toMatch(/FROM public\.my_plan_limits\(p_uid\) l/);
        expect(mig).toMatch(/WRITE ONLY/);
    });
    it('no byte count typed outside the generated block', () => {
        const outside = mig.replace(proStorageSeedSql(), '');
        for (const s of PRO_STORAGE_STOPS) expect(outside).not.toContain(String(planFor('pro', s.gb).bytes));
        expect(outside).not.toMatch(/\b\d+\s*\*\s*1024\b|1073741824/);
    });
});

describe('client wiring (source shape)', () => {
    const repo = src('src/lib/supabase-repository.ts');
    const cloud = src('src/lib/media-cloud.ts');
    it('every projects upsert sends is_real from isRealProject', () => {
        const upserts = repo.match(/project_data: cleanProject,[\s\S]{0,200}?schema_version/g) ?? [];
        expect(upserts.length).toBe(2);
        for (const u of upserts) expect(u).toContain('is_real: isRealProject(project)');
    });
    it('a refused save goes to the bell as an error (never silent)', () => {
        expect(repo).toMatch(/parseCloudProjectRefusal\(error\.message\)/);
        expect((repo.match(/'Cloud save', 'error'/g) ?? []).length).toBeGreaterThanOrEqual(2);
    });
    it('upload pre-checks the quota; over-quota keeps it queued and never burns retries', () => {
        expect(cloud).toMatch(/wouldExceed\(quota, blob\.size\)/);
        expect(cloud).toMatch(/if \(isOverQuotaError\(err\)\) \{ overQuota = err\.quota; continue; \}/);
        expect(cloud).toMatch(/setSyncState\('error'\)/);
        expect(cloud).toMatch(/supabase\.storage\s*\.from\(BUCKET\)\s*\.upload/);
    });
    it('no quota number typed in the client wiring', () => {
        for (const s of [repo, cloud, src('src/lib/plan-limits.ts')]) {
            expect(s).not.toMatch(/\b(100|500)\s*\*\s*MB\b|\b(10|50)\s*\*\s*GB\b/);
        }
    });
});
