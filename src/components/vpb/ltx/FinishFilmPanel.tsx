'use client';
/* ═══════════════════════════════════════════════════════════════
   Finish the film… (owner GO 2026-11-23) — the timeline's Sequence menu opens this ONE small panel.
   The panel and the AD's `finishFilm` call the SAME door (`getFinishFilmDoor`, registered here while the editor is
   open): read → plan → run. Everything it runs is the app's own: the editor's duplicateTimeline / renameTimeline /
   switchActiveTimeline, the ONE tool-card adder, the card's picks write + Make it / Check again + Send to timeline,
   the card's own price (outputPrice → the manifest's estimateCost), the ONE job list, the Export window (ProRes).
   Owner GO 2026-11-23: this panel shows ONE total price for the whole batch (NO-PRICES exception, pinned in
   no-prices-lock.test.ts) and asks ONE OK for it.
   ═══════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { StSelect } from '@/components/ui/select';
import { askConfirm } from '@/components/ui/confirm-host';
import { useEditorActions, useEditorGetState } from '@ltx-editor/views/editor/editor-store';
import { selectActiveTimeline } from '@ltx-editor/views/editor/editor-selectors';
import { useSegments } from '@/stores/segment-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useToastStore } from '@/stores/toast-store';
import { startJob, reportJob, finishJob, failJob } from '@/stores/job-status-store';
import { getProjectData, setProjectData } from '@/lib/project-data-store';
import { formatCost } from '@/lib/studio-bridge/cost';
import { outputPrice } from '../tool-output';
import { cardSizeNote } from '@/lib/studio-bridge/output-options';
import { finishingSizes, sizeId } from '../finishing-cards';
import { shotName } from '@/lib/assistant-director/ad-plain-names';
import { getClipKeyReader, getToolCardAdder, getCardToolCardAdder, getToolCardRunDeps, addSegmentVersion, getTimelineEditDoor } from './muybridge-handle';
import {
    FINISH_CHAIN, finishStepSpec, planFinishFilm, runFinishFilm, existingFinished, makeFinishRecords, v1ShotsInCutOrder, stepSize,
    registerFinishFilmDoor, getFinishFilmDoor, finishMarks, finishRecordKey, subscribeFinishRecords, isFinishFilmRunning, engineKey, defaultSteps, planSizeNotes, onFinishedWords,
    type FinishFilmDoor, type FinishFilmDeps, type FinishStepKind, type FinishStepPick, type FinishEngineRow, type FinishPlan, type FinishLists,
} from './finish-film';
import { isCardRunning } from './finishing-card-run';

export const FINISH_FILM_EVENT = 'st:finish-film';

/** The "not finished — …" words of each Finished clip (by clip id) — the timeline clip shows them. */
export function useFinishMarks(): Record<string, string> {
    const projectId = useProjectStore((s) => s.project?.id ?? 'muybridge');
    const raw = useSyncExternalStore(subscribeFinishRecords, () => getProjectData(finishRecordKey(projectId)), () => null);
    return useMemo(() => finishMarks({ get: () => raw }, projectId), [raw, projectId]);
}

/** The card's OWN engine list for a step (the same rows the card's Engine pills + the AD's readToolEngines show). */
async function stepEngines(kind: FinishStepKind): Promise<FinishEngineRow[]> {
    const { jobEngines, gradeEngines } = await import('@/lib/assistant-director/ad-tool-card-picks');
    const rows = kind === 'grade' ? gradeEngines() : jobEngines(finishStepSpec(kind).job);
    return rows.map((r) => ({ id: r.id, name: r.name, door: r.door, usable: r.usable, reason: r.reason, manifestId: r.manifestId, modelId: r.modelId }));
}

