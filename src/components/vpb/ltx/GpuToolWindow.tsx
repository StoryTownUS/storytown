'use client';
/* ═══════════════════════════════════════════════════════════════
   The GPU clip tool window (owner rule 2026-11-14: every maker setting visible and choosable, at the maker's default).
   A "your GPU" clip-menu row opens this (event GPU_TOOL_WINDOW_EVENT) when its recipe has maker settings or needs
   words; otherwise it runs straight away, as before. Run = the SAME runner every door uses (event 'storytown:gpu-tool'
   → use-segment-runner runGpuTool), carrying the words + the choices. Choices are kept per clip + recipe
   (maker-choices — the AD's setRecipeSetting writes the same place). No prices here (cost lives in Settings → Usage).
   ═══════════════════════════════════════════════════════════════ */
import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { gpuTool, gpuToolSized, type GpuOutputSize } from '@/lib/ltx-gpu-tools';
import { CLIP_TOOLS, type ClipToolId } from '@/lib/clip-tools';
import { choicesFor, recipeManifest, setMakerChoice } from '@/lib/maker-choices';
import { makerSettingsOf } from '@/lib/maker-settings';
import { MakerSettingsRows, useRecipeManifest } from '../MakerSettingsRows';
import { useToastStore } from '@/stores/toast-store';

export const GPU_TOOL_WINDOW_EVENT = 'storytown:gpu-tool-window';
/** `takeId` = run on THAT take (its vault key — Finish in high quality on a Draft take); `makes` = the size it reaches,
 *  said before the run ("→ 1920×1088"). */
type Ask = { toolId: ClipToolId; clipId: string; outputSize?: GpuOutputSize; takeId?: string; makes?: string };

const run = (a: Ask, words: string | undefined, recipe: string) => window.dispatchEvent(new CustomEvent('storytown:gpu-tool',
    { detail: { ...a, words, settings: choicesFor({ clipId: a.clipId }, recipe) } }));

/** Open the window for a GPU row — or run at once when there is nothing to choose (no settings, no words needed). */
export async function openGpuToolWindow(a: Ask): Promise<void> {
    const base = gpuTool(a.toolId);
    const spec = base ? gpuToolSized(base, a.outputSize) : undefined;
    if (!spec || 'error' in spec) { useToastStore.getState().showToast(spec && 'error' in spec ? spec.error : `${a.toolId} is not a GPU tool.`, 'error'); return; }
    let hasSettings = false;
    try { hasSettings = makerSettingsOf(await recipeManifest(spec.recipe)).length > 0; }
    catch { hasSettings = true; } // the window says the real reason (useRecipeManifest) — never a silent run
    if (!hasSettings && !spec.needsWords) { run(a, undefined, spec.recipe); return; }
    window.dispatchEvent(new CustomEvent(GPU_TOOL_WINDOW_EVENT, { detail: a }));
}

export function GpuToolWindow() {
    const [ask, setAsk] = useState<Ask | null>(null);
    const [words, setWords] = useState('');
    const [, bump] = useState(0);
    useEffect(() => {
        const on = (e: Event) => { setAsk((e as CustomEvent<Ask>).detail); setWords(''); };
        window.addEventListener(GPU_TOOL_WINDOW_EVENT, on);
        return () => window.removeEventListener(GPU_TOOL_WINDOW_EVENT, on);
    }, []);
    const base = ask ? gpuTool(ask.toolId) : undefined;
    const spec = base ? gpuToolSized(base, ask?.outputSize) : undefined;
    const recipe = spec && !('error' in spec) ? spec.recipe : null;
    const { manifest, error } = useRecipeManifest(recipe);
    if (!ask || !spec || 'error' in spec || !recipe) return null;
    const name = CLIP_TOOLS.find((t) => t.id === ask.toolId)?.name ?? ask.toolId;
    const needWords = !!spec.needsWords && !words.trim();
    return (
        <Dialog open onOpenChange={(o) => { if (!o) setAsk(null); }}>
            <DialogContent className="max-w-md" data-gpu-tool-window={ask.toolId}>
                <DialogHeader><DialogTitle>{name}{ask.outputSize === '4K' && base?.at4k ? ' · 4K' : ''} — your GPU</DialogTitle></DialogHeader>
                <div className="seg-settings maker-window">
                    {ask.makes && <div className="dv-note" data-gpu-tool-makes="">{ask.makes}</div>}
                    {spec.needsWords && (
                        <div className="dv-row">
                            <span className="dv-row__k">Prompt</span>
                            <span className="dv-row__v"><input className="dv-input" autoFocus aria-label="Prompt" placeholder={spec.needsWords} value={words} onChange={(e) => setWords(e.target.value)} /></span>
                        </div>
                    )}
                    {error ? <div className="seg-notice is-warn" role="status">The maker settings could not be read: {error}. It runs at the maker&apos;s defaults.</div>
                        : !manifest ? <div className="dv-note">Reading the maker settings…</div>
                        : <MakerSettingsRows manifest={manifest} choices={choicesFor({ clipId: ask.clipId }, recipe)}
                            onSet={(key, value) => { setMakerChoice({ clipId: ask.clipId }, manifest, key, value); bump((n) => n + 1); }} />}
                </div>
                <DialogFooter>
                    <Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button>
                    <Button disabled={needWords} title={needWords ? `Type ${spec.needsWords} first` : undefined}
                        onClick={() => { run(ask, words.trim() || undefined, recipe); setAsk(null); }}>Run</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export default GpuToolWindow;
