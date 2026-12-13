'use client';
/* ═══════════════════════════════════════════════════════════════
   Shot card — a SEGMENT on Muybridge's canvas (2026-10-16; flip + light card 2026-10-17).

   One card = one stretch of the timeline (or a Draft not placed yet). It replaces the old
   Output node: the shot knows where it sits in the film, and the timeline is the order.

   Looks like the Story Bible cards (owner: "copy all you can from the story bible"):
     • FRONT — the shot itself (picture / video / sound), number, status, job · model.
     • BACK  — double-click flips it (same 3D flip as .bible-card-flip) and opens Properties: a READ-ONLY summary
       (which take, what made it, the error line) + Make it. Every setting — the prompt first — lives in the
       editor's Properties panel (SegmentSettings), owner GO 2026-11-14.

   Wires (TOP edge, t_870cf5ae): ONE centred "Pictures" port that takes ANY number of picture
   wires (which one is first/last/extra is chosen INSIDE the card, on the back face / Properties —
   not by which dot you wired); a small "Prompt" port (id 'prompt') just left of it. Labels are
   hover-only. The old first/last/more ids still load into the one Pictures list (order kept), so
   pre-tidy-up projects survive. **THE CHAIN IS GONE (t_2f9dcdbe): there is no 'chain-in'/'chain-out'
   any more — a shot never starts on the previous shot's last frame.** To build on a frame, use the
   card's right-click "Export first/last frame" (a picture card appears next to the video) and wire
   THAT in.
   ═══════════════════════════════════════════════════════════════ */

