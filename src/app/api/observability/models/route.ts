/* ═══════════════════════════════════════════════════════════════
   /api/observability/models — the Models tab (BRIDGE-S10 · 10a).
   Owner check FIRST (src/lib/observability/owner.ts): anyone else, signed
   out or a bad token gets the SAME plain 404 as the rest of /observability
   (never 401: that would confirm the page exists).

   GET  → { ok, grid, matrix (GRID 4f — model-matrix.ts: kinds × models ×
            doors, what the page draws), grades: [{tool, modelKey, score, note, recommended,
            updatedAt}], gradesReady }
          The grid is built from the registry (model-grid.ts, pure). If
          migration 023 hasn't been run yet, the grid still loads and
          gradesReady is false (grades: []).
   POST { tool, modelKey, score?, note?, recommended? }
          Only the fields sent change. score: 1–5 or null (clear). note: text
          (≤ 500 chars) or null. recommended: true clears that tool's old ★
          FIRST (one ★ per tool, also a unique index in the table).
          Writes with the service-role client, only after the owner check.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOwnerRequest, notFoundResponse, ownerRequestUserId, ownerServiceClient } from '@/lib/observability/owner';
import { buildModelGrid } from '@/lib/observability/model-grid';
import { buildModelMatrix, matrixAccepts } from '@/lib/observability/model-matrix';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const NOT_READY = 'Scores switch on after migration 023 is run.';

function ownerError(status: number, error: string) {
    return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

/** The table isn't there yet (migration 023 not run). */
function tableMissing(e: { code?: string; message?: string } | null | undefined): boolean {
    if (!e) return false;
    return e.code === 'PGRST205' || e.code === '42P01'
        || (/model_grades/.test(e.message ?? '') && /(does not exist|schema cache|Could not find)/i.test(e.message ?? ''));
}

interface GradeRow { tool: string; model_key: string; score: number | null; note: string | null; recommended: boolean; updated_at: string }
const toGrade = (r: GradeRow) => ({ tool: r.tool, modelKey: r.model_key, score: r.score, note: r.note, recommended: r.recommended, updatedAt: r.updated_at });

async function readGrades(sb: SupabaseClient) {
    return sb.from('model_grades').select('tool, model_key, score, note, recommended, updated_at');
}

export async function GET(req: NextRequest) {
    if (!(await isOwnerRequest(req))) return notFoundResponse(req);
    const grid = buildModelGrid();
    const matrix = buildModelMatrix();

    const svc = ownerServiceClient();
    if ('error' in svc) return NextResponse.json({ ok: true, grid, matrix, grades: [], gradesReady: false, gradesError: svc.error }, { headers: NO_STORE });

    const { data, error } = await readGrades(svc.sb);
    if (tableMissing(error)) return NextResponse.json({ ok: true, grid, matrix, grades: [], gradesReady: false, gradesError: NOT_READY }, { headers: NO_STORE });
    if (error) return ownerError(502, `Reading model_grades failed: ${error.message}`);
    return NextResponse.json({ ok: true, grid, matrix, grades: ((data ?? []) as GradeRow[]).map(toGrade), gradesReady: true }, { headers: NO_STORE });
}

export async function POST(req: NextRequest) {
    const ownerId = await ownerRequestUserId(req);
    if (!ownerId) return notFoundResponse(req);

    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return ownerError(400, 'Invalid JSON body.');
    }
    const tool = typeof body.tool === 'string' ? body.tool : '';
    const modelKey = typeof body.modelKey === 'string' ? body.modelKey : '';
    // GRID 4f: a grade is per tool + per CELL ("<modelKey>@<door>") from the matrix; an old per-model
    // key from the BRIDGE-S10 grid is still accepted (so an old row can be changed or cleared).
    const grid = buildModelGrid();
    const row = grid.find((t) => t.tool === tool);
    const inOldGrid = !!row?.models.some((m) => m.modelKey === modelKey);
    if (!inOldGrid && !matrixAccepts(buildModelMatrix(), tool, modelKey)) {
        return ownerError(400, row ? `"${modelKey}" is not a model under ${row.label}.` : `"${tool}" is not a tool on the Models tab.`);
    }

    const change: Record<string, unknown> = {};
    if ('score' in body) {
        const s = body.score;
        if (s !== null && !(typeof s === 'number' && Number.isInteger(s) && s >= 1 && s <= 5)) return ownerError(400, 'A score is a whole number from 1 to 5 (or null to clear it).');
        change.score = s;
    }
    if ('note' in body) {
        const n = body.note;
        if (n !== null && typeof n !== 'string') return ownerError(400, 'A note is text (or null to clear it).');
        const t = typeof n === 'string' ? n.trim() : '';
        if (t.length > 500) return ownerError(400, 'A note is at most 500 characters.');
        change.note = t || null;
    }
    if ('recommended' in body) {
        if (typeof body.recommended !== 'boolean') return ownerError(400, 'recommended is true or false.');
        change.recommended = body.recommended;
    }
    if (!Object.keys(change).length) return ownerError(400, 'Nothing to change: send score, note or recommended.');

    const svc = ownerServiceClient();
    if ('error' in svc) return ownerError(500, svc.error);

    // One ★ per tool: clear the old one FIRST (the unique index would refuse two).
    if (change.recommended === true) {
        const { error } = await svc.sb.from('model_grades').update({ recommended: false, updated_by: ownerId, updated_at: new Date().toISOString() })
            .eq('tool', tool).eq('recommended', true).neq('model_key', modelKey);
        if (tableMissing(error)) return ownerError(503, NOT_READY);
        if (error) return ownerError(502, `Clearing the old Recommended failed: ${error.message}`);
    }

    const { error } = await svc.sb.from('model_grades').upsert(
        { tool, model_key: modelKey, ...change, updated_by: ownerId, updated_at: new Date().toISOString() },
        { onConflict: 'tool,model_key' },
    );
    if (tableMissing(error)) return ownerError(503, NOT_READY);
    if (error) return ownerError(502, `Saving the grade failed: ${error.message}`);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
