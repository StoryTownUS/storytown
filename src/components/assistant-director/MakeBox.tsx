'use client';
/* ═══════════════════════════════════════════════════════════════
   The Make box (owner 2026-11-12, phase 1: Make · Picture, Make · Video). Built ONCE: the AD panel mounts it in its
   ONE box today; the back of a node / the properties panel mount the same component later (phase 4).
   - Video works ON A SHOT: every chip, slot and the prompt READ the shot's own data and WRITE it through the same
     store write / canvas door the card uses (a slot = the cable on the canvas). The box keeps no copy. "a new card"
     keeps a draft only until the card is made (first slot filled, or Generate).
   - Every chip lists what the grid has; unreachable rows grayed with their unlock line; real W×H before the click.
   - NO PRICES anywhere in here (NO-PRICES lock). Generate = the director's click, calling the existing doors
     (lib/make-box/make-run). Results show as cards in the chat (MakeResultCard).
   Logic lives in lib/make-box/*; this file is the drawing + the live wiring.
   ═══════════════════════════════════════════════════════════════ */
import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, X, Plus, ImageOff } from 'lucide-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '@/components/ui/hover-card';
import { makeMode, SETTING_TITLE, TAKE_COUNTS, type MakeModeId, type MakeSetting } from '@/lib/make-box/make-modes';
import { targetRefusal, targetWords, NEW_CARD, type MakeTarget } from '@/lib/make-box/make-target';
import { videoEngineRows, videoQualityChoices, pictureEngineRows, bareCell, type EngineRow } from '@/lib/make-box/make-engines';
import { runVideoTakes, runPictureTakes, removeFromTimeline, putBackOnTimeline, type MakeResult, type PictureArgs, type RetakeSpec } from '@/lib/make-box/make-run';
import { liveMakeDeps, videoTargetOf, mentionNames, videoAskOf, videoSendLine, writeVideo, ensureShot, putFrame, addRef, removeRef, addPictureRef, pictureCellOf, PICTURE_RATIOS, PICTURE_RUN, pictureChoicesOf } from '@/lib/make-box/make-fill';
import { MakerSettingsFold } from '@/components/vpb/MakerSettingsRows';
import { shotRecipeId, pictureRecipeId } from '@/lib/maker-choices';
import { useMakeBox, type ResultMark } from '@/stores/make-box-store';
import { binIdOfKey } from '@/stores/ad-drawer-store';
import { ToDrawer } from './ADTakesDrawer';
import { useSegments } from '@/stores/segment-store';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useProjectStore } from '@/stores/project-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { useMuybridgeView } from '@/stores/muybridge-view-store';
import { useSegmentPlan, sizeAtShape, shotSizeValue, sizePatch, draftResolutionOf } from '@/components/vpb/SegmentSettings';
import { canonicalLength, isSoundJob, type Segment } from '@/lib/segments';
import { videoSizeSetting } from '@/components/vpb/ltx/video-cell';
import { isDfrModel, DFR_FPS } from '@/lib/dfr-engine';
import { withWiredEntries, referencePictureOf, refsWithoutPictureLine, mentionWarnings } from '@/lib/bible-mentions';
import type { BibleEntity, BinAsset } from '@/lib/schema';
import { openBinQuickLook } from '@/components/vpb/bin-quicklook-handle';
import { addBinAssetToTimeline } from '@/components/vpb/use-bin-item-actions';
import { useTimelineSink } from '@/components/vpb/ltx/timeline-sink';
import { binAssetKind } from '@/lib/bin-store';
import { getCachedMimeType } from '@/lib/media-url-cache';
import { MakeItsPicture, NoPictureHold } from '@/components/bible/MakeItsPicture';
import { BIBLE_DRAG_MIME } from '@/components/vpb/bible-canvas';
import { getMuybridgeReader, getClipKeyReader, getSegmentVersionSwitcher, getShotTakeDoors, showShotOnCanvas, getCanvasCardDoors, getToolCardRunDeps } from '@/components/vpb/ltx/muybridge-handle';
import { pictureCell, makeImageSend, engineWords } from '@/lib/image-tools/picture-cell';
import { pictureEngine } from '@/lib/image-tools/picture-actions';
import { engineMenu } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { pictureWordsOnly } from '@/lib/assistant-director/ad-media';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { useToastStore } from '@/stores/toast-store';
import { useMediaUrl } from '@/hooks/use-media-url';
import { askRetake } from './retake-ask';
import { TakeSettingsList } from '@/components/vpb/TakeSettingsList';
import { DraftFinishLine } from '@/components/vpb/DraftFinish';
import { LtxToolsButton } from '@/components/vpb/ltx/LtxToolsButton';
import { LoadingLine } from '@/components/ui/loading-line';

/** The result's record: a picture's run record, or a video take's OWN record read off its clip (the card back's record). */
function resultRecord(r: MakeResult): Record<string, string> | null {
    if (r.made) return r.made;
    if (!r.clipId || r.take == null) return null;
    try { return getClipKeyReader()?.(r.clipId)?.takes?.find((t) => t.take === r.take)?.settings ?? null; } catch { return null; }
}

const BIN_MIME = 'application/x-bin-asset';
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const toast = (r: { ok: true } | { ok: false; line: string; warn?: boolean }) => { if (!r.ok) useToastStore.getState().showToast(r.line, r.warn ? 'warning' : 'error'); };

