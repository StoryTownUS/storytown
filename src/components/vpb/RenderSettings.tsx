'use client';

/* ═══════════════════════════════════════════════════════════════
   Render settings — the ONE set of top-bar controls (Resolution, Aspect, Look)
   shared by the Storyboard (VpbHeader) and Muybridge (canvas top bar).

   Alejandro 2026-10-16: the Muybridge bar "needs to be the same as the other ones
   on the other pages". Same components, same stores — change it in one place, it
   changes everywhere (useOutputTarget / useOutputAspect / useLookStore).
   The Model picker differs by page (pictures vs video), so each page brings its own,
   built on the same Select trigger (iel-engine-trigger) so it looks identical.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from 'react';
// The shared trigger style (iel-engine-trigger) lives here; load it wherever these controls appear.
import '@/components/ImageEditLightbox.css';
import { Select, SelectTrigger, SelectContent, SelectItem } from '@/components/ui/select';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useOutputTarget } from '@/stores/output-target-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { filmPixels, madeSizeLabel } from '@/lib/image-tools/picture-cell';
import { useProjectStore } from '@/stores/project-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { ASPECTS } from '@/lib/aspect-options';
import { useLookStore, useFilmLookId, isLocalOnly, lookKind } from '@/stores/look-store';

type Res = '720p' | '1080p' | '4k';

/** Output resolution. `supported` (optional) greys out what the chosen model can't make. */
export function ResolutionSelect({ supported }: { supported?: Res[] }) {
    const target = useOutputTarget(s => s.target);
    const setTarget = useOutputTarget(s => s.setTarget);
    // Step 4b (owner law): REAL pixels, never "1080p" — re-read when the picture engine or the shape changes
    useImageEngine(s => s.byCapability['text-to-image']);
    const aspect = useOutputAspect(s => s.aspect);
    const px = (r: Res) => filmPixels(r, aspect ?? undefined);
    return (
        <Select value={target} onValueChange={(v) => setTarget(v as Res)}>
            <SelectTrigger className="iel-engine-trigger iel-res-trigger" aria-label="Output resolution">
                <span className="iel-engine-k">Resolution</span>
                <span className="iel-engine-val"><span className="iel-engine-model">{px(target)}</span></span>
            </SelectTrigger>
            <SelectContent className="iel-engine-content st-ctx">
                {(['720p', '1080p', '4k'] as const).map(r => {
                    const ok = !supported || supported.includes(r);
                    return (
                        <SelectItem key={r} value={r} disabled={!ok} className="iel-engine-item st-ctx-item">
                            <span className="iel-engine-model">{px(r)}</span>
                            {!ok && <span className="iel-engine-route">this model can&apos;t make it</span>}
                        </SelectItem>
                    );
                })}
            </SelectContent>
        </Select>
    );
}

