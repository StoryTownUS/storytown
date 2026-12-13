/* ═══════════════════════════════════════════════════════════════
   model-page-filter — the Models page's filters (owner GO 2026-12-11), PURE + CLIENT-SAFE.
   Job (a group of the app's tools, or ONE tool chip) × status × "Only my keys" × search → the cells left;
   a row with no cell left hides, a column with no cell left hides. A tool chip lists its rows in that
   tool's own menu order (server list, model-page-jobs.ts) with this browser's usable rows first — like the menu.
   Words for every cell still come from matrixCellTruth (GRID-HONEST); nothing here decides a status.
   ═══════════════════════════════════════════════════════════════ */

import type { CellTruth, TruthContext } from '@/lib/studio-bridge/cell-truth';
import type { JobChip, JobGroup, MatrixCell, MatrixColumn, MatrixKind, MatrixKindView, MatrixRow } from './model-matrix-shape';

export type StatusPick = 'proven' | 'not-tested' | 'closing' | 'retired';
export const STATUS_PICKS: { id: StatusPick; label: string }[] = [
    { id: 'proven', label: 'Proven' }, { id: 'not-tested', label: 'Not tested' },
    { id: 'closing', label: 'Closing soon' }, { id: 'retired', label: 'Retired' },
];

export interface PageFilter {
    /** A job group id, or null = every job. */
    group: string | null;
    /** One tool chip inside the group, or null = the whole group. */
    chip: string | null;
    /** One clip-menu row (sub-chip) of that chip, or null = the whole chip ("All <card>"). */
    row: string | null;
    /** Empty = any status; several = any of them. */
    status: StatusPick[];
    /** Only doors this browser holds a key for (the GPU column: its address is set). */
    mine: boolean;
    q: string;
}
export const NO_FILTER: PageFilter = { group: null, chip: null, row: null, status: [], mine: false, q: '' };

/** Closing within this many days counts as "closing soon". */
export const CLOSING_SOON_DAYS = 60;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const closingSoon = (c: MatrixCell, today: string) => !!c.closesOn && c.closesOn >= today && daysBetween(today, c.closesOn) <= CLOSING_SOON_DAYS;

/** The chips a filter picks (one chip, or every chip of the group); null = no job filter. */
export function pickedChips(groups: JobGroup[] | undefined, f: Pick<PageFilter, 'group' | 'chip'> & { row?: string | null }): JobChip[] | null {
    const g = groups?.find((x) => x.id === f.group);
    if (!g) return null;
    const one = g.chips.find((c) => c.id === f.chip);
    const row = one?.rows?.find((r) => r.id === f.row);
    return row ? [row] : one ? [one] : g.chips;
}

function statusOk(c: MatrixCell, t: CellTruth, want: StatusPick[], today: string): boolean {
    if (!want.length) return true;
    return want.some((s) => s === 'proven' ? t.proven
        : s === 'not-tested' ? t.status === 'not-tested'
        : s === 'retired' ? t.status === 'closed'
        : t.status !== 'closed' && closingSoon(c, today));
}

export interface FilteredView { columns: MatrixColumn[]; rows: MatrixRow[]; /** Rows are in ONE tool's menu order (no maker groups). */ ordered: boolean }

export function filterView(view: MatrixKindView, groups: JobGroup[] | undefined, f: PageFilter, truth: (c: MatrixCell) => CellTruth, ctx: TruthContext): FilteredView {
    const chips = pickedChips(groups, f);
    const want = chips ? new Set(chips.flatMap((c) => c.engines)) : null;
    const q = f.q.trim().toLowerCase();
    const colOk = (col: MatrixColumn) => !f.mine || ctx.keyBag.has(col.keyField);
    const cols = view.columns.filter(colOk);

    let rows = view.rows
        .filter((r) => !q || r.name.toLowerCase().includes(q) || r.maker.toLowerCase().includes(q))
        .map((r) => {
            const cells: Record<string, MatrixCell> = {};
            for (const col of cols) {
                const c = r.cells[col.colId];
                if (!c) continue;
                if (want && !(c.engineIds ?? []).some((id) => want.has(id))) continue;
                if (!statusOk(c, truth(c), f.status, ctx.today)) continue;
                cells[col.colId] = c;
            }
            return { ...r, cells };
        })
        .filter((r) => Object.keys(r.cells).length > 0);

    const ordered = chips?.length === 1;
    if (ordered) {
        const order = chips[0].engines;
        const at = (r: MatrixRow) => Math.min(...Object.values(r.cells).flatMap((c) => (c.engineIds ?? []).map((id) => order.indexOf(id)).filter((i) => i >= 0)));
        const usable = (r: MatrixRow) => Object.values(r.cells).some((c) => truth(c).usable);
        rows = rows.map((r) => ({ r, at: at(r), u: usable(r) })).sort((a, b) => Number(b.u) - Number(a.u) || a.at - b.at).map((x) => x.r);
    }
    return { columns: cols.filter((col) => rows.some((r) => r.cells[col.colId])), rows, ordered };
}

/* ── Remember the last filters per tab (this browser only) ── */
export const FILTER_STORE_KEY = 'storytown.models-page.filters';
export type SavedFilters = Partial<Record<MatrixKind, PageFilter>>;

export function loadFilters(): SavedFilters {
    try {
        const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(FILTER_STORE_KEY);
        const v = raw ? JSON.parse(raw) : {};
        return v && typeof v === 'object' ? v as SavedFilters : {};
    } catch (e) {
        console.warn('[models page] saved filters unreadable — starting clean', e);
        return {};
    }
}
export function saveFilters(all: SavedFilters): void {
    try { localStorage.setItem(FILTER_STORE_KEY, JSON.stringify(all)); }
    catch (e) { console.warn('[models page] filters not saved (browser storage refused)', e); }
}
/** A saved filter whose group / chip no longer exists (the app lost that tool) falls back to "every job".
 *  A saved chip id that is now a ROW of a card (the old one-chip-per-row Change it picks: day-to-night …) → that card + row. */
export function validFilter(f: Partial<PageFilter> | undefined, groups: JobGroup[] | undefined): PageFilter {
    const out: PageFilter = { ...NO_FILTER, ...(f ?? {}), status: Array.isArray(f?.status) ? f.status.filter((s) => STATUS_PICKS.some((p) => p.id === s)) : [] };
    const g = groups?.find((x) => x.id === out.group);
    if (!g) { out.group = null; out.chip = null; } else if (!g.chips.some((c) => c.id === out.chip)) {
        const parent = g.chips.find((c) => c.rows?.some((r) => r.id === out.chip));
        out.row = parent ? out.chip : null;
        out.chip = parent?.id ?? null;
    }
    const rows = g?.chips.find((c) => c.id === out.chip)?.rows ?? [];
    if (rows.length < 2 || !rows.some((r) => r.id === out.row)) out.row = null; // one-row card = no sub-line
    return out;
}
