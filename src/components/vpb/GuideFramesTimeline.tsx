/* ═══════════════════════════════════════════════════════════════
   GuideFramesStrip — GUIDE FRAMES on a Change it card (owner GO 2026-12-09). The strip FOLLOWS THE MODEL
   (ModelSpec.guideFrames → grid `guideFramesOf`):
     pinned    — scrub the monitor → "+ Add" grabs THAT exact frame of the source take (real pixels, saved to the Bin
                 via putMediaToBin + MediaKey) and pins it at its time; drag to move, ✕ removes, up to the model's max.
     start-end — two fixed spots, Start and End, with their strength rows beside them.
   Every pin gets its NEW look from a small menu: Paint over it (the image editor) · Make it with a picture model (the
   image editor's own describe/edit path, the card's words prefilled, its own engine list + Run) · Pick from the Bin.
   Until then it says "original frame — give it a look" and Make it is blocked (guide-frames `guideBlock`).
   Pins are identified by id (never array position). Track / pin / playhead markup + CSS copied from KeyframeTimeline.
   `monitor` absent = the small card's summary line (count + a tiny row of thumbs).
   ═══════════════════════════════════════════════════════════════ */
'use client';

import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { GuideFramesSpec } from '@/lib/studio-bridge/types';
import { pinsForSpec, guideStripWords, NO_LOOK_YET, type GuidePin } from '@/lib/studio-bridge/guide-frames';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { bell } from '@/stores/error-log-store';
import { appToast } from '@/hooks/use-app-toast';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { ImageEditor } from '@/components/ImageEditor';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import './KeyframeTimeline.css';

/** What the Expand window's monitor lends the strip (ToolExpandOverlay). */
export interface ExpandMonitor {
    playhead: number;
    duration: number;
    seek: (sec: number) => void;
    /** The frame under the playhead of the SOURCE take, as a PNG (real pixels). Throws its plain reason. */
    grab: () => Promise<Blob>;
    /** Why a grab can't happen now (no clip, showing the result…), else null. */
    cantGrab: string | null;
}

export interface GuideFramesStripProps {
    spec: GuideFramesSpec;
    pins: GuidePin[];
    onChange: (pins: GuidePin[]) => void;
    engineName: string;
    /** The card's words — prefilled into "Make it with a picture model". */
    prompt: string;
    /** "Shot 1A · Take 4" — the Bin label of a grabbed frame. */
    sourceLabel?: string;
    monitor?: ExpandMonitor;
    /** Start + End: the strength rows drawn beside each spot. */
    startExtra?: ReactNode;
    endExtra?: ReactNode;
}

