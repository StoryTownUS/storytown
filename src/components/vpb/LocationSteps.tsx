'use client';
/* A LOCATION Bible card's next steps after its picture (Job 2, location-steps.ts). ONE next step at a time; done steps
   fold to one line with a small "Change":
     no world, no room   [Build the world] (price first)  ·  [Use a ready room] (free → the floor plan window's Room list)
     building            "Building the world… about 5 minutes (started N min ago)" — from the SAVED set3d, never invented
     world ready         "● 3D set ready · Open the set · Rebuild · Open in Marble ↗" (set-viewer.css .set-line, = the Bible's line)
                         + [Floor plan] until a room is on the plan
     room on the plan    "Room 6.2 × 4.8 m · Change"
   Build = buildLocationSet (the Bible's "Build 3D set", AD buildLocationSet3D). Price = ad-budget estimateADJobAsync for
   buildLocationSet3D (the same number the AD's ask card shows; WORLDLABS_USD_PER_WORLD). The floor plan = the REAL
   FloorPlanPanel in a floating window (LocationPlanWindow), on the location's scene — the record Coverage reads. */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import type { BibleEntity } from '@/lib/schema';
import type { PlanSetting, RoomOpening, RoomPiece } from '@/lib/coverage';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import * as C from '@/components/coverage/coverage-actions';
import * as D from '@/components/coverage/dance-actions';
import { pickRoomAsking, readRoomAsking } from '@/components/coverage/replace-asks';
import { buildLocationSet, resumeLocationSetBuilds } from '@/components/coverage/location-set-actions';
import { openLocationSetViewer } from '@/components/coverage/set-viewer-actions';
import '@/components/bible/set-viewer.css';

/** set-viewer: the SAME open as the Bible's "Open the set" and the AD's openLocationSet; a failure is said loudly. */
function openSet(locationId: string): void {
    try { openLocationSetViewer(locationId); } catch (err) { appToast.error('The 3D set did not open.', err instanceof Error ? err.message : String(err), 'muybridge'); }
}
import { locationPlanOf, locationPlanScene, madeSceneWords, roomLine } from './location-steps';
import { putCoverageCardOnCanvas } from './coverage-card';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Ask = { step: 'idle' } | { step: 'pricing' } | { step: 'ask'; words: string; rebuild: boolean } | { step: 'starting' };

/** The price first — the SAME estimate the AD's ask card shows for buildLocationSet3D. */
async function worldPriceWords(locationId: string, name: string, rebuild: boolean): Promise<string> {
    const [{ getADTool }, { estimateADJobAsync }] = await Promise.all([
        import('@/lib/assistant-director/ad-tools'), import('@/lib/assistant-director/ad-budget'),
    ]);
    const tool = getADTool('buildLocationSet3D');
    if (!tool) throw new Error('The world tool is missing, so the price can\'t be read.');
    const { usd } = await estimateADJobAsync(tool, { location: locationId, rebuild });
    // NO-PRICES lock (owner 2026-11-11): no amount on the ask — only whether it is already paid for.
    const cost = usd === 0 ? ' (it finishes the build already paid for)' : '';
    return `${rebuild ? 'Build a NEW world of' : 'Build the world of'} ${name} from its picture with World Labs${cost}. It takes about 5 minutes and runs in the background.`;
}

function minutesSince(t: number | undefined): string {
    if (!t) return '';
    const m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? ' (started just now)' : ` (started ${m} min ago)`;
}

