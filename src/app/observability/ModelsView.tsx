'use client';

/* ═══════════════════════════════════════════════════════════════
   ModelsView — the Models tab on /observability as ONE matrix (GRID 4f,
   owner mockup v3 2026-11-07). Rows = models (GRID rows) grouped by maker,
   columns = doors (fal, OpenRouter, Google …) with "key in this browser" / "no key in this browser" (GRID-HONEST)
   from the browser's key bag (providerStore — never process.env).
   A cell = price at the smallest real size (Bridge price door, built on the
   server by lib/observability/model-matrix.ts) + proven / not tested / not
   connected + small limit lines; "—" where the door doesn't sell it.
   Top: summary numbers · kind tabs · tool filter. Click a model name or a
   cell → a detail row: sizes + prices, what this door can't do, last proof,
   rating 1–5, note, ☆ Recommend for <tool>.
   Grades: the SAME model_grades rows + actions as before (per tool + per
   cell "<modelKey>@<colId>", see model-matrix-shape.ts). `ModelsMatrix` is
   PURE render (+ its own view state); `ModelsView` loads and runs actions.
   ═══════════════════════════════════════════════════════════════ */

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { getProviderConfig } from '@/lib/providerStore';
import {
    gradeOf, loadModels, loadStudyShelf, setNote, setRecommended, setScore, type ModelGrade, type ModelsData, type StudyShelfData,
    checkFalNow, loadFalCheck, type FalCheckData,
} from '@/lib/observability/model-grades-actions';
import type { FalDriftLine } from '@/lib/studio-bridge/catalog/fal-drift';
// GRID 5b/5c: TYPES ONLY from the pure catalog file — never '@/lib/studio-bridge' (index) or a door file.
import type { CatalogEntry, StudyShelfRow } from '@/lib/studio-bridge/catalog/fal-catalog';
import {
    KINDS, TOOL_LABEL, cellGradeKey, gradeTool,
    matrixCellTruth, type MatrixCell, type MatrixKind, type MatrixKindView, type MatrixRow,
} from '@/lib/observability/model-matrix-shape';
import type { Job } from '@/lib/capability-map';
// GRID-HONEST: every cell's words come from cellTruth (via matrixCellTruth) — the SAME rule the AD, menus and run gate use.
import {
    usd, doorHeaderWord, KEY_TOOLTIP, GPU_GROUP, GPU_PRICE_LABEL, GPU_NOT_CONNECTED,
    type CellTruth, type PriceUnit, type TruthContext,
} from '@/lib/studio-bridge/cell-truth';
import { probeComfyReachableNow } from '@/lib/studio-bridge/comfy-reachability';
import { buildKeyBag, resolveKey } from '@/lib/ai/key-bag';
import { LoadingLine } from '@/components/ui/loading-line';
import { Input } from '@/components/ui/input';
// models-page-filters (owner GO 2026-12-11): Job × status × Only my keys × search, remembered per tab.
import {
    STATUS_PICKS, CLOSING_SOON_DAYS, closingSoon, filterView, loadFilters, pickedChips, saveFilters, validFilter,
    type PageFilter, type SavedFilters, type StatusPick,
} from '@/lib/observability/model-page-filter';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-11-06' → '6 Nov' (no time zone shift: the date is a plain day). */
export function shortDay(d: string): string {
    const [, m, day] = d.split('-').map(Number);
    return `${day} ${MONTHS[(m ?? 1) - 1]}`;
}

/** The ONE $ format lives in studio-bridge/cell-truth — never "Free": a GPU cell says "your GPU time". */
export { usd };
const UNIT: Record<PriceUnit, string> = { s: '/s', picture: '/picture', run: '/run', '1k chars': '/1k chars' };

/** Closing within this many days counts as "closing soon" (ONE copy: model-page-filter). */
export { CLOSING_SOON_DAYS };

/** Which doors the user holds a key for — from the browser key bag (providerStore). colId = config field. */
export type HeldKeys = Record<string, boolean>;
export function heldKeysFromConfig(cfg: Record<string, unknown>): HeldKeys {
    const out: HeldKeys = {};
    for (const [k, v] of Object.entries(cfg)) out[k] = typeof v === 'string' ? v.trim().length > 0 : v === true;
    return out;
}

/** The ★ pick for a tool: the grade row of that tool with recommended on (one per tool — the server clears the rest). */
export function pickFor(grades: ModelGrade[], tool: string): ModelGrade | undefined {
    return grades.find((g) => g.tool === tool && g.recommended);
}

