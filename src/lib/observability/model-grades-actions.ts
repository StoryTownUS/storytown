/* ═══════════════════════════════════════════════════════════════
   model-grades-actions — the owner's Models-tab actions (BRIDGE-S10 · 10a).
   ONE ACTION, TWO DOORS: the Models tab's buttons (src/app/observability/
   ModelsView.tsx) call THESE functions, and the AD's tools will call the
   same ones later. Never a second copy.

   Everything goes to /api/observability/models (owner-only; anyone else
   gets its plain 404 → NOT_OWNER). Each change is POSTed, the list is
   re-loaded, and the change is checked in the re-loaded list before it is
   called done. Any failure THROWS with the server's own words (no silent
   catch, never "try again").
   React-free + store-free: safe to import lazily from an AD tool.
   ═══════════════════════════════════════════════════════════════ */

import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { getProviderConfig } from '@/lib/providerStore';
import type { ModelGrid } from '@/lib/observability/model-grid';
import type { ModelMatrix } from '@/lib/observability/model-matrix-shape';
import type { StudyShelfRow } from '@/lib/studio-bridge/catalog/fal-catalog'; // types only — never the door file
import type { FalDriftReport } from '@/lib/studio-bridge/catalog/fal-drift'; // types only (pure file)

export const MODELS_API = '/api/observability/models';
export const NOT_OWNER = "The Models tab is only open to the StoryTown owner's account (the server answered 404).";

export interface ModelGrade {
    tool: string;
    modelKey: string;
    score: number | null;
    note: string | null;
    recommended: boolean;
    updatedAt?: string;
}
export interface ModelsData { grid: ModelGrid; matrix: ModelMatrix; grades: ModelGrade[]; gradesReady: boolean; gradesError?: string }

/** GRID 5b: the "To study" shelf — its own request so it never slows the matrix. */
export const STUDY_API = `${MODELS_API}/study`;
export interface StudyShelfData { toStudy: StudyShelfRow[]; toStudyError?: string }

async function call<T>(init?: { body: Record<string, unknown> }, url: string = MODELS_API): Promise<T> {
    const headers = await getAuthHeaders();
    const res = await fetch(url, init
        ? { method: 'POST', headers, body: JSON.stringify(init.body), cache: 'no-store' }
        : { headers, cache: 'no-store' });
    if (res.status === 404) throw new Error(NOT_OWNER);
    const body = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
    if (!res.ok || !body?.ok) throw new Error(body?.error ?? `The Models tab's server answered ${res.status} with no reason.`);
    return body;
}

/** GET: the grid + the owner's grades. */
export async function loadModels(): Promise<ModelsData> {
    const b = await call<Partial<ModelsData>>();
    return { grid: b.grid ?? [], matrix: b.matrix ?? { kinds: [], toStudy: null }, grades: b.grades ?? [], gradesReady: !!b.gradesReady, gradesError: b.gradesError };
}

/** POST the owner's whole key bag (GRID 5b review fix) so fal's catalog request can carry the
 *  owner's own fal key when they hold one (BYOK) — same body shape every other key-reading route
 *  uses. A fal failure comes back as toStudyError (shown, never swallowed). */
export async function loadStudyShelf(): Promise<StudyShelfData> {
    const b = await call<Partial<StudyShelfData>>({ body: { providerKeys: getProviderConfig() } }, STUDY_API);
    return { toStudy: b.toStudy ?? [], toStudyError: b.toStudyError };
}

/** grid-locks (2026-12-08): the weekly fal check — GET = the last stored check, POST = "Check fal now". */
export const FAL_CHECK_API = `${MODELS_API}/fal-check`;
export interface FalCheckData { report: FalDriftReport | null }

export async function loadFalCheck(): Promise<FalCheckData> {
    const b = await call<{ report?: FalDriftReport | null }>(undefined, FAL_CHECK_API);
    return { report: b.report ?? null };
}

/** Runs the check now with the owner's whole key bag (BYOK fal key when held), then READS IT BACK: the stored
 *  check must be the one just run, or it throws (never a green "checked" that wasn't saved). */
export async function checkFalNow(): Promise<FalCheckData> {
    const ran = await call<{ report?: FalDriftReport }>({ body: { providerKeys: getProviderConfig() } }, FAL_CHECK_API);
    const back = await loadFalCheck();
    if (!ran.report || back.report?.checkedAt !== ran.report.checkedAt) throw new Error('The server said the fal check ran, but the stored check is not the new one.');
    return back;
}

export const gradeOf = (grades: ModelGrade[], tool: string, modelKey: string) =>
    grades.find((g) => g.tool === tool && g.modelKey === modelKey);

async function change(tool: string, modelKey: string, fields: Record<string, unknown>, check: (g: ModelGrade | undefined, d: ModelsData) => string | null): Promise<ModelsData> {
    await call<object>({ body: { tool, modelKey, ...fields } });
    const back = await loadModels();
    const wrong = check(gradeOf(back.grades, tool, modelKey), back);
    if (wrong) throw new Error(`The server said yes, but ${wrong}.`);
    return back;
}

/** Score 1–5 (null clears it). */
export function setScore(tool: string, modelKey: string, score: number | null): Promise<ModelsData> {
    return change(tool, modelKey, { score }, (g) => ((g?.score ?? null) === score ? null : `the score reads ${g?.score ?? 'empty'} (expected ${score ?? 'empty'})`));
}

/** Short note (empty clears it). */
export function setNote(tool: string, modelKey: string, note: string): Promise<ModelsData> {
    const want = note.trim() || null;
    return change(tool, modelKey, { note: want }, (g) => ((g?.note ?? null) === want ? null : 'the note did not change'));
}

/** ★ Recommended for this tool (true clears the tool's old ★ on the server first). */
export function setRecommended(tool: string, modelKey: string, recommended: boolean): Promise<ModelsData> {
    return change(tool, modelKey, { recommended }, (g, d) => {
        if (!!g?.recommended !== recommended) return `the Recommended mark still reads ${g?.recommended ? 'on' : 'off'}`;
        if (recommended && d.grades.some((x) => x.tool === tool && x.recommended && x.modelKey !== modelKey)) return 'another model of this tool is still Recommended';
        return null;
    });
}
