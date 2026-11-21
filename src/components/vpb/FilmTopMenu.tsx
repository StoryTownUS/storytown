'use client';
/* ═══════════════════════════════════════════════════════════════
   Film menu in the top bar, next to Layout (Alejandro 2026-10-17: "the film / look tab can be
   inside the top bar next to layout in a similar style to layout but still being like a menu you
   click and select").

   Same look as the Layout button (icon + word, quiet until hovered/open). Opens a menu with the
   whole film's Resolution, Aspect and Look — the SAME stores the Storyboard's Film button uses
   (useOutputTarget / useOutputAspect / useLookStore), so a change here shows there too.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import { useOutputTarget } from '@/stores/output-target-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { filmPixels } from '@/lib/image-tools/picture-cell';
import { useImageEngine } from '@/stores/image-engine-store';
import { ASPECTS } from '@/lib/aspect-options';
import { useLookStore, useFilmLookId, isLocalOnly } from '@/stores/look-store';

type Res = '720p' | '1080p' | '4k';

export default function FilmTopMenu() {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const target = useOutputTarget(s => s.target);
    const setTarget = useOutputTarget(s => s.setTarget);
    const aspect = useOutputAspect(s => s.aspect) ?? 'auto';
    const setAspect = useOutputAspect(s => s.setAspect);
    const looks = useLookStore(s => s.presets);
    const setFilmLook = useLookStore(s => s.setFilmLook);
    const filmLookId = useFilmLookId();
    const look = looks.find(l => l.id === filmLookId) ?? null;
    // Step 4b (owner law): REAL pixels the picked picture engine makes, never "1080p" — re-read when the engine changes
    useImageEngine(s => s.byCapability['text-to-image']);
    const px = (r: Res) => filmPixels(r, aspect === 'auto' ? undefined : aspect);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
    }, [open]);

    const aspectLabel = ASPECTS.find(a => a.v === aspect)?.label ?? aspect;
    const Row = ({ on, label, hint, onClick }: { on: boolean; label: string; hint?: string; onClick: () => void }) => (
        <button type="button" className={`film-menu__item${on ? ' is-on' : ''}`} onClick={onClick}>
            <span className="film-menu__check">{on && <Check className="h-3 w-3" />}</span>
            <span className="film-menu__label">{label}</span>
            {hint && <span className="film-menu__hint">{hint}</span>}
        </button>
    );

    return (
        <div ref={ref} className="relative">
            {/* One icon, the header's icon style (Alejandro: "if it's an icon then it's just an icon").
                The film-frame icon, not a grid (the grid is the Bin). */}
            <button type="button" onClick={() => setOpen(v => !v)} aria-haspopup="menu" aria-expanded={open}
                aria-label="Format & Look: resolution, aspect and look"
                title={`Format & Look — ${px(target)} · ${aspectLabel} · ${look ? look.name : 'No look'}`}
                className={`app-header-icon-btn${open ? ' app-header-icon-btn--on' : ''}`}>
                <IconlyHoverIcon gif={ICONLY_PICKS.formatLook.gif} png={ICONLY_PICKS.formatLook.png} size={15} alt="Format & Look" />
            </button>
            {open && (
                <div className="film-menu st-ctx" role="menu">
                    <div className="film-menu__title">Format &amp; Look <span>{px(target)} · {aspectLabel} · {look ? look.name : 'No look'}</span></div>
                    <div className="film-menu__group">Resolution</div>
                    {(['720p', '1080p', '4k'] as Res[]).map(r => (
                        <Row key={r} on={target === r} label={px(r)} onClick={() => setTarget(r)} />
                    ))}
                    <div className="film-menu__sep" />
                    <div className="film-menu__group">Aspect</div>
                    {ASPECTS.map(a => (
                        <Row key={a.v} on={aspect === a.v} label={a.label} hint={a.hint} onClick={() => setAspect(a.v === 'auto' ? null : a.v)} />
                    ))}
                    <div className="film-menu__sep" />
                    <div className="film-menu__group">Look</div>
                    <Row on={!look} label="No look" hint="shots render as written" onClick={() => setFilmLook(null)} />
                    {looks.map(l => (
                        <Row key={l.id} on={filmLookId === l.id} label={l.name} hint={isLocalOnly(l) ? 'local box only' : undefined} onClick={() => setFilmLook(l.id)} />
                    ))}
                    {looks.length === 0 && <div className="film-menu__note">Make a look in Look Space to see it here.</div>}
                </div>
            )}
        </div>
    );
}
