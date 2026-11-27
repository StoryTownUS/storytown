'use client';

/* Live memory badge for the Muybridge canvas.
 * Shows JS heap (Chrome-only API) + how many media object URLs are alive
 * and how many MB of blobs they pin — the usual culprit when the tab grows.
 * Note: decoded images/video buffers live outside the JS heap, so the
 * browser Task Manager number will always be higher than the heap shown here.
 */

import { useEffect, useState } from 'react';
import { getMediaCacheStats } from '@/lib/media-url-cache';

const MB = 1048576;

// ponytail: opt-in, not always-on. It's a debugging instrument, so it shouldn't
// occupy a corner of the canvas during normal work. Turn on with ?memhud on the URL
// (sticky — it writes st:memhud, so `?memhud=0` turns it back off).
function memHudEnabled() {
    if (typeof window === 'undefined') return false;
    const q = new URLSearchParams(window.location.search);
    if (q.has('memhud')) {
        const on = q.get('memhud') !== '0';
        localStorage.setItem('st:memhud', on ? '1' : '0');
        return on;
    }
    return localStorage.getItem('st:memhud') === '1';
}

export default function MemoryHud() {
    const [line, setLine] = useState('');
    const [on] = useState(memHudEnabled);

    useEffect(() => {
        if (!on) return;
        const tick = () => {
            const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
            const heap = mem ? `heap ${(mem.usedJSHeapSize / MB).toFixed(0)}MB` : 'heap n/a';
            const s = getMediaCacheStats();
            setLine(
                `${heap} · pinned ${((s.fullBytes + s.thumbBytes) / MB).toFixed(0)}MB ` +
                `(${s.full} full ${(s.fullBytes / MB).toFixed(0)}MB · ${s.thumbs} thumb ${(s.thumbBytes / MB).toFixed(1)}MB)`
            );
        };
        tick();
        const id = setInterval(tick, 2000);
        return () => clearInterval(id);
    }, [on]);

    if (!on) return null;

    return (
        <div style={{
            position: 'absolute', bottom: 8, left: 8, zIndex: 60,
            font: '11px/1.5 ui-monospace, monospace', color: 'rgba(255,255,255,0.55)',
            background: 'rgba(0,0,0,0.45)', padding: '3px 9px', borderRadius: 6,
            pointerEvents: 'none', whiteSpace: 'nowrap',
        }}>
            {line}
        </div>
    );
}
