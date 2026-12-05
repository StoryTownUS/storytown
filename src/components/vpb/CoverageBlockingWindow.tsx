'use client';
/* The Coverage & Blocking WINDOW (Job 3) — the REAL BlockingDiagram + CameraCard + FloorPlanPanel of the Coverage page, for
   a card's loose scene, floating over the Muybridge canvas (never leaves Muybridge). Same look/rules as the location's
   floor plan window (.loc-plan-window, solid --mb-card-bg): portal to <body>; pointer + wheel stopped at the window; keys
   stopped too — plain keys never reach React Flow's own document listener (Delete would remove canvas cards), Ctrl/⌘
   combos still pass to the ONE undo order. Esc closes the window only — unless the diagram has a menu / card open
   (data-esc-open), which closes first. Every edit = the Coverage page's own action (one Ctrl+Z step each). */

import { useCloseWhenCanvasHidden } from './ltx/CanvasHost';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import CameraCard from '@/components/coverage/CameraCard';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import * as C from '@/components/coverage/coverage-actions';
import * as D from '@/components/coverage/dance-actions';
import { backgroundCropFor, makeShotBackgroundCrop } from '@/components/coverage/background-crop-actions';
import type { BackgroundCropViews } from '@/components/coverage/BackgroundCropStrip';
import type { CropFrame } from '@/lib/coverage/background-crop';
import { pickRoomAsking, readRoomAsking } from '@/components/coverage/replace-asks';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { disposeSetViews } from '@/lib/set3d/render-set-view';
import { roomBounds, shotStartState, timeOrder, type ActorSpot, type CameraMove, type PlanSetting, type Point, type RoomLight, type RoomOpening, type RoomPiece, type ShotStartState } from '@/lib/coverage';
import { addCoverageCamera } from './coverage-card';
import '@/components/ShotListPanel.css';   // the camera card's look (CameraCard rows) — same file the Coverage page loads

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const stop = (ev: React.SyntheticEvent) => ev.stopPropagation();

/** Keys inside the window: never to the canvas. Ctrl/⌘ combos pass (Ctrl+Z = the ONE undo order); Esc is ours. */
export function windowKey(ev: React.KeyboardEvent<HTMLElement>, onClose: () => void): void {
    ev.stopPropagation();
    if (ev.key === 'Escape') {
        // a diagram menu / camera card closes first (its own document listener), the window on the next Esc
        if (!ev.currentTarget.querySelector('[data-esc-open]')) onClose();
        return;
    }
    if (ev.ctrlKey || ev.metaKey) return;
    ev.nativeEvent.stopImmediatePropagation();   // React Flow listens on document too (Delete / Backspace / arrows)
}