const secs = (at: number) => `${at.toFixed(2)} s`;
const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `pin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

/** A still into the Bin (durable: putMediaToBin + MediaKey.newPicture) — its MediaKey. Loud on failure. */
async function stillToBin(blob: Blob, label: string, modifier: string): Promise<string> {
    const [{ useProjectStore }, { MediaKey }, { putMediaToBin }] = await Promise.all([
        import('@/stores/project-store'), import('@/lib/schema'), import('@/lib/bin-media')]);
    const pid = useProjectStore.getState().project?.id;
    if (!pid) throw new Error('no project is open — nothing was saved.');
    const key = MediaKey.newPicture(pid, `${Date.now()}-${newId().slice(0, 8)}`);
    await putMediaToBin(blob, { mediaKey: key, type: modifier === 'guide-frame-look' ? 'edit' : 'gen', label, lineage: { modifier } });
    return key;
}

function useKeyUrl(key: string | undefined): string | null {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        if (!key) { setUrl(null); return; }
        resolveMediaUrl(key).then(u => { if (live) setUrl(u ?? null); })
            .catch(e => { if (live) setUrl(null); bell(`A guide frame picture could not be read from the Bin: ${e instanceof Error ? e.message : String(e)}`, 'error', undefined, 'VPB · Guide frames'); });
        return () => { live = false; };
    }, [key]);
    return url;
}

function Thumb({ pin, small }: { pin: GuidePin; small?: boolean }) {
    const url = useKeyUrl(pin.lookKey ?? pin.frameKey);
    return url ? <img className={small ? 'guide-strip__mini' : 'kf-timeline__pin-thumb'} src={url} alt="" draggable={false} />
        : <div className={small ? 'guide-strip__mini' : 'kf-timeline__pin-empty'} />;
}

export default function GuideFramesStrip({ spec, pins, onChange, engineName, prompt, sourceLabel, monitor, startExtra, endExtra }: GuideFramesStripProps) {
    const used = pinsForSpec(spec, pins);
    const [editing, setEditing] = useState<{ id: string; mode: 'paint' | 'model'; url: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const latest = useRef(pins);
    latest.current = pins;
    const put = (id: string, patch: Partial<GuidePin>) => onChange(latest.current.map(p => (p.id === id ? { ...p, ...patch } : p)));
    const remove = (id: string) => onChange(latest.current.filter(p => p.id !== id));
    /** A refusal (max reached, no clip, already pinned): plain words on the strip + the error log — never silent. */
    const refuse = (m: string) => { setNote(m); bell(m, 'warning', undefined, 'VPB · Guide frames'); };
    const fail = (what: string, e: unknown) => {
        const m = `${what}: ${e instanceof Error ? e.message : String(e)}`;
        setNote(m);
        appToast.error(m, undefined, 'VPB · Guide frames');
        bell(m, 'error', undefined, 'VPB · Guide frames');
    };

    // ── the small card: count + a tiny row of thumbs ──
    if (!monitor) {
        return (
            <div className="guide-strip guide-strip--mini" data-testid="guide-frames-mini" title="Open ⤢ Expand to pin and change guide frames">
                <span>{guideStripWords(spec, pins)}</span>
                {used.length > 0 && <span className="guide-strip__minis">{used.slice(0, 8).map(p => <Thumb key={p.id} pin={p} small />)}</span>}
            </div>
        );
    }

    /** Grab the frame under the playhead (or at `at`) → the Bin → a pin (new, or the Start/End spot). */
    const grabAt = async (slot?: 'start' | 'end') => {
        if (monitor.cantGrab) { refuse(monitor.cantGrab); return; }
        if (!slot && used.length >= (spec.kind === 'pinned' ? spec.max : 2)) {
            refuse(`${engineName} takes at most ${spec.kind === 'pinned' ? spec.max : 2} guide frames (the maker's limit).`);
            return;
        }
        setBusy(true); setNote(null);
        try {
            if (slot) monitor.seek(slot === 'start' ? 0 : Math.max(0, monitor.duration - 0.05));
            if (slot) await new Promise(r => setTimeout(r, 250)); // let the seek land on its frame
            const at = slot === 'start' ? 0 : slot === 'end' ? monitor.duration : monitor.playhead;
            if (!slot && used.some(p => Math.abs(p.at - at) < 0.001)) { refuse(`A guide frame is already pinned at ${secs(at)} — move the playhead first.`); return; }
            const blob = await monitor.grab();
            const frameKey = await stillToBin(blob, `Guide frame · ${sourceLabel ? `${sourceLabel} · ` : ''}${secs(at)}`, 'guide-frame');
            const pin: GuidePin = { id: newId(), at, frameKey, ...(slot ? { slot } : {}) };
            onChange([...latest.current.filter(p => !slot || p.slot !== slot), pin]);
        } catch (e) { fail('Couldn\'t grab that frame', e); } finally { setBusy(false); }
    };
    const fromBin = async (pin: GuidePin | null, slot?: 'start' | 'end') => {
        try {
            const got = await usePipelineUIStore.getState().requestBinPick({ role: 'image' });
            const key = got[0]?.mediaKey;
            if (!key) return; // the director closed the Bin without picking
            if (pin) put(pin.id, { lookKey: key });
            else onChange([...latest.current.filter(p => p.slot !== slot), { id: newId(), at: slot === 'end' ? monitor.duration : 0, lookKey: key, ...(slot ? { slot } : {}) }]);
        } catch (e) { fail('Couldn\'t pick from the Bin', e); }
    };
    const openEditor = async (pin: GuidePin, mode: 'paint' | 'model') => {
        const key = pin.lookKey ?? pin.frameKey;
        if (!key) { setNote('This guide frame has no picture to open — pick one from the Bin.'); return; }
        try {
            const url = await resolveMediaUrl(key);
            if (!url) throw new Error('the Bin has no file for it');
            setEditing({ id: pin.id, mode, url });
        } catch (e) { fail('Couldn\'t open the guide frame', e); }
    };
    const onEdited = async (newUrl: string) => {
        const id = editing?.id;
        if (!id) return;
        try {
            const blob = await fetch(newUrl).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); });
            const pin = latest.current.find(p => p.id === id);
            const key = await stillToBin(blob, `Guide frame look · ${sourceLabel ? `${sourceLabel} · ` : ''}${pin ? secs(pin.at) : ''}`, 'guide-frame-look');
            put(id, { lookKey: key });
        } catch (e) { fail('Couldn\'t save the new look to the Bin', e); }
    };

    const menu = (pin: GuidePin) => (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button type="button" className="guide-strip__look nodrag" data-testid="guide-pin-menu" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
                    {pin.lookKey ? 'new look ▾' : 'give it a look ▾'}
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="st-ctx">
                <DropdownMenuItem className="st-ctx-item" onSelect={() => void openEditor(pin, 'paint')}>Paint over it</DropdownMenuItem>
                <DropdownMenuItem className="st-ctx-item" onSelect={() => void openEditor(pin, 'model')}>Make it with a picture model</DropdownMenuItem>
                <DropdownMenuItem className="st-ctx-item" onSelect={() => void fromBin(pin)}>Pick from the Bin</DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
    const pinFace = (pin: GuidePin) => (
        <>
            <Thumb pin={pin} />
            <span className="guide-strip__time">{pin.slot === 'start' ? 'Start' : pin.slot === 'end' ? 'End' : secs(pin.at)}</span>
            {!pin.lookKey && <span className="guide-strip__bare" data-testid="guide-pin-bare">{NO_LOOK_YET}</span>}
            {menu(pin)}
            <button type="button" className="kf-timeline__pin-remove" title="Remove" aria-label="Remove guide frame"
                onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); remove(pin.id); }}>×</button>
        </>
    );

    const editor = editing && typeof document !== 'undefined' && createPortal(
        <ImageEditor sourceUrl={editing.url} context="muybridge" label="Guide frame"
            {...(editing.mode === 'model' ? { initialMode: 'describe' as const, initialPrompt: prompt || undefined } : {})}
            onResult={(u) => void onEdited(u)} onClose={() => setEditing(null)} />,
        document.body,
    );

    if (spec.kind === 'start-end') {
        const spot = (slot: 'start' | 'end', extra: ReactNode) => {
            const pin = used.find(p => p.slot === slot);
            return (
                <div className="guide-strip__spot" data-testid={`guide-spot-${slot}`}>
                    <b>{slot === 'start' ? 'Start' : 'End'}</b>
                    {pin ? <span className="guide-strip__pin">{pinFace(pin)}</span> : (
                        <span className="guide-strip__empty">
                            <button type="button" className="kf-timeline__add-btn nodrag" disabled={busy} aria-disabled={!!monitor.cantGrab || undefined} title={monitor.cantGrab ?? undefined}
                                onClick={() => void grabAt(slot)}>Grab the {slot === 'start' ? 'first' : 'last'} frame</button>
                            <button type="button" className="kf-timeline__add-btn nodrag" onClick={() => void fromBin(null, slot)}>Pick from the Bin</button>
                        </span>
                    )}
                    {extra}
                </div>
            );
        };
        return (
            <div className="guide-strip guide-strip--start-end kf-timeline" data-testid="guide-frames" data-kind="start-end">
                <div className="kf-timeline__header"><span className="kf-timeline__label">Start + End frames</span>
                    <span className="kf-timeline__count">{engineName} takes a first and a last frame only</span></div>
                <div className="guide-strip__spots">{spot('start', startExtra)}{spot('end', endExtra)}</div>
                {note && <div className="muybridge-tool-param-soon" role="alert">{note}</div>}
                {editor}
            </div>
        );
    }

    return <PinnedTrack spec={spec} used={used} monitor={monitor} busy={busy} note={note} onAdd={() => void grabAt()}
        onMove={(id, at) => put(id, { at })} pinFace={pinFace} editor={editor} />;
}

