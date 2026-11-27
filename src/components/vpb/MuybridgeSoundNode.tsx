'use client';
import { withLightBox, fixedW } from './card/light-box';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { getCachedMediaUrl, resolveMediaUrl } from '@/lib/media-url-cache';
import { NICKEL } from './cascade-palette';
import { timecode, soundMenuActions, type SoundCardData } from '@/lib/muybridge-sound';
import { getSoundCardMenuHandler } from './ltx/muybridge-handle';
import { CardZones } from './muybridge-card-zones';

/* ═══════════════════════════════════════════════════════════════════════
   MuybridgeSoundNode — the GREEN sound card (owner spec: sound-cards.md).

   Sound is an INGREDIENT: name, a small waveform, its length, and a play
   button. A green cable from this card into a shot = "use this sound"
   (Audio to Video / lip-sync). The card holds a durable MediaKey + an in/out
   window — it may point at the SAME media as a timeline clip (no copy) and
   remembers that clip's id ("from timeline · 0:12").

   NO fixed wiring dots beyond the ONE green output: cables connect anywhere
   on the card (the whole body is a drop target) — the same rule the picture
   and shot cards follow. The green 'audio-out' handle is kept mounted so old
   wiring still resolves; it is visually hidden (see muybridge-connect rules).
   ═══════════════════════════════════════════════════════════════════════ */

export interface SoundNodeData extends SoundCardData {
    /** Toast to the app — errors are LOUD, never a silent catch. */
    onToast?: (msg: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    /**
     * NOT a shot id — a sound card is never a segment. Declared here only so the node's data has
     * the same optional shape the shot card's (`SegmentNodeData`) has: `soundLinkTargetOfNodeData`
     * reads `segmentId` off whichever card a green cable landed on, and returns null for a sound
     * card, which the canvas turns into an honest refusal ("a green cable needs a shot card").
     * Never set this on a sound card.
     */
    segmentId?: never;
    /**
     * The card's menu action, handled by the canvas (which owns the timeline door):
     * 'add-new-track' | 'replace' | 'add'. The canvas registers the real handler.
     */
    onMenuAction?: (nodeId: string, action: 'add-new-track' | 'replace' | 'add') => void;
    onDelete?: () => void;
    [key: string]: unknown;
}

/** A small deterministic waveform — same media key = same shape, so a card's
 *  look is stable across reloads without decoding the audio (cheap + instant). */
function waveformBars(seed: string, count = 28): number[] {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    const bars: number[] = [];
    for (let i = 0; i < count; i++) {
        h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
        // 20%..100% height, with a gentle envelope so it reads as a clip, not noise
        const t = i / (count - 1);
        const env = 0.55 + 0.45 * Math.sin(Math.PI * t);
        bars.push(0.2 + 0.8 * ((h >>> 0) % 1000) / 1000 * env);
    }
    return bars;
}

const IconPlay = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5l12 7-12 7z" /></svg>
);
const IconPause = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
);
const IconAudio = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V6l10-2v12" /><circle cx="6" cy="18" r="2.5" /><circle cx="16" cy="16" r="2.5" />
    </svg>
);