export default function LocationSteps({ e, cardId }: { e: BibleEntity; cardId?: string }) {
    const scenes = useProjectStore((s) => s.project?.scenes);
    const shotRows = useProjectStore((s) => s.project?.shotRows);
    const coverage = useProjectStore((s) => s.project?.coverage);
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const plan = useMemo(() => locationPlanOf({ scenes: scenes ?? [], shotRows: shotRows ?? [], bibleEntities: entities ?? [], coverage }, e.id),
        [scenes, shotRows, coverage, entities, e.id]);
    const set = e.set3d;
    const [ask, setAsk] = useState<Ask>({ step: 'idle' });
    const [err, setErr] = useState<string | null>(null);
    const [planScene, setPlanScene] = useState<string | null>(null);
    const [, tick] = useState(0);

    // After a reload: pick up a saved build (free — same job), exactly as the Bible's Build 3D set line does.
    useEffect(() => { resumeLocationSetBuilds(); }, [e.id]);
    // The "started N min ago" line moves while it builds.
    useEffect(() => {
        if (set?.status !== 'building') return;
        const t = setInterval(() => tick((n) => n + 1), 30000);
        return () => clearInterval(t);
    }, [set?.status]);

    const price = async (rebuild: boolean) => {
        setErr(null); setAsk({ step: 'pricing' });
        try { setAsk({ step: 'ask', words: await worldPriceWords(e.id, e.name, rebuild), rebuild }); }
        catch (x) { setErr(errText(x)); setAsk({ step: 'idle' }); }
    };
    const build = async (rebuild: boolean) => {
        setAsk({ step: 'starting' });
        try {
            await buildLocationSet({ locationId: e.id, rebuild });
            appToast.success(`Building the world of ${e.name}`, 'About 5 minutes. The bell says when it is ready — you can keep working.');
        } catch (x) { setErr(errText(x)); appToast.error('The world did not start', errText(x), 'muybridge'); }
        setAsk({ step: 'idle' });
    };
    const openPlan = () => {
        setErr(null);
        try {
            const at = locationPlanScene(e.id, { make: true })!;
            if (at.made) appToast.success(madeSceneWords(e.name), 'Coverage & Blocking on the canvas uses this same floor plan.');
            setPlanScene(at.sceneId);
        } catch (x) { setErr(errText(x)); appToast.error('Floor plan', errText(x), 'muybridge'); }
    };

    // Job 3: the next step once the place has a room or a world — a Coverage & Blocking card beside this one (same scene)
    const block = () => {
        const r = putCoverageCardOnCanvas(e.id, cardId ? { nearNodeId: cardId } : {});
        if (!r.ok) appToast.error('Could not make the Coverage & Blocking card', r.error, 'muybridge');
    };
    const building = set?.status === 'building';
    const ready = set?.status === 'ready';
    const failed = set?.status === 'failed';
    const worldDone = ready || building;

    return (
        <div className="bible-card__steps" data-location-steps={e.id}>
            {/* the world */}
            {ready && (
                <div className="bible-card__done" data-step="world" data-world="ready">
                    <span className="set-line" data-set-ready="">
                        <span className="set-line__dot" aria-hidden="true" />3D set ready
                        <span className="set-line__sep">·</span><button type="button" className="set-line__do nodrag" data-set-viewer-open="" onClick={() => openSet(e.id)}>Open the set</button>
                        <span className="set-line__sep">·</span><button type="button" className="set-line__do nodrag" onClick={() => price(true)}>Rebuild</button>
                        {set.worldUrl && <><span className="set-line__sep">·</span><a className="set-line__do set-line__do--quiet nodrag" href={set.worldUrl} target="_blank" rel="noreferrer">Open in Marble ↗</a></>}
                    </span>
                </div>
            )}
            {ready && set.roomError && <div className="bible-card__err" role="alert">The room could not be measured from the world: {set.roomError}</div>}
            {building && (
                <div className="bible-card__done" data-step="world" data-world="building">
                    <span>Building the world… about 5 minutes{minutesSince(set.startedAt)}</span>
                </div>
            )}
            {failed && (
                <div className="bible-card__err" role="alert" data-world="failed">The world failed: {set.error || 'World Labs gave no reason.'}</div>
            )}

            {/* the room */}
            {plan.hasRoom && plan.plan && (
                <div className="bible-card__done" data-step="room">
                    <span>{roomLine(plan.plan)}</span>
                    <button type="button" className="bible-card__link nodrag" onClick={openPlan}>Change</button>
                </div>
            )}

            {/* the ONE next step */}
            {ask.step === 'idle' && !plan.hasRoom && (
                <div className="bible-card__pic-steps">
                    {!worldDone && <button type="button" className="tool-card__go nodrag" onClick={() => price(false)}>{failed ? 'Try the world again' : 'Build the world'}</button>}
                    {ready
                        ? <button type="button" className="tool-card__go nodrag" onClick={openPlan}>Floor plan</button>
                        : <button type="button" className="tool-card__btn nodrag" onClick={openPlan} title="Free — pick one of the ready rooms or type the size">Use a ready room</button>}
                </div>
            )}
            {ask.step === 'idle' && plan.hasRoom && !worldDone && (
                <div className="bible-card__done">
                    <span className="bible-card__dim">No world yet</span>
                    <button type="button" className="bible-card__link nodrag" onClick={() => price(false)}>Build the world</button>
                </div>
            )}
            {ask.step === 'idle' && plan.hasRoom && (
                <div className="bible-card__pic-steps">
                    <button type="button" className="tool-card__go nodrag" onClick={block} title="Place people and cameras in this location">Block this location</button>
                </div>
            )}
            {ask.step === 'pricing' && <div className="bible-card__hint">Checking the price…</div>}
            {ask.step === 'ask' && (
                <div className="bible-card__pic-steps">
                    <div className="bible-card__hint">{ask.words}</div>
                    <button type="button" className="tool-card__go nodrag" onClick={() => build(ask.rebuild)}>{ask.rebuild ? 'Build a new world' : 'Build it'}</button>
                    <button type="button" className="tool-card__btn nodrag" onClick={() => setAsk({ step: 'idle' })}>Cancel</button>
                </div>
            )}
            {ask.step === 'starting' && <div className="bible-card__hint">Sending the picture to World Labs…</div>}
            {err && <div className="bible-card__err" role="alert">{err}</div>}
            {planScene && <LocationPlanWindow sceneId={planScene} name={e.name} others={plan.others} onClose={() => setPlanScene(null)} />}
        </div>
    );
}