/** Builds the ONE door from the editor's own actions + the canvas's own doors. */
function useFinishFilmDoorHost(onOpen: () => void) {
    const actions = useEditorActions();
    const getState = useEditorGetState();
    const aspect = useOutputAspect((s) => s.aspect);
    useEffect(() => {
        const projectId = () => useProjectStore.getState().project?.id ?? 'muybridge';
        const records = () => makeFinishRecords(projectId(), { get: getProjectData, set: setProjectData });
        const tl = (id: string) => getState().editorModel.timelines.find((t) => t.id === id) ?? null;
        const runDeps = () => getToolCardRunDeps();
        const deps = (): FinishFilmDeps => ({
            editor: {
                activeTimeline: () => selectActiveTimeline(getState()) ?? null,
                timelineById: tl,
                duplicate: (id, name) => {
                    actions.duplicateTimeline(id); // the editor's own copy (vendored maker code — called, never forked)
                    const copy = getState().editorModel.activeTimelineId;
                    if (!copy || copy === id) return null;
                    actions.renameTimeline(copy, name);
                    return copy;
                },
                switchTo: (id) => actions.switchActiveTimeline(id),
            },
            cards: {
                getNodes: () => runDeps()?.getNodes() ?? [],
                getEdges: () => runDeps()?.getEdges() ?? [],
                addToClip: (kind, clipId) => getToolCardAdder()?.(kind, clipId) ?? { ok: false, error: 'the canvas is not open' },
                addToCard: (kind, cardId) => getCardToolCardAdder()?.(kind, cardId) ?? { ok: false, error: 'the canvas is not open' },
                pick: async (kind, cardId, engine, settings) => {
                    const d = runDeps();
                    const node = d?.getNodes().find((n) => n.id === cardId);
                    if (!d || !node) return { ok: false, message: 'the card is not on the canvas' };
                    const { writeToolCardPicks } = await import('@/lib/assistant-director/ad-tool-card-picks');
                    const r = await writeToolCardPicks(kind, node, { engine: engineKey(engine), ...(Object.keys(settings).length ? { settings } : {}) }, d);
                    return r.ok ? { ok: true } : { ok: false, message: r.message };
                },
                run: async (kind, cardId, defaults) => {
                    const d = runDeps();
                    if (!d) return { ok: false, error: 'the canvas is not open' };
                    const fc = await import('./finishing-card-run');
                    if (kind === 'grade') return (await import('./grade-card-run')).runGradeCard(cardId, d);
                    return fc.runFinishingCard(finishStepSpec(kind), cardId, d, defaults);
                },
                resume: async (kind, cardId) => {
                    const d = runDeps();
                    if (!d) return { ok: false, error: 'the canvas is not open' };
                    return (await import('./finishing-card-run')).resumeFinishingCard(finishStepSpec(kind), cardId, d);
                },
                isRunning: (cardId) => isCardRunning(cardId),
                sendTo: async (kind, cardId, finishedClipId) => {
                    const d = runDeps();
                    if (!d) return { ok: false, error: 'the canvas is not open' };
                    const { sendFinishingCardToTimeline } = await import('./finishing-card-run');
                    const r = await sendFinishingCardToTimeline(finishStepSpec(kind), cardId, { ...d, addSegmentVersion }, { clipId: finishedClipId });
                    return r.ok ? { ok: true } : { ok: false, error: r.error };
                },
            },
            records: records(),
            progress: (() => {
                const id = 'finish-film';
                let on = false;
                return (line: string | null, failed?: string) => {
                    if (line && !on) { on = true; startJob({ id, kind: 'finish-film', engine: 'several', what: 'Finish the film', target: { kind: 'clip', id: 'finish-film' }, note: line }); return; }
                    if (line) { reportJob(id, { note: line }); return; }
                    on = false;
                    if (failed) failJob(id, failed, 'yes'); else finishJob(id);
                };
            })(),
            wait: (ms) => new Promise((r) => setTimeout(r, ms)),
            exportProRes: async () => {
                const { exportTimeline } = await import('@/lib/assistant-director/ad-media-export-tools');
                const r = await exportTimeline.run({ kind: 'video', codec: 'prores' });
                return { ok: r.ok, message: r.message };
            },
        });
        const read: FinishFilmDoor['read'] = async () => {
            const t = selectActiveTimeline(getState());
            if (!t) return { error: 'There is no timeline open.' };
            const segs = useSegments.getState().segments;
            const shots = v1ShotsInCutOrder(t, segs, (clipId) => getClipKeyReader()?.(clipId) ?? null, (id) => shotName(id, segs));
            const engines = Object.fromEntries(await Promise.all(FINISH_CHAIN.map(async (k) => [k, await stepEngines(k)] as const))) as Record<FinishStepKind, FinishEngineRow[]>;
            const rec = records().get(t.id);
            const from = records().sourceOf(t.id), fromTl = from ? tl(from) : null;
            return { timeline: { id: t.id, name: t.name }, shots, engines, aspect, existing: existingFinished({ editor: deps().editor, records: records() }, t.id),
                cutOff: !!rec?.running && !isFinishFilmRunning(), isFinished: !!from, finishedFrom: fromTl ? { id: fromTl.id, name: fromTl.name } : null,
                canvasOpen: !!getToolCardAdder() && !!runDeps() };
        };
        const door: FinishFilmDoor = {
            read,
            plan: (lists, p) => planFinishFilm({
                timeline: lists.timeline, shots: lists.shots, steps: p.steps, untick: p.untick, skipFinished: p.skipFinished,
                nodes: runDeps()?.getNodes() ?? [], edges: runDeps()?.getEdges() ?? [], aspect: lists.aspect,
                clipKeyOfNode: runDeps()?.clipKeyOfNode,
                price: (engine, job, settings, facts) => outputPrice(engine, job, settings, facts)?.usd ?? null,
                sizeNote: (engine, opts) => cardSizeNote(engine.manifestId, engine.modelId, opts),
            }),
            run: (req) => runFinishFilm(req, deps()),
            open: onOpen,
        };
        registerFinishFilmDoor(door);
        return () => registerFinishFilmDoor(null);
    }, [actions, getState, aspect, onOpen]);
}

