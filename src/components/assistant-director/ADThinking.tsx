'use client';

/* AD "thinking" lines — the quiet record of what the AD is doing.
   One finished line ("Read the script · 3 pages", "Thought for 9s"), click to
   open its detail; plus the live "Thinking… 4s" line while it works.
   Shown only when Settings → Assistant Director → Show thinking is on.
   Look: ad-window.css (.ad-step). */

import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';

export function ADStepLine({ text, detail }: { text: string; detail?: string }) {
    const [open, setOpen] = useState(false);
    if (!detail) return <div className="ad-step">{text}</div>;
    return (
        <>
            <button type="button" className="ad-step" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {text}
                <ChevronRight size={11} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 120ms' }} />
            </button>
            {open && <div className="ad-step-detail">{detail}</div>}
        </>
    );
}

/** Live "Thinking… Ns" — ticks every second while the AD works. */
export function ADThinkingNow() {
    const [secs, setSecs] = useState(0);
    useEffect(() => {
        const t0 = Date.now();
        const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
        return () => clearInterval(id);
    }, []);
    return (
        <div className="ad-step ad-step-live" aria-live="polite">
            Thinking…{secs > 0 ? <span style={{ opacity: 0.75 }}>{secs}s</span> : null}
        </div>
    );
}