export interface ModelsMatrixProps {
    data: ModelsData;
    held: HeldKeys;
    /** The ComfyUI health check answered just now (probeComfyReachableNow). Default false = "GPU not connected". */
    gpuReachable?: boolean;
    busy?: boolean;
    today?: string;
    initialKind?: MatrixKind | 'study';
    initialTool?: Job | null;
    /** Open detail: rowId + colId. */
    initialOpen?: { rowId: string; colId: string } | null;
    /** Start filters per tab (tests); default = the ones this browser remembered. */
    initialFilters?: SavedFilters;
    onScore: (tool: string, gradeKey: string, score: number | null) => void;
    onNote: (tool: string, gradeKey: string, note: string) => void;
    onRecommend: (tool: string, gradeKey: string, on: boolean) => void;
    /** GRID 5b "To study" shelf (own request). undefined/null = still loading. */
    study?: StudyShelfData | null;
    /** grid-locks: the last weekly fal check (own request). undefined = still loading. */
    falCheck?: FalCheckData | null;
    falCheckError?: string | null;
    falBusy?: boolean;
    onCheckFal?: () => void;
}

/** The fal check's lines that belong to this cell (by manifest id — identity by id). */
const falLinesFor = (c: MatrixCell, lines: FalDriftLine[]) => lines.filter((l) => l.manifestIds.some((m) => (c.manifestIds ?? [c.manifestId]).includes(m)));
const whenWords = (iso: string) => `${shortDay(iso.slice(0, 10))} ${iso.slice(11, 16)} UTC`;

/** "fal changes waiting" line: last check time, couldn't-check reason, the lines no grid cell shows, and the button. */
function FalCheckLine({ falCheck, error, busy, onCheckFal, offGrid }: { falCheck?: FalCheckData | null; error?: string | null; busy?: boolean; onCheckFal?: () => void; offGrid: FalDriftLine[] }) {
    const r = falCheck?.report;
    return (
        <div className="mx-quiet" data-fal-check>
            {error ? <span className="mx-ex--w">couldn&apos;t read the fal check ({error})</span>
                : falCheck === undefined ? 'reading the last fal check…'
                : !r ? 'fal not checked yet (weekly, Mondays 07:00 UTC)'
                : r.ok ? <>fal checked {whenWords(r.checkedAt)} ({r.by === 'cron' ? 'weekly' : 'by you'}) · {r.endpoints} endpoints · {r.lines.length} changes · prices compared {r.prices.filter((p) => p.state !== 'not-checked').length}, price not checked {r.prices.filter((p) => p.state === 'not-checked').length} (fal gives no single price in words)</>
                : <span className="mx-ex--w">couldn&apos;t check fal ({r.error}) — tried {whenWords(r.checkedAt)}</span>}
            {onCheckFal && <> · <button type="button" className="mx-link" disabled={busy} onClick={onCheckFal}>{busy ? 'Checking fal… (about 2 minutes)' : 'Check fal now'}</button></>}
            {offGrid.length > 0 && (
                <ul data-fal-offgrid>
                    {offGrid.map((l, i) => <li key={i} className="mx-ex--w">{l.manifestIds.join(', ')} (not on this tab): {l.words}</li>)}
                </ul>
            )}
        </div>
    );
}

/* ── GRID 5b: the "To study" shelf ── every fal model NOT in the app yet. Never a menu
   choice, never a default; no add/promote buttons (a later card). Plain text rows. */
