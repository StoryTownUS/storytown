'use client';

/**
 * StoryiEntranceArt — the living Storyi artwork on the sign-in page (replaces the text title).
 *
 * A stack of layers, each blended into the warm page with its own blend mode (no box, no "video
 * playing"). The look is LOCKED to the owner's settings from the layer bench
 * (~/StoryTown/internal/design-refs/storyi-logo/storyi-look-v1.json). Subtle on purpose: several layers
 * are meant to be barely visible. Do not "fix" faint layers.
 *
 * Blending only works because nothing between these layers and .welcome-environment makes its own
 * stacking group (see the note on .welcome-content in welcome.css).
 *
 * Clips are VP9 with real transparency (Chrome/Edge/Firefox). Safari can't show VP9 transparency, so
 * there it plays the same clips as HEVC with transparency (`*-hevc.mov`, premultiplied: Safari reads HEVC
 * alpha as premultiplied, straight alpha shows too bright). Safari also gets .storyi-art--safari (see welcome.css).
 */

import React, { useEffect, useRef, useState } from 'react';

const A = '/brand/storyi-entrance/';

// Fixed spark positions (no Math.random in render — keeps server and browser identical).
const SPARKS = [
    { l: 77.9, d: 3.4, dl: -0.4, sx: -2.1 }, { l: 79.6, d: 4.8, dl: -2.2, sx: 1.8 },
    { l: 78.4, d: 5.6, dl: -4.1, sx: -0.6 }, { l: 79.1, d: 3.9, dl: -1.3, sx: 2.6 },
    { l: 77.7, d: 4.4, dl: -3.3, sx: -2.8 }, { l: 79.9, d: 5.2, dl: -5.0, sx: 0.9 },
    { l: 78.8, d: 3.1, dl: -2.7, sx: -1.2 }, { l: 78.1, d: 5.9, dl: -0.9, sx: 2.2 },
    { l: 79.4, d: 4.1, dl: -4.6, sx: -0.3 },
];

// Safari, plus every iPhone/iPad browser (all WebKit underneath, none can show VP9 transparency).
export function isSafari(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent;
    return /iP(hone|ad|od)/.test(ua) || /^((?!chrome|chromium|crios|fxios|android|edg).)*safari/i.test(ua);
}

export default function StoryiEntranceArt({ label }: { label: string }) {
    const artRef = useRef<HTMLDivElement>(null);
    const [mode, setMode] = useState<'pending' | 'alpha' | 'safari' | 'still'>('pending');
    const [ready, setReady] = useState(false);

    useEffect(() => {
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        setMode(still ? 'still' : isSafari() ? 'safari' : 'alpha');
    }, []);

    // Soft entrance: stay invisible until the picture and every clip can show a frame, then fade in
    // (never a half-loaded box). Capped at 4 s so a slow clip never keeps the artwork hidden.
    useEffect(() => {
        if (mode === 'pending') return;
        const art = artRef.current;
        if (!art) return;
        const parts: Array<HTMLImageElement | HTMLVideoElement> = [
            ...Array.from(art.querySelectorAll<HTMLImageElement>('img')),
            ...Array.from(art.querySelectorAll<HTMLVideoElement>('video')),
        ];
        const isReady = (el: HTMLImageElement | HTMLVideoElement) =>
            el instanceof HTMLVideoElement ? el.readyState >= 2 || !!el.error : el.complete;
        let done = false;
        const finish = () => { if (!done) { done = true; requestAnimationFrame(() => setReady(true)); } };
        const check = () => { if (parts.every(isReady)) finish(); };
        parts.forEach(el => {
            el.addEventListener(el instanceof HTMLVideoElement ? 'loadeddata' : 'load', check);
            el.addEventListener('error', check);
        });
        const cap = setTimeout(finish, 4000);
        check();
        return () => {
            clearTimeout(cap);
            parts.forEach(el => {
                el.removeEventListener(el instanceof HTMLVideoElement ? 'loadeddata' : 'load', check);
                el.removeEventListener('error', check);
            });
        };
    }, [mode]);

    // Her walk: every copy starts together; when it ends, the doorway glows alone for 3 s, then again.
    useEffect(() => {
        if (mode === 'pending' || mode === 'still') return;
        const art = artRef.current;
        if (!art) return;
        const walks = Array.from(art.querySelectorAll<HTMLVideoElement>('video[data-walk]'));
        if (!walks.length) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const restart = () => walks.forEach(v => { v.currentTime = 0; v.play().catch(() => { /* autoplay refused: the still art stays */ }); });
        const onEnded = () => { walks.forEach(v => v.pause()); clearTimeout(timer); timer = setTimeout(restart, 3000); };
        walks[0].addEventListener('ended', onEnded);
        let ready = 0;
        const onReady = () => { if (++ready === walks.length) restart(); };
        walks.forEach(v => (v.readyState >= 2 ? onReady() : v.addEventListener('loadeddata', onReady, { once: true })));
        return () => { walks[0].removeEventListener('ended', onEnded); clearTimeout(timer); walks.forEach(v => v.pause()); };
    }, [mode]);

    const moving = mode === 'alpha' || mode === 'safari';
    const clip = (name: string) => `${A}${name}${mode === 'safari' ? '-hevc.mov' : '.webm'}`;

    return (
        <div ref={artRef} className={`storyi-art${moving ? '' : ' storyi-art--still'}${mode === 'safari' ? ' storyi-art--safari' : ''}${ready ? ' storyi-art--ready' : ''}`} role="img" aria-label={label}>
            {/* bottom → top, exactly the locked order */}
            <img className="storyi-art__scene" src={`${A}scene.jpg`} alt="" draggable={false} />
            <div className="storyi-art__door" />
            <div className="storyi-art__floor" />
            {moving && <>
                <video data-walk className="storyi-art__walk storyi-art__walk--b" src={clip('walk')} muted playsInline preload="auto" />
                <video data-walk className="storyi-art__walk storyi-art__walk--a" src={clip('walk')} muted playsInline preload="auto" />
                <video data-walk className="storyi-art__walk storyi-art__walk--a2" src={clip('walk')} muted playsInline preload="auto" />
                <video className="storyi-art__film storyi-art__film--run" src={clip('film-run')} muted playsInline autoPlay loop />
                <video className="storyi-art__film storyi-art__film--glint" src={clip('film-glint')} muted playsInline autoPlay loop />
            </>}
            <div className="storyi-art__shine" />
            <div className="storyi-art__flare">
                <div className="storyi-art__rays storyi-art__rays--2" />
                <div className="storyi-art__rays storyi-art__rays--1" />
                <div className="storyi-art__core" />
            </div>
            <div className="storyi-art__sparks">
                {SPARKS.map((s, i) => (
                    <i key={i} style={{ left: `${s.l}%`, animationDuration: `${s.d}s`, animationDelay: `${s.dl}s`, ['--sx' as string]: `${s.sx}%` } as React.CSSProperties} />
                ))}
            </div>
        </div>
    );
}