import React, { memo, useEffect, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import './segment-card.css';
import { useSegments, segmentById } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { bell } from '@/stores/error-log-store';
import { JOB_LABEL, TOOL_NAME } from '@/lib/capability-map';
import { startFromJob } from '@/lib/shot-video-plan';
import { canonicalLength } from '@/lib/segments';
import { resolveMediaUrls } from '@/lib/media-url-cache';
import { useSegmentPlan, useShownTake, ModelMenu, type PickChoice } from './SegmentSettings';
import { useShotWords } from './shot-words';
import { useShotVideoPlan, PlanLines } from './ShotVideoPlanRows';
import type { Job } from '@/lib/capability-map';
import { modeName } from '@/lib/shot-mode';
import type { Segment } from '@/lib/segments';
import { TakeSettingsList } from './TakeSettingsList';
import { DraftFinishLine } from './DraftFinish';
import { takeTag } from './ltx/finish-choices';
import { LtxToolsButton } from './ltx/LtxToolsButton';
import { MakerSettingsFold } from './MakerSettingsRows';
import { shotRecipeId } from '@/lib/maker-choices';
import { CardPicker, type PickValue } from './MuybridgePicker';
import { CardZones } from './muybridge-card-zones';
import { progressLine } from './ltx/video-cell';
import { useJobFor } from '@/stores/job-status-store';
import { phaseLine } from '@/lib/job-status/job-status';
import { applyCables, wiredBibleIds, CABLE_IN } from './canvas-cables';
import { ShotMovementLine } from './PrevisCardNode';
import { NoPictureHold } from '@/components/bible/MakeItsPicture';
import { askedAspect, useMediaAspect } from './card-media-shape';
import { StCard, StCardHead } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { withLightBox, CARD_W, HEAD_H, SOUND_ROW_H, dataStr } from './card/light-box';
import './take-settings.css';
import './card-panel.css';

export interface SegmentNodeData {
    segmentId: string;
    /** the shot's own media, when made (resolved from the editor's saved cut by the canvas) */
    videoUrl?: string; posterUrl?: string;
    /** The vault key of what the front shows — the take (with videoUrl / posterUrl) or, unmade, the first wired picture
     *  (with wiredStartUrl); the canvas sets it — its W×H is on the record (lib/media-shape). */
    shapeKey?: string;
    /** The FIRST wired picture, RESOLVED FOR DISPLAY (t_d5cdba41) — a real blob: URL the canvas
     *  derived from the picture's saved KEY. Never a durable value: the KEY stays on the wiring
     *  (`wired.wiredStart`); this is only what the front face may hand to `<img src>`. Empty when
     *  the shot has no wired picture, or when the key's bytes are gone (card shows "Picture missing"). */
    wiredStartUrl?: string;
    [key: string]: unknown;
}

/* The MODEL menu (Card KF-2) + the Duration / Aspect ratio / Resolution pickers live in SegmentSettings.tsx
   (`ModelMenu`, `DurationPicker`, `AspectPicker`, `ResolutionPicker`, owner GO 2026-11-13): the Properties panel draws
   the SAME components, so the two doors share one component and one store value each. Every list is the `CardPicker`
   portal — the model list used to open INSIDE the card face and was clipped there. */

/* `CardPicker` (the job / duration / shape / size dropdown) moved to ./MuybridgePicker.tsx
   (t_4213c193): the Properties panel draws the SAME picker, and importing it from here made the
   module cycle SegmentCard → SegmentSettings → SegmentCard. Re-exported so every existing
   import (incl. the portal test) is unchanged. */
export { CardPicker, type PickValue };

const MuybridgeSegmentNode = memo(function MuybridgeSegmentNode({ data, selected }: NodeProps) {
    const d = data as SegmentNodeData;
    const segmentId = d.segmentId;
    const openId = useSegments(s => s.openId);
    const seg = useSegments(s => segmentById(s.segments, segmentId));
    const update = useSegments(s => s.update);
    const [flipped, setFlipped] = useState(false);
    const plan = useSegmentPlan(seg);
    // The shot's words (prompt + Story Bible refs) — the SAME hook the Properties prompt box uses (shot-words.tsx);
    // the card only READS it now (its engine line names the refs it will send; the back shows the cable warnings).
    const { soundJob, cableRun, cables, sentFound } = useShotWords(seg, plan?.chosen);
    // S25: a Storyboard shot's package — the back says what the run will use / skip (read-only; Properties edits it).
    const videoPlan = useShotVideoPlan(seg, seg?.modelPick || (plan?.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : undefined));
    // The takes this clip has, live from the editor — clicking one switches the shot (Card P) — and the HONEST line
    // saying which take is shown (+ a failed newest try), the same words the panel says (useShownTake).
    const { takes, line: takeLine } = useShownTake(seg, plan?.chosen);
    // The project aspect is read for the engine line below.
    const projectAspect = useOutputAspect(s => s.aspect);

    // VIDEO-GRID: the shot card names what "Make it" will run BEFORE the click — THE video decider's cell + send +
    // price (the same answer the run and the AD pay card use): "Kling 4.0 Flash · fal.ai · 1280×720 · 5 s · $0.42".
    const [cellLine, setCellLine] = useState('');
    const refNames = sentFound.map(f => f.entity.name).join('|');
    // previs-5-true-price: a Previs cable in / out, or a new take printed, changes the send and its price — re-ask.
    const previsRow = useSegmentWired(s => { const c = s.byId[segmentId]?.cables?.find(x => x.kind === 'previs'); return c?.kind === 'previs' ? c.shotRowId : ''; });
    const previsTakes = useProjectStore(s => (previsRow ? s.project?.shotRows.find(r => r.id === previsRow) : undefined)); // the row: its takes + pick
    useEffect(() => {
        if (!seg || soundJob || seg.status === 'generating') return;
        let live = true;
        void (async () => {
            const [{ videoCell, videoCellLine }, { planVideoAsk }] = await Promise.all([import('./ltx/video-cell'), import('./ltx/shot-video-plan-now')]);
            // FIX P1: a Storyboard shot = its plan's send (job, Start from, Bible pictures) — the run's own ask
            const c = await videoCell({ job: seg.job, want: seg.modelPick, seconds: canonicalLength(seg.job, seg.duration), resolution: seg.size ?? seg.resolution, ...(seg.makerDraft ? { draft: true } : {}),
                aspect: seg.aspect || projectAspect || '16:9', fps: seg.fps, names: refNames ? refNames.split('|') : [], ...(seg.dfrSpatial ? { spatial: seg.dfrSpatial } : {}), ...(planVideoAsk(seg) ?? {}), shotId: seg.id });
            if (live) setCellLine('error' in c ? c.error : videoCellLine(c));
        })().catch((e) => { if (live) setCellLine(`Couldn\u2019t check the engine: ${e instanceof Error ? e.message : String(e)}`); });
        return () => { live = false; };
    }, [seg?.job, seg?.modelPick, seg?.duration, seg?.resolution, seg?.size, seg?.aspect, seg?.fps, seg?.dfrSpatial, seg?.startFrom, seg?.status, soundJob, projectAspect, refNames, previsRow, previsTakes]); // eslint-disable-line react-hooks/exhaustive-deps
    // Item 7: a long run says engine · elapsed · status, ticking (the same words the AD shows).
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (seg?.status !== 'generating') return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [seg?.status]);
    const running = seg?.running ?? (seg?.pendingJob ? { engine: seg.pendingJob.engineName ?? 'The engine', startedAt: seg.pendingJob.startedAt } : undefined);
    // Honest job progress: the job list's words (In line · 2nd / Making · 47% / usually about 2 min / Saving and checking).
    const job = useJobFor(seg?.id);
    const jobWords = job && job.phase !== 'failed' ? phaseLine(job, now) : null;
    const progress = seg?.status === 'generating' ? (jobWords ? `${jobWords.title} — ${jobWords.sub}` : running ? progressLine(running.engine, running.startedAt, now) : '') : '';

    // A brand-new empty segment opens on its back (what happens + Make it); one with a shot shows the shot.
    useEffect(() => { if (seg && seg.status === 'empty' && !seg.prompt) setFlipped(true); }, [seg?.id]); // eslint-disable-line react-hooks/exhaustive-deps
    // NO "select → open()" here any more (owner GO 2026-11-14): the canvas's selection drives Properties for EVERY kind
    // (MuybridgeNodeGraph → CardPanel `panelFollow`) — a select follows, a double-click opens.

    // CARD SHAPE = PICTURE SHAPE (owner 2026-11-13): the media frame wears the REAL shape of the take it shows
    // (measured off the loaded video / still); nothing made yet → the shape the shot ASKS for (its Aspect
    // setting), never just the project's. card-media-shape.ts.
    // LIGHT-SIZE round 2 (2026-11-14): the frame = the REAL shape of the picture/video SHOWN — a wired picture standing in for
    // an unmade shot included (it used to keep the asked 16:9 around a 3:2 picture) — the ONE rule the light card uses too.
    const frame = !soundJob ? segmentFrame(d, seg?.aspect, plan?.filmAspect) : undefined;
    const shape = useMediaAspect(frame?.url, frame?.asked ?? '16 / 9', frame?.key);
    if (!seg || !plan) return null;
    const audioSent = seg.job === 'audio-to-video';
    const { wired, chosen, sound, draft, missing, canMake, make, makeLabel,
        jobRows } = plan;
    // The picture area's aspect = `shape` above (the real media, else the asked shape) — any ratio, not just presets.
    const aspectForCss = shape.aspect;
    // Only the shots that are NOT on the timeline still say something (owner, 2026-10-22: the time
    // position and "On the timeline" were removed from the header — the timeline IS the position).
    // t_870cf5ae (owner, 2026-10-24): the resting empty state says NOTHING — "Not made yet" was noise
    // (an empty card already reads as empty). Only real states speak: making / failed / draft.
    const statusText = seg.status === 'generating' ? (jobWords ? jobWords.title : progress ? `Making… ${progress}` : 'Making…')
        : seg.status === 'failed' && takes ? `Take ${takes.count + 1} didn\u2019t work`
        : seg.status === 'failed' ? (job?.phase === 'failed' ? `Didn’t work — ${job.billed === 'no' ? 'nothing was billed' : job.billed === 'yes' ? 'billed, see Usage' : 'see Properties'}` : 'Didn’t work — see Properties')
        : draft ? 'Draft' : '';
    // Double-click flips the card AND (bubbling to React Flow's onNodeDoubleClick) opens Properties — never stopped here.
    const toggle = () => setFlipped(f => !f);
    /* ═══ THE HEADER — ONE line, IDENTICAL on the FRONT and the BACK (v1.97 final, t_ab28eeb4) ═══
       [badge] SHOT · [Take N ▾] · [Job ▾] · [Model ▾]
       The SAME component on both faces (owner: "ONE header line, IDENTICAL on the FRONT and the BACK"),
       so switching the job or the model works from EITHER face. Consequences:
         • the FRONT's old bottom strip ("Image to Video · MiniMax…") is GONE — that space goes to the picture;
         • the BACK's separate model row (`.segment-back__pickers`) is GONE — that space goes to the prompt;
         • "Take 1" shows GREYED when the shot has no takes yet, exactly as the back drew it, so the
           line never jumps once a take lands;
         • the model name ellipsises (never wraps) when the line is narrow — the full name rides in
           its `title` (ModelMenu's own button, below).
       The take menu is `nodrag` (the card body is a drag area) and stops double-click, so a click on
       Take never flips the card. */
    const Head = (
        <StCardHead className="segment-card__head">
            <span className={`segment-card__num ${draft ? 'is-draft' : ''}`}>{wired.label ?? (draft ? 'D' : wired.number ?? '–')}</span>
            <span className="segment-card__k">{sound ? 'Sound' : 'Shot'}</span>
            <span aria-hidden className="segment-card__sep">·</span>
            {/* TAKES (Card P, 2026-10-22; owner's final design): one button showing the take IN USE
                with a ▾. Click opens a list of every take; picking one switches the shot (the timeline
                arrows' own action — see ltx/use-shot-takes.ts). No takes yet = a greyed "Take 1" (the
                SAME word the back always showed) so the line doesn't jump when take 1 lands. */}
            <span className="segment-card__takes nodrag" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                {takes ? (
                    /* The take list opens in the CardPicker portal (owner 2026-11-13: no card list is clipped by the face). */
                    <CardPicker value={takes.active} rows={takes.labels.map((label, i) => ({ value: i, label }))}
                        label={`Take ${takes.active + 1}`} title="Which take of this shot" onPick={v => takes.setActive(Number(v))} />
                ) : (
                    <button type="button" className="segment-card__take-btn" disabled title="This shot has no takes yet">Take 1<span aria-hidden>▾</span></button>
                )}
            </span>
            {/* FINISH vs UPSCALE (owner GO 2026-12-08): the shown take's DRAFT / Finished tag. */}
            {takes && !sound && (() => { const tag = takeTag(takes.settings); return tag ? <span className="st-take-tag nodrag" data-kind={tag.kind} data-take-tag="">{tag.text}</span> : null; })()}
            <span aria-hidden className="segment-card__sep">·</span>
            {/* The JOB picker: no "Job" caption — the menu's own value ("Image to Video ▾") says it's
                pickable. Writes `{ job, jobPicked: true }`, the SAME pair the panel door writes. */}
            <CardPicker value={seg.job} rows={jobRows as PickChoice<PickValue>[]} label={modeName(seg.job, plan.chosen?.spec)}
                display={startFromJob(seg)?.label /* FIX P1 (KC11-1): a Start from's job ALWAYS shows — `label` only shows when the value has no row */}
                className="segment-card__jobpick"
                onPick={v => update(seg.id, { job: v as Job, jobPicked: true })} />
            <span aria-hidden className="segment-card__sep">·</span>
            {/* The MODEL picker — no "Model" caption; it gets the rest of the line and ellipsises. */}
            <ModelMenu seg={seg} plan={plan} />
            {!sound && statusText && <span className={`segment-card__state segment-card__state--${seg.status}`}>{statusText}</span>}
        </StCardHead>
    );

    /* ── BACK = a READ-ONLY SUMMARY (owner GO 2026-11-14): which take is shown (honest, a failed try named), what made
       it, the engine line, the error / warning lines — and the Make button where it always was. NO editable setting and
       NO "Properties" button: every setting (the prompt first) is in the Properties panel (SegmentSettings), ONE door.
       Lock: properties-panel-lock.test.tsx. */
    const back = (
        <>
            <div className="segment-back__summary" data-back-summary="">
                {takeLine && <div className={`segment-back__take${seg.status === 'failed' ? ' is-failed' : ''}`} data-take-line="">{takeLine}</div>}
                {takes && <DraftFinishLine clipId={seg.clipId} take={takes.active + 1} settings={takes.settings} />}
                {takes && !sound && <LtxToolsButton clipId={seg.clipId} take={takes.active + 1} settings={takes.settings} />}
                {seg.prompt.trim() && <div className="segment-back__said" title={seg.prompt}>{seg.prompt.trim()}</div>}
                {takes && <TakeSettingsList settings={takes.settings} />}
                <MakerSettingsFold recipe={shotRecipeId(seg)} target={{ shotId: seg.id }} readOnly />
                {videoPlan && !sound && <PlanLines plan={videoPlan} compact />}
                {cableRun?.warnings.map(w => <div key={w} className="bm-sends__warn" role="alert">{w}</div>)}
                {cableRun?.refused && <div className="bm-sends__warn"><NoPictureHold ids={wiredBibleIds(cables)} testId="cable-refused" /></div>}
                {((seg.error && seg.status !== 'failed') || missing) && <div className="segment-card__note">{seg.error && seg.status !== 'failed' ? seg.error : `${missing}.`}</div>}
                {!sound && (seg.status === 'generating' ? progress : cellLine) && (
                    <div className="segment-card__note" role="status" data-video-cell-line>{seg.status === 'generating' ? progress : cellLine}</div>
                )}
            </div>
            <div className="segment-card__foot nodrag">
                {seg.unsavedTake && seg.status !== 'generating' && (
                    <button className="segment-card__btn"
                        title="Downloads the take that was already made — no new run, no new charge."
                        onClick={() => window.dispatchEvent(new CustomEvent('storytown:segment-retry-save', { detail: seg.id }))}>
                        Try saving again
                    </button>
                )}
                {/* VIDEO-J2: a plan stop (no tool picked, a tool the engine can't do) blocks Make with its plain words */}
                <button className="segment-card__btn segment-card__btn--go" disabled={!canMake || (!sound && !!videoPlan?.stop)} title={!sound ? videoPlan?.stop?.message : undefined} onClick={make}>{makeLabel}</button>
            </div>
        </>
    );

    /* ONE CARD (owner GO 2026-11-13): the root is StCard — head + the ONE frame (CardMedia) on the front, the shot's
       own controls on the back (`back`), the handles as its children. faceClass keeps the shot's older flip CSS. */
    const media = (
        /* t_b69416f6 — MOVE in the centre, CABLE on the sides, OVER THE PICTURE ONLY. The shot card's LEFT side
           carries the green sound plug (`audio-in`), so its cable strip is RIGHT only (owner).
           t_d5cdba41: NEVER `wired.wiredStart` as a src — that is a saved media KEY ("shot-img:…"), not a URL;
           `d.wiredStartUrl` is that same picture RESOLVED by the canvas for display (and it never sets the frame's
           shape — only the shot's own media does). `onMediaError` catches bytes that vanished between resolve and
           paint: loud, not a silent broken icon. */
        <CardMedia className="segment-front__media"
            kind={sound ? 'audio' : d.videoUrl ? 'video' : 'image'}
            src={sound ? d.videoUrl : d.videoUrl || d.posterUrl || d.wiredStartUrl}
            poster={d.posterUrl} player shape={shape}
            mediaClassName={sound ? 'segment-front__audio nodrag' : undefined}
            onMediaError={e => { if (!sound) (e.currentTarget.closest('.segment-front__media') as HTMLElement | null)?.setAttribute('data-media-missing', '1'); }}
            empty={!sound && wired.wiredStart ? (
                /* A picture IS wired in, but its bytes could not be resolved (Bin miss,
                   evicted IDB, cloud key with no local copy). Say so — loud, not silent. */
                <div className="segment-front__missing" role="status">
                    <span aria-hidden>⚠</span>
                    <span>Picture missing</span>
                </div>
            ) : (
                <div className="segment-front__empty">
                    {sound && <span className="segment-front__wave" aria-hidden>♪</span>}
                    <span>{seg.prompt.trim() ? `“${seg.prompt.trim().slice(0, 120)}${seg.prompt.length > 120 ? '…' : ''}”` : 'Nothing here yet'}</span>
                    <small>Double-click to write it</small>
                </div>
            )}>
            <CardZones sides="right" />
            {/* previs-4-card: where a Previs cable lands — "Movement: Previs 1A · take 3 · 4.0 s · fits" (greyed + why on hover) */}
            {!sound && <ShotMovementLine segId={seg.id} pick={seg.modelPick || (plan?.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : undefined)} aspect={seg.aspect || projectAspect || '16:9'} />}
        </CardMedia>
    );

    return (
        <StCard kind="segmentNode" flipped={flipped} selected={selected || openId === seg.id} busy={seg.status === 'generating'} failed={seg.status === 'failed'}
            className={`segment-card ${flipped ? 'is-flipped' : ''} ${selected || openId === seg.id ? 'is-open' : ''} ${seg.status === 'generating' ? 'is-busy' : ''} ${seg.status === 'done' ? 'is-done' : ''} ${seg.status === 'failed' ? 'is-failed' : ''} ${sound ? 'is-sound' : ''} ${audioSent ? 'is-audio-sent' : ''}`}
            style={{ '--card-ar': aspectForCss } as React.CSSProperties}
            aria-label={`${sound ? 'Sound' : 'Shot'} ${wired.label ?? wired.number ?? ''}`} onDoubleClick={toggle}
            faceClass={{ flip: 'segment-flip', front: 'segment-face segment-front', back: 'segment-face segment-back' }}
            head={Head} media={media} back={back}>
            {/* ═══ t_f326192d — THE WHOLE CARD IS THE TARGET ═══ the owner: "cables connect to the WHOLE CARD, not to
                one dot." Drop a cable ANYWHERE on this card and it connects: the MEANING is read from WHAT is on each end
                (muybridge-connect.resolveConnectionMeaning), then translated onto the real handles below. These two hub
                handles are the drop zone and the one grab spot; the per-role dots below are CSS-hidden, kept mounted so
                old wires and the wiring pass keep working. No `title` on the hubs on purpose (t_b69416f6). */}
            <Handle type="target" position={Position.Top} id="in"
                className="seg-port-hub seg-port-hub--in nodrag" />
            <Handle type="source" position={Position.Bottom} id="out"
                className="seg-port-hub seg-port-hub--out nodrag" />

            {!sound && <>
                {/* TWO inputs (owner t_870cf5ae → FINAL t_b84138da, 2026-10-24):
                    - ONE "Pictures" target, centred on the top edge, takes ANY number of picture wires.
                      Which picture is first/last/extra is chosen INSIDE the card (back face / Properties),
                      NOT by which dot you wired.
                    - "Prompt" target (id 'prompt', unchanged) is now SMALL and sits just left of it.
                    THE CHAIN IS GONE (t_2f9dcdbe): no 'chain-in' / 'chain-out' handles any more.
                    The legacy 'first' / 'last' / 'more' handles are GONE (t_b84138da): saved wires on
                    them are migrated onto 'pictures' on load (`migratePictureHandles` in muybridge-wiring),
                    the old role kept as `edge.data.frame`. Reading them is still supported
                    (`isPictureHandle` / `orderedPictureEdges`) so a project loaded BEFORE the migration
                    pass — or a hydration race — never loses a picture.
                    No always-on labels: each port shows its own word on hover (title), never as static
                    text over the dot (owner: the old seg-port-labels row is gone). */}
                <Handle type="target" position={Position.Top} id="prompt" className="seg-port seg-port--dir seg-port--prompt" style={{ left: 'calc(50% - 15px)' }} title="prompt — what happens in the shot (prompt / emotion / FX)" />
                    <Handle type="target" position={Position.Top} id="pictures" className="seg-port seg-port--pic seg-port--pictures" style={{ left: '50%' }} title="pictures — any picture wires in; choose first/last inside the card" />
                    {/* Job 4: Story Bible / camera cables land here (canvas-cables CABLE_IN) — a drop anywhere on the card finds it */}
                    <Handle type="target" position={Position.Top} id={CABLE_IN} className="seg-port seg-port--dir" style={{ left: 'calc(50% + 15px)' }} title="Story Bible / camera — sent as an @mention" />
                </>}
            {sound && <Handle type="target" position={Position.Top} id="prompt" className="seg-port seg-port--dir" style={{ left: '50%' }} title="prompt — Prompt card" />}
            {/* ═══ t_50fc8b6f — THE GREEN SOUND INPUT (the shot's `audio-in`) ═══
                A green cable from a sound card into THIS shot means "use this sound" — the SAME
                meaning `soundClipId` carries (`.segment-card__sound-in`, LEFT side, green; the same
                pearl as the sound card's own output, so the cable's ends match). It is rendered on
                BOTH the picture shot and the sound shot (music under a picture) — the ONE rule
                (`muybridge-connect.resolveConnectionMeaning`) writes every sound wire to this id,
                so a card that did NOT mount it made React Flow drop the cable (error 008: "couldn't
                create edge for target handle id 'audio-in'"). Rule: a rule that names a port must
                have a card that mounts it — never write the wire and hope.
                NO `nodrag` here on purpose: nothing inside the card needs dragging, and the class is
                reserved for real controls. It is a role dot like `pictures`/`prompt` — hidden while
                idle, softly visible while a cable is being dragged. */}
            <Handle type="target" position={Position.Left} id="audio-in" className="seg-port seg-port--audio" title="sound — a green cable from a sound card means “use this sound”" />
            {/* NO TAIL OVERLAY (owner, v1.98): the take slices exactly the shot's own length,
                so there is never a tail reaching past the cut to mark. */}

        </StCard>
    );
});

