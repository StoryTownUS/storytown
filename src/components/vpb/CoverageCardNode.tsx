'use client';
/* The COVERAGE & BLOCKING card on the Muybridge canvas (coverage-card.ts). Saves ONLY { sceneId, locationId }; everything
   shown is read live from the loose scene. Progressive — the next step only, done steps fold to one line:
     1 location   pick a Story Bible location (or it came from a Location card's "Block this location")
     2 people     tick Bible characters → Add (or Skip — everything is optional)
     3 cameras    "Place a camera" → the first camera + the window opens
     done         "2 people · 3 cameras" + Open (the window: real Blocking + camera card + floor plan) · + Camera
   LOOK = the tool cards' shell (`.mb-tool-card.tool-card`), accent --mb-coverage (pink; muybridge-card-family.css). */

import React, { memo, useEffect, useMemo, useState } from 'react';
import { Handle, Position, type NodeProps, useReactFlow } from '@xyflow/react';
import { cameraOut } from './canvas-cables';
import { withLightBox } from './card/light-box';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { getCanvasCardDoors } from './ltx/muybridge-handle';
import { roomLine } from './location-steps';
import CoverageBlockingWindow from './CoverageBlockingWindow';
import { lostLooseMessage } from '@/lib/coverage/lost-loose';
import { addCoverageCamera, addCoveragePeople, attachChoices, attachCoverageToScene, coverageCardState, coveragePeopleChoices, coverageSceneFor, coverageSummary, type CoverageCardData } from './coverage-card';

