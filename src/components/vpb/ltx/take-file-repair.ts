/* TAKE FILE REPAIR (owner GO 2026-12-11) — ONE-TIME, on load, per project (versioned flag `takeFileRepair.v` in the
   saved cut). The old pinAssetPath bug (fixed in 7f825daa take-maker-honest) saved earlier takes of a session under
   ANOTHER take's media key (Shot 1A Takes 18, 19 → Take 17's file). The right files still exist; this points each
   take back at its OWN file — only from records tied to THAT take (identity = asset id + the take's createdAt):
     - the shot's version record made when the take landed (same clip's asset, `at` within VERSION_MS of the take);
     - an editor take file (`edit-take-video|img:<pid>:<ms>-…`, clip-ai keepResult) saved just before the take landed
       (after the take before it, at most WINDOW_MS earlier).
   A key held by any take outside the sharing group is never a candidate. Exactly one candidate → re-pointed
   (`repairedFrom` = old key, undoable). None / several / two takes wanting the same file → untouched + flagged
   ("file may be wrong — check"). A take still holding the shared key after the others moved away is its owner.
   v2 (owner 2026-12-11, Axon live check): a re-pointed take's maker comes from the repair's OWN evidence record
   (the version record's provider|model → official name, `makerWords`) and its size is measured again from the NEW
   file (width/height + the old file's `Resolution` row dropped → the filler probes it). v1 kept the pre-repair Model
   whenever the take had no `Maker found in` row, and the strict filler only re-checks a missing/suspect Model — so
   the wrong maker stuck. A cut that ran v1 gets a v2 pass that ONLY re-stamps takes with `repairedFrom`.
   ponytail: only keys SHARED by two takes of one asset are suspects — a wrong key whose owner take was since
   deleted is not detected; add a key-timestamp check if one is ever seen. Pure: no stores, no I/O. */
import type { Asset, AssetTake } from '@ltx-editor/types/project-model';
import { MAKER_FOUND_IN, SIZE_NOT_READ, MADE_WITH, makerWords } from './take-label';

export const TAKE_FILE_REPAIR_V = 2;
/** The take's settings row the repair writes (take row hover + the AD's take read). */
export const FILE_CHECK = 'File check';
export const FILE_MAY_BE_WRONG = 'file may be wrong — check';
export const FILE_REPAIRED = "repaired — it pointed at another take's file";
const VERSION_MS = 60_000;
const WINDOW_MS = 10 * 60_000;
const EDIT_TAKE_KEY = /^edit-take-(?:video|img):.+:(\d{12,})-[a-z0-9]+$/;

type RepairTake = AssetTake & { repairedFrom?: string };
export interface RepairCut {
    project: { assets?: Asset[]; timelines?: Array<{ clips?: Array<{ id: string; assetId?: string | null; asset?: Asset | null }> }> };
    mediaKeys?: Record<string, string>;
    takeKeys?: Record<string, Record<number, string>>;
    takeFileRepair?: TakeFileRepairRecord;
}
export interface RepairLine { assetId: string; takeCreatedAt: number; take: number; clipIds: string[]; from: string; to?: string; evidence: string;
    /** v2: the version record's own maker (`manifest|model`) + when it landed — the take's maker comes from HERE */
    madeBy?: string; madeAt?: number }
/** `restamped` = the v2 pass's takes (maker from the evidence record, size re-measured). */
export interface TakeFileRepairRecord { v: number; at: number; changed: RepairLine[]; flagged: RepairLine[]; restamped?: RepairLine[] }

/** The maker the repair's evidence names: v2 lines carry it; v1 lines only said it in words ("shot version record (x|y, ISO)"). */
function evidenceMaker(l: RepairLine | undefined): { madeBy: string; at: string } | null {
    if (l?.madeBy && l.madeAt) return { madeBy: l.madeBy, at: new Date(l.madeAt).toISOString() };
    const m = /^shot version record \((.+), (\d{4}-\d\d-\d\dT[^)]+)\)$/.exec(l?.evidence ?? '');
    return m ? { madeBy: m[1], at: m[2] } : null;
}
/** A re-pointed take: everything the old filler read off the WRONG file goes (Model, maker proof, size, Resolution row);
 *  the maker is written from the evidence record; no version record (a Bin take file) → Model cleared, the strict filler
 *  recovers it from the Bin recipe of the NEW key. No width/height → the filler measures the new file. */
