/* ═══════════════════════════════════════════════════════════════
   X-Ray job 6 — everything the /dev/xray map shows, read from the evidence files (server-only, dev-only).

   Sources (all under xray/ on the `xray` branch):
     systems.json            the systems, their status, evidence and system→system edges (job 3)
     reports/knip.json       unreachable files / unused exports (job 1)
     coverage/<session>/files.json   recorded "what ran" sessions (job 2)
     traces/<trace>.json      recorded workflow traces (job 4); events whose nodeId is a system id light that system
   Reads files only; writes nothing. Used on a developer's computer only (the live site reads xray/snapshot.json via
   tab-data.ts), so every path below carries a turbopackIgnore comment: without it the production build traces the
   whole project into the server bundle (found with `next build`, 2026-11-07).
   ═══════════════════════════════════════════════════════════════ */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type XRayStatus = 'green' | 'yellow' | 'gray' | 'blue' | 'purple';

export interface XRayFile {
    path: string;
    lines: number;
    ran: boolean;
    unreachable: boolean;
    unusedExports: number;
}

export interface XRayEvent {
    trace: string;
    seq: number;
    t: number;
    type: string;
    nodeId: string;
    nodeName: string;
    input?: unknown;
    output?: unknown;
    error?: unknown;
    durationMs?: number;
}

export interface XRaySystem {
    id: string;
    name: string;
    whatItDoes: string;
    kind: 'app' | 'external' | 'planned';
    status: XRayStatus;
    statusReason: string;
    paths: string[];
    files: XRayFile[];
    lines: number;
    filesRan: number;
    entryPoints: { route: string; file: string }[];
    callers: { id: string; imports: number }[];
    callees: { id: string; imports: number }[];
    knip: { unreachableFiles: number; unreachableLines: number; unusedExports: number };
    lastEvents: XRayEvent[];
}

export interface XRayTraceInfo { file: string; name: string; startedAt: string; eventCount: number }

export interface XRayData {
    generatedAt: string | null;
    srcFiles: number;
    unassigned: number;
    coverageSessions: string[];
    traces: XRayTraceInfo[];
    systems: XRaySystem[];
    edges: { from: string; to: string; imports: number }[];
    problems: string[];
}

type Json = Record<string, unknown>;
const readJson = (p: string): Json | null => {
    try { return JSON.parse(readFileSync(p, 'utf8')) as Json; } catch { return null; }
};

/** Last N events per system across the newest traces (a trace event belongs to a system when its nodeId, wireFrom or wireTo is that id). */
function eventsBySystem(root: string, ids: Set<string>, traces: XRayTraceInfo[], perSystem = 8): Map<string, XRayEvent[]> {
    const out = new Map<string, XRayEvent[]>();
    for (const tr of traces) { // newest first
        const t = readJson(join(/*turbopackIgnore: true*/ root, 'xray', 'traces', tr.file));
        const events = (t?.events as Json[] | undefined) ?? [];
        for (let i = events.length - 1; i >= 0; i--) {
            const e = events[i];
            const owners = [e.nodeId, e.wireFrom, e.wireTo].filter((x): x is string => typeof x === 'string' && ids.has(x));
            for (const id of new Set(owners)) {
                const list = out.get(id) ?? [];
                if (list.length >= perSystem) continue;
                list.push({
                    trace: tr.name, seq: Number(e.seq), t: Number(e.t), type: String(e.type), nodeId: String(e.nodeId),
                    nodeName: String(e.nodeName), input: e.input, output: e.output, error: e.error,
                    durationMs: typeof e.durationMs === 'number' ? e.durationMs : undefined,
                });
                out.set(id, list);
            }
        }
    }
    return out;
}