type Lists = FinishLists;

/** Mounted inside the editor (MuybridgeCanvasBridge): the door + the panel. */
export function FinishFilmPanel() {
    const [open, setOpen] = useState(false);
    const onOpen = React.useCallback(() => setOpen(true), []);
    useFinishFilmDoorHost(onOpen);
    useEffect(() => {
        window.addEventListener(FINISH_FILM_EVENT, onOpen);
        return () => window.removeEventListener(FINISH_FILM_EVENT, onOpen);
    }, [onOpen]);
    return open ? <FinishFilmWindow onClose={() => setOpen(false)} /> : null;
}

function FinishFilmWindow({ onClose }: { onClose: () => void }) {
    const [lists, setLists] = useState<Lists | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [steps, setSteps] = useState<FinishStepPick[]>([]);
    const [untick, setUntick] = useState<string[]>([]);
    const [skipFinished, setSkipFinished] = useState(true);
    const [target, setTarget] = useState<'update' | 'new'>('update');
    const [prores, setProres] = useState(false);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<string | null>(null);
    const [reads, setReads] = useState(0); // F-9: read again after "Open <cut>"
    const door = getFinishFilmDoor();

    useEffect(() => {
        let off = false;
        void door?.read().then((l) => {
            if (off) return;
            if ('error' in l) { setError(l.error); return; }
            setLists(l);
            setSteps(defaultSteps(l));
        }).catch((e) => setError(`Could not read the timeline: ${e instanceof Error ? e.message : String(e)}`));
        return () => { off = true; };
    }, [door, reads]);
    /** F-9: the SAME switch as the cut's timeline tab, then the panel reads the cut (its Update choice shows). */
    const openCut = (id: string) => {
        const d = getTimelineEditDoor();
        if (!d) { setError('The timeline is not open, so the cut could not be opened.'); return; }
        d.switchTimeline(id);
        if (d.read().timeline?.id !== id) { setError('The cut did not open — click its tab above the timeline.'); return; }
        setLists(null); setError(null); setReads((n) => n + 1);
    };

    const plan: FinishPlan | null = useMemo(() => (door && lists ? door.plan(lists, { steps, untick, skipFinished }) : null), [door, lists, steps, untick, skipFinished]);
    if (!door) return null;
    const setStep = (kind: FinishStepKind, patch: Partial<FinishStepPick>) => setSteps((all) => all.map((s) => (s.kind === kind ? { ...s, ...patch } : s)));
    const sizes = finishingSizes(lists?.aspect);

    const go = async () => {
        if (!plan || !lists) return;
        const total = `${formatCost(plan.totalUsd)}${plan.unpriced ? ` + ${plan.unpriced} step${plan.unpriced === 1 ? '' : 's'} with no price yet` : ''}`;
        const into = lists.existing && target === 'update' ? `"${lists.existing.name}"` : `a new timeline "${lists.timeline.name} — Finished"`;
        const ok = await askConfirm({ title: 'Finish the film', okLabel: 'Go',
            message: `Finish ${plan.shots.filter((s) => !s.skip).length} shots into ${into}? ${plan.runs} paid run${plan.runs === 1 ? '' : 's'}, one at a time. Total ${total}. "${lists.timeline.name}" is not changed.${planSizeNotes(plan)}` });
        if (!ok) return;
        setBusy(true); setResult(null);
        try {
            const s = await door.run({ plan, ...(lists.existing ? { timeline: target } : {}), exportProRes: prores });
            const line = s.refused ?? `${s.words}${s.exported ? ` ${s.exported.message}` : ''}`;
            setResult(line);
            useToastStore.getState().showToast(line, s.ok ? 'success' : 'error');
        } catch (e) {
            const m = `Finish the film stopped: ${e instanceof Error ? e.message : String(e)}`;
            setResult(m); useToastStore.getState().showToast(m, 'error');
        } finally { setBusy(false); }
    };

    return (
        <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
            <DialogContent className="max-w-lg" data-finish-film="">
                <DialogHeader><DialogTitle>Finish the film</DialogTitle></DialogHeader>
                <div className="seg-settings">
                    {error && <div className="seg-notice is-warn" role="alert">{error}</div>}
                    {!lists && !error && <div className="dv-note">Reading the timeline…</div>}
                    {lists && <>
                        {lists.isFinished && <div className="seg-notice is-warn" role="alert">
                            {onFinishedWords(lists.timeline.name, lists.finishedFrom?.name ?? null).replace(/ Nothing was changed or spent\.$/, '')}
                            {lists.finishedFrom && <div><Button size="sm" onClick={() => openCut(lists.finishedFrom!.id)}>Open &quot;{lists.finishedFrom.name}&quot;</Button></div>}
                        </div>}
                        {!lists.canvasOpen && <div className="seg-notice is-warn" role="alert">Open the canvas first — the finishing cards live there.</div>}
                        {lists.cutOff && <div className="seg-notice is-warn" role="status">The last batch was cut off (a reload). Go picks it up — paid jobs are kept on their cards, nothing is paid twice.</div>}
                        <div className="dv-note">Into a copy of &quot;{lists.timeline.name}&quot; — the cut itself is never changed.</div>
                        {lists.existing && (
                            <div className="dv-row"><span className="dv-row__k">Timeline</span><span className="dv-row__v">
                                <StSelect aria-label="Finished timeline" value={target} onChange={(e) => setTarget(e.target.value as 'update' | 'new')}>
                                    <option value="update">Update &quot;{lists.existing.name}&quot;</option>
                                    <option value="new">Make a new one</option>
                                </StSelect></span></div>
                        )}
                        {FINISH_CHAIN.map((kind) => {
                            const s = steps.find((x) => x.kind === kind);
                            const rows = lists.engines[kind];
                            const spec = finishStepSpec(kind);
                            const size = s ? stepSize(s, lists.aspect) : undefined;
                            return (
                                <div className="dv-row" key={kind} data-finish-step={kind}>
                                    <span className="dv-row__k"><label><input type="checkbox" checked={!!s?.on} disabled={!rows.some((r) => r.usable)}
                                        onChange={(e) => setStep(kind, { on: e.target.checked })} /> {spec.name}</label></span>
                                    <span className="dv-row__v">
                                        {rows.length === 0 ? 'no engine yet' : (
                                            <StSelect aria-label={`${spec.name} engine`} value={s?.engine ? engineKey(s.engine) : ''}
                                                onChange={(e) => { const r = rows.find((x) => x.id === e.target.value); if (r) setStep(kind, { engine: { manifestId: r.manifestId, modelId: r.modelId } }); }}>
                                                {rows.map((r) => <option key={r.id} value={r.id} disabled={!r.usable} title={r.usable ? undefined : r.reason}>{r.name} · {r.door}{r.usable ? '' : ` — ${r.reason}`}</option>)}
                                            </StSelect>
                                        )}
                                        {spec.size && size && (
                                            <StSelect aria-label={`${spec.name} size`} value={sizeId(size)}
                                                onChange={(e) => { const p = sizes.find((x) => sizeId(x) === e.target.value); if (p) setStep(kind, { size: { w: p.w, h: p.h } }); }}>
                                                {sizes.map((p) => <option key={sizeId(p)} value={sizeId(p)}>{p.label}</option>)}
                                            </StSelect>
                                        )}
                                    </span>
                                </div>
                            );
                        })}
                        <div className="dv-row"><span className="dv-row__k">Shots on V1</span><span className="dv-row__v">
                            <label><input type="checkbox" checked={skipFinished} onChange={(e) => setSkipFinished(e.target.checked)} /> already finished — skip</label></span></div>
                        <div className="finish-film__shots" style={{ maxHeight: 220, overflowY: 'auto' }}>
                            {(plan?.shots ?? []).map((shot) => {
                                const reused = shot.steps.filter((x) => x.reuse);
                                return (
                                    <div className="dv-row" key={shot.clipId} data-finish-shot={shot.clipId}>
                                        <span className="dv-row__k"><label><input type="checkbox" checked={!untick.includes(shot.clipId)}
                                            onChange={(e) => setUntick((u) => (e.target.checked ? u.filter((x) => x !== shot.clipId) : [...u, shot.clipId]))} /> {shot.name}</label></span>
                                        <span className="dv-row__v">{shot.seconds} s{shot.skip && !untick.includes(shot.clipId) ? ` · ${shot.skip}` : ''}
                                            {reused.length ? ` · ${reused.map((x) => `${x.name} ${x.reuse!.why}`).join(', ')}` : ''}
                                            {shot.steps.filter((x) => x.note).map((x) => ` · ${x.note}`).join('')}</span>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="dv-row"><span className="dv-row__k">Then</span><span className="dv-row__v">
                            <label><input type="checkbox" checked={prores} onChange={(e) => setProres(e.target.checked)} /> export the Finished timeline as ProRes (.mov)</label></span></div>
                        {plan && <div className="dv-row" data-finish-total=""><span className="dv-row__k">Total</span><span className="dv-row__v">
                            {formatCost(plan.totalUsd)}{plan.unpriced ? ` + ${plan.unpriced} with no price yet` : ''} · {plan.runs} paid run{plan.runs === 1 ? '' : 's'}</span></div>}
                        {result && <div className={`seg-notice${/failed [1-9]|stopped|not |Open /.test(result) ? ' is-warn' : ''}`} role="status">{result}</div>}
                    </>}
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
                    <Button onClick={go} disabled={busy || !plan || plan.runs + plan.shots.filter((s) => s.steps.length).length === 0 || !!lists?.isFinished || !lists?.canvasOpen}>{busy ? 'Finishing…' : 'Go'}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