/** Stop an event at the window: the canvas (React Flow pan / zoom / select / Delete / Ctrl+Z) never sees it.
 *  React's stopPropagation also stops the native event at the portal root, so document / window listeners stay quiet. */
const stop = (ev: React.SyntheticEvent) => ev.stopPropagation();

/** The REAL FloorPlanPanel for the location's scene, in a window over the canvas (never leaves Muybridge). Every edit
 *  is the Coverage page's own action on the same scene; RoomReplaceNeeded / "Read the room" ask first, as there. */
export function LocationPlanWindow({ sceneId, name, others, onClose }: { sceneId: string; name: string; others: number; onClose: () => void }) {
    useCloseWhenCanvasHidden(true, onClose);   // every edit here is saved as it's made
    const raw = useProjectStore((s) => s.project?.coverage?.[sceneId]);
    const shotRows = useProjectStore((s) => s.project?.shotRows);
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const heading = useProjectStore((s) => s.project?.scenes.find((x) => x.id === sceneId)?.heading);
    const [openErr, setOpenErr] = useState<string | null>(null);

    // First open = the Coverage page's own open (seeds the plan), then its set-room lay (a ready world's measured room
    // goes on a plan that has none yet — never over the director's room).
    useEffect(() => {
        try {
            if (!useProjectStore.getState().project?.coverage?.[sceneId]) C.openSceneCoverage(sceneId);
        } catch (x) { setOpenErr(errText(x)); return; }
        C.openSceneSetRoom(sceneId).then(
            (got) => { if (got) appToast.success(got.words, undefined, 'muybridge'); },
            (x) => appToast.error('Could not lay the floor plan from the world', errText(x), 'muybridge'),
        );
    }, [sceneId]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const coverage = useMemo(() => (raw ? C.coverageAsShown(raw) : null), [raw, shotRows]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const setRoom = useMemo(() => C.sceneSetRoom(sceneId), [sceneId, entities, shotRows]);
    const sharpZone = useMemo(() => (coverage ? C.sceneSharpZone(sceneId, coverage.floorPlan) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [sceneId, coverage?.floorPlan, entities]);

    const run = (what: string, fn: () => void) => {
        try { fn(); } catch (x) { appToast.error(`${what}.`, errText(x), 'muybridge'); }
    };
    if (typeof document === 'undefined') return null;
    return createPortal(
        <div className="loc-plan-window nodrag nowheel nopan" role="dialog" aria-label={`Floor plan — ${name}`} data-location-plan-window={sceneId}
            onPointerDown={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop} onWheel={stop} onKeyUp={stop}
            onKeyDown={(ev) => { ev.stopPropagation(); if (ev.key === 'Escape') onClose(); }}>
            <div className="loc-plan-window__head">
                <b>Floor plan — {name}</b>
                <span className="loc-plan-window__dim">{heading ? `Scene: ${heading}` : ''}{others ? ` · ${others} more scene${others > 1 ? 's' : ''} here (each has its own plan in Coverage)` : ''}</span>
                <button type="button" className="muybridge-node-delete-btn" title="Close (Esc)" onClick={onClose}>✕</button>
            </div>
            <div className="loc-plan-window__body">
                {openErr ? <div className="bible-card__err" role="alert">{openErr}</div> : !coverage ? <div className="bible-card__hint">Opening the floor plan…</div> : (
                    <FloorPlanPanel
                        coverage={coverage}
                        onSetSetting={(s: PlanSetting) => run('Could not switch Interior / Exterior', () => { C.setPlanSetting(sceneId, s); })}
                        onRotateCompass={(deg: number) => run('Could not turn the compass', () => { C.rotateCompass(sceneId, deg); })}
                        onDescribeSide={(id: string, text: string) => run('Could not save the words for that side', () => { C.describeSide(sceneId, id, text); })}
                        onResizeRoom={(w: number, d: number) => run('Could not change the room size', () => { C.setRoomSize(sceneId, w, d); })}
                        onPlacePiece={(pc: RoomPiece) => run('Could not place the piece', () => { D.placePiece(sceneId, pc); })}
                        onRemovePiece={(id: string) => run('Could not remove the piece', () => { D.removePiece(sceneId, id); })}
                        onPlaceOpening={(o: RoomOpening) => run(`Could not move the ${o.name}`, () => { D.placeOpening(sceneId, o); })}
                        onPlaceFloorPlanThings={(t: { pieces?: RoomPiece[]; openings?: RoomOpening[] }) => run('Could not move what you picked', () => { D.placeFloorPlanThings(sceneId, t); })}
                        onPickRoom={(roomId: string) => { void pickRoomAsking(sceneId, roomId, 'muybridge'); }}
                        setRoom={setRoom}
                        sharpZone={sharpZone}
                        onReadRoom={() => { void readRoomAsking(sceneId, 'muybridge'); }}
                    />
                )}
            </div>
        </div>,
        document.body,
    );
}
