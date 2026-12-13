/* ═══════════════════════════════════════════════════════════════
   model-matrix — the Models tab as ONE matrix (GRID 4f, t_b89fa897).
   PURE + SERVER-side (reads GRID + the registry; the browser gets JSON —
   importing this into a client file would ship the whole registry).

   Rows = GRID rows (studio-bridge/grid.ts — THE one list), grouped by the
   MAKER that made the model (studio-bridge/model-maker `makerOf`, GRID-HONEST
   item 5); rows whose every door is the director's GPU are flagged `gpu` and
   live in their own group at the bottom. Columns = doors (one per key).
   A cell carries FACTS only (studio-bridge/cell-price `cellFacts`: proof on
   file, wired, GPU, key field, closing date, THE Bridge price). The page asks
   `cellTruth(facts, ctx)` in the browser with ITS key bag and the live GPU
   answer — the same rule the AD, the menus and the run gate use. Nothing on
   this server decides "proven / needs key / free".
   Kinds: Video · Pictures · Sound · Finishing (+ To study, empty for now).
   A row shows under every kind it has a job in.

   Grades (model_grades, migration 023 — the SAME table the old per-tool
   tab used; no second store): tool = `gradeTool(job)` (the old tab's
   capability id where one exists, so old rows still read), modelKey =
   `cellGradeKey(modelKey, colId)` = "<modelKey>@<colId>" (per cell: model +
   door). A plain "<modelKey>" row is an OLD per-model grade (pre-4f).
   ═══════════════════════════════════════════════════════════════ */

import { getProviderById } from '@/lib/studio-bridge/registry';
import { proofsFor } from '@/lib/studio-bridge/proofs';
import { GRID, type GridCell, type GridJob, type GridRow } from '@/lib/studio-bridge/grid';
import { cellFacts, cellPrice, declaredSizes, priceThroughBridge, EXAMPLE_SECONDS, VIDEO_JOBS, PICTURE_JOBS } from '@/lib/studio-bridge/cell-price';
import { isGpuCell } from '@/lib/studio-bridge/cell-facts';
import { keyFieldOf } from '@/lib/studio-bridge/cell-truth';
import { makerOf, compareMakers } from '@/lib/studio-bridge/model-maker';
import { modelKeyOf } from '@/lib/observability/model-grid';
import { buildPageJobs } from '@/lib/observability/model-page-jobs';
import { pixelSize, sizeText } from '@/lib/studio-bridge/pixel-table';
import { videoLadder, ladderWords, upscaleMaxShortEdgeOf, shortEdgeSize, pxWords, MAKING_JOBS } from '@/lib/studio-bridge/upres-ladder';
import {
    KIND_JOBS, KINDS, TOOL_LABEL, cellGradeKey, gradeTool,
    type MatrixCell, type MatrixColumn, type MatrixKind, type MatrixKindView, type MatrixRow, type MatrixSize, type ModelMatrix,
} from '@/lib/observability/model-matrix-shape';

export * from '@/lib/observability/model-matrix-shape';
/** The Bridge price door + the example length live in studio-bridge/cell-price.ts (ONE copy). */
export { priceThroughBridge, EXAMPLE_SECONDS, keyFieldOf };

/** Column label: fal.ai → 'fal' (the old tab's word), everyone else by their own name. */
const colLabel = (doorName: string) => (doorName === 'fal.ai' ? 'fal' : doorName);

/** Real pixels for a door size (pixel-table, the ONE size list) — never the door's '720p' word.
 *  A declared size with no known pixels says 'exact size shown after the first take'; no declared size + no pixels = null. */
export function pixelLabel(manifestId: string, modelId: string, setting: string | undefined): string | null {
    if (setting == null && !pixelSize(manifestId, modelId, undefined, '16:9')) return null;
    return sizeText(manifestId, modelId, setting, '16:9');
}

/** A one-example price (ModelSpec.priceAt, e.g. fal GPT Image "1024×1024 · …") says what it is quoted at, not the size row. */
const priceAtOf = (m: ReturnType<typeof getProviderById>, modelId: string) => m?.models.find((x) => x.id === modelId)?.priceAt ?? null;

/** The job a cell is priced as on this kind: its first job of the kind. */
const kindJobOf = (c: GridCell, kindJobs: Set<GridJob>): GridJob | undefined => c.jobs.find((j) => kindJobs.has(j));