export function restampRepairedTake(t: AssetTake, l: RepairLine | undefined): AssetTake {
    const { [MAKER_FOUND_IN]: _f, Model: _m, [SIZE_NOT_READ]: _s, Resolution: _r, ...rest } = t.settings ?? {};
    const { width: _w, height: _h, ...base } = t;
    const ev = evidenceMaker(l);
    const w = ev ? makerWords(ev.madeBy) : null;
    return { ...base, settings: { ...rest, [FILE_CHECK]: FILE_REPAIRED,
        ...(w?.model ? { Model: w.model } : {}), ...(w?.tool ? { [MADE_WITH]: w.tool } : {}),
        ...(ev ? { [MAKER_FOUND_IN]: `shot version record ${ev.at}` } : {}) } };
}
export interface RepairEvidence {
    /** every shot's versions, with the clip it belongs to */
    versions: ReadonlyArray<{ clipId?: string | null; mediaKey: string; madeBy: string; at: number }>;
    /** the project's Bin media keys */
    binKeys: ReadonlyArray<string>;
}

function allAssets(cut: RepairCut): Asset[] {
    const out = new Map<string, Asset>();
    for (const a of cut.project.assets ?? []) out.set(a.id, a);
    for (const t of cut.project.timelines ?? []) for (const c of t.clips ?? []) if (c.asset && !out.has(c.asset.id)) out.set(c.asset.id, c.asset);
    return [...out.values()];
}

/** The repair. Returns the cut unchanged (same object) when its flag says it already ran. */
export function repairTakeFiles(cut: RepairCut, ev: RepairEvidence, now = Date.now()): { cut: RepairCut; record: TakeFileRepairRecord | null } {
    if ((cut.takeFileRepair?.v ?? 0) >= TAKE_FILE_REPAIR_V) return { cut, record: null };
    const assets = allAssets(cut);
    if (cut.takeFileRepair?.v === 1) return restampPass(cut, cut.takeFileRepair, assets, now);
    const clipsOf = new Map<string, string[]>();
    for (const t of cut.project.timelines ?? []) for (const c of t.clips ?? []) if (c.assetId) clipsOf.set(c.assetId, [...(clipsOf.get(c.assetId) ?? []), c.id]);
    const binTakeKeys = ev.binKeys.flatMap((k) => { const m = EDIT_TAKE_KEY.exec(k); return m ? [{ k, ms: +m[1] }] : []; });
    const changed: RepairLine[] = [], flagged: RepairLine[] = [];
    const takePatch = new Map<string, Map<number, (t: RepairTake) => RepairTake>>();
    const keyPatch: Array<{ assetId: string; i: number; key: string }> = [];

    for (const a of assets) {
        const keys = cut.takeKeys?.[a.id] ?? {};
        const takes = a.takes ?? [];
        const groups = new Map<string, number[]>();
        takes.forEach((_, i) => { const k = keys[i]; if (k) groups.set(k, [...(groups.get(k) ?? []), i]); });
        const clipIds = clipsOf.get(a.id) ?? [];
        const versions = ev.versions.filter((v) => v.clipId && clipIds.includes(v.clipId) && v.madeBy !== 'original');
        const byTime = takes.map((t) => t.createdAt).sort((x, y) => x - y);
        const want: Array<{ i: number; from: string; to: string; evidence: string; madeBy?: string; madeAt?: number }> = [];
        const unsure: Array<{ i: number; from: string; evidence: string }> = [];
        for (const [shared, idx] of groups) {
            if (idx.length < 2) continue;
            // keys held by takes OUTSIDE this group (anywhere in the cut) are never this take's file
            const ownedElsewhere = new Set<string>();
            for (const b of assets) Object.entries(cut.takeKeys?.[b.id] ?? {}).forEach(([j, k]) => { if (!(b.id === a.id && idx.includes(+j))) ownedElsewhere.add(k); });
            for (const k of Object.values(cut.mediaKeys ?? {})) if (k !== shared) ownedElsewhere.add(k);
            for (const i of idx) {
                const t = takes[i];
                const before = byTime.filter((c) => c < t.createdAt).pop() ?? -Infinity;
                const from = Math.max(before, t.createdAt - WINDOW_MS);
                const cands = new Map<string, string>(); const made = new Map<string, { madeBy: string; madeAt: number }>();
                for (const v of versions) if (Math.abs(v.at - t.createdAt) <= VERSION_MS && !ownedElsewhere.has(v.mediaKey)) { cands.set(v.mediaKey, `shot version record (${v.madeBy}, ${new Date(v.at).toISOString()})`); made.set(v.mediaKey, { madeBy: v.madeBy, madeAt: v.at }); }
                for (const b of binTakeKeys) if (b.ms > from && b.ms <= t.createdAt && !ownedElsewhere.has(b.k) && !cands.has(b.k)) cands.set(b.k, `Bin take file saved ${new Date(b.ms).toISOString()}, ${Math.round((t.createdAt - b.ms) / 1000)} s before the take landed`);
                const [only] = cands.size === 1 ? [...cands] : [];
                if (only && only[0] === shared) continue;                       // its own file — the owner
                if (only) want.push({ i, from: shared, to: only[0], evidence: only[1], ...made.get(only[0]) });
                else unsure.push({ i, from: shared, evidence: cands.size ? `${cands.size} files could be this take's: ${[...cands.keys()].join(', ')}` : 'no record of this take\'s own file' });
            }
        }
        // two takes wanting the same file → neither is sure
        const clash = new Set(want.filter((w) => want.some((o) => o !== w && o.to === w.to)).map((w) => w.i));
        for (const w of want) if (clash.has(w.i)) unsure.push({ i: w.i, from: w.from, evidence: `another take's record points at the same file (${w.to})` });
        const moved = want.filter((w) => !clash.has(w.i));
        // a take with no record keeps the shared key; it's only a doubt if another take still holds that key too
        const stillHeld = (k: string, i: number) => takes.some((_, j) => j !== i && keys[j] === k && !moved.some((m) => m.i === j));
        const line = (i: number, from: string, evidence: string, to?: string, mb?: { madeBy?: string; madeAt?: number }): RepairLine => ({ assetId: a.id, takeCreatedAt: takes[i].createdAt, take: i + 1, clipIds, from, ...(to ? { to } : {}), evidence, ...(mb?.madeBy ? { madeBy: mb.madeBy, madeAt: mb.madeAt } : {}) });
        const p = takePatch.get(a.id) ?? new Map<number, (t: RepairTake) => RepairTake>();
        for (const m of moved) {
            const l = line(m.i, m.from, m.evidence, m.to, m);
            changed.push(l);
            keyPatch.push({ assetId: a.id, i: m.i, key: m.to });
            p.set(m.i, (t) => ({ ...restampRepairedTake(t, l), repairedFrom: m.from }));
        }
        for (const u of unsure) {
            if (!clash.has(u.i) && !stillHeld(u.from, u.i)) continue;
            flagged.push(line(u.i, u.from, u.evidence));
            p.set(u.i, (t) => ({ ...t, settings: { ...(t.settings ?? {}), [FILE_CHECK]: FILE_MAY_BE_WRONG } }));
        }
        if (p.size) takePatch.set(a.id, p);
    }

    const record: TakeFileRepairRecord = { v: TAKE_FILE_REPAIR_V, at: now, changed, flagged };
    const fix = patcher(takePatch);
    const takeKeys = { ...(cut.takeKeys ?? {}) };
    const mediaKeys = { ...(cut.mediaKeys ?? {}) };
    for (const k of keyPatch) {
        takeKeys[k.assetId] = { ...takeKeys[k.assetId], [k.i]: k.key };
        // the asset's own key follows its active take (loadLtxProject pins the active take's URL to it)
        const a = assets.find((x) => x.id === k.assetId)!;
        if ((a.activeTakeIndex ?? (a.takes?.length ?? 1) - 1) === k.i) mediaKeys[k.assetId] = k.key;
    }
    return {
        record,
        cut: {
            ...cut, takeKeys, mediaKeys, takeFileRepair: record,
            project: withAssets(cut.project, fix),
        },
    };
}