export function loadXRayData(root = process.cwd()): XRayData {
    const problems: string[] = [];
    const doc = readJson(join(/*turbopackIgnore: true*/ root, 'xray', 'systems.json'));
    if (!doc) return { generatedAt: null, srcFiles: 0, unassigned: 0, coverageSessions: [], traces: [], systems: [], edges: [], problems: ['xray/systems.json is missing or unreadable: run `node xray/tools/systems.mjs`.'] };

    // Knip: unreachable files + unused exports/types per file
    const knip = readJson(join(/*turbopackIgnore: true*/ root, 'xray', 'reports', 'knip.json'));
    if (!knip) problems.push('xray/reports/knip.json missing: Knip warnings not shown.');
    const unreachable = new Set<string>(), unusedExports = new Map<string, number>();
    for (const i of ((knip?.issues as Json[] | undefined) ?? [])) {
        const f = String(i.file);
        if (((i.files as unknown[]) ?? []).length) unreachable.add(f);
        const n = ((i.exports as unknown[]) ?? []).length + ((i.types as unknown[]) ?? []).length;
        if (n) unusedExports.set(f, n);
    }

    // Coverage sessions: which files ran
    const covDir = join(/*turbopackIgnore: true*/ root, 'xray', 'coverage');
    const sessions = existsSync(covDir) ? readdirSync(covDir).filter((d) => existsSync(join(/*turbopackIgnore: true*/ covDir, d, 'files.json'))).sort() : [];
    const ran = new Set<string>();
    for (const s of sessions) for (const f of ((readJson(join(/*turbopackIgnore: true*/ covDir, s, 'files.json'))?.files as Json[] | undefined) ?? [])) if (Number(f.hit) > 0) ran.add(String(f.path));

    // Traces, newest first
    const trDir = join(/*turbopackIgnore: true*/ root, 'xray', 'traces');
    const traces: XRayTraceInfo[] = existsSync(trDir)
        ? readdirSync(trDir).filter((f) => f.endsWith('.json')).sort().reverse().map((file) => {
            const t = readJson(join(/*turbopackIgnore: true*/ trDir, file));
            return { file, name: String(t?.name ?? file), startedAt: String(t?.startedAt ?? ''), eventCount: Number(t?.eventCount ?? 0) };
        })
        : [];

    const rawSystems = (doc.systems as Json[]) ?? [];
    const edges = ((doc.edges as Json[]) ?? []).map((e) => ({ from: String(e.from), to: String(e.to), imports: Number(e.imports) }));
    const ids = new Set(rawSystems.map((s) => String(s.id)));
    const events = eventsBySystem(root, ids, traces);
    const generated = (doc.generated as Json | undefined) ?? {};

    // Same ownership rule as xray/tools/systems.mjs: the longest matching path wins.
    const owners: { id: string; path: string }[] = rawSystems.flatMap((s) => ((s.paths as string[]) ?? []).map((p) => ({ id: String(s.id), path: p })));
    owners.sort((a, b) => b.path.length - a.path.length);
    const filesOf = new Map<string, string[]>();
    const allFiles = new Set<string>([...ran, ...unreachable]);
    for (const f of listSrc(join(/*turbopackIgnore: true*/ root, 'src'), 'src')) allFiles.add(f);
    for (const f of allFiles) {
        const o = owners.find((x) => f.startsWith(x.path));
        if (o) (filesOf.get(o.id) ?? filesOf.set(o.id, []).get(o.id)!).push(f);
    }

    const systems: XRaySystem[] = rawSystems.map((s) => {
        const id = String(s.id);
        const ev = (s.evidence as Json | undefined) ?? {};
        const files = (filesOf.get(id) ?? []).sort().map((path) => ({
            path, lines: lineCount(join(/*turbopackIgnore: true*/ root, path)), ran: ran.has(path), unreachable: unreachable.has(path), unusedExports: unusedExports.get(path) ?? 0,
        }));
        return {
            id, name: String(s.name), whatItDoes: String(s.whatItDoes), kind: s.kind as XRaySystem['kind'],
            status: s.status as XRayStatus, statusReason: String(ev.statusReason ?? ''),
            paths: (s.paths as string[]) ?? [], files,
            lines: Number(ev.lines ?? 0), filesRan: files.filter((f) => f.ran).length,
            entryPoints: (ev.entryPoints as XRaySystem['entryPoints']) ?? [],
            callers: edges.filter((e) => e.to === id).map((e) => ({ id: e.from, imports: e.imports })),
            callees: edges.filter((e) => e.from === id).map((e) => ({ id: e.to, imports: e.imports })),
            knip: {
                unreachableFiles: files.filter((f) => f.unreachable).length,
                unreachableLines: files.filter((f) => f.unreachable).reduce((n, f) => n + f.lines, 0),
                unusedExports: files.reduce((n, f) => n + f.unusedExports, 0),
            },
            lastEvents: events.get(id) ?? [],
        };
    });

    return {
        generatedAt: typeof generated.at === 'string' ? generated.at : null,
        srcFiles: Number(generated.srcFiles ?? 0), unassigned: Number(generated.unassignedCount ?? 0),
        coverageSessions: sessions, traces, systems, edges, problems,
    };
}

function listSrc(dir: string, rel: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const r = `${rel}/${e.name}`;
        if (e.isDirectory()) listSrc(join(/*turbopackIgnore: true*/ dir, e.name), r, out);
        else if (/\.(tsx?|jsx?|mjs|cjs)$/.test(e.name)) out.push(r);
    }
    return out;
}

function lineCount(p: string): number {
    try { return readFileSync(p, 'utf8').split('\n').length; } catch { return 0; }
}