export const STUDY_KIND_LABEL: Record<StudyShelfRow['medium'], string> = { picture: 'Picture', video: 'Video', sound: 'Sound', '3d': '3D' };
/** Which shelf rows a kind tab shows: the To study tab shows all; Finishing has no fal sheet kind. */
const STUDY_FOR_KIND: Record<MatrixKind, StudyShelfRow['medium'][]> = { video: ['video'], pictures: ['picture'], sound: ['sound'], finishing: [] };
export function studyRowsFor(rows: StudyShelfRow[], kind: MatrixKind | 'study'): StudyShelfRow[] {
    if (kind === 'study') return rows;
    const want = STUDY_FOR_KIND[kind];
    return rows.filter((r) => want.includes(r.medium));
}
/** '2026-12-01' or an ISO time → '1 Dec 2026'. */
export function closingDay(iso: string): string {
    const d = iso.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${shortDay(d)} ${d.slice(0, 4)}` : iso;
}

/** GRID 5c: the row's own `door` field words the shelf line — never hard-code "via fal.ai". */
const STUDY_DOOR_LABEL: Record<CatalogEntry['door'], string> = { fal: 'via fal.ai', openrouter: 'via OpenRouter', higgsfield: 'via Higgsfield' };

export interface StudyShelfProps { rows: StudyShelfRow[]; error?: string; loading?: boolean; initialOpen?: boolean }
/** PURE: "To study (N)" — collapsed by default; the error line is always shown (loud, never a silent empty shelf). */
export function StudyShelf({ rows, error, loading, initialOpen = false }: StudyShelfProps) {
    const [open, setOpen] = useState(initialOpen);
    return (
        <section className="mx-study" data-study>
            <button type="button" className="mx-link mx-study-title" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                {open ? '▾' : '▸'} To study ({loading ? '…' : rows.length})
            </button>
            {error && <p className="mx-study-err" data-study-error>{error}</p>}
            {loading && <p className="mx-quiet">Loading fal&apos;s model list…</p>}
            {open && !loading && (
                rows.length === 0
                    ? <p className="mx-quiet">{error ? 'Nothing to show.' : 'Nothing new to study here.'}</p>
                    : (
                        <ul className="mx-study-rows">
                            {rows.map((r) => (
                                <li key={r.endpointId} data-study-row={r.endpointId} title={r.endpointId}>
                                    <span className="mx-study-name">{r.name}</span>
                                    {' · '}{STUDY_KIND_LABEL[r.medium]}
                                    {' · '}{STUDY_DOOR_LABEL[r.door]}{' · '}<span className="mx-st--nt">{r.state}</span>
                                    {r.retiresAt && <>{' · '}<span className="mx-study-closing">closing {closingDay(r.retiresAt)}</span></>}
                                </li>
                            ))}
                        </ul>
                    )
            )}
        </section>
    );
}

/** HeldKeys → cellTruth's key bag (the key fields this browser holds; presence only). */
export function keyBagOf(held: HeldKeys): ReadonlySet<string> {
    return new Set(Object.entries(held).filter(([, v]) => v).map(([k]) => k));
}

const STATUS_CLASS: Record<CellTruth['status'], string> = {
    proven: 'mx-st--ok', 'not-tested': 'mx-st--nt', 'not-connected': 'mx-st--nc', 'needs-key': 'mx-st--nk', 'needs-gpu': 'mx-st--nk', closed: 'mx-st--nc',
};
function statusLine(t: CellTruth) {
    return <span className={`mx-st ${STATUS_CLASS[t.status]}`} data-status={t.status} title={t.reason}><span className="mx-dot" />{t.label}</span>;
}

/** Small limit lines under a cell's price: what this door can't do of the row's jobs + settings it drops. */
function limitText(c: MatrixCell): string {
    return [...c.cantDo.map((j) => `no ${TOOL_LABEL[j]}`), ...c.except.map((e) => `no ${e}`)].join(' · ');
}

/** Groups: API rows by MAKER (rows arrive in the mockup's maker order), then ONE GPU group at the bottom. */
export function groupByMaker(rows: MatrixRow[]): [string, MatrixRow[]][] {
    const m = new Map<string, MatrixRow[]>();
    for (const r of rows.filter((x) => !x.gpu)) { if (!m.has(r.maker)) m.set(r.maker, []); m.get(r.maker)!.push(r); }
    const gpu = rows.filter((x) => x.gpu);
    return [...m.entries(), ...(gpu.length ? [[GPU_GROUP, gpu] as [string, MatrixRow[]]] : [])];
}
/** The first column (in table order) this row is sold on — what a click on the model name opens. */
function firstCol(r: MatrixRow, v: Pick<MatrixKindView, 'columns'>): string {
    return v.columns.find((c) => r.cells[c.colId])?.colId ?? Object.keys(r.cells)[0];
}

/** PURE: the matrix (view state — kind, tool, open detail, open "Older" — lives here). */
export function ModelsMatrix({ data, held, gpuReachable = false, busy, today = new Date().toISOString().slice(0, 10), initialKind = 'video', initialTool = null, initialOpen = null, initialFilters, onScore, onNote, onRecommend, study, falCheck, falCheckError, falBusy, onCheckFal }: ModelsMatrixProps) {
    const [kindId, setKindId] = useState<MatrixKind | 'study'>(initialKind);
    const [tool, setTool] = useState<Job | null>(initialTool);
    const [open, setOpen] = useState<{ rowId: string; colId: string } | null>(initialOpen);
    const [olderOpen, setOlderOpen] = useState<Record<string, boolean>>({});
    const ready = data.gradesReady;
    const grades = data.grades;
    const view: MatrixKindView | undefined = data.matrix.kinds.find((k) => k.kind === kindId);
    const ctx: TruthContext = useMemo(() => ({ keyBag: keyBagOf(held), gpuReachable, today }), [held, gpuReachable, today]);
    const truth = useCallback((c: MatrixCell) => matrixCellTruth(c, ctx), [ctx]);

    // Filters per tab, remembered in this browser (localStorage). A saved tool the app no longer has falls back to all.
    const [saved, setSaved] = useState<SavedFilters>(() => initialFilters ?? loadFilters());
    const groups = view ? data.matrix.jobs?.[view.kind] : undefined;
    const f: PageFilter = validFilter(view ? saved[view.kind] : undefined, groups);
    const setF = (patch: Partial<PageFilter>) => {
        if (!view) return;
        const next = { ...saved, [view.kind]: { ...f, ...patch } };
        setSaved(next);
        if (!initialFilters) saveFilters(next);
        setOpen(null);
    };
    const fv = useMemo(() => (view ? filterView(view, groups, f, truth, ctx) : null), [view, groups, f, truth, ctx]); // eslint-disable-line react-hooks/exhaustive-deps
    const chips = pickedChips(groups, f);
    const offGrid = [...new Set((chips ?? []).flatMap((c) => c.offGrid))];
    // A one-job chip (Make → Picture, Voice, Upscale …) is also the ★ / rating tool.
    useEffect(() => { if (groups && chips?.length === 1 && chips[0].job) setTool(chips[0].job); else if (groups) setTool(null); }, [groups, f.group, f.chip, f.row]); // eslint-disable-line react-hooks/exhaustive-deps

    const sum = useMemo(() => {
        if (!view || !fv) return null;
        const cells = (r: MatrixRow) => Object.values(r.cells).map(truth);
        const toolIds = new Set(view.tools.map((t) => t.gradeTool));
        return {
            models: fv.rows.length,
            providers: fv.columns.length,
            proven: fv.rows.filter((r) => cells(r).some((t) => t.proven)).length,
            notTested: fv.rows.filter((r) => !cells(r).some((t) => t.proven) && cells(r).some((t) => t.status === 'not-tested')).length,
            closing: fv.rows.filter((r) => Object.values(r.cells).some((c) => closingSoon(c, today))).length,
            recommended: grades.filter((g) => g.recommended && toolIds.has(g.tool)).length,
        };
    }, [view, fv, grades, today, truth]);

    const falLines = falCheck?.report?.ok ? falCheck.report.lines : [];
    const falOffGrid = useMemo(() => {
        const all = data.matrix.kinds.flatMap((k) => k.rows.flatMap((r) => Object.values(r.cells)));
        return falLines.filter((l) => !all.some((c) => falLinesFor(c, [l]).length));
    }, [data, falLines]);

    const isPick = (row: MatrixRow, colId: string, j: Job) => pickFor(grades, gradeTool(j))?.modelKey === cellGradeKey(row.modelKey, colId);
    const pickKind = (k: MatrixKind | 'study') => { setKindId(k); setTool(null); setOpen(null); };
    const pickTool = (t: Job | null) => { setTool(t); setOpen(null); };
    const toggle = (rowId: string, colId: string) => setOpen((o) => (o && o.rowId === rowId && o.colId === colId ? null : { rowId, colId }));
    const ncol = (fv?.columns.length ?? 0) + 1;
    const filtered = f.group !== null || f.status.length > 0 || f.mine || f.q.trim() !== '';
    const toggleStatus = (s: StatusPick) => setF({ status: f.status.includes(s) ? f.status.filter((x) => x !== s) : [...f.status, s] });
    const chipBtn = (key: string, label: string, on: boolean, onClick: () => void, extra?: Record<string, string>) => (
        <button key={key} type="button" aria-pressed={on} className={on ? 'mx-tool mx-tool--on' : 'mx-tool'} onClick={onClick} {...extra}>{label}</button>
    );
    const cardChip = groups?.find((g) => g.id === f.group)?.chips.find((c) => c.id === f.chip);
    const rowsOf = cardChip?.rows && cardChip.rows.length > 1 ? cardChip : null;
    const flatJobs = !!groups && (groups.length === 1 || groups.every((g) => g.chips.length === 1));

    return (
        <div className="obs-mx" data-kind={kindId}>
            {sum && view && (
                <div className="mx-sum">
                    <div><b>{sum.models}</b>{view.label.toLowerCase()} models</div>
                    <div><b>{sum.providers}</b>providers</div>
                    <div className="mx-sum--ok"><b>{sum.proven}</b>proven</div>
                    <div className="mx-sum--nt"><b>{sum.notTested}</b>not tested</div>
                    <div className="mx-sum--nt"><b>{sum.closing}</b>closing soon</div>
                    <div className="mx-sum--rec"><b>{sum.recommended}</b>recommended</div>
                    <div><b>{study ? study.toStudy.length : '—'}</b>to study</div>
                    <div className="mx-sum--nt" data-fal-waiting><b>{falCheck?.report?.ok ? falLines.length : '—'}</b>fal changes waiting</div>
                </div>
            )}
            <FalCheckLine falCheck={falCheck} error={falCheckError} busy={falBusy} onCheckFal={onCheckFal} offGrid={falOffGrid} />

            <div className="mx-kinds" role="tablist">
                {KINDS.map((k) => {
                    const n = k.kind === 'study' ? (study ? study.toStudy.length : null) : data.matrix.kinds.find((v) => v.kind === k.kind)?.rows.length ?? 0;
                    return (
                        <button key={k.kind} type="button" role="tab" aria-selected={kindId === k.kind} data-kindtab={k.kind}
                            className={kindId === k.kind ? 'mx-kind mx-kind--on' : 'mx-kind'} onClick={() => pickKind(k.kind)}>
                            {k.label}<i>{n ?? '—'}</i>
                        </button>
                    );
                })}
            </div>

            {kindId === 'study' && <StudyShelf rows={study?.toStudy ?? []} error={study?.toStudyError} loading={!study} initialOpen />}

            {view && (
                <>
                    {groups ? (
                        <div className="mx-tools mx-jobs" data-jobs>
                            <span className="mx-lbl">Job</span>
                            {chipBtn('all', 'All', f.group === null, () => setF({ group: null, chip: null, row: null }))}
                            {groups.map((g) => {
                                const chipOf = (c: (typeof g.chips)[number]) => chipBtn(c.id, c.label, f.group === g.id && f.chip === c.id,
                                    () => setF(f.group === g.id && f.chip === c.id && f.row === null ? { group: g.id, chip: null, row: null } : { group: g.id, chip: c.id, row: null }),
                                    { 'data-chip': c.id, ...(c.job ? { 'data-tool': c.job } : {}) });
                                if (flatJobs || g.chips.length === 1) return g.chips.length === 1 && !flatJobs
                                    ? chipBtn(g.id, g.label, f.group === g.id, () => setF({ group: g.id, chip: g.chips[0].id, row: null }), { 'data-group': g.id, 'data-chip': g.chips[0].id, ...(g.chips[0].job ? { 'data-tool': g.chips[0].job } : {}) })
                                    : <Fragment key={g.id}>{g.chips.map(chipOf)}</Fragment>;
                                const on = f.group === g.id;
                                return (
                                    <Fragment key={g.id}>
                                        {chipBtn(g.id, `${g.label} ${on ? '▾' : '▸'}`, on && f.chip === null, () => setF({ group: g.id, chip: null, row: null }), { 'data-group': g.id })}
                                        {on && <span className="mx-sub">{g.chips.map(chipOf)}</span>}
                                    </Fragment>
                                );
                            })}
                        </div>
                    ) : (
                    <div className="mx-tools">
                        <span className="mx-lbl">Tool</span>
                        <button type="button" className={tool === null ? 'mx-tool mx-tool--on' : 'mx-tool'} aria-pressed={tool === null} onClick={() => pickTool(null)}>All tools</button>
                        {view.tools.map((t) => (
                            <button key={t.job} type="button" data-tool={t.job} aria-pressed={tool === t.job}
                                className={tool === t.job ? 'mx-tool mx-tool--on' : 'mx-tool'} onClick={() => pickTool(t.job)}>
                                {t.label}
                            </button>
                        ))}
                        {tool && <span className="mx-hint">greyed = can&apos;t do {TOOL_LABEL[tool]} there · click a cell to set ★</span>}
                    </div>
                    )}
                    <div className="mx-tools mx-filt" data-filters>
                        {/* change-chips-both (owner GO 2026-12-11): a picked Change it card with 2+ clip-menu rows → its rows here,
                            at the head of the Show row (the 15" header stays two rows). */}
                        {rowsOf && (
                            <span className="mx-sub mx-rows" data-rows>
                                {chipBtn('row-all', `All ${rowsOf.label}`, f.row === null, () => setF({ row: null }), { 'data-row': '' })}
                                {rowsOf.rows!.map((r) => chipBtn(`row-${r.id}`, r.label, f.row === r.id, () => setF({ row: f.row === r.id ? null : r.id }), { 'data-row': r.id }))}
                                <span className="mx-sep" />
                            </span>
                        )}
                        <span className="mx-lbl">Show</span>
                        {STATUS_PICKS.map((s) => chipBtn(s.id, s.label, f.status.includes(s.id), () => toggleStatus(s.id), { 'data-status-pick': s.id }))}
                        <span className="mx-sep" />
                        {chipBtn('mine', 'Only my keys', f.mine, () => setF({ mine: !f.mine }), { 'data-mine': '', title: KEY_TOOLTIP })}
                        <Input className="obs-field mx-search" type="search" placeholder="Search model or maker" aria-label="Search model or maker"
                            value={f.q} onChange={(e) => setF({ q: e.target.value })} data-search />
                        {groups && tool && <span className="mx-hint">click a cell to rate it for {TOOL_LABEL[tool]} · greyed = can&apos;t do {TOOL_LABEL[tool]} there</span>}
                        {filtered && <button type="button" className="mx-link" data-clear onClick={() => setF({ group: null, chip: null, row: null, status: [], mine: false, q: '' })}>Clear</button>}
                    </div>
                    {offGrid.length > 0 && <p className="mx-quiet" data-off-grid>Also on this card, not on this tab: {offGrid.join(' · ')}</p>}
                    {!ready && <p className="mx-quiet">Scores switch on after migration 023 is run.{data.gradesError ? ` ${data.gradesError}` : ''}</p>}

                    <div className="mx-wrap">
                    <table className="mx">
                        <thead>
                            <tr>
                                <th className="mx-mh">Model</th>
                                {fv!.columns.map((c) => {
                                    const word = doorHeaderWord(c.local, c.keyField, ctx);
                                    const ok = c.local ? gpuReachable : ctx.keyBag.has(c.keyField);
                                    return (
                                        <th key={c.colId} data-col={c.colId} title={c.local ? (ok ? 'Your GPU answered just now' : `${GPU_NOT_CONNECTED} — start the GPU machine, or check its address in Settings → Keys`) : KEY_TOOLTIP}>
                                            <span className="mx-pn">{c.name}</span>
                                            <span className={ok ? 'mx-ky mx-ky--y' : 'mx-ky'}>{word}</span>
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {fv!.rows.length === 0 && (
                                <tr className="mx-none-row" data-nothing><td colSpan={ncol}>Nothing matches these filters.{filtered && <> <button type="button" className="mx-link" onClick={() => setF({ group: null, chip: null, row: null, status: [], mine: false, q: '' })}>Clear</button></>}</td></tr>
                            )}
                            {/* One tool chip → that tool's menu order, no maker groups; else maker groups + "Older". */}
                            {(fv!.ordered ? [['', fv!.rows] as [string, MatrixRow[]]] : groupByMaker(fv!.rows)).map(([maker, rows]) => {
                                const older = maker ? rows.filter((r) => r.older) : [];
                                const shown = rows.filter((r) => !maker || !r.older || olderOpen[maker]);
                                return (
                                    <Fragment key={maker || 'menu-order'}>
                                        {maker && <tr className="mx-grp"><td colSpan={ncol}>{maker}</td></tr>}
                                        {shown.map((r) => {
                                            const rowDim = !!tool && !r.jobs.includes(tool);
                                            const openCell = open?.rowId === r.rowId ? r.cells[open.colId] : undefined;
                                            return (
                                                <Fragment key={r.rowId}>
                                                    <tr className={rowDim ? 'mx-row mx-row--dim' : 'mx-row'} data-row={r.rowId}>
                                                        <td>
                                                            <button type="button" className="mx-mn" onClick={() => toggle(r.rowId, firstCol(r, fv!))}>{r.name}</button>
                                                            <span className="mx-does">
                                                                {r.jobs.map((j, i) => (
                                                                    <Fragment key={j}>{i > 0 && ' · '}{j === tool ? <b>{TOOL_LABEL[j]}</b> : TOOL_LABEL[j]}</Fragment>
                                                                ))}
                                                            </span>
                                                        </td>
                                                        {fv!.columns.map((col) => {
                                                            const c = r.cells[col.colId];
                                                            if (!c) return <td key={col.colId} data-cell={`${r.rowId}|${col.colId}`}><span className="mx-none">—</span></td>;
                                                            const cant = !!tool && !c.jobs.includes(tool);
                                                            const stars = ready ? (tool ? [tool] : c.jobs).filter((j) => isPick(r, col.colId, j)) : [];
                                                            const limits = limitText(c);
                                                            const isOpen = open?.rowId === r.rowId && open.colId === col.colId;
                                                            const t = truth(c);
                                                            const sizeLabel = c.priceSizeLabels[0];
                                                            const drift = falLinesFor(c, falLines);
                                                            return (
                                                                <td key={col.colId} data-cell={`${r.rowId}|${col.colId}`} data-usable={t.usable ? 'yes' : 'no'} className={cant ? 'mx-td--dim' : undefined}>
                                                                    <button type="button" className={isOpen ? 'mx-cell mx-cell--open' : 'mx-cell'} title={sizeLabel ? `Price at the smallest size: ${sizeLabel}` : undefined} onClick={() => toggle(r.rowId, col.colId)}>
                                                                        <span className="mx-pr" data-price>{t.priceLabel}</span>
                                                                        {statusLine(t)}
                                                                        {c.sender === 'aisdk' && <span className="mx-ex" data-sender="aisdk" title="This call sends through the Vercel AI SDK, not this manifest's own fetch.">AI SDK</span>}
                                                                        {limits && <span className="mx-ex">{limits}</span>}
                                                                        {c.closesOn && t.status !== 'closed' && <span className="mx-ex mx-ex--w">closes {shortDay(c.closesOn)}</span>}
                                                                        {drift.length > 0 && <span className="mx-ex mx-ex--w" data-fal-drift title={drift.map((l) => `${l.endpoint}: ${l.words}`).join('\n')}>{drift[0].words}{drift.length > 1 ? ` (+${drift.length - 1} more fal changes)` : ''}</span>}
                                                                        {stars.length > 0 && <span className="mx-rec">★ {stars.map((j) => TOOL_LABEL[j]).join(', ')}</span>}
                                                                    </button>
                                                                </td>
                                                            );
                                                        })}
                                                    </tr>
                                                    {open && openCell && (
                                                        <Detail
                                                            row={r} cell={openCell} truth={truth(openCell)} colName={fv!.columns.find((c) => c.colId === open.colId)?.name ?? open.colId}
                                                            tool={tool && openCell.jobs.includes(tool) ? tool : openCell.jobs[0]}
                                                            grades={grades} ready={ready} busy={busy} ncol={ncol} falLines={falLinesFor(openCell, falLines)}
                                                            onScore={onScore} onNote={onNote} onRecommend={onRecommend}
                                                        />
                                                    )}
                                                </Fragment>
                                            );
                                        })}
                                        {older.length > 0 && (
                                            <tr className="mx-older">
                                                <td colSpan={ncol}>
                                                    <button type="button" className="mx-link" aria-expanded={!!olderOpen[maker]} onClick={() => setOlderOpen((o) => ({ ...o, [maker]: !o[maker] }))}>
                                                        Older ({older.length}) {olderOpen[maker] ? '▴' : '▾'}
                                                    </button>
                                                    {!olderOpen[maker] && <span>&nbsp; {older.map((r) => r.name).join(' · ')}</span>}
                                                </td>
                                            </tr>
                                        )}
                                    </Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                    </div>

                    <div className="mx-leg">
                        <span className="mx-st--ok">● proven by a real run</span>
                        <span className="mx-st--nt">○ not tested yet</span>
                        <span>● not connected yet</span>
                        <span title={KEY_TOOLTIP}>add your key = the key is not in this browser</span>
                        <span>— not sold there</span>
                        <span className="mx-leg--rec">★ your pick for that tool</span>
                        <span className="mx-leg--act">blue = click to filter</span>
                        <span>prices at the smallest size · {GPU_PRICE_LABEL} = runs on your own GPU</span>
                    </div>

                    <StudyShelf key={kindId} rows={studyRowsFor(study?.toStudy ?? [], kindId)} error={study?.toStudyError} loading={!study} />
                </>
            )}
        </div>
    );
}

interface DetailProps {
    row: MatrixRow; cell: MatrixCell; truth: CellTruth; colName: string; tool: Job; grades: ModelGrade[]; ready: boolean; busy?: boolean; ncol: number; falLines?: FalDriftLine[];
    onScore: ModelsMatrixProps['onScore']; onNote: ModelsMatrixProps['onNote']; onRecommend: ModelsMatrixProps['onRecommend'];
}

/** The detail row under a model: one door's sizes + prices, limits, last proof, and the grade controls (per tool + cell). */
function Detail({ row, cell, truth, colName, tool, grades, ready, busy, ncol, onScore, onNote, onRecommend, falLines = [] }: DetailProps) {
    const gTool = gradeTool(tool);
    const key = cellGradeKey(row.modelKey, cell.colId);
    const g = gradeOf(grades, gTool, key);
    const isRec = !!g?.recommended;
    const many = cell.modelIds.length > 1;
    const cant = [...cell.cantDo.map((j) => TOOL_LABEL[j]), ...cell.except];
    const sizeLabel = cell.priceSizeLabels[0];
    return (
        <tr className="mx-det" data-detail={`${row.rowId}|${cell.colId}`}>
            <td colSpan={ncol}>
                <div className="mx-dg">
                    <div>
                        <h5>{row.name} via {colName} — sizes and real price</h5>
                        <p className="mx-proof" data-truth={truth.status}>{truth.reason}</p>
                        {cell.local ? <p className="mx-proof">{GPU_PRICE_LABEL} — no per-run charge from StoryTown; your machine or rented GPU pays.</p> : (<>
                        {sizeLabel && <p className="mx-proof" data-price-size>Grid price is at the smallest size: {sizeLabel}</p>}
                        {cell.sizes.some((s) => s.perUnit != null && s.perUnit > 0) ? (
                            <div className="mx-sz">
                                {cell.sizes.map((s, i) => (
                                    <Fragment key={`${s.modelId}|${s.size}|${i}`}>
                                        <span>{many ? `${s.modelId} · ` : ''}{s.label ?? (s.listed ? 'listed price' : 'any size')}</span>
                                        <span>{s.perUnit != null && s.perUnit > 0 ? `${usd(s.perUnit)} ${UNIT[s.unit]}` : 'no price'}</span>
                                        <span>{s.unit === 's' && s.example != null && s.example > 0 ? `8 s ≈ ${usd(s.example)}` : ''}</span>
                                    </Fragment>
                                ))}
                            </div>
                        ) : <p className="mx-proof">No price yet.</p>}
                        </>)}
                        {cell.ladder.length > 0 && (<>
                            <h5 className="mx-h5gap">Draft → biggest</h5>
                            {cell.ladder.map((l, i) => <p key={i} className="mx-proof" data-ladder>{l}</p>)}
                        </>)}
                        {cell.upscaleMax && <p className="mx-proof" data-upscale-max>Upscales up to {cell.upscaleMax}</p>}
                        <h5 className="mx-h5gap">Can&apos;t do here</h5>
                        <p className="mx-proof">{cant.length ? cant.join(' · ') : 'Nothing missing'}</p>
                    </div>
                    <div>
                        <h5>Last proof</h5>
                        <p className="mx-proof">
                            {cell.lastProof ? (
                                <>
                                    <b>Proven {shortDay(cell.lastProof.date)}</b>{cell.lastProof.pixels ? ` · ${cell.lastProof.pixels}` : ''}<br />
                                    {cell.lastProof.result}<br />
                                    <span className="mx-dim2">quoted vs billed: not recorded</span>
                                </>
                            ) : truth.proven ? 'Proven — no run on file for this door yet'
                                : truth.status === 'not-connected' ? 'Not connected yet' : 'Not tested yet'}
                        </p>
                        {cell.fitsToShot && <p className="mx-proof mx-ex--w" data-fits-to-shot>{cell.fitsToShot}</p>}
                        {cell.closesOn && <p className="mx-proof mx-ex--w">{truth.status === 'closed' ? 'The maker retired it' : 'The maker closes it'} on {shortDay(cell.closesOn)}.{cell.closesNote ? ` ${cell.closesNote}` : ''}</p>}
                        {falLines.length > 0 && (<>
                            <h5 className="mx-h5gap">fal says (weekly check)</h5>
                            {falLines.map((l, i) => <p key={i} className="mx-proof mx-ex--w" data-fal-drift-detail>{l.endpoint}: {l.words}</p>)}
                        </>)}
                    </div>
                    <div>
                        <h5>Your rating · {TOOL_LABEL[tool]}</h5>
                        {!ready ? <p className="mx-quiet">Scores switch on after migration 023 is run.</p> : (
                            <>
                                <div className="mx-rate" aria-label="Score">
                                    {[1, 2, 3, 4, 5].map((n) => (
                                        <button key={n} type="button" disabled={busy} aria-pressed={!!g?.score && n <= g.score}
                                            className={g?.score && n <= g.score ? 'mx-sq mx-sq--on' : 'mx-sq'}
                                            onClick={() => onScore(gTool, key, g?.score === n ? null : n)}>{n}</button>
                                    ))}
                                </div>
                                <input
                                    key={`${key}:${gTool}:${g?.note ?? ''}`}
                                    className="mx-fld"
                                    placeholder="Note — what it's good at, what to watch"
                                    defaultValue={g?.note ?? ''}
                                    disabled={busy}
                                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                    onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== (g?.note ?? '')) onNote(gTool, key, v); }}
                                />
                                <button type="button" disabled={busy} aria-pressed={isRec}
                                    className={isRec ? 'mx-recb mx-recb--on' : 'mx-recb'}
                                    onClick={() => onRecommend(gTool, key, !isRec)}>
                                    {isRec ? `★ Recommended for ${TOOL_LABEL[tool]}` : `☆ Recommend for ${TOOL_LABEL[tool]}`}
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </td>
        </tr>
    );
}

/** The tab: loads once, then every action re-loads through the actions module. */
export function ModelsView() {
    const [data, setData] = useState<ModelsData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [held, setHeld] = useState<HeldKeys>({});
    const [gpuReachable, setGpuReachable] = useState(false);
    const [study, setStudy] = useState<StudyShelfData | null>(null);
    const [falCheck, setFalCheck] = useState<FalCheckData | undefined>(undefined);
    const [falCheckError, setFalCheckError] = useState<string | null>(null);
    const [falBusy, setFalBusy] = useState(false);

    useEffect(() => {
        let live = true;
        const cfg = { ...getProviderConfig() } as Record<string, unknown>;
        setHeld(heldKeysFromConfig(cfg));
        // GRID-HONEST: "GPU connected" only when the ComfyUI health check answers NOW (default: not connected).
        const comfy = resolveKey(buildKeyBag(cfg as Record<string, string | undefined>), 'COMFYUI_URL');
        probeComfyReachableNow(comfy).then((ok) => { if (live) setGpuReachable(ok); });
        loadModels().then((d) => { if (live) setData(d); }, (e: unknown) => { if (live) setError(e instanceof Error ? e.message : String(e)); });
        // GRID 5b: the shelf is its own request (never slows the matrix); a failure is shown as the shelf's error line.
        loadStudyShelf().then((s) => { if (live) setStudy(s); },
            (e: unknown) => { if (live) setStudy({ toStudy: [], toStudyError: e instanceof Error ? e.message : String(e) }); });
        loadFalCheck().then((f) => { if (live) setFalCheck(f); }, (e: unknown) => { if (live) setFalCheckError(e instanceof Error ? e.message : String(e)); });
        return () => { live = false; };
    }, []);

    const checkFal = useCallback(async () => {
        setFalBusy(true);
        setFalCheckError(null);
        try { setFalCheck(await checkFalNow()); }
        catch (e) { setFalCheckError(e instanceof Error ? e.message : String(e)); } // shown word for word
        finally { setFalBusy(false); }
    }, []);

    const run = useCallback(async (act: () => Promise<ModelsData>) => {
        setBusy(true);
        setError(null);
        try {
            setData(await act());
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e)); // shown word for word, never swallowed
        } finally {
            setBusy(false);
        }
    }, []);

    return (
        <div>
            {error && <p className="mb-3 text-[13px] text-[#f3a3a3]">{error}</p>}
            {!data && !error && <p className="text-[13px] text-muted-foreground"><LoadingLine /></p>}
            {data && (
                <ModelsMatrix
                    data={data}
                    held={held}
                    gpuReachable={gpuReachable}
                    busy={busy}
                    onScore={(tool, key, s) => run(() => setScore(tool, key, s))}
                    onNote={(tool, key, n) => run(() => setNote(tool, key, n))}
                    onRecommend={(tool, key, on) => run(() => setRecommended(tool, key, on))}
                    study={study}
                    falCheck={falCheck}
                    falCheckError={falCheckError}
                    falBusy={falBusy}
                    onCheckFal={checkFal}
                />
            )}
        </div>
    );
}