type TakePatch = Map<string, Map<number, (t: RepairTake) => RepairTake>>;
const patcher = (takePatch: TakePatch) => (a: Asset): Asset => {
    const p = takePatch.get(a.id);
    return p && a.takes ? { ...a, takes: a.takes.map((t, i) => (p.get(i)?.(t) ?? t)) } : a;
};
const withAssets = (project: RepairCut['project'], fix: (a: Asset) => Asset): RepairCut['project'] => ({
    ...project,
    assets: (project.assets ?? []).map(fix),
    timelines: (project.timelines ?? []).map((t) => ({ ...t, clips: (t.clips ?? []).map((c) => (c.asset ? { ...c, asset: fix(c.asset) } : c)) })),
});

/** v2 pass on a cut that ran v1: no re-pointing — ONLY the takes v1 moved (`repairedFrom`) get their maker from the
 *  v1 evidence line of THAT take (asset id + createdAt) and lose the old file's size. */
function restampPass(cut: RepairCut, v1: TakeFileRepairRecord, assets: Asset[], now: number): { cut: RepairCut; record: TakeFileRepairRecord } {
    const takePatch: TakePatch = new Map();
    const restamped: RepairLine[] = [];
    for (const a of assets) (a.takes ?? []).forEach((t, i) => {
        if (!(t as RepairTake).repairedFrom) return;
        const l = v1.changed.find((c) => c.assetId === a.id && c.takeCreatedAt === t.createdAt);
        restamped.push(l ?? { assetId: a.id, takeCreatedAt: t.createdAt, take: i + 1, clipIds: [], from: (t as RepairTake).repairedFrom!, evidence: 'no v1 record line for this take' });
        const p = takePatch.get(a.id) ?? new Map<number, (t: RepairTake) => RepairTake>();
        p.set(i, (x) => restampRepairedTake(x, l));
        takePatch.set(a.id, p);
    });
    const record: TakeFileRepairRecord = { ...v1, v: TAKE_FILE_REPAIR_V, at: now, restamped };
    return { record, cut: { ...cut, takeFileRepair: record, project: withAssets(cut.project, patcher(takePatch)) } };
}
