/**
 * Job 52 — research consent (spec §6). No browser: SSR render of the Plan tab + file checks.
 * - The toggle shows the exact wording, is OFF by default, and says next to it that off deletes contributed rows.
 * - Migration 010: column default false, user may UPDATE only research_consent on own row, withdrawal deletes.
 * - Capture headers no longer say silent / user never sees / ML training.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/auth', () => ({
    useAuth: () => ({ user: { id: 'u1', email: 'a@b.c', user_metadata: {} }, tier: 'free', planKnown: true }),
}));

import PlanTab from '@/components/settings/PlanTab';
import { RESEARCH_CONSENT_LABEL, RESEARCH_CONSENT_OFF_NOTE } from '@/lib/research-consent';

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('research consent', () => {
    it('Plan tab: exact wording, off by default, off-deletes note next to the toggle', () => {
        expect(RESEARCH_CONSENT_LABEL).toBe('Contribute my directing decisions and Assistant Director interactions to research (anonymized). Off by default.');
        expect(RESEARCH_CONSENT_OFF_NOTE).toMatch(/deletes/);
        const html = renderToStaticMarkup(React.createElement(PlanTab));
        expect(html).toMatch(/role="switch"[^>]*aria-checked="false"/);
        expect(html).not.toMatch(/data-testid="plan-research-toggle"[^>]*class="stw-tg on"/);
        const block = html.slice(html.indexOf('data-testid="plan-research"'));
        expect(block).toContain('Contribute my directing decisions and Assistant Director interactions to research (anonymized). Off by default.');
        expect(block).toContain('data-testid="plan-research-off-note"');
    });

    it('migration 010: default false, column-only update on own row, withdrawal deletes', () => {
        const sql = read('supabase/migrations/010_research_consent.sql');
        expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS research_consent boolean NOT NULL DEFAULT false/);
        expect(sql).toMatch(/REVOKE INSERT, UPDATE, DELETE ON public\.user_tiers FROM anon, authenticated/);
        expect(sql).toMatch(/GRANT UPDATE \(research_consent\) ON public\.user_tiers TO authenticated/);
        expect(sql).toMatch(/FOR UPDATE TO authenticated\s+USING \(auth\.uid\(\) = id\)\s+WITH CHECK \(auth\.uid\(\) = id\)/);
        expect(sql).toMatch(/OLD\.research_consent AND NOT NEW\.research_consent THEN\s+DELETE FROM public\.research_signals/);
        expect(sql).toMatch(/AFTER UPDATE OF research_consent ON public\.user_tiers/);
        // the RPC sets ONLY research_consent (tier is never touched by users)
        expect(sql).toMatch(/DO UPDATE SET research_consent = EXCLUDED\.research_consent;/);
        expect(sql).not.toMatch(/SET tier/);
        // export view is anonymized
        const view = sql.slice(sql.indexOf('CREATE OR REPLACE VIEW'), sql.indexOf('REVOKE ALL ON public.research_signals_export'));
        expect(view).not.toMatch(/r\.user_id\s*,|project_id|shot_id|scene_id/);
    });

    it('capture headers are honest', () => {
        for (const f of ['src/lib/directing-signals.ts', 'src/hooks/use-directing-capture.ts']) {
            const src = read(f);
            expect(src).not.toMatch(/silent|never sees|ML training|\bML\b|training pair/i);
            expect(src).toMatch(/authorship record/);
        }
    });
});