/** Aspect ratio — the same fixed list the image editor offers. */
export function AspectSelect() {
    const aspect = useOutputAspect(s => s.aspect);
    const setAspect = useOutputAspect(s => s.setAspect);
    const value = aspect ?? 'auto';
    return (
        <Select value={value} onValueChange={(v) => setAspect(v === 'auto' ? null : v)}>
            <SelectTrigger className="iel-engine-trigger iel-res-trigger" aria-label="Aspect ratio">
                <span className="iel-engine-k">Aspect</span>
                <span className="iel-engine-val"><span className="iel-engine-model">{ASPECTS.find(a => a.v === value)?.label ?? value}</span></span>
            </SelectTrigger>
            <SelectContent className="iel-engine-content st-ctx">
                {ASPECTS.map(a => (
                    <SelectItem key={a.v} value={a.v} className="iel-engine-item st-ctx-item">
                        <span className="iel-engine-model">{a.label}</span>
                        <span className="iel-engine-route">{a.hint}</span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** The film's look (Directive #76) — every shot that doesn't say otherwise renders through it. */
export function FilmLookSelect() {
    const [open, setOpen] = useState(false);
    const looks = useLookStore(s => s.presets);
    const setFilmLook = useLookStore(s => s.setFilmLook);
    const filmLookId = useFilmLookId();
    const filmLook = looks.find(l => l.id === filmLookId) || null;
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    return (
        <div className="vpb-format-selector" ref={ref}>
            <button
                className="iel-engine-trigger"
                onClick={() => setOpen(!open)}
                aria-label="The film's look"
                title={filmLook
                    ? `The film's look: ${filmLook.name}${isLocalOnly(filmLook) ? ' — a local look, it needs the ComfyUI box' : ''}`
                    : 'No look on this film — every shot renders as written'}
            >
                <span className="iel-engine-k">Look</span>
                <span className="iel-engine-val"><span className="iel-engine-model">
                    {filmLook ? filmLook.name : 'None'}
                    {filmLook && isLocalOnly(filmLook) && <span style={{ marginLeft: 4, opacity: 0.6 }}>· local</span>}
                </span></span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6 }}>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {open && (
                <div className="vpb-provider-dropdown vpb-provider-dropdown--align-right" style={{ left: 'auto', right: 0 }}>
                    <button className={`vpb-provider-option ${!filmLook ? 'active' : ''}`} onClick={() => { setFilmLook(null); setOpen(false); }}>
                        <span className="vpb-provider-option-name">No look</span>
                        <span className="vpb-provider-option-desc">Shots render as written</span>
                    </button>
                    {looks.length === 0 && (
                        <div className="vpb-provider-option-desc" style={{ padding: '8px 12px', opacity: 0.6 }}>
                            Nothing saved yet — make a look in Look Space.
                        </div>
                    )}
                    {looks.map(l => (
                        <button key={l.id} className={`vpb-provider-option ${filmLookId === l.id ? 'active' : ''}`} onClick={() => { setFilmLook(l.id); setOpen(false); }}>
                            <span className="vpb-provider-option-name">{l.name}</span>
                            <span className="vpb-provider-option-desc">
                                {lookKind(l) === 'lora' ? 'Trained look · local box only'
                                    : lookKind(l) === 'reference' ? 'Borrowed look · local box only'
                                        : 'Signature words · travels anywhere'}
                            </span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

/** ONE "Film" button for the film-wide settings (Alejandro 2026-10-17): Resolution, Aspect and
 *  Look live behind a single top-bar button that shows all three values. Same button on the
 *  Storyboard and in Muybridge, same stores, so a change in one shows in the other. */
export function FilmSettingsButton({ supported, pictureKeys }: { supported?: Res[]; pictureKeys?: ReadonlyArray<string | null | undefined> }) {
    const target = useOutputTarget(s => s.target);
    const aspect = useOutputAspect(s => s.aspect) ?? 'auto';
    const looks = useLookStore(s => s.presets);
    const filmLookId = useFilmLookId();
    const look = looks.find(l => l.id === filmLookId)?.name ?? 'No look';
    const aspectLabel = ASPECTS.find(a => a.v === aspect)?.label ?? aspect;
    useImageEngine(s => s.byCapability['text-to-image']);
    const planned = filmPixels(target, aspect === 'auto' ? undefined : aspect);
    // KR3-9: a scene header passes its shots' selected pictures — made ones show their REAL pixels, the rest "will make …".
    const shapes = useProjectStore(s => s.project?.mediaShapes);
    const pixels = pictureKeys
        ? madeSizeLabel(pictureKeys.filter((k): k is string => !!k).map(k => shapes?.[k] ?? null), planned, pictureKeys.some(k => !k))
        : planned;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button className="iel-engine-trigger film-settings-trigger" aria-label="Film settings: resolution, aspect and look">
                    <span className="iel-engine-k">Film</span>
                    <span className="iel-engine-val"><span className="iel-engine-model">{pixels} · {aspectLabel} · {look}</span></span>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6 }}>
                        <polyline points="6 9 12 15 18 9" />
                    </svg>
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="film-settings-pop st-ctx">
                <div className="film-settings-pop__title">The whole film</div>
                <ResolutionSelect supported={supported} />
                <AspectSelect />
                <FilmLookSelect />
            </PopoverContent>
        </Popover>
    );
}

/** On/off setting in the same style as the dropdowns (e.g. Chain shots). */
export function ToggleSetting({ label, on, onToggle, title }: { label: string; on: boolean; onToggle?: () => void; title?: string }) {
    return (
        <button className="iel-engine-trigger" onClick={onToggle} aria-pressed={on} title={title}>
            <span className="iel-engine-k">{label}</span>
            <span className="iel-engine-val"><span className="iel-engine-model">{on ? 'On' : 'Off'}</span></span>
        </button>
    );
}

export interface VideoModelOption { id: string; name: string; desc?: string; available: boolean }

/** Muybridge's video Model picker — same trigger as the Storyboard's picture Model picker
 *  (ImageEngineSelect). Models without a key stay listed, greyed, with the reason. */
export function VideoModelSelect({ models, value, onChange, loaded = true }: {
    models: VideoModelOption[]; value: string; onChange: (id: string) => void; loaded?: boolean;
}) {
    const current = models.find(m => m.id === value);
    const label = !loaded ? 'Checking keys…' : current?.name ?? (models.some(m => m.available) ? 'Pick a model' : 'Needs a video key');
    return (
        <Select value={current ? value : undefined} onValueChange={onChange}>
            <SelectTrigger className="iel-engine-trigger" aria-label="Video model">
                <span className="iel-engine-k">Model</span>
                <span className="iel-engine-val"><span className="iel-engine-model">{label}</span></span>
            </SelectTrigger>
            <SelectContent className="iel-engine-content st-ctx">
                {models.map(m => (
                    <SelectItem key={m.id} value={m.id} disabled={!m.available} className="iel-engine-item st-ctx-item">
                        <span className="iel-engine-model">{m.name}</span>
                        <span className="iel-engine-route">{m.available ? (m.desc ?? '') : 'needs a key (Settings → Keys)'}</span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