function buildCell(cells: GridCell[], kindJobs: Set<GridJob>, rowJobs: GridJob[], colId: string): MatrixCell {
    const first = cells[0];
    const manifest = getProviderById(first.door.manifestId);
    const jobs = [...new Set(cells.flatMap((c) => c.jobs).filter((j) => kindJobs.has(j)))];
    const declared = declaredSizes(cells, kindJobs);
    const local = cells.some(isGpuCell);

    // Detail: every size with its real price, per door model (a door may sell one model as several ids — Kling O3 Edit).
    const sizes: MatrixSize[] = [];
    for (const c of cells) {
        const job = kindJobOf(c, kindJobs);
        if (!job) continue;
        for (const s of declared.length ? declared : [undefined]) {
            const total = priceThroughBridge(manifest, c.doorModelId, job, s);
            const video = VIDEO_JOBS.has(job);
            sizes.push({
                modelId: c.doorModelId,
                size: s ?? null,
                label: priceAtOf(manifest, c.doorModelId) ?? pixelLabel(c.door.manifestId, c.doorModelId, s),
                perUnit: total == null ? null : video ? +(total / EXAMPLE_SECONDS).toFixed(4) : total,
                example: total,
                unit: video ? 's' : PICTURE_JOBS.has(job) ? 'picture' : 'run',
            });
        }
        // No exact estimate at any size: the door's LISTED price (cell-price's own fallback), marked listed.
        const p = cellPrice(c, job);
        if (p.priceListed) sizes.push({ modelId: c.doorModelId, size: null, label: pixelLabel(c.door.manifestId, c.doorModelId, undefined), perUnit: p.price, example: p.price, unit: 'run', listed: true });
    }

    const facts = cells.map((c) => cellFacts(c, kindJobOf(c, kindJobs)));
    const priceSizeLabels = cells.map((c) => {
        const job = kindJobOf(c, kindJobs);
        const p = job ? cellPrice(c, job) : null;
        return p && p.price != null && !p.priceListed ? priceAtOf(manifest, c.doorModelId) ?? pixelLabel(c.door.manifestId, c.doorModelId, p.size ?? undefined) : null;
    });
    const proofs = cells.flatMap((c) => proofsFor(c.door.manifestId, c.doorModelId)).sort((a, b) => b.date.localeCompare(a.date));
    const proof = proofs[0];
    const retiring = facts.map((f) => f.closesOn).filter((d): d is string => !!d).sort()[0] ?? null;
    const senders = new Set(cells.map((c) => c.sender));
    const sender: MatrixCell['sender'] = senders.size > 1 ? 'mixed' : senders.has('aisdk') ? 'aisdk' : 'native';

    return {
        colId,
        manifestId: first.door.manifestId,
        manifestIds: [...new Set(cells.map((c) => c.door.manifestId))],
        modelIds: [...new Set(cells.map((c) => c.doorModelId))],
        engineIds: [...new Set(cells.map((c) => `${c.door.manifestId}|${c.doorModelId}`))],
        jobs,
        cantDo: rowJobs.filter((j) => !jobs.includes(j)),
        except: [...new Set(cells.flatMap((c) => c.except))],
        facts,
        priceSizeLabels,
        sizes,
        lastProof: proof ? { date: proof.date, pixels: proof.pixels ?? null, result: proof.result } : null,
        closesOn: retiring,
        closesNote: cells.find((c) => c.retiringNote)?.retiringNote ?? null,
        fitsToShot: cells.find((c) => c.fitsToShot)?.fitsToShot ?? null,
        routedOnly: cells.every((c) => !!c.routedOnly),
        local,
        sender,
        // UPRES LADDER: the SAME reader the Muybridge Finish row uses (upres-ladder.ts) — never a hand list here.
        ladder: [...new Set(cells.filter((c) => c.jobs.some((j) => MAKING_JOBS.has(j))).map((c) => c.doorModelId))]
            .map((m, _i, all) => `${all.length > 1 ? `${m} · ` : ''}${ladderWords(videoLadder(first.door.manifestId, m))}`),
        upscaleMax: cells.some((c) => c.jobs.includes('upscale-video'))
            ? (() => { const s = shortEdgeSize('16:9', Math.max(...cells.filter((c) => c.jobs.includes('upscale-video')).map(upscaleMaxShortEdgeOf))); return pxWords(s.w, s.h); })()
            : null,
    };
}