const MuybridgeSoundNode = memo(function MuybridgeSoundNode({ id, data }: NodeProps) {
    const d = data as SoundNodeData;
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [playing, setPlaying] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [url, setUrl] = useState<string | null>(d.audioUrl || (d.mediaKey ? getCachedMediaUrl(d.mediaKey) || null : null));
    const [resolveFailed, setResolveFailed] = useState(false);

    const duration = d.duration || 0;
    const sourceLabelText = useMemo(() => {
        if (d.sourceClipId == null || d.sourceStart == null) return null;
        return `from timeline · ${timecode(d.sourceStart)}`;
    }, [d.sourceClipId, d.sourceStart]);

    const bars = useMemo(() => waveformBars(d.mediaKey || id), [d.mediaKey, id]);
    const rows = useMemo(() => soundMenuActions(d), [d.sourceClipId]);

    // Resolve the durable key → a playable URL (cached first, then IDB/cloud).
    // LOUD on failure: a card that can't play must say so, never fake success.
    useEffect(() => {
        let cancelled = false;
        if (url || !d.mediaKey) return;
        (async () => {
            const cached = getCachedMediaUrl(d.mediaKey);
            if (cached) { if (!cancelled) setUrl(cached); return; }
            try {
                const resolved = await resolveMediaUrl(d.mediaKey);
                if (!cancelled) { if (resolved) setUrl(resolved); else setResolveFailed(true); }
            } catch {
                if (!cancelled) setResolveFailed(true);
            }
        })();
        return () => { cancelled = true; };
    }, [d.mediaKey, url]);

    const togglePlay = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        const el = audioRef.current;
        if (!el) {
            d.onToast?.('This sound can’t play yet — its media isn’t loaded.', 'warning');
            return;
        }
        if (el.paused) { void el.play().catch(() => d.onToast?.('Couldn’t play this sound.', 'error')); }
        else el.pause();
    }, [d]);

    // Close the menu on Esc / click-away (same convention as the canvas menus).
    useEffect(() => {
        if (!menuOpen) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
        const onDown = (e: MouseEvent) => {
            if (!(e.target as HTMLElement | null)?.closest?.(`.muybridge-sound-node__menu-wrap`)) setMenuOpen(false);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('mousedown', onDown);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown); };
    }, [menuOpen]);

    const pick = useCallback((action: 'add-new-track' | 'replace' | 'add') => {
        setMenuOpen(false);
        // The canvas registers the ONE menu door (which reaches the editor's own timeline door).
        // A per-node handler wins when supplied (tests / embedding); otherwise use the door.
        if (d.onMenuAction) { d.onMenuAction(id, action); return; }
        const menu = getSoundCardMenuHandler();
        if (!menu) { d.onToast?.('Open Muybridge to bring this sound back to the timeline.', 'warning'); return; }
        menu(id, action);
    }, [d, id]);

    return (
        <div className="muybridge-sound-node" data-sound-node-id={id} style={{ ['--sound-green' as string]: NICKEL.body }}>
            {/* The ONE green output port (kept mounted for old wiring; visually the whole card is connectable) */}
            <Handle
                type="source"
                position={Position.Right}
                id="audio-out"
                className="muybridge-rf-handle muybridge-rf-handle--output muybridge-rf-handle--audio"
            />

            <div className="muybridge-sound-node__header">
                <span className="muybridge-sound-node__icon"><IconAudio /></span>
                <span className="muybridge-sound-node__title" title={d.label}>{d.label || 'Sound'}</span>
                <div className="muybridge-sound-node__menu-wrap" style={{ position: 'relative' }}>
                    <button
                        type="button"
                        className="muybridge-sound-node__menu-btn"
                        title="Sound actions"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
                    >⋯</button>
                    {menuOpen && (
                        <div role="menu" className="muybridge-sound-node__menu st-ctx">
                            {rows.map((row) => (
                                <button
                                    key={row.action}
                                    type="button"
                                    role="menuitem"
                                    className="muybridge-sound-node__menu-item"
                                    data-default={row.isDefault ? 'true' : undefined}
                                    onClick={(e) => { e.stopPropagation(); pick(row.action); }}
                                >
                                    <span className="muybridge-sound-node__menu-label">{row.label}{row.isDefault ? ' · default' : ''}</span>
                                    <span className="muybridge-sound-node__menu-hint">{row.hint}</span>
                                </button>
                            ))}
                            {d.onDelete && (
                                <button
                                    type="button"
                                    role="menuitem"
                                    className="muybridge-sound-node__menu-item muybridge-sound-node__menu-item--danger"
                                    onClick={(e) => { e.stopPropagation(); setMenuOpen(false); d.onDelete?.(); }}
                                >
                                    <span className="muybridge-sound-node__menu-label">Remove from canvas</span>
                                    <span className="muybridge-sound-node__menu-hint">The sound stays in the Bin</span>
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Waveform — a small, deterministic shape seeded by the media key.
                t_b69416f6 — MOVE in the centre, CABLE on the right, over THIS waveform box
                ONLY. The sound card's ONE green output (`audio-out`) rides the RIGHT edge,
                so (like the shot card's green sound plug on its left) the cable strip is
                RIGHT only. The zones are a SIBLING of the play button (never a child: a
                `<div>` inside `<button>` is invalid HTML and React warns). The centre zone
                is pointer-events:none, so the play click still reaches the button; only the
                right strip starts a cable. */}
            <div className="muybridge-sound-node__wave-wrap">
                <button
                    type="button"
                    className="muybridge-sound-node__wave"
                    onClick={togglePlay}
                    title={playing ? 'Pause' : 'Play'}
                    aria-label={playing ? 'Pause' : 'Play'}
                >
                    <span className="muybridge-sound-node__play">{playing ? <IconPause /> : <IconPlay />}</span>
                    <span className="muybridge-sound-node__bars" aria-hidden="true">
                        {bars.map((h, i) => (
                            <span key={i} className="muybridge-sound-node__bar" style={{ height: `${Math.round(h * 100)}%` }} />
                        ))}
                    </span>
                </button>
                <CardZones sides="right" />
            </div>

            <div className="muybridge-sound-node__foot">
                <span className="muybridge-sound-node__len">{timecode(duration)}</span>
                {sourceLabelText && <span className="muybridge-sound-node__from" title="This piece lives on the timeline at this spot">{sourceLabelText}</span>}
                {resolveFailed && <span className="muybridge-sound-node__err" role="alert">media not loaded</span>}
            </div>

            {/* Hidden audio element — the actual player (portal not needed; audio is headless). */}
            {url && (
                <audio
                    ref={audioRef}
                    src={url}
                    preload="none"
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onError={() => { setResolveFailed(true); d.onToast?.('Couldn’t play this sound.', 'error'); }}
                />
            )}
        </div>
    );
});

/** LIGHT BOX (light-size round 2): 260px wide; FIXED rows = border 1 + header 39 + wave 45 + foot 31 + border 1
 *  (muybridge-nodes.css `.muybridge-sound-node*` — light-size-lock pins them). No picture frame. */
export const SOUND_CARD_W = 260;
export const SOUND_CARD_ROWS = 1 + 39 + 45 + 31 + 1;
export default withLightBox(MuybridgeSoundNode, () => ({ w: fixedW(SOUND_CARD_W), rows: SOUND_CARD_ROWS }));