/** The pinned track: playhead, pins at their times (drag = move, by id). Markup copied from KeyframeTimeline. */
function PinnedTrack({ spec, used, monitor, busy, note, onAdd, onMove, pinFace, editor }: {
    spec: Extract<GuideFramesSpec, { kind: 'pinned' }>; used: GuidePin[]; monitor: ExpandMonitor; busy: boolean; note: string | null;
    onAdd: () => void; onMove: (id: string, at: number) => void; pinFace: (p: GuidePin) => ReactNode; editor: ReactNode;
}) {
    const track = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState<{ id: string; at: number } | null>(null);
    const dur = Math.max(0.0001, monitor.duration);
    const toAt = (x: number) => { const r = track.current?.getBoundingClientRect(); return r ? Math.min(1, Math.max(0, (x - r.left) / r.width)) * dur : 0; };
    const full = used.length >= spec.max;
    return (
        <div className="guide-strip kf-timeline" data-testid="guide-frames" data-kind="pinned">
            <div className="kf-timeline__header">
                <span className="kf-timeline__label">Guide Frames</span>
                <span className="kf-timeline__count">{used.length}/{spec.max}</span>
                <button type="button" className="kf-timeline__add-btn nodrag" data-testid="guide-add" onClick={onAdd}
                    disabled={busy} aria-disabled={full || !!monitor.cantGrab || undefined}
                    title={full ? `At most ${spec.max} guide frames (the maker's limit)` : monitor.cantGrab ?? 'Pin the frame under the playhead'}>+ Add</button>
            </div>
            <div ref={track} className="kf-timeline__track guide-strip__track" onClick={e => { if (!drag) monitor.seek(toAt(e.clientX)); }}>
                <div className="kf-timeline__playhead" style={{ left: `${(monitor.playhead / dur) * 100}%` }} />
                {used.map(p => {
                    const at = drag?.id === p.id ? drag.at : p.at;
                    return (
                        <div key={p.id} data-pin-id={p.id} className={`kf-timeline__pin guide-strip__pin${drag?.id === p.id ? ' kf-timeline__pin--dragging' : ''}`}
                            style={{ left: `${(at / dur) * 100}%` }} title={`${at.toFixed(2)} s — drag to move`}
                            onClick={e => e.stopPropagation()}
                            onPointerDown={e => {
                                if ((e.target as HTMLElement).closest('button')) return;
                                e.stopPropagation();
                                let last = p.at;
                                setDrag({ id: p.id, at: last });
                                const move = (ev: PointerEvent) => { last = toAt(ev.clientX); setDrag({ id: p.id, at: last }); };
                                const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setDrag(null); if (last !== p.at) onMove(p.id, last); };
                                window.addEventListener('pointermove', move);
                                window.addEventListener('pointerup', up);
                            }}>
                            {pinFace(p)}
                        </div>
                    );
                })}
            </div>
            <div className="kf-timeline__footer"><span className="kf-timeline__duration">{monitor.duration.toFixed(1)} s · scrub, then + Add pins that exact frame</span></div>
            {note && <div className="muybridge-tool-param-soon" role="alert">{note}</div>}
            {editor}
        </div>
    );
}
