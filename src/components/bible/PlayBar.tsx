'use client';

/* previs-2-play — the set viewer's Play row in Shot mode (next to the shot name): ▶ Play / ❚❚ Pause, the scrub bar with
   its seconds ("1.2 / 4.0 s"), "Play the scene". Shows only; SetViewer owns the clock and calls
   components/coverage/previs-play-actions (the SAME functions as the AD's playShotInRoom / playSceneInRoom). */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { NumberField } from '@/components/ui/number-field';
import './play-bar.css';

export interface PlayBarProps {
    t: number;
    lengthS: number;
    /** "4.0 s" / "5 s (no length set)". */
    lengthWords: string;
    playing: boolean;
    /** Playing a scene: "shot 2 of 4". */
    sceneWords?: string;
    /** Why it can't play (plain words), or null. */
    blocked: string | null;
    onPlay: () => void;
    onPause: () => void;
    onScrub: (tS: number) => void;
    onPlayScene: () => void;
    /** previs-3-print: Print a take of this shot (background; the job chip shows progress). */
    onPrint?: () => void;
    /** "Previs take 2" / "Previs take 2 · Blocking changed" — quiet; never blocks. */
    previsWords?: string;
    /** The hover words of a changed take ("Blocking changed since take 2 — Print to update"). */
    previsHint?: string;
    /** shot-lengths: the "Length" field — the previs length (components/coverage/shot-length-actions setPrevisLength). */
    onLength?: (seconds: number) => void;
    /** Steps past the previs end, said loudly under the bar (one line each). */
    warnings?: string[];
}

/** "Length [8] s" — commits on Enter / leaving the field; a bad number snaps back (the action says why loudly). */
function LengthField({ seconds, onLength, disabled }: { seconds: number; onLength: (s: number) => void; disabled: boolean }) {
    const [draft, setDraft] = useState(String(+seconds.toFixed(1)));
    useEffect(() => setDraft(String(+seconds.toFixed(1))), [seconds]);
    const commit = () => {
        const n = Number(draft);
        if (Number.isFinite(n) && Math.abs(n - seconds) > 1e-6) onLength(n);
        else setDraft(String(+seconds.toFixed(1)));
    };
    return (
        <label className="st-play-bar__length" title="How long the previs runs (Play and Print use it). The Muybridge clip starts from it but can be longer or shorter.">
            <span className="st-play-bar__time">Length</span>
            <NumberField className="st-play-bar__length-field" value={draft} disabled={disabled} allowExpressions={false} aria-label="Previs length in seconds"
                onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(ev) => ev.stopPropagation()} data-set-previs-length="" />
            <span className="st-play-bar__time">s</span>
        </label>
    );
}

export default function PlayBar(p: PlayBarProps) {
    const off = !!p.blocked;
    return (
        <span className="st-play-bar" data-set-play="">
            {p.playing
                ? <Button variant="ghost" size="icon" onClick={p.onPause} title="Pause (Space)" aria-label="Pause" data-set-play-pause="">❚❚</Button>
                : <Button variant="ghost" size="icon" onClick={p.onPlay} disabled={off} title={p.blocked ?? 'Play the shot (Space)'} aria-label="Play" data-set-play-button="">▶</Button>}
            <Slider className="st-play-bar__scrub" aria-label="Time in the shot" min={0} max={p.lengthS} step={0.05} value={[Math.min(p.t, p.lengthS)]}
                disabled={off} onValueChange={([v]) => p.onScrub(v)} onKeyDown={(ev) => ev.stopPropagation()} />
            <span className="st-play-bar__time" data-set-play-time="">{p.t.toFixed(1)} / {p.lengthWords}</span>
            {p.sceneWords && <span className="st-play-bar__time" data-set-play-scene-at="">{p.sceneWords}</span>}
            <Button variant="ghost" size="sm" onClick={p.onPlayScene} disabled={off} title="Play every shot of the scene in order, cut to cut" data-set-play-scene="">Play the scene</Button>
            {p.onPrint && <Button variant="ghost" size="sm" onClick={p.onPrint} disabled={off} title={p.blocked ?? 'Print a take of this shot: an MP4 (and its Motion guide) recorded in the background, saved on the shot — keep working meanwhile'} data-set-print="">Print</Button>}
            {p.onLength && <LengthField seconds={p.lengthS} onLength={p.onLength} disabled={!!p.playing} />}
            {p.previsWords && <span className={`st-play-bar__time${p.previsHint ? ' st-play-bar__stale' : ''}`} title={p.previsHint} data-set-previs-take="">{p.previsWords}</span>}
            {!!p.warnings?.length && <span className="st-play-bar__warn" role="alert" data-set-step-past="">{p.warnings.join(' ')}</span>}
        </span>
    );
}