/* ─── A setting chip: opens UPWARD, uppercase title, the rows ─── */
interface ChipRow { value: string; label: string; disabled?: boolean; unlock?: string }
function Chip({ setting, value, rows, onPick, testId }: { setting: MakeSetting; value: string; rows: ChipRow[]; onPick: (v: string) => void; testId?: string }) {
    const [open, setOpen] = useState(false);
    const on = rows.find((r) => r.value === value);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button" className="mk-chip" data-testid={testId ?? `mk-chip-${setting}`} aria-label={SETTING_TITLE[setting]}>
                    <span className="mk-chip__k">{SETTING_TITLE[setting]}</span> {on?.label ?? value ?? '—'} <span aria-hidden>▾</span>
                </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="mk-pop" data-testid={`mk-pop-${setting}`}>
                <div className="mk-pop__title">{SETTING_TITLE[setting]}</div>
                {rows.map((r) => (
                    <button key={r.value} type="button" role="option" aria-selected={r.value === value} disabled={r.disabled}
                        data-row={r.value} className={`mk-pop__row${r.value === value ? ' is-on' : ''}`} title={r.unlock}
                        onClick={() => { onPick(r.value); setOpen(false); }}>
                        <span>{r.label}</span>
                        {r.disabled && r.unlock && !r.label.includes(r.unlock) && <span className="mk-pop__unlock">{r.unlock}</span>}
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

const engineChipRows = (rows: EngineRow[]): ChipRow[] => rows.map((r) => ({ value: r.id, label: r.label, disabled: r.disabled, ...(r.unlock ? { unlock: r.unlock } : {}) }));


export default function MakeBox({ mode, onBack, onModes }: { mode: MakeModeId; onBack: () => void; /** The SAME "+" drawer (switch mode). */ onModes?: () => void }) {
    const m = makeMode(mode);
    return (
        <div className="mk-box" data-testid="make-box" data-mode={mode}>
            <div className="mk-head">
                {onModes && <button type="button" className="ad-icon-btn" onClick={onModes} aria-label="Show what the AD can do" title="Switch mode"><Plus size={14} /></button>}
                <span className="mk-mode" data-testid="mk-mode-chip">Make · {m.label}</span>
                <span className="ad-grow" />
                <button type="button" className="mk-back" onClick={onBack} data-testid="mk-back">✕ back to chat</button>
            </div>
            {mode === 'video' ? <VideoMake placeholder={m.placeholder} /> : <PictureMake placeholder={m.placeholder} />}
        </div>
    );
}

/* ═══ Make · Video ═══ */
function VideoMake({ placeholder }: { placeholder: string }) {
    const segments = useSegments((s) => s.segments);
    const selectedIds = useSegments((s) => s.selectedIds);
    const wiredById = useSegmentWired((s) => s.byId);
    const entities = useProjectStore((s) => s.project?.bibleEntities) ?? [];
    const projectAspect = useOutputAspect((s) => s.aspect);
    // The timeline's clip selection lives in the editor store (no subscription from here) — read through Muybridge's
    // own reader. ponytail: a 1 s look while the box is open; subscribe to the editor store if it ever lags.
    const [clipSel, setClipSel] = useState<string[]>([]);
    useEffect(() => {
        const look = () => { try { const ids = getMuybridgeReader()?.().selectedClipIds ?? []; setClipSel((p) => (p.join() === ids.join() ? p : ids)); } catch { /* closed */ } };
        look();
        const t = setInterval(look, 1000);
        return () => clearInterval(t);
    }, []);
    // The box's own fields live in the make-box store: the director's hand and the AD's fillMakeBox write the SAME ones.
    const picked = useMakeBox((s) => s.target);   // undefined = follow the selection
    const setPicked = useMakeBox((s) => s.setTarget);
    const draft = useMakeBox((s) => s.draft);
    // LENGTH LOCK: a "new card" draft is held to its engine's lengths too (draftSeg — the same rule the shot store applies).
    const { target, shot, seg } = useMemo(() => videoTargetOf(picked, segments, selectedIds, clipSel, draft), [picked, segments, selectedIds, clipSel, draft]);
    const write = (patch: Partial<Segment>) => writeVideo(target, patch);
    const plan = useSegmentPlan(seg);
    const refusal = targetRefusal(target, segments, 'video') ?? (seg && isSoundJob(seg.job) ? 'That shot makes sound, not video — pick a video shot or "a new card".' : null);

    // The engine the run will use + its REAL send, said before the click (the card's own videoCell call).
    const [cell, setCell] = useState<{ pin: string; line: string; notes: string[] } | { error: string } | null>(null);
    const names = useMemo(() => (seg ? mentionNames(seg, target === NEW_CARD, entities) : []), [seg, target, entities, wiredById]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!seg || refusal) { setCell(null); return; }
        let live = true;
        void (async () => {
            const { videoCell } = await import('@/components/vpb/ltx/video-cell');
            const c = await videoCell(videoAskOf(seg, names, projectAspect));
            if (!live) return;
            setCell('error' in c ? { error: c.error } : { pin: c.pick, notes: c.notes, line: videoSendLine(c) });
        })().catch((e) => { if (live) setCell({ error: `Couldn't check the engine: ${errText(e)}` }); });
        return () => { live = false; };
    }, [seg?.job, seg?.modelPick, seg?.duration, seg?.size, seg?.resolution, seg?.aspect, seg?.fps, seg?.dfrSpatial, projectAspect, names.join('|'), refusal]); // eslint-disable-line react-hooks/exhaustive-deps

    const takes = useMakeBox((s) => s.takes);
    const setTakes = useMakeBox((s) => s.setTakes);
    const running = useMakeBox((st) => st.running.video);
    const setRunning = (line: string) => useMakeBox.getState().setRunning('video', line);
    const addResult = useMakeBox((s) => s.addResult);

    /** A slot on a "new card" needs the card: make it first (free — nothing is generated), then follow it (make-fill). */
    const shotForSlot = (): string | null => {
        if (shot) return shot.id;
        if (target !== NEW_CARD) return null;
        // The engine the box SHOWS goes on the new card (never the "inherit the last shot's pick" default).
        const made = ensureShot(target, cell && !('error' in cell) ? cell.pin : undefined);
        if (!made.ok) { useToastStore.getState().showToast(made.error, 'error'); return null; }
        return made.id;
    };

    // REFERENCE PICTURES (owner 2026-11-13): a wired Bible card with no picture holds Generate (the runner refuses too).
    const wiredRefs = shot ? (wiredById[shot.id]?.cables ?? []).filter((c): c is { kind: 'bible'; entityId: string } => c.kind === 'bible').map((c) => c.entityId) : [];
    const hold = refsWithoutPictureLine(wiredRefs, entities);
    const warns = seg ? mentionWarnings(seg.prompt, seg.mentions, entities) : [];

    const generate = async () => {
        if (!cell || 'error' in cell || refusal || hold) return;
        setRunning(`Making take 1 of ${takes}…`);
        try {
            const out = await runVideoTakes({ target, pin: cell.pin, takes, draft: target === NEW_CARD ? { ...draft, modelPick: draft.modelPick ?? cell.pin } : undefined }, liveMakeDeps(),
                (r) => { addResult(r); setRunning(r.run < takes && r.ok ? `Making take ${r.run + 1} of ${takes}…` : ''); });
            if (target === NEW_CARD && out.shotId) { useMakeBox.getState().clearDraft(); setPicked(out.shotId); }
        } finally { setRunning(''); }
    };

    // Read back from the shot: what is wired (the canvas's own wiring store) and the shot's own panel slots.
    const wired = shot ? wiredById[shot.id] ?? {} : {};
    const refs = wiredRefs;
    const people = entities.filter((e) => e.type === 'character' || e.type === 'location' || e.type === 'object');
    const job = seg?.job ?? 'text-to-video';
    const engineRows = plan ? videoEngineRows(plan.ranked) : [];
    const quality = videoQualityChoices(engineRows, plan?.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : seg?.modelPick);
    const chosenId = plan?.chosen ? `${plan.chosen.model.manifestId}|${plan.chosen.model.modelId}` : bareCell(seg?.modelPick);
    const dfr = isDfrModel(plan?.chosen?.model.modelId);
    const fpsRows: ChipRow[] = dfr ? DFR_FPS.map((f) => ({ value: String(f), label: `${f} fps` }))
        : (plan?.chosen?.spec.fps ?? []).length ? [{ value: '', label: 'Auto' }, ...plan!.chosen!.spec.fps!.map((f) => ({ value: String(f), label: `${f} fps` }))] : [];
    const label = (id: string) => wiredById[id]?.label;
    const targetLine = target === NEW_CARD ? 'a new card' : shot ? `${targetWords(shot, label(shot.id))}${picked === undefined ? ' (selected)' : ''}` : target ? 'a shot that is gone' : 'nothing selected — pick a shot';

    return (
        <>
            <TargetLine line={targetLine} options={segments.filter((s) => !isSoundJob(s.job)).map((s) => ({ id: s.id, words: targetWords(s, label(s.id)) }))}
                onPick={(id) => { setPicked(id); if (id === NEW_CARD) useMakeBox.getState().clearDraft(); }} onFollow={() => setPicked(undefined)} following={picked === undefined} />
            {refusal && <div className="mk-refusal" role="alert" data-testid="mk-refusal">{refusal}</div>}
            {!refusal && (
                <div className="mk-slots" data-testid="mk-slots">
                    <FrameSlot name="First frame" url={wired.wiredStart} onKey={(k) => { const id = shotForSlot(); if (id) toast(putFrame(id, 'first', k)); }} />
                    {job !== 'audio-to-video' && <FrameSlot name="Last frame" url={wired.wiredEnd} onKey={(k) => { const id = shotForSlot(); if (id) toast(putFrame(id, 'last', k)); }} />}
                    <RefSlot name="Cast & places" ids={refs} entities={people} onAdd={(e) => { const id = shotForSlot(); if (id) toast(addRef(id, e)); }}
                        onRemove={shot ? (e) => void removeRef(shot.id, e).then(toast) : undefined} />
                </div>
            )}
            <textarea className="mk-prompt" data-testid="mk-prompt" aria-label="Prompt" placeholder={placeholder} rows={3}
                value={seg?.prompt ?? ''} disabled={!seg} onChange={(e) => write({ prompt: e.target.value })} />
            {seg && !refusal && plan && (
                <div className="mk-chips">
                    <Chip setting="engine" value={chosenId} rows={engineChipRows(engineRows)} onPick={(v) => write({ modelPick: v })} />
                    {quality.length > 0 && <Chip setting="quality" value={quality.find((q) => q.pick === chosenId)?.pick ?? ''}
                        rows={quality.map((q) => ({ value: q.pick, label: q.label, disabled: q.disabled, ...(q.unlock ? { unlock: q.unlock } : {}) }))} onPick={(v) => write({ modelPick: v })} />}
                    {plan.resolutionRows.length > 0 && <Chip setting="resolution" value={sizeAtShape(plan.resolutionRows, shotSizeValue(seg), plan.filmRes)}
                        rows={plan.resolutionRows.map((r) => ({ value: String(r.value), label: r.label, disabled: r.off, ...(r.why ? { unlock: r.why } : {}) }))}
                        onPick={(v) => write(sizePatch(v, draftResolutionOf(plan.chosen)))} />}
                    {plan.shapeRows.length > 0 && <Chip setting="ratio" value={seg.aspect ?? ''}
                        rows={plan.shapeRows.map((r) => ({ value: String(r.value), label: r.label, disabled: r.off, ...(r.why ? { unlock: r.why } : {}) }))}
                        onPick={(v) => write({ aspect: v || undefined })} />}
                    {plan.durationRows.length > 0 && <Chip setting="length" value={String(plan.lengthMade)}
                        rows={plan.durationRows.map((r) => ({ value: String(r.value), label: `${r.label} s`, disabled: r.off, ...(r.why ? { unlock: r.why } : {}) }))}
                        onPick={(v) => write({ duration: canonicalLength(seg.job, Number(v)), durationAuto: false })} />}
                    {fpsRows.length > 0 && <Chip setting="fps" value={seg.fps ? String(seg.fps) : dfr ? '24' : ''} rows={fpsRows}
                        onPick={(v) => write({ fps: Number(v) || undefined })} />}
                    <Chip setting="takes" value={String(takes)} rows={TAKE_COUNTS.map((n) => ({ value: String(n), label: `${n}` }))} onPick={(v) => setTakes(Number(v))} />
                </div>
            )}
            {/* MAKER SETTINGS (owner rule 2026-11-14): a your-GPU recipe's full settings, the SAME saved choices as Properties. */}
            {seg && !refusal && <MakerSettingsFold recipe={shotRecipeId(seg)} target={shot ? { shotId: shot.id } : null}
                makeTarget={() => { const id = shotForSlot(); return id ? { shotId: id } : null; }} />}
            <SendLine cell={cell} running={running} holdIds={wiredRefs} warns={warns} canGo={!!cell && !('error' in cell) && !refusal && !hold && !running && !!seg?.prompt.trim()} onGo={() => void generate()} />
        </>
    );
}

/* ═══ Make · Picture ═══ */
function PictureMake({ placeholder }: { placeholder: string }) {
    const entities = useProjectStore((s) => s.project?.bibleEntities) ?? [];
    const engines = useMemo(() => pictureEngine('text-to-image').options, []);
    const runnable = useMemo(() => engines.map((o) => ({ id: `${o.providerId}|${o.modelId}`, label: engineWords(o) })), [engines]);
    const rows = useMemo(() => pictureEngineRows(runnable, engineMenu('text-to-image', browserTruthContext())), [runnable]);
    // The box's own fields live in the make-box store (the AD's fillMakeBox writes the SAME ones).
    const pic = useMakeBox((s) => s.picture);
    const patch = useMakeBox((s) => s.patchPicture);
    const { ratio, quality, prompt, refs } = pic;
    const defaultId = useMemo(() => { const c = pictureCell('text-to-image', undefined, makeImageSend('16:9', 'hd'), 'Make an image'); return 'error' in c ? '' : c.cellId; }, []);
    const providerId = pic.providerId || defaultId;
    const { cell, pixels } = useMemo(() => pictureCellOf(pic, defaultId), [pic, defaultId]);
    const takes = useMakeBox((s) => s.takes);
    const setTakes = useMakeBox((s) => s.setTakes);
    const running = useMakeBox((st) => st.running.picture);
    const setRunning = (line: string) => useMakeBox.getState().setRunning('picture', line);
    const addResult = useMakeBox((s) => s.addResult);
    const people = entities.filter((e) => e.type === 'character' || e.type === 'location' || e.type === 'object');

    // REFERENCE PICTURES (owner 2026-11-13): a reference with no picture is never sent — Generate is held with the line.
    const hold = refsWithoutPictureLine(refs, entities);
    const warns = mentionWarnings(prompt, [], entities);

    const generate = async () => {
        if ('error' in cell || hold) return;
        // Story Bible references ride exactly as @mentions (the SAME resolver a wired Bible card uses).
        const words = withWiredEntries(prompt, [], refs, entities).text;
        const settings = pictureChoicesOf(cell.cellId);
        const args: PictureArgs = { prompt: pictureWordsOnly(words, engines.map((o) => o.modelName)), providerId: cell.cellId, aspectRatio: ratio, quality, ...(settings ? { settings } : {}) };
        setRunning(`Making ${takes > 1 ? `1 of ${takes}` : 'the picture'}…`);
        try { await runPictureTakes(args, takes, liveMakeDeps(), (r) => { addResult(r); setRunning(r.run < takes && r.ok ? `Making ${r.run + 1} of ${takes}…` : ''); }); }
        finally { setRunning(''); }
    };

    return (
        <>
            <div className="mk-target" data-testid="mk-target">Making for: <b>a new picture card</b> <span className="mk-dim">(Bin + canvas)</span></div>
            <div className="mk-slots">
                <RefSlot name="Reference pictures (Story Bible)" ids={refs} entities={people}
                    onAdd={(id) => toast(addPictureRef(id))} onRemove={(id) => patch({ refs: refs.filter((x) => x !== id) })} />
            </div>
            <textarea className="mk-prompt" data-testid="mk-prompt" aria-label="Prompt" placeholder={placeholder} rows={3} value={prompt} onChange={(e) => patch({ prompt: e.target.value })} />
            <div className="mk-chips">
                <Chip setting="engine" value={providerId} rows={engineChipRows(rows)} onPick={(v) => patch({ providerId: v })} />
                <Chip setting="quality" value={quality} rows={[{ value: 'hd', label: 'HD' }, { value: '4k', label: '4K' }]} onPick={(v) => patch({ quality: v === '4k' ? '4k' : 'hd' })} />
                <Chip setting="ratio" value={ratio} rows={PICTURE_RATIOS.map((a) => ({ value: a, label: a }))} onPick={(v) => patch({ ratio: v })} />
                <Chip setting="takes" value={String(takes)} rows={TAKE_COUNTS.map((n) => ({ value: String(n), label: `${n}` }))} onPick={(v) => setTakes(Number(v))} />
            </div>
            <MakerSettingsFold recipe={pictureRecipeId(providerId)} target={{ runId: PICTURE_RUN }} />
            <SendLine cell={'error' in cell ? { error: cell.error } : { pin: cell.cellId, line: `${cell.words} · ${pixels}`, notes: [] }} running={running} holdIds={refs} warns={warns}
                canGo={!('error' in cell) && !hold && prompt.trim().length >= 3 && !running} onGo={() => void generate()} />
        </>
    );
}

/* ─── Pieces ─── */
function TargetLine({ line, options, onPick, onFollow, following }: { line: string; options: { id: string; words: string }[]; onPick: (id: MakeTarget) => void; onFollow: () => void; following: boolean }) {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button" className="mk-target" data-testid="mk-target">Making for: <b>{line}</b> ▾</button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="mk-pop">
                <div className="mk-pop__title">MAKING FOR</div>
                <button type="button" className="mk-pop__row" data-row="new" onClick={() => { onPick(NEW_CARD); setOpen(false); }}>a new card</button>
                {!following && <button type="button" className="mk-pop__row" onClick={() => { onFollow(); setOpen(false); }}>follow what I select</button>}
                {options.map((o) => (
                    <button key={o.id} type="button" className="mk-pop__row" data-row={o.id} onClick={() => { onPick(o.id); setOpen(false); }}>{o.words}</button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

function FrameSlot({ name, url, onKey }: { name: string; url?: string; onKey: (mediaKey: string) => void }) {
    const [over, setOver] = useState(false);
    // The shot keeps a vault KEY (durable); resolve it for DISPLAY only (a key is not an <img> src — live 2026-11-12
    // the First frame slot showed a broken picture). Plain http(s)/data refs show as they are.
    const isPlain = !!url && /^(https?:|data:)/.test(url);
    const resolved = useMediaUrl(isPlain ? null : url);
    const shown = isPlain ? url : resolved;
    return (
        <div className={`mk-slot${over ? ' is-over' : ''}`} data-testid={`mk-slot-${name}`}
            onDragOver={(e) => { if (e.dataTransfer.types.includes(BIN_MIME)) { e.preventDefault(); setOver(true); } }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
                setOver(false);
                const raw = e.dataTransfer.getData(BIN_MIME);
                if (!raw) return;
                e.preventDefault();
                try {
                    const a = JSON.parse(raw) as { mediaKey?: string; type?: string };
                    if (!a.mediaKey || (a.type && a.type !== 'image')) { useToastStore.getState().showToast(`${name} takes a picture from the Bin.`, 'warning'); return; }
                    onKey(a.mediaKey);
                } catch { useToastStore.getState().showToast('That drop could not be read — drag the picture from the Bin.', 'error'); }
            }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {shown ? <img src={shown} alt={name} className="mk-slot__pic" /> : url ? <span className="mk-slot__empty"><LoadingLine text="Loading the picture…" /></span> : <span className="mk-slot__empty">Drop a Bin picture</span>}
            <span className="mk-slot__name">{name}</span>
        </div>
    );
}

/** One reference chip: the entry's picture as a thumbnail, a bigger preview on hover / keyboard focus. The picture is a
 *  vault key resolved for DISPLAY (useMediaUrl) — never an <img src> key. No picture = marked, and said on hover. */
function RefChip({ id, entity, onRemove }: { id: string; entity?: BibleEntity; onRemove?: (id: string) => void }) {
    const pic = entity ? referencePictureOf(entity) : null;
    const url = useMediaUrl(pic && 'mediaKey' in pic ? pic.mediaKey : null);
    const none = !!pic && 'none' in pic;
    const name = entity?.name ?? 'removed from the Story Bible';
    return (
        <HoverCard openDelay={200} closeDelay={80}>
            <HoverCardTrigger asChild>
                <span className={`mk-ref${none ? ' is-nopic' : ''}`} data-ref={id} data-nopic={none ? 'true' : undefined} tabIndex={0}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url ? <img src={url} alt="" className="mk-ref__thumb" /> : none ? <ImageOff size={11} aria-label="no picture" /> : null}
                    {name}
                    {none && <MakeItsPicture entityId={id} className="mk-ref__make" />}
                    {onRemove && <button type="button" className="mk-ref__x" aria-label={`Take ${entity?.name ?? 'it'} out`} onClick={() => onRemove(id)}><X size={10} /></button>}
                </span>
            </HoverCardTrigger>
            {entity && (
                <HoverCardContent side="top" align="start" className="mk-pop mk-ref-preview" data-testid="mk-ref-preview">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url ? <img src={url} alt={entity.name} className="mk-ref-preview__pic" /> : none ? <div className="mk-ref-preview__none">No picture yet.</div> : <div className="mk-pop__unlock"><LoadingLine text="Loading the picture…" /></div>}
                    <div className="mk-ref-preview__name">{entity.name}</div>
                </HoverCardContent>
            )}
        </HoverCard>
    );
}

/** A row in the + picker: thumbnail + name. No picture = greyed and NEVER added — the row is "Make its picture" (goes to
 *  the entry's picture tool in the Story Bible, lib/make-its-picture). */
function RefPickRow({ e, onPick }: { e: BibleEntity; onPick: (id: string) => void }) {
    const pic = referencePictureOf(e);
    const url = useMediaUrl('mediaKey' in pic ? pic.mediaKey : null);
    if ('none' in pic) return (
        // The WHOLE row is the "Make its picture" door (owner: easy) — a click anywhere goes to the entry's picture tool.
        <div className="mk-pop__row mk-pick is-nopic" data-row={e.id} title="No picture yet." role="button" tabIndex={0}
            onClick={(ev) => { if ((ev.target as HTMLElement).closest('[data-make-picture]')) return; (ev.currentTarget.querySelector('[data-make-picture]') as HTMLElement | null)?.click(); }}
            onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); (ev.currentTarget.querySelector('[data-make-picture]') as HTMLElement | null)?.click(); } }}>
            <span className="mk-pick__line"><span className="mk-pick__thumb"><ImageOff size={12} /></span>{e.name}</span>
            <span className="mk-pop__unlock">no picture yet · <MakeItsPicture entityId={e.id} /></span>
        </div>
    );
    return (
        <button type="button" className="mk-pop__row mk-pick" data-row={e.id} onClick={() => onPick(e.id)}>
            <span className="mk-pick__line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url ? <img src={url} alt="" className="mk-pick__thumb" /> : <span className="mk-pick__thumb" />}
                {e.name}
            </span>
        </button>
    );
}

