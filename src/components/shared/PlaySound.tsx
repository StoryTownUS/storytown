'use client';

/* A tiny ▶ / ■ for one saved sound (S24 line reads + voice previews). Plays a vault MediaKey (resolved through
   media-url-cache at click time — never a saved blob: URL) or a public file (`src`). One sound plays at a time. */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';

let current: HTMLAudioElement | null = null;

export function PlaySound({ mediaKey, src, title, label }: { mediaKey?: string; src?: string; title: string; label?: React.ReactNode }) {
    const [on, setOn] = useState(false);
    const toggle = async (e: React.MouseEvent) => {
        e.stopPropagation(); e.preventDefault();
        if (on && current) { current.pause(); current = null; setOn(false); return; }
        current?.pause();
        try {
            const url = src ?? (mediaKey ? await (await import('@/lib/media-url-cache')).resolveMediaUrl(mediaKey) : null);
            if (!url) throw new Error('The sound file is not in this browser\'s vault.');
            const a = new Audio(url);
            current = a; setOn(true);
            a.onended = a.onpause = () => setOn(false);
            await a.play();
        } catch (err) {
            setOn(false);
            (await import('@/hooks/use-app-toast')).appToast.error('Could not play the sound', err instanceof Error ? err.message : String(err), 'Sound');
        }
    };
    return (
        <Button type="button" variant="ghost" size="text" className="px-1 text-xs" title={on ? 'Stop' : title} aria-label={title} data-play-sound="" onClick={toggle}>
            {on ? '■' : '▶'}{label != null && <span className="ml-0.5">{label}</span>}
        </Button>
    );
}