import { StSelect } from '@/components/ui/select';
/** The canvas right-click "Attach to scene" asks the card to open its picker (detail = the card's node id). */
export const COVERAGE_ATTACH_EVENT = 'storytown:coverage-attach';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function LocationStep({ id }: { id: string }) {
    const { updateNodeData } = useReactFlow();
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const places = useMemo(() => (entities ?? []).filter((e) => e.type === 'location'), [entities]);
    const [pick, setPick] = useState('');
    const [err, setErr] = useState<string | null>(null);
    const use = () => {
        if (!pick) { setErr('Pick a location first.'); return; }
        try {
            const at = coverageSceneFor(pick);
            updateNodeData(id, { sceneId: at.sceneId, locationId: pick });
        } catch (x) { setErr(errText(x)); }
    };
    if (!places.length) return <div className="bible-card__hint">No location in the Story Bible yet — right-click the canvas → New location, then come back.</div>;
    return (
        <div className="bible-card__pic-steps">
            <label className="bible-card__field">
                <span className="bible-card__k">Where does it happen?</span>
                <StSelect value={pick} onChange={(ev) => { setPick(ev.target.value); setErr(null); }} aria-label="Location">
                    <option value="">Pick a location…</option>
                    {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </StSelect>
            </label>
            <button type="button" className="tool-card__go nodrag" onClick={use}>Use it</button>
            {err && <div className="bible-card__err" role="alert">{err}</div>}
        </div>
    );
}

function PeopleStep({ sceneId, onSkip }: { sceneId: string; onSkip: () => void }) {
    useProjectStore((s) => s.project?.bibleEntities);   // re-read the list when the Bible changes
    const choices = coveragePeopleChoices(sceneId);
    const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
    const [err, setErr] = useState<string | null>(null);
    const add = () => {
        try {
            const names = addCoveragePeople(sceneId, [...picked]);
            appToast.success(`${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} in the room`, 'Move them in Open → Blocking.', 'muybridge');
        } catch (x) { setErr(errText(x)); }
    };
    if (!choices.length) {
        return (
            <div className="bible-card__done">
                <span className="bible-card__dim">No characters in the Story Bible yet</span>
                <button type="button" className="bible-card__link nodrag" onClick={onSkip}>Skip</button>
            </div>
        );
    }
    return (
        <div className="bible-card__steps" data-step="people">
            <span className="bible-card__k">Who is in it?</span>
            {choices.map((c) => (
                <label key={c.id} className="bible-card__done nodrag">
                    <input type="checkbox" checked={picked.has(c.id)} onChange={() => {
                        setErr(null);
                        setPicked((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; });
                    }} />
                    <span>{c.name}</span>
                </label>
            ))}
            <div className="bible-card__pic-steps">
                <button type="button" className="tool-card__go nodrag" onClick={add} disabled={!picked.size}>Add to the room</button>
                <button type="button" className="tool-card__btn nodrag" onClick={onSkip}>Skip</button>
            </div>
            {err && <div className="bible-card__err" role="alert">{err}</div>}
        </div>
    );
}

/** Job 4 "Attach to scene": the screenplay's real scenes → attachCoverageToScene (ONE Ctrl+Z step). */
function AttachStep({ sceneId, onDone }: { sceneId: string; onDone: () => void }) {
    const choices = attachChoices();
    const [pick, setPick] = useState('');
    const [err, setErr] = useState<string | null>(null);
    const attach = () => {
        if (!pick) { setErr('Pick a scene first.'); return; }
        try { const r = attachCoverageToScene(sceneId, pick); appToast.success('Attached to the scene', r.words, 'muybridge'); onDone(); }
        catch (x) { setErr(errText(x)); }
    };
    if (!choices.length) {
        return (
            <div className="bible-card__done" data-step="attach">
                <span className="bible-card__dim">The screenplay has no scenes yet — write one, then attach.</span>
                <button type="button" className="bible-card__link nodrag" onClick={onDone}>Close</button>
            </div>
        );
    }
    return (
        <div className="bible-card__steps" data-step="attach">
            <label className="bible-card__field">
                <span className="bible-card__k">Which scene is this blocking for?</span>
                <StSelect value={pick} onChange={(ev) => { setPick(ev.target.value); setErr(null); }} aria-label="Scene">
                    <option value="">Pick a scene…</option>
                    {choices.map((c) => <option key={c.sceneId} value={c.sceneId}>{c.label}</option>)}
                </StSelect>
            </label>
            <div className="bible-card__pic-steps">
                <button type="button" className="tool-card__go nodrag" onClick={attach}>Attach</button>
                <button type="button" className="tool-card__btn nodrag" onClick={onDone}>Cancel</button>
            </div>
            {err && <div className="bible-card__err" role="alert">{err}</div>}
        </div>
    );
}

const CoverageCardNode = memo(function CoverageCardNode({ id, data }: NodeProps) {
    const d = data as unknown as CoverageCardData;
    const scenes = useProjectStore((s) => s.project?.scenes);
    const shotRows = useProjectStore((s) => s.project?.shotRows);
    const coverage = useProjectStore((s) => s.project?.coverage);
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const st = useMemo(() => coverageCardState({ scenes: scenes ?? [], shotRows: shotRows ?? [], bibleEntities: entities ?? [], coverage }, d),
        [scenes, shotRows, coverage, entities, d]);
    const [open, setOpen] = useState(false);
    const [skipPeople, setSkipPeople] = useState(false);
    const [attaching, setAttaching] = useState(false);
    useEffect(() => {
        const on = (e: Event) => { if ((e as CustomEvent<string>).detail === id) setAttaching(true); };
        window.addEventListener(COVERAGE_ATTACH_EVENT, on);
        return () => window.removeEventListener(COVERAGE_ATTACH_EVENT, on);
    }, [id]);
    const remove = () => { const r = getCanvasCardDoors()?.remove(id); if (r && !r.ok) appToast.error('Couldn\'t remove the card', r.error, 'muybridge'); };
    const addCamera = () => {
        if (!d.sceneId) return;
        try { addCoverageCamera(d.sceneId); setOpen(true); }
        catch (x) { appToast.error('Could not add a camera', errText(x), 'muybridge'); }
    };
    const gone = !!d.sceneId && !st;
    const lit = st?.cameras.filter((c) => c.lineId).length ?? 0;

    return (
        <div className="mb-tool-card tool-card coverage-card" data-coverage-card={d.sceneId ?? ''}>
            <div className="tool-card__head">
                <span className="bible-card__icon" aria-hidden>
                    <IconlyHoverIcon gif={ICONLY_PICKS.blocking.gif} png={ICONLY_PICKS.blocking.png} size={14} still />
                </span>
                <span className="tool-card__name">Coverage &amp; Blocking</span>
                <button type="button" className="muybridge-node-delete-btn nodrag" title="Remove from canvas — the blocking is kept" onClick={remove}>✕</button>
            </div>
            <div className="bible-card__body">
                {gone ? <><div className="bible-card__err" role="alert">{lostLooseMessage({ scenes: scenes ?? [], shotRows: shotRows ?? [] }, d.sceneId!)}</div><LocationStep id={id} /></>
                    : !st ? <LocationStep id={id} /> : (
                        <>
                            <div className="bible-card__done" data-step="location">
                                <span>{st.locationName}</span>
                                <span className="bible-card__dim">{st.plan ? roomLine(st.plan) : 'no room yet'}</span>
                            </div>
                            {st.attachedHeading && (
                                <div className="bible-card__done" data-step="attached"><span>In the screenplay: {st.attachedHeading}</span></div>
                            )}
                            {(st.people.length > 0 || lit > 0 || skipPeople) && (
                                <div className="bible-card__done" data-step="summary"><span>{coverageSummary(st)}</span></div>
                            )}
                            {/* Job 4: one out point per camera — wire it into a shot / Edit card (or let go on empty canvas:
                                New picture). It brings the camera's framing words, who it sees and the location (canvas-cables). */}
                            {st.cameras.filter((c) => c.lineId).map((c) => (
                                <div key={c.shotId} className="bible-card__done coverage-card__camera" data-camera={c.shotId}>
                                    <span>{c.name}</span>
                                    <span className="bible-card__dim">wire into a shot →</span>
                                    <Handle type="source" position={Position.Right} id={cameraOut(c.shotId)} className="tool-card__port tool-card__port--coverage"
                                        title={`${c.name}: wire into a shot or an Edit card — its framing, who it sees and the place go along. Let go on empty canvas: New picture.`} />
                                </div>
                            ))}
                            {attaching && !st.attachedHeading && <AttachStep sceneId={st.sceneId} onDone={() => setAttaching(false)} />}
                            {st.people.length === 0 && lit === 0 && !skipPeople
                                ? <PeopleStep sceneId={st.sceneId} onSkip={() => setSkipPeople(true)} />
                                : lit === 0 && (
                                    <div className="bible-card__pic-steps">
                                        <button type="button" className="tool-card__go nodrag" onClick={addCamera}>Place a camera</button>
                                    </div>
                                )}
                        </>
                    )}
            </div>
            <div className="tool-card__foot">
                <button type="button" className="tool-card__btn nodrag" title="The blocking is kept" onClick={remove}>Remove from canvas</button>
                {st && lit > 0 && <button type="button" className="tool-card__btn nodrag" onClick={addCamera}>+ Camera</button>}
                {st && !st.attachedHeading && (st.people.length > 0 || st.cameras.length > 0) && !attaching && (
                    <button type="button" className="tool-card__btn nodrag" title="Move this blocking and its shots into a screenplay scene (Ctrl+Z undoes it)" onClick={() => setAttaching(true)}>Attach to scene</button>
                )}
                {st && <button type="button" className="tool-card__go nodrag" onClick={() => setOpen(true)}>Open</button>}
            </div>
            {open && st && <CoverageBlockingWindow sceneId={st.sceneId} name={st.locationName} onClose={() => setOpen(false)} />}
        </div>
    );
});

/** LIGHT BOX (light-size round 2): NOT a fixed box — its rows follow the wizard's step (local state: skip people,
 *  attaching) and each placed camera's row carries that camera's cable point, so its body can't scroll inside a fixed
 *  height without hiding a cable's end. Declared as "measured" (null): the light card keeps the last full size. */
export default withLightBox(CoverageCardNode, () => null);
