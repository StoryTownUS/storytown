'use client';

/* ═══════════════════════════════════════════════════════════════
   Render settings — the ONE set of top-bar controls (Aspect, Safe lines, Look)
   shared by the Storyboard (VpbHeader) and Muybridge (canvas top bar).

   the owner 2026-10-16: the Muybridge bar "needs to be the same as the other ones
   on the other pages". Same components, same stores — change it in one place, it
   changes everywhere (useOutputAspect / useLookStore). No film resolution (owner 2026-11-25: "it's not real …
   What is important is the shape"): sizes shown are the picked engine's real pixels at its top size.
   The Model picker differs by page (pictures vs video), so each page brings its own,
   built on the same Select trigger (iel-engine-trigger) so it looks identical.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from 'react';
// The shared trigger style (iel-engine-trigger) lives here; load it wherever these controls appear.
import '@/components/ImageEditLightbox.css';
import { Select, SelectTrigger, SelectContent, SelectItem } from '@/components/ui/select';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { filmPixels, madeSizeLabel } from '@/lib/image-tools/picture-cell';
import { useProjectStore } from '@/stores/project-store';
import { useImageEngine } from '@/stores/image-engine-store';
import { aspectLabel, aspectsWith } from '@/lib/aspect-options';
import { useLookStore, useFilmLookId, isLocalOnly, lookKind } from '@/stores/look-store';
import { SAFE_ALSO_FOR } from './SafeLines';

/** Safe lines (owner GO 2026-11-25, "show safety lines like we do on TV"): per project, off by default. On = every
 *  Storyboard picture + the Muybridge viewer draw action safe 90 % + title safe 80 % (SafeLines.tsx), plus the
 *  "Also for" shape frames ticked here. On screen only — never baked into a picture. */
export function SafeLinesSetting() {
    const safe = useProjectStore(s => s.project?.safeLines);
    const main = useOutputAspect(s => s.aspect) ?? '16:9';
    const write = (next: { on: boolean; also?: string[] }) => useProjectStore.getState().updateProjectMeta({ safeLines: next });
    const on = !!safe?.on;
    const also = safe?.also ?? [];
    return (
        <div className="film-safe-lines">
            <ToggleSetting label="Safe lines" on={on} onToggle={() => write({ on: !on, also })}
                title="TV-style guides on every Storyboard picture and the Muybridge viewer: action safe 90 %, title safe 80 %. On screen only." />
            {on && (
                <div className="film-safe-lines__also" role="group" aria-label="Also for">
                    <span className="iel-engine-k">Also for</span>
                    {SAFE_ALSO_FOR.filter(a => a !== main).map(a => (
                        <label key={a} className="film-safe-lines__tick">
                            <input type="checkbox" checked={also.includes(a)}
                                onChange={() => write({ on, also: also.includes(a) ? also.filter(x => x !== a) : [...also, a] })} />
                            {a}
                        </label>
                    ))}
                </div>
            )}
        </div>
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
                <span className="iel-engine-val"><span className="iel-engine-model">{aspectLabel(value)}</span></span>
            </SelectTrigger>
            <SelectContent className="iel-engine-content st-ctx">
                {aspectsWith(value).map(a => (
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

/** ONE "Film" button for the film-wide settings (the owner 2026-10-17): Aspect, Safe lines and
 *  Look live behind a single top-bar button. Same button on the Storyboard and in Muybridge, same
 *  stores, so a change in one shows in the other. The size shown = real pixels (made, or the engine's top size). */
export function FilmSettingsButton({ pictureKeys }: { pictureKeys?: ReadonlyArray<string | null | undefined> }) {
    const aspect = useOutputAspect(s => s.aspect) ?? 'auto';
    const looks = useLookStore(s => s.presets);
    const filmLookId = useFilmLookId();
    const look = looks.find(l => l.id === filmLookId)?.name ?? 'No look';
    const shapeLabel = aspectLabel(aspect);
    useImageEngine(s => s.byCapability['text-to-image']);
    const planned = filmPixels(aspect === 'auto' ? undefined : aspect);
    // KR3-9: a scene header passes its shots' selected pictures — made ones show their REAL pixels, the rest the planned W×H.
    const shapes = useProjectStore(s => s.project?.mediaShapes);
    const pixels = pictureKeys
        ? madeSizeLabel(pictureKeys.filter((k): k is string => !!k).map(k => shapes?.[k] ?? null), planned, pictureKeys.some(k => !k))
        : planned;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button className="iel-engine-trigger film-settings-trigger" aria-label={`Picture size ${pixels} · ${shapeLabel} · ${look} — change the film shape, safe lines and look`}>
                    <span className="iel-engine-k">Picture size</span>
                    <span className="iel-engine-val"><span className="iel-engine-model">{pixels} · {shapeLabel} · {look}</span></span>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6 }}>
                        <polyline points="6 9 12 15 18 9" />
                    </svg>
                </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="film-settings-pop st-ctx">
                <div className="film-settings-pop__title">The whole film</div>
                <AspectSelect />
                <SafeLinesSetting />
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