/** Family + version of a name: "Kling v2.6 Pro" → { family: 'kling pro', version: 2.6 }. No number → null. */
export function familyOf(name: string): { family: string; version: number } | null {
    const l = name.toLowerCase();
    const m = l.match(/(?:^|[\s\-.])v?(\d+(?:\.\d+)?)(?=$|[\s·])/);
    if (!m) return null;
    const family = l.replace(m[0], ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    return family ? { family, version: Number(m[1]) } : null;
}

/** Rows superseded inside their maker: same family name, a newer MAJOR version present in this kind
 *  (Kling 3.0 / v2.6 under Kling 4.0 — but Seedance 2.0 stays beside 2.5, Veo 3 beside 3.1), and the
 *  newer one does every job the older one does here. Best-effort until the grid carries a
 *  maker-declared "older" field (NEED, see MAP.md). */
function olderRowIds(rows: MatrixRow[]): Set<string> {
    const out = new Set<string>();
    for (const r of rows) {
        const f = familyOf(r.name);
        if (!f) continue;
        const newer = rows.find((o) => o !== r && o.maker === r.maker && o.gpu === r.gpu && (() => {
            const g = familyOf(o.name);
            return !!g && g.family === f.family && Math.floor(g.version) > Math.floor(f.version) && r.jobs.every((j) => o.jobs.includes(j));
        })());
        if (newer) out.add(r.rowId);
    }
    return out;
}

/** Build one kind's view from rows (pure — tests pass their own rows). Closing is judged in the browser by cellTruth. */
export function buildKindView(kind: MatrixKind, grid: readonly GridRow[]): MatrixKindView {
    const kindJobs = new Set<GridJob>(KIND_JOBS[kind]);
    const rows: MatrixRow[] = [];
    const cols = new Map<string, MatrixColumn>();

    for (const row of grid) {
        const kCells = row.cells.filter((c) => c.jobs.some((j) => kindJobs.has(j)));
        if (!kCells.length) continue;
        const rowJobs = KIND_JOBS[kind].filter((j) => kCells.some((c) => c.jobs.includes(j)));
        const byCol = new Map<string, GridCell[]>();
        for (const c of kCells) {
            const colId = keyFieldOf(c.door.keyField);
            if (!byCol.has(colId)) byCol.set(colId, []);
            byCol.get(colId)!.push(c);
            if (!cols.has(colId)) cols.set(colId, { colId, name: colLabel(c.door.doorName), keyField: colId, local: isGpuCell(c) });
        }
        const cells: Record<string, MatrixCell> = {};
        for (const [colId, cs] of byCol) cells[colId] = buildCell(cs, kindJobs, rowJobs, colId);
        rows.push({
            rowId: row.rowId, modelKey: modelKeyOf(row.name), name: row.name, maker: makerOf(row.name, row.maker), jobs: rowJobs, cells,
            gpu: kCells.every(isGpuCell), older: false,
        });
    }

    const older = olderRowIds(rows);
    for (const r of rows) r.older = older.has(r.rowId);

    // API makers in the mockup's order (ByteDance, Google, Kling, MiniMax, Runway, LTX, BFL …), the GPU rows last.
    rows.sort((a, b) => Number(a.gpu) - Number(b.gpu) || compareMakers(a.maker, b.maker) || a.name.localeCompare(b.name));
    // Columns: API doors by most models first (the busy doors lead), then A→Z; the GPU column always last.
    const count = (id: string) => rows.filter((r) => r.cells[id]).length;
    const columns = [...cols.values()].sort((a, b) => Number(a.local) - Number(b.local) || count(b.colId) - count(a.colId) || a.name.localeCompare(b.name));

    return {
        kind,
        label: KINDS.find((k) => k.kind === kind)!.label,
        tools: KIND_JOBS[kind].filter((j) => rows.some((r) => r.jobs.includes(j))).map((job) => ({ job, label: TOOL_LABEL[job], gradeTool: gradeTool(job) })),
        columns,
        rows,
    };
}

/** THE matrix for the Models tab (facts only — the browser words them with cellTruth). */
export function buildModelMatrix(grid: readonly GridRow[] = GRID): ModelMatrix {
    const kinds = KINDS.filter((k) => k.kind !== 'study').map((k) => buildKindView(k.kind as MatrixKind, grid));
    const onTab = (kind: MatrixKind) => new Set(kinds.find((v) => v.kind === kind)!.rows.flatMap((r) => Object.values(r.cells).flatMap((c) => c.engineIds ?? [])));
    // models-page-filters: the job chips read the app's own menus, which read THE grid — so only with the real one.
    return { kinds, toStudy: null, ...(grid === GRID ? { jobs: buildPageJobs(undefined, onTab) } : {}) };
}

/** Every (tool, grade key) the matrix can store — the route's POST check. Also accepts the OLD
 *  per-model keys so old rows can still be cleared. */
export function matrixAccepts(m: ModelMatrix, tool: string, key: string): boolean {
    for (const k of m.kinds) for (const r of k.rows) {
        for (const job of r.jobs) {
            if (gradeTool(job) !== tool) continue;
            if (key === r.modelKey) return true;
            for (const colId of Object.keys(r.cells)) if (cellGradeKey(r.modelKey, colId) === key) return true;
        }
    }
    return false;
}
