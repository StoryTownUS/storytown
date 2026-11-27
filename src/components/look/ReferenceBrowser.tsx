'use client';

/* ═══════════════════════════════════════════════════════════════
   REFERENCE BROWSER — visual ideas, not film titles (Look Development)

   Pexels photographs, searched by the film's grammar-seeded query plus
   the two filters that actually matter for finding images that speak:
   PALETTE (Pexels dominant-color) and ORIENTATION. A picked photo drops
   onto the canvas and rides the pipeline: downscale → Gemini Vision →
   Visual DNA → every future generation.

   TMDB film stills were dropped on purpose — the room wants mood and
   visual ideas, not specific movies. (Posters → future Key Art, #73.)
   ═══════════════════════════════════════════════════════════════ */

import { useCallback, useEffect, useRef, useState } from 'react';
import { getProviderConfig } from '@/lib/providerStore';
import { Ico } from './look-nodes';
import s from './LookSpace.module.css';

interface Ref {
    id: string;
    title: string;
    thumbUrl: string;
    fullUrl: string;
}

interface Props {
    open: boolean;
    onClose: () => void;
    /** A picked photo, fetched as a File — hand it to the canvas's addRefs. */
    onPick: (file: File, title: string) => void;
    /** Pre-seeded search phrase, built from the active grammar. */
    seedQuery: string;
    /** Pexels palette suggested by the grammar's color grade (or null). */
    seedColor: string | null;
}

// The 12 Pexels dominant-color filters, with a display swatch each.
const PALETTE: { name: string; hex: string }[] = [
    { name: 'red', hex: '#e5484d' }, { name: 'orange', hex: '#f2762e' }, { name: 'yellow', hex: '#f5d90a' },
    { name: 'green', hex: '#46a758' }, { name: 'turquoise', hex: '#3bb2b8' }, { name: 'blue', hex: '#3b82f6' },
    { name: 'violet', hex: '#8b5cf6' }, { name: 'pink', hex: '#ec4899' }, { name: 'brown', hex: '#8a5a2b' },
    { name: 'black', hex: '#111417' }, { name: 'gray', hex: '#8a8f98' }, { name: 'white', hex: '#f2f2f2' },
];
const ORIENTATIONS: { k: string; label: string }[] = [
    { k: 'landscape', label: 'Wide' }, { k: 'portrait', label: 'Tall' }, { k: 'square', label: 'Square' },
];

export default function ReferenceBrowser({ open, onClose, onPick, seedQuery, seedColor }: Props) {
    const [q, setQ] = useState(seedQuery);
    const [color, setColor] = useState<string | null>(seedColor);
    const [orientation, setOrientation] = useState<string | null>(null);
    const [refs, setRefs] = useState<Ref[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [picking, setPicking] = useState<string | null>(null);
    const orientationRef = useRef(orientation);
    orientationRef.current = orientation;

    const search = useCallback(async (query: string, col: string | null, orient: string | null) => {
        if (!query.trim()) return;
        setLoading(true);
        setError(null);
        try {
            const cfg = getProviderConfig();
            const res = await fetch('/api/look/references', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    q: query, color: col || undefined, orientation: orient || undefined,
                    providerKeys: { pexelsKey: cfg.pexelsKey },
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Search failed');
            setRefs(data.refs || []);
            if ((data.refs || []).length === 0) setError('No references found — try different words or clear the palette.');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Search failed');
            setRefs([]);
        } finally {
            setLoading(false);
        }
    }, []);

    // Live: seed on open AND re-search whenever the Visual Signature changes —
    // the grammar drives both the query and the palette. Debounced so rapid
    // chip clicks batch. Orientation is the user's own filter, so it's preserved.
    useEffect(() => {
        if (!open || !seedQuery.trim()) return;
        setQ(seedQuery);
        setColor(seedColor);
        const t = setTimeout(() => search(seedQuery, seedColor, orientationRef.current), 300);
        return () => clearTimeout(t);
    }, [open, seedQuery, seedColor, search]);

    const pick = useCallback(async (r: Ref) => {
        setPicking(r.id);
        setError(null);
        try {
            const res = await fetch(`/api/look/references?proxy=${encodeURIComponent(r.fullUrl)}`);
            if (!res.ok) throw new Error('Could not fetch that image.');
            const blob = await res.blob();
            const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
            const safe = r.title.slice(0, 40).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'reference';
            const file = new File([blob], `${safe}.${ext}`, { type: blob.type || 'image/jpeg' });
            onPick(file, r.title);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not add that image.');
        } finally {
            setPicking(null);
        }
    }, [onPick]);

    if (!open) return null;

    return (
        <div className={s.browserOverlay}>
            <div className={s.browserBar}>
                <Ico n="ref" size={16} />
                <form style={{ flex: 1 }} onSubmit={e => { e.preventDefault(); search(q, color, orientation); }}>
                    <input
                        className={s.field}
                        value={q}
                        onChange={e => setQ(e.target.value)}
                        placeholder="Search a mood, a subject, a scene…"
                        autoFocus
                    />
                </form>
                <div style={{ display: 'flex', gap: 6 }}>
                    {ORIENTATIONS.map(o => (
                        <button key={o.k}
                            className={orientation === o.k ? s.chipActive : s.chip}
                            onClick={() => { const v = orientation === o.k ? null : o.k; setOrientation(v); search(q, color, v); }}>
                            {o.label}
                        </button>
                    ))}
                </div>
                <button className={s.iconBtn} onClick={onClose} title="Close reference browser">
                    <Ico n="close" size={15} />
                </button>
            </div>

            {/* Palette — Pexels dominant-color filter. The way a director browses. */}
            <div className={s.paletteRow}>
                <span className={s.overline} style={{ marginRight: 4 }}>Palette</span>
                <button className={`${s.swatch} ${!color ? s.swatchActive : ''}`}
                    title="Any color" onClick={() => { setColor(null); search(q, null, orientation); }}>
                    <span className={s.swatchAny} />
                </button>
                {PALETTE.map(c => (
                    <button key={c.name}
                        className={`${s.swatch} ${color === c.name ? s.swatchActive : ''}`}
                        title={c.name} onClick={() => { const v = color === c.name ? null : c.name; setColor(v); search(q, v, orientation); }}>
                        <span style={{ background: c.hex }} />
                    </button>
                ))}
            </div>

            <div className={`${s.browserBody} ${s.scroll}`}>
                <div className={s.hint}>
                    {loading
                        ? 'Searching Pexels…'
                        : 'Pick any image — it drops onto the canvas as a reference and feeds your Visual DNA.'}
                </div>
                {error && (
                    <div className={s.alert} style={{ marginTop: 10 }}>
                        <Ico n="warn" size={14} /><span>{error}</span>
                    </div>
                )}
                <div className={s.browserGrid}>
                    {refs.map(r => (
                        <button key={r.id} className={s.browserCell} onClick={() => pick(r)}
                            disabled={!!picking} title={`Add: ${r.title}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={r.thumbUrl} alt={r.title} loading="lazy" />
                            <span className={s.browserMeta}>
                                <span className={s.truncate}>{r.title}</span>
                            </span>
                            {picking === r.id && (
                                <span className={s.browserPicking}>
                                    <span className={s.spin}><Ico n="spinner" size={18} /></span>
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Attribution — required by Pexels' guidelines. */}
                <div className={s.hint} style={{ marginTop: 16, fontSize: 10, color: 'var(--lk-ink-4)' }}>
                    Photos provided by <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer"
                        style={{ color: 'var(--lk-ink-3)' }}>Pexels</a>
                </div>
            </div>
        </div>
    );
}
