/**
 * CutOutChoice.tsx — Job 45: the engine choice shared by Layers → Cut out and the AI tab's Rem BG.
 *  - `useCutOutChoice()` = the pick ('free' default / 'paid', kept in localStorage) + the free engine's load state.
 *  - `CutOutChoice` = the two buttons + one plain status line ("Getting cut out ready… 40%", or a LOUD red error
 *    with Try again) + the model credit.
 *  - `freeCutOutPicture(url)` = the AI tab's free Rem BG: the full-size picture → a transparent PNG (data URL).
 * The paid path (remove-background.ts) is untouched — the choice only decides which one is called.
 */
import React, { useSyncExternalStore } from 'react';
import { FREE_CUT_OUT_AVAILABLE, applyCutOutMask, cutOutReadyLine, getCutOutEngine, maskCoverage, setCutOutEngine, subscribeCutOutEngine, type CutOutEngineChoice } from '@/lib/cut-out-free';
import { loadImage } from '@/lib/image-local-ops';
import { imageUrlToDataUrl } from '@/lib/image-utils';
import { pickedImageEngine } from '@/lib/image-make';
import { cutOutEngine, type CutOutEngineState } from '@/services/cut-out-free/client';

const IDLE: CutOutEngineState = { phase: 'idle' };
const serverChoice = (): CutOutEngineChoice => (FREE_CUT_OUT_AVAILABLE ? 'free' : 'paid');

export function useCutOutChoice(): { choice: CutOutEngineChoice; setChoice: (v: CutOutEngineChoice) => void; state: CutOutEngineState } {
    const choice = useSyncExternalStore(subscribeCutOutEngine, getCutOutEngine, serverChoice);
    const engine = cutOutEngine();
    const state = useSyncExternalStore(engine.subscribe, engine.getState, () => IDLE);
    return { choice, setChoice: setCutOutEngine, state };
}

/** A free mask that keeps (almost) nothing is a failure, said out loud — never an empty layer. */
export function checkFreeMask(mask: Uint8ClampedArray): void {
    if (maskCoverage(mask) < 0.0005) throw new Error('Cut out (free) found no subject in this picture. Try the paid engine.');
}

/** AI tab Rem BG, free: the picture at FULL size → transparent PNG data URL. Never leaves the browser. */
export async function freeCutOutPicture(url: string): Promise<{ url: string; ms: number }> {
    const img = await loadImage(await imageUrlToDataUrl(url));
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!(W > 0 && H > 0)) throw new Error('Cut out: the picture did not load.');
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Cut out: this browser could not make a drawing surface.');
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, W, H);
    const { mask, ms } = await cutOutEngine().cut(px);
    checkFreeMask(mask);
    ctx.putImageData(new ImageData(applyCutOutMask(px.data, mask), W, H), 0, 0);
    return { url: c.toDataURL('image/png'), ms };
}

/** The status words for a picked engine (null = nothing to say). */
export function cutOutStatusLine(choice: CutOutEngineChoice, s: CutOutEngineState, busy?: string | null): string | null {
    if (choice !== 'free') return busy ?? null;
    if (s.phase === 'loading') return cutOutReadyLine(s.pct);
    return busy ?? null;
}

export function CutOutChoice({ busy, disabled }: { busy?: string | null; disabled?: boolean }) {
    const { choice, setChoice, state } = useCutOutChoice();
    const paid = choice === 'paid' ? pickedImageEngine('remove-background') : undefined;
    const line = cutOutStatusLine(choice, state, busy);
    return (
        <div className="iel-cutout-choice">
            <div className="iel-seg iel-seg--wrap" role="radiogroup" aria-label="Cut out engine">
                <button
                    role="radio" aria-checked={choice === 'free'} disabled={disabled || !FREE_CUT_OUT_AVAILABLE}
                    className={choice === 'free' ? 'is-active' : ''}
                    style={FREE_CUT_OUT_AVAILABLE ? undefined : { opacity: 0.45, cursor: 'not-allowed' }}
                    title={FREE_CUT_OUT_AVAILABLE ? 'Runs on this computer — free, the picture never leaves it' : 'Free cut out — coming soon'}
                    onClick={() => { if (FREE_CUT_OUT_AVAILABLE) setChoice('free'); }}
                >{FREE_CUT_OUT_AVAILABLE ? 'Free (on this computer)' : 'Free — coming soon'}</button>
                <button
                    role="radio" aria-checked={choice === 'paid'} disabled={disabled}
                    className={choice === 'paid' ? 'is-active' : ''}
                    title="The paid engine with your key — better on hard edges like hair"
                    onClick={() => setChoice('paid')}
                >Paid engine</button>
            </div>
            {choice === 'free' && state.phase === 'error' ? (
                <div className="iel-error" role="alert">
                    {state.error}{' '}
                    <button className="iel-layers-word" onClick={() => cutOutEngine().prepare()}>Try again</button>
                </div>
            ) : line ? <div className="iel-layers-row iel-object-status" role="status"><span>{line}</span></div> : null}
            {choice === 'free' ? (
                <div className="iel-hint">
                    Model: BiRefNet lite (MIT), runs on this computer, hosted by Story Town · <a href="/credits" target="_blank" rel="noreferrer">Credits</a>.
                    For hard edges like hair, pick Paid engine.
                </div>
            ) : (
                <div className="iel-hint">
                    Uses {paid ? `${paid.modelName} (${paid.route})` : 'the Remove BG engine'} with your key — costs a little each time.
                </div>
            )}
        </div>
    );
}