/* The shot's video player (▶ play with sound, one card at a time) moved into the ONE frame: card/CardMedia.tsx `ShotVideo`. */

/** What the shot's front frame shows and so whose shape it wears: its take (video / still), else the first wired
 *  picture (`wiredStartUrl`) — `shapeKey` is the vault key of whichever it is (the canvas sets both); nothing →
 *  the shape the shot ASKS for (its Aspect, else the film's). ONE rule: the full card and its light box. */
export function segmentFrame(d: Record<string, unknown>, segAspect: string | undefined, filmAspect: string | null | undefined): { url?: string; key?: string; asked: string } {
    const url = dataStr(d.videoUrl) || dataStr(d.posterUrl) || dataStr(d.wiredStartUrl);
    return { url, key: url ? dataStr(d.shapeKey) : undefined, asked: askedAspect(segAspect || filmAspect || '16:9') };
}

/** LIGHT BOX (light-size round 2): a sound = header + the slim sound row; a picture/video = header + the frame. */
export default withLightBox(MuybridgeSegmentNode, ({ data, soundShot, segAspect, filmAspect }) => soundShot
    ? { w: CARD_W, rows: HEAD_H + SOUND_ROW_H }
    : { w: CARD_W, rows: HEAD_H, frame: segmentFrame(data, segAspect, filmAspect) });

/** Resolve a vault key to a playable URL (for the front face). */
export async function segmentMediaUrl(key: string | undefined): Promise<string | undefined> {
    if (!key) return undefined;
    try { return (await resolveMediaUrls([key])).get(key); } catch { return undefined; }
}