export default function CoverageBlockingWindow({ sceneId, name, onClose }: { sceneId: string; name: string; onClose: () => void }) {
    useCloseWhenCanvasHidden(true, onClose);   // every edit here is saved as it's made
    const project = useProjectStore((s) => s.project);
    const raw = project?.coverage?.[sceneId];
    const [tab, setTab] = useState<'blocking' | 'plan'>('blocking');
    const [pickedShot, setPickedShot] = useState<string | null>(null);
    const [openErr, setOpenErr] = useState<string | null>(null);

    // First open = the Coverage page's own open, then its set-room lay (a ready world's measured room on a plan with none).
    useEffect(() => {
        try { if (!useProjectStore.getState().project?.coverage?.[sceneId]) C.openSceneCoverage(sceneId); }
        catch (x) { setOpenErr(errText(x)); return; }
        C.openSceneSetRoom(sceneId).then(
            (got) => { if (got) appToast.success(got.words, undefined, 'muybridge'); },
            (x) => appToast.error('Could not lay the floor plan from the world', errText(x), 'muybridge'),
        );
        return () => disposeSetViews();
    }, [sceneId]);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const coverage = useMemo(() => (raw ? C.coverageAsShown(raw) : null), [raw, project?.shotRows, project?.scenes, project?.bibleEntities]);
    const onCoverage = useMemo(() => (coverage && project ? C.coverageWithSubjects(coverage) : null), [coverage, project]);   // who each shot is on, shown live
    const rows = useMemo(() => (project?.shotRows ?? []).filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order), [project?.shotRows, sceneId]);
    const run = (what: string, fn: () => void) => { try { fn(); } catch (x) { appToast.error(`${what}.`, errText(x), 'muybridge'); } };

    // the picked camera (else the first in time) — the Coverage page's dance memo, on the loose scene's made-up line
    const dance = useMemo(() => {
        if (!coverage || !project) return null;
        let ids: string[];
        try { ids = C.sceneScriptOf(sceneId).lines.map((l) => l.id); } catch (x) { return { error: errText(x) } as const; }
        const order = timeOrder(coverage, ids);
        const want = pickedShot ? coverage.lines.find((l) => l.shotId === pickedShot)?.id : undefined;
        const lineId = want ?? order[0] ?? null;
        if (!lineId) return null;
        let start: ShotStartState | null = null, error: string | null = null, gets: string | null = null;
        try { start = shotStartState(coverage, lineId, ids); gets = D.modelGetsFor(project, coverage, lineId, ids); }
        catch (x) { error = `Could not work out where everyone is: ${errText(x)}`; }
        const line = coverage.lines.find((l) => l.id === lineId)!;
        const shot = line.shotId ? project.shotRows.find((r) => r.id === line.shotId) ?? null : null;
        const before = order.slice(0, Math.max(0, order.indexOf(lineId)));
        const chainChoices = before.filter((id) => !!coverage.cameraMoves?.[id]).map((id) => ({ lineId: id, label: C.lineLabel(sceneId, id) }));
        let bg: BackgroundCropViews | null = null, bgError: string | null = null;
        try {
            bg = {
                start: backgroundCropFor(project, coverage, lineId, 'start'),
                end: coverage.cameraMoves?.[lineId] ? backgroundCropFor(project, coverage, lineId, 'end') : null,
            };
        } catch (x) { bgError = errText(x); }
        let sees: string[] | null = null;
        try { sees = C.cameraSeesOf(sceneId, line.setupId); } catch (x) { error = error ?? errText(x); }
        return { lineId, start, error, gets, shot, chainChoices, bg, bgError, sees } as const;
    }, [coverage, project, pickedShot, sceneId]);
    const placeable = useMemo(() => (coverage ? C.placeableCharactersOf(sceneId) : []),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [coverage, project?.bibleEntities, project?.scenes, sceneId]);
    const setRoom = useMemo(() => C.sceneSetRoom(sceneId),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [sceneId, project?.bibleEntities, project?.shotRows]);
    const sharpZone = useMemo(() => (coverage ? C.sceneSharpZone(sceneId, coverage.floorPlan) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [sceneId, coverage?.floorPlan, project?.bibleEntities]);

    const addCamera = () => run('Could not add a camera', () => { const got = addCoverageCamera(sceneId); setPickedShot(got.shotId); setTab('blocking'); });
    const d = dance && 'lineId' in dance ? dance : null;

    if (typeof document === 'undefined') return null;
    return createPortal(
        <div className="loc-plan-window cov-window nodrag nowheel nopan" role="dialog" aria-label={`Coverage & Blocking — ${name}`} data-coverage-window={sceneId}
            onPointerDown={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop} onWheel={stop} onKeyUp={stop}
            onKeyDown={(ev) => windowKey(ev, onClose)}>
            <div className="loc-plan-window__head">
                <b>Coverage &amp; Blocking — {name}</b>
                <span className="cov-window__tabs" role="tablist">
                    <button type="button" role="tab" aria-selected={tab === 'blocking'} className="cov-window__tab" onClick={() => setTab('blocking')}>Blocking</button>
                    <button type="button" role="tab" aria-selected={tab === 'plan'} className="cov-window__tab" onClick={() => setTab('plan')}>Floor plan</button>
                </span>
                <button type="button" className="muybridge-node-delete-btn" title="Close (Esc)" onClick={onClose}>✕</button>
            </div>
            <div className="loc-plan-window__body cov-window__body">
                {openErr ? <div className="bible-card__err" role="alert">{openErr}</div> : !coverage ? <div className="bible-card__hint">Opening the floor plan…</div> : tab === 'plan' ? (
                    <FloorPlanPanel
                        coverage={coverage}
                        onSetSetting={(s: PlanSetting) => run('Could not switch Interior / Exterior', () => { C.setPlanSetting(sceneId, s); })}
                        onRotateCompass={(deg: number) => run('Could not turn the compass', () => { C.rotateCompass(sceneId, deg); })}
                        onDescribeSide={(id: string, text: string) => run('Could not save the words for that side', () => { C.describeSide(sceneId, id, text); })}
                        onResizeRoom={(w: number, dd: number) => run('Could not change the room size', () => { C.setRoomSize(sceneId, w, dd); })}
                        onPlacePiece={(pc: RoomPiece) => run('Could not place the piece', () => { D.placePiece(sceneId, pc); })}
                        onRemovePiece={(id: string) => run('Could not remove the piece', () => { D.removePiece(sceneId, id); })}
                        onPlaceOpening={(o: RoomOpening) => run(`Could not move the ${o.name}`, () => { D.placeOpening(sceneId, o); })}
                        onPlaceFloorPlanThings={(t: { pieces?: RoomPiece[]; openings?: RoomOpening[] }) => run('Could not move what you picked', () => { D.placeFloorPlanThings(sceneId, t); })}
                        onPickRoom={(roomId: string) => { void pickRoomAsking(sceneId, roomId, 'muybridge'); }}
                        setRoom={setRoom}
                        sharpZone={sharpZone}
                        onReadRoom={() => { void readRoomAsking(sceneId, 'muybridge'); }}
                    />
                ) : (
                    <div className="cov-window__split">
                        <div className="cov-window__diagram" data-coverage-blocking-diagram="">
                            <BlockingDiagram
                                key={d?.lineId ?? 'none'}
                                coverage={onCoverage ?? coverage}
                                start={d?.start ?? null}
                                startError={d?.error ?? (dance && 'error' in dance && !d ? dance.error : null)}
                                shot={d?.shot ?? null}
                                modelGets={d?.gets ?? null}
                                backgroundCrop={d?.bg ?? null}
                                backgroundCropError={d?.bgError ?? null}
                                sharpZone={sharpZone}
                                onMakeBackgroundCrop={(lineId: string, frame: CropFrame) => makeShotBackgroundCrop(sceneId, lineId, frame)}
                                chainChoices={d?.chainChoices ?? []}
                                fullScreen={false}
                                onFullScreen={() => {}}
                                onAimCamera={(id: string, at: Point) => run('Could not aim the camera', () => { C.aimCamera(sceneId, id, at); })}
                                onMoveCamera={(id: string, to: Point) => run('Could not move the camera', () => { C.moveCamera(sceneId, id, to); })}
                                onSetMove={(lineId: string, m: CameraMove) => run('Could not save the camera move', () => { D.setShotCameraMove(sceneId, lineId, m); })}
                                onClearMove={(lineId: string) => run('Could not remove the camera move', () => { D.clearShotCameraMove(sceneId, lineId); })}
                                onFlipMove={(lineId: string) => run('Could not flip the camera move', () => { D.flipShotCameraMove(sceneId, lineId); })}
                                onChain={(from: string, to: string) => run('Could not link the camera moves', () => { D.chainShotCameraMove(sceneId, from, to); })}
                                onUnchain={(lineId: string) => run('Could not unlink the camera move', () => { D.unchainShotCameraMove(sceneId, lineId); })}
                                onSetActorMove={(lineId: string, actorId: string, to: ActorSpot | null) => run('Could not save where the character walks', () => { D.setShotActorMove(sceneId, lineId, actorId, to); })}
                                shotName={(lineId: string) => rows.find((r) => r.id === coverage.lines.find((l) => l.id === lineId)?.shotId)?.action ?? 'Camera'}
                                onSetActorInRoom={(lineId: string, actorId: string, inRoom: boolean | null) => run('Could not change who is in the room', () => { C.setShotActorInRoom(sceneId, lineId, actorId, inRoom); })}
                                unplaced={placeable.filter((c) => c.inScene).map((c) => c.name)}
                                placeable={placeable}
                                onPlaceCharacter={(id: string, at?: Point) => run('Could not put the character in the scene', () => {
                                    const r = roomBounds(coverage.floorPlan);
                                    C.placeCharacter(sceneId, id, at ?? { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 });
                                })}
                                onMoveActor={(id: string, to: Point) => run('Could not move the character', () => { C.moveActor(sceneId, id, to); })}
                                onTurnActor={(id: string, deg: number) => run('Could not turn the character', () => { C.turnActor(sceneId, id, deg); })}
                                onPickShot={(lineId: string) => setPickedShot(coverage.lines.find((l) => l.id === lineId)?.shotId ?? null)}
                                onPlaceLight={(l: RoomLight) => run('Could not place the light', () => { D.placeLight(sceneId, l); })}
                                onRemoveLight={(id: string) => run('Could not remove the light', () => { D.removeLight(sceneId, id); })}
                                onLightWindow={(l: RoomLight, windowId: string | null) => run('Could not set the window the light comes through', () => { D.placeLightThroughWindow(sceneId, l, windowId); })}
                                onAddLibraryLight={(presetId: string, at?: Point) => run('Could not add the light', () => { D.addLibraryLight(sceneId, presetId, at ? { point: at } : {}); })}
                                onSetSubjects={(setupId: string, ids: string[]) => run('Could not change who the shot is on', () => { C.setSetupSubjects(sceneId, setupId, ids); })}
                                onGroupStep={(label: string, fn: () => void) => run(`Could not ${label.toLowerCase()}`, () => { coverageStep(label, fn); })}
                                cameraSees={d?.sees ?? null}
                            />
                        </div>
                        <div className="cov-window__side">
                            <div className="cov-window__cams" role="list" aria-label="Cameras">
                                {rows.map((r) => (
                                    <button key={r.id} type="button" role="listitem" className="cov-window__cam" aria-pressed={d?.shot?.id === r.id}
                                        onClick={() => setPickedShot(r.id)}>{r.action || 'Camera'}{r.focalLength && r.focalLength !== 'none' ? ` · ${r.focalLength}` : ''}</button>
                                ))}
                                <button type="button" className="tool-card__btn" onClick={addCamera}>+ Camera</button>
                            </div>
                            {d?.shot ? (
                                <div className="cov-window__card">
                                    <CameraCard shot={d.shot} onClose={() => {}} sees={d.sees} />
                                </div>
                            ) : <div className="bible-card__hint">{rows.length ? 'Pick a camera.' : 'No camera yet — “+ Camera” puts one in the room.'}</div>}
                        </div>
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}
