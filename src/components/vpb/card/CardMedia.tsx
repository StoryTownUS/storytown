'use client';
/* ═══════════════════════════════════════════════════════════════
   CardMedia — THE ONE PICTURE FRAME of every canvas card (owner GO 2026-11-13, ONE CARD).
   • The frame wears the REAL shape of what it shows (card-media-shape.ts: measured off the loaded
     <img>/<video>, else the shape the card ASKS for) as `--card-ar` — never cropped, never stretched
     (object-fit: contain; st-card.css), and it ends at the media: no empty band under it.
   • Sound = a slim player row (no picture box).
   • A video mounts a real <video> only when `live` (default: the hovered/selected card, canvas-speed
     `useCardActive`); else its still. `player` adds the shot card's ▶ play-with-sound button.
   No other file under src/components/vpb draws a card's main <img>/<video> (one-card-lock C).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useRef, useState, type HTMLAttributes, type ReactNode, type SyntheticEvent } from 'react';
import { useCardActive } from './card-active';
import { useMediaAspect } from '../card-media-shape';

const cls = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');
type MediaEvent = SyntheticEvent<HTMLImageElement | HTMLVideoElement>;

export interface CardMediaProps extends HTMLAttributes<HTMLDivElement> {
    kind: 'image' | 'video' | 'audio';
    /** The display URL (never stored — the durable thing is the card's MediaKey). */
    src?: string | null;
    /** A still for a video (shown while the card is not live). */
    poster?: string | null;
    /** The shape the card ASKS for until its media is measured ("16 / 9"). */
    asked?: string;
    /** What the measured shape is remembered by (a vault key, so the still and the video agree). Default: src. */
    shapeKey?: string | null;
    /** A shape the card measured itself (its root carries `--card-ar` too). Overrides the frame's own. */
    shape?: { aspect: string; onMedia: (e: MediaEvent) => void };
    /** false = this media does not set the frame's shape (e.g. a wired picture standing in for an unmade shot). */
    measure?: boolean;
    /** Video: mount a real <video> now. Default: this card is hovered/selected. */
    live?: boolean;
    /** Video: the ▶ play-with-sound button (one card plays at a time). */
    player?: boolean;
    /** Class on the <img>/<video>/<audio> itself. */
    mediaClassName?: string;
    alt?: string;
    onMediaError?: (e: SyntheticEvent<HTMLImageElement | HTMLVideoElement | HTMLAudioElement>) => void;
    /** Shown in the frame when there is nothing to draw (empty / missing / loading words). */
    empty?: ReactNode;
    /** Overlays drawn over the media (cable zones, take chips, progress). */
    children?: ReactNode;
    /** The light (zoomed-out) card: the picture alone, no frame box — ~1000 of these are drawn at once (canvas SPEED). */
    bare?: boolean;
}

export function CardMedia({
    kind, src, poster, asked = '16 / 9', shapeKey, shape: given, measure = true, live, player, mediaClassName, alt = '',
    onMediaError, empty, children, className, style, bare, ...rest
}: CardMediaProps) {
    const own = useMediaAspect(shapeKey ?? src ?? poster, asked, shapeKey);
    const shape = given ?? own;
    const onMedia = measure ? shape.onMedia : undefined;
    const active = useCardActive();
    const isLive = live ?? active;
    let body: ReactNode = null;
    if (kind === 'audio') {
        if (src) body = <audio src={src} controls preload="metadata" className={cls('st-card__audio', mediaClassName)} onError={onMediaError} />;
    } else if (kind === 'video' && src && player) {
        body = <ShotVideo src={src} poster={poster ?? undefined} onMedia={onMedia} className={mediaClassName} />;
    } else if (kind === 'video' && src && isLive) {
        body = <video src={src} poster={poster ?? undefined} className={mediaClassName} muted loop playsInline preload="metadata" onLoadedMetadata={onMedia} onError={onMediaError} />;
    } else {
        const still = kind === 'image' ? src || poster : poster;
        if (still) body = <img src={still} alt={alt} className={mediaClassName} draggable={false} decoding="async" onLoad={onMedia} onError={onMediaError} />;
    }
    if (bare) return <>{body}</>;   // ponytail: light card only; its box (canvas-lite) is the frame and already wears the full card's size
    return (
        <div
            className={cls('st-card__media', kind === 'audio' && 'st-card__media--sound', className)}
            style={{ '--card-ar': shape.aspect, ...style } as React.CSSProperties}
            {...rest}
        >
            {body ?? empty}
            {children}
        </div>
    );
}

/** The shot's video on its card (2026-10-18, Alejandro: "we should be able to play on both" — card AND Preview).
 *  ▶ plays it here with sound (click again to pause); hovering still gives a silent preview. One card plays at a time.
 *  Canvas SPEED: a real <video> only on the hovered/selected card or while it plays — else the poster still. */
let playingCard: HTMLVideoElement | null = null;
function ShotVideo({ src, poster, onMedia, className }: { src: string; poster?: string; onMedia?: (e: MediaEvent) => void; className?: string }) {
    const ref = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);
    const active = useCardActive();
    const [wantPlay, setWantPlay] = useState(false);
    useEffect(() => {
        if (!wantPlay || !ref.current) return;
        setWantPlay(false);
        const v = ref.current;
        if (playingCard && playingCard !== v) playingCard.pause();
        playingCard = v; v.muted = false;
        void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }, [wantPlay]);
    if (!active && !playing && !wantPlay) {
        return (
            <div className="segment-front__player">
                {poster ? <img src={poster} alt="" className={className} draggable={false} onLoad={onMedia} /> : <div className="segment-front__poster-none" aria-hidden />}
                <button type="button" className="segment-front__play nodrag" title="Play with sound"
                    onClick={e => { e.stopPropagation(); e.preventDefault(); setWantPlay(true); }} onDoubleClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>▶</button>
            </div>
        );
    }
    const toggle = (e: React.MouseEvent) => {
        e.stopPropagation(); e.preventDefault();
        const v = ref.current; if (!v) return;
        if (playing && playingCard === v) { v.pause(); return; }
        if (playingCard && playingCard !== v) playingCard.pause();
        playingCard = v;
        v.muted = false;
        void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    return (
        <div className="segment-front__player">
            <video ref={ref} src={src} poster={poster} className={className} loop playsInline preload="metadata" muted onLoadedMetadata={onMedia}
                onPause={e => { setPlaying(false); e.currentTarget.muted = true; if (playingCard === e.currentTarget) playingCard = null; }}
                onMouseEnter={e => { if (playingCard !== e.currentTarget) void e.currentTarget.play().catch(() => undefined); }}
                onMouseLeave={e => { if (playingCard !== e.currentTarget) e.currentTarget.pause(); }} />
            <button type="button" className={`segment-front__play nodrag${playing ? ' is-on' : ''}`} title={playing ? 'Pause' : 'Play with sound'}
                onClick={toggle} onDoubleClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>{playing ? '❚❚' : '▶'}</button>
        </div>
    );
}

export default CardMedia;