function RefSlot({ name, ids, entities, onAdd, onRemove }: { name: string; ids: string[]; entities: BibleEntity[]; onAdd: (id: string) => void; onRemove?: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    const byId = new Map(entities.map((e) => [e.id, e]));
    // A no-picture entry can't come in by ANY way in (picker or a drop from the shelf) — said, never added.
    const add = (id: string) => {
        const e = byId.get(id);
        const pic = e ? referencePictureOf(e) : null;
        if (pic && 'none' in pic) { useToastStore.getState().showToast(pic.none, 'warning'); return; }
        onAdd(id);
    };
    return (
        <div className="mk-slot mk-slot--refs" data-testid="mk-slot-refs"
            onDragOver={(e) => { if (e.dataTransfer.types.includes(BIBLE_DRAG_MIME)) e.preventDefault(); }}
            onDrop={(e) => {
                const raw = e.dataTransfer.getData(BIBLE_DRAG_MIME);
                if (!raw) return;
                e.preventDefault();
                try { const d = JSON.parse(raw) as { entityId?: string }; if (d.entityId) add(d.entityId); } catch { useToastStore.getState().showToast('That drop could not be read — drag it from the Story Bible shelf.', 'error'); }
            }}>
            <span className="mk-slot__name">{name}</span>
            <span className="mk-refs">
                {ids.map((id) => <RefChip key={id} id={id} entity={byId.get(id)} onRemove={onRemove} />)}
                <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild><button type="button" className="mk-ref mk-ref--add" aria-label="Add from the Story Bible"><Plus size={11} /></button></PopoverTrigger>
                    <PopoverContent side="top" align="start" className="mk-pop" data-testid="mk-pop-refs">
                        <div className="mk-pop__title">STORY BIBLE</div>
                        {entities.length === 0 && <div className="mk-pop__unlock">No characters, places or props in the Story Bible yet.</div>}
                        {entities.filter((e) => !ids.includes(e.id)).map((e) => (
                            <RefPickRow key={e.id} e={e} onPick={(id) => { add(id); setOpen(false); }} />
                        ))}
                    </PopoverContent>
                </Popover>
            </span>
        </div>
    );
}

function SendLine({ cell, running, canGo, onGo, holdIds = [], warns = [] }: { cell: { pin: string; line: string; notes: string[] } | { error: string } | null; running: string; canGo: boolean; onGo: () => void;
    /** The picked / wired references: one with no picture holds Generate, said in red + "Make its picture" (never sent). */ holdIds?: string[]; /** Typed @mention warnings, said BEFORE Generate. */ warns?: string[] }) {
    return (
        <div className="mk-send">
            <span className="mk-send__what" data-testid="mk-pixels">
                {running || (cell ? ('error' in cell ? <span className="mk-refusal-inline" role="alert">{cell.error}</span> : cell.line) : '')}
                {cell && !('error' in cell) && !running && cell.notes.map((n) => <span key={n} className="mk-note">{n}</span>)}
                {!running && <NoPictureHold ids={holdIds} className="mk-refusal-inline" testId="mk-hold" />}
                {!running && warns.map((w) => <span key={w} className="mk-note" data-testid="mk-warn">{w}</span>)}
            </span>
            <button type="button" className="mk-generate" data-testid="mk-generate" disabled={!canGo} onClick={onGo}><Sparkles size={13} /> Generate</button>
        </div>
    );
}

/* ═══ The result card in the chat ═══
   ad-takes-drawer (owner DECIDED 2026-11-14): in the chat it slides into the AD drawer after MOVE_AFTER_MS (ToDrawer);
   the drawer's hover shows THIS SAME card (`inDrawer`). Kept / off / Retake making / note live in the store by result id
   (useMakeBox.marks), so both places show one state and call the same functions. */
const NO_MARK: ResultMark = {};

/** The take doors Remove / Put back use (the live Muybridge handles). */
const takeDoors = () => ({ clipKey: (id: string) => getClipKeyReader()?.(id)?.mediaKey ?? null, switcher: getSegmentVersionSwitcher(),
    shotClip: (id: string) => useSegments.getState().segments.find((s) => s.id === id)?.clipId ?? null, takes: getShotTakeDoors() });

/** Retake / Remake — ONE function for the result card AND the drawer's every asset (ad-drawer-5). SHIP R-3: it spends
 *  money, so the same ask card as every paid run first (retake-ask), never at once. A refusal is said by `say`. */
export async function retakeAsking(again: RetakeSpec, say: (line: string) => void): Promise<void> {
    if (!(await askRetake(again, say))) return;
    const add = useMakeBox.getState().addResult;
    if (again.mode === 'video') await runVideoTakes({ target: again.shotId, pin: again.pin, takes: 1 }, liveMakeDeps(), add);
    else await runPictureTakes(again.args, 1, liveMakeDeps(), add);
}

/** An action button: `why` set = it can't do it here → shown greyed with the reason on hover, never a dead click. */
export function ActBtn({ why, title, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { why?: string }) {
    return <button type="button" {...p} data-act="" disabled={!!why || p.disabled} title={why || title} />;
}

/** The thumbnail = a still frame (a video is muted, never the browser's own controls / ⋮ menu) with a small ▶;
 *  its click opens the Bin's OWN viewer (BinQuickLook) on that Bin item by id (ad-drawer-5). */
export function ViewerThumb({ binId, play, onOpen, children }: { binId: string | null; play?: boolean; onOpen?: () => void; children: React.ReactNode }) {
    return (
        <button type="button" className="ad-dt__open" data-testid="ad-drawer-open" data-bin-id={binId ?? ''} disabled={!binId}
            title={binId ? 'Open it in the viewer' : 'Not in the Bin yet, so the viewer can\'t open it'}
            onClick={(e) => { e.stopPropagation(); if (onOpen) { onOpen(); return; } try { openBinQuickLook(binId!); } catch (err) { useToastStore.getState().showToast(err instanceof Error ? err.message : String(err), 'error'); } }}>
            {children}
            {play && <span className="ad-dt__play" aria-hidden>▶</span>}
        </button>
    );
}

/** Where a Bin asset sits: its shot (by the clip's takes) and whether the shot's clip shows it right now. */
export function shotOfKey(key: string): { seg: Segment; take?: number; current: boolean } | null {
    const read = getClipKeyReader();
    for (const seg of useSegments.getState().segments) {
        const c = seg.clipId ? read?.(seg.clipId) : null;
        if (!c) continue;
        const t = c.takes?.find((x) => x.key === key);
        if (t || c.mediaKey === key) return { seg, take: t?.take, current: c.mediaKey === key };
    }
    return null;
}

/** The drawer's action row for a Bin asset that is NOT a Make box take (AD-tool / GPU takes, pictures, sounds, files):
 *  Remake (the shot's own Make, asking first) · Put in / Remove from timeline (the Bin's add door; a shot's take = the
 *  take doors) · See on canvas (its shot / its card; else the Bin drop's card). Every button is there; one it can't
 *  do is greyed with the reason on hover. By Bin id + vault key, never a list position. */
export function AssetActions({ a }: { a: BinAsset }) {
    useSegments((s) => s.segments);   // re-read the shot when the film changes
    const sink = useTimelineSink();
    const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [off, setOff] = useState(false);   // ponytail: this view's own "just removed" (a remount forgets it; the shot is the truth)
    const fk = binAssetKind(a, getCachedMimeType);   // bin-labels: the FILE's kind, never the key prefix
    const kind = fk === 'still' ? 'image' : fk;
    const at = shotOfKey(a.mediaKey);
    const toolMade = at?.seg.versions?.some((v) => v.mediaKey === a.mediaKey && v.madeBy !== 'original');
    const say = (ok: boolean) => (text: string) => setNote({ ok, text });
    const remakeWhy = !at ? (kind === 'image' ? 'No record of how this picture was made here — make a new one in the Make box.' : 'Not on a shot, so there is nothing to remake it from.')
        : toolMade ? 'Made by a tool on the shot — run that tool again from the clip\'s right-click menu.'
        : !at.seg.modelPick ? 'No engine is picked on this shot — pick one on the shot first.' : '';
    const remake = async () => {
        if (!at?.seg.modelPick) return;
        setBusy(true);
        try { await retakeAsking({ mode: 'video', shotId: at.seg.id, pin: at.seg.modelPick }, say(false)); } catch (e) { say(false)(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    };
    const asTake = at && { take: at.take, run: at.take ?? 1, clipId: at.seg.clipId, mediaKey: a.mediaKey, shotId: at.seg.id };
    const onShot = !!at?.current || off;
    const lineWhy = kind === 'image' ? 'A picture can\'t go on the timeline by itself — make a video from it.'
        : !onShot && !sink ? 'The timeline is not open — open Muybridge to put it in.' : '';
    const line = () => {
        if (asTake && onShot) {
            const m = (off ? putBackOnTimeline : removeFromTimeline)(asTake, takeDoors());
            say(m.ok)(m.line);
            if (m.ok) setOff(!off);
            return;
        }
        addBinAssetToTimeline(a).then(say(true), (e) => say(false)(e instanceof Error ? e.message : String(e)));
    };
    const cardOf = () => getToolCardRunDeps()?.getNodes().find((n) => n.data?.mediaKey === a.mediaKey)?.id ?? null;
    const card = at ? null : cardOf();
    const seeOnCanvas = () => {
        if (at) { showShotOnCanvas(at.seg.id); return; }
        useMuybridgeView.getState().setView('canvas');
        const doors = getCanvasCardDoors();
        if (!doors) { say(false)('The canvas is opening — press it again once it shows.'); return; }
        if (card) { doors.reveal?.(card); return; }
        const r = doors.putBinAsset(a.id, { free: true });
        if (!r.ok) { say(false)(`${r.error} Nothing was put on the canvas.`); return; }
        doors.reveal?.(r.cardId);
        say(true)('Put on the canvas as a card.');
    };
    return (
        <>
            {note && <div className={note.ok ? 'mk-dim' : 'mk-refusal-inline'} role={note.ok ? undefined : 'alert'}>{note.text}</div>}
            <div className="mk-result__btns" data-testid="ad-drawer-actions">
                <ActBtn why={remakeWhy} disabled={busy} onClick={() => void remake()}>{busy ? 'Making…' : 'Remake'}</ActBtn>
                <ActBtn why={lineWhy} onClick={line}>{onShot ? (off ? 'Put back on timeline' : 'Remove from timeline') : 'Put in timeline'}</ActBtn>
                <ActBtn onClick={seeOnCanvas}>{at || card ? 'See on canvas' : 'Put on canvas'}</ActBtn>
            </div>
        </>
    );
}

export function MakeResultCard({ r, inDrawer }: { r: MakeResult; inDrawer?: boolean }) {
    const [url, setUrl] = useState<string | null | undefined>(undefined); // undefined = still loading
    const m = useMakeBox((s) => s.marks[r.id]) ?? NO_MARK;
    const setM = (p: Partial<ResultMark>) => useMakeBox.getState().mark(r.id, p);
    const setNote = (note: { ok: boolean; text: string } | null) => setM({ note });
    const note = m.note ?? null;
    const busy = !!m.busy;
    const setBusy = (b: boolean) => setM({ busy: b });
    const binId = useProjectStore((s) => binIdOfKey(s.project?.binAssets ?? [], r.mediaKey));
    useEffect(() => {
        let live = true;
        // Display only — the kept value is the vault key (r.mediaKey), never this session URL.
        if (r.mediaKey) void resolveMediaUrl(r.mediaKey).then((u) => { if (live) setUrl(u); }, () => { if (live) setUrl(null); });
        return () => { live = false; };
    }, [r.mediaKey]);
    // Keep · Retake · Remove from timeline (owner 2026-11-13). The take is ALREADY on its shot's spot (the card's run put it
    // there). Remove = the version switcher puts the previous take back; a FIRST take's clip leaves the timeline (the take
    // stays in the Bin and on the shot). Nothing is ever deleted (lib/make-box/make-run).
    const kept = !!m.kept;
    const setKept = (k: boolean) => setM({ kept: k });
    const off = !!m.off;
    const setOff = (o: boolean) => setM({ off: o });
    const remove = () => { const m = removeFromTimeline(r, takeDoors()); setNote({ ok: m.ok, text: m.line }); if (m.ok) setOff(true); };
    const putBack = () => { const m = putBackOnTimeline(r, takeDoors()); setNote({ ok: m.ok, text: m.line }); if (m.ok) setOff(false); };
    const retake = async () => {
        setBusy(true);
        try { await retakeAsking(r.again, (line) => setNote({ ok: false, text: line })); } finally { setBusy(false); }
    };
    const seeOnCanvas = () => {
        if (r.shotId) { showShotOnCanvas(r.shotId); return; }
        useMuybridgeView.getState().setView('canvas');
        if (r.cardId) getCanvasCardDoors()?.reveal?.(r.cardId);
    };
    // Why a button can't run here. The chat hides it; the drawer shows it greyed with the reason (ad-drawer-5).
    const retakeWhy = kept ? 'Kept — this is the take you chose.' : r.again.mode === 'picture' || r.again.shotId ? '' : 'This take\'s shot is gone, so it can\'t be retaken.';
    const lineWhy = !r.ok ? 'This take was not made.' : kept ? 'Kept — it stays where it is.'
        : r.mode !== 'video' ? 'A picture can\'t go on the timeline by itself — make a video from it.' : r.clipId ? '' : 'This take never reached the timeline.';
    const canvasWhy = r.shotId || r.cardId ? '' : 'This take is not on the canvas.';
    const shows = (why: string) => inDrawer || !why;
    const state = !r.ok ? 'is-failed' : r.checked ? 'is-ok' : 'is-unchecked';
    const head = r.ok ? `${r.mode === 'video' ? 'Video' : 'Picture'} · take ${r.take ?? r.run}` : `${r.mode === 'video' ? 'Video' : 'Picture'} · not made`;
    const thumb = url && (r.mode === 'video'
        ? <video src={url} className="mk-result__thumb" muted playsInline preload="metadata" {...(inDrawer ? {} : { controls: true })} />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={url} alt="" className="mk-result__thumb" />);
    const card = (
        <div className={`mk-result ${state}`} data-testid="mk-result" data-ok={String(r.ok)} role={r.ok ? undefined : 'alert'}>
            {/* ad-drawer-4: the vault has no file for this take → said plainly, never an empty grey box. */}
            {r.ok && r.mediaKey && url === null && <div className="mk-result__thumb mk-result__missing" role="alert" data-testid="mk-missing">{r.mode === 'video' ? 'Video' : 'Picture'} not found in the Bin</div>}
            {thumb && (inDrawer ? <ViewerThumb binId={binId} play={r.mode === 'video'}>{thumb}</ViewerThumb> : thumb)}
            <div className="mk-result__body">
                <div className="mk-result__head">{head}{r.runs > 1 ? ` (${r.run} of ${r.runs})` : ''}</div>
                <div className="mk-result__line">{r.line}</div>
                {r.measured && <div className="mk-result__measured" data-testid="mk-measured">Measured: {r.measured}</div>}
                {r.ok && r.where && <div className="mk-dim">{r.where}</div>}
                {r.ok && r.mode === 'video' && r.clipId && r.take != null && <DraftFinishLine clipId={r.clipId} take={r.take} settings={resultRecord(r)} />}
                {r.ok && r.mode === 'video' && <LtxToolsButton clipId={r.clipId} take={r.take ?? undefined} settings={resultRecord(r)} />}
                {r.ok && <details className="maker-fold" data-testid="mk-made"><summary>Settings used · Words sent to the model</summary><TakeSettingsList settings={resultRecord(r)} muted /></details>}
                {note && <div className={note.ok ? 'mk-dim' : 'mk-refusal-inline'} role={note.ok ? undefined : 'alert'}>{note.text}</div>}
                {kept && <div className="mk-dim" data-testid="mk-kept">Kept</div>}
                <div className="mk-result__btns" data-testid={inDrawer ? 'ad-drawer-actions' : undefined}>
                    {r.ok && !kept && !off && <button type="button" data-testid="mk-keep" onClick={() => setKept(true)}>Keep</button>}
                    {shows(retakeWhy) && <ActBtn why={retakeWhy} disabled={busy} onClick={() => void retake()}>{busy ? 'Making…' : 'Retake'}</ActBtn>}
                    {shows(lineWhy) && (off
                        ? <ActBtn why={lineWhy} data-testid="mk-put-back" onClick={putBack}>Put back on timeline</ActBtn>
                        : <ActBtn why={lineWhy} data-testid="mk-remove" onClick={remove}>Remove from timeline</ActBtn>)}
                    {shows(canvasWhy) && <ActBtn why={canvasWhy} onClick={seeOnCanvas}>See on canvas</ActBtn>}
                </div>
            </div>
        </div>
    );
    if (inDrawer) return card;
    // A failure stays in the chat (loud errors); a Retake making holds the card until its result lands; no Bin item = nowhere to go.
    return <ToDrawer chatId={r.id} label={head} binId={binId} hold={!r.ok || busy} since={r.madeAt}>{card}</ToDrawer>;
}
