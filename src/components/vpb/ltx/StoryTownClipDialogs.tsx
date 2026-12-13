'use client';
/* Story Town — the editor's own pop-ups for the clip tools: the short "describe the movement"
   box before a video job, and the picture editor for "Edit picture…". Both are opened by the
   user from a menu (never uninvited). */
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useEditorMenus } from './editor-menus-context';

const ImageEditor = dynamic(() => import('@/components/ImageEditor').then(m => m.ImageEditor), { ssr: false });

export default function StoryTownClipDialogs() {
    const m = useEditorMenus();
    const [prompt, setPrompt] = useState('');
    const box = useRef<HTMLTextAreaElement>(null);
    // The picture editor can make several versions; the one on screen when it closes is applied.
    const lastPicked = useRef<string | null>(null);
    const lastRecipe = useRef<unknown>(undefined); // take-recipe: the editor's ImageRecipe — who made the take
    const editingSrc = m?.editing?.src;
    useEffect(() => { lastPicked.current = null; }, [editingSrc]);
    const pending = m?.pending ?? null;

    useEffect(() => {
        if (!pending) return;
        setPrompt(pending.defaultPrompt);
        setTimeout(() => box.current?.focus(), 0);
    }, [pending]);

    if (!m) return null;

    const go = () => {
        if (!pending || !prompt.trim()) return;
        void m.run(pending.kind === 'animate'
            ? { kind: 'animate', clipId: pending.clipId, prompt: prompt.trim(), atSec: pending.atSec }
            : pending.kind === 'restyle' || pending.kind === 'reimagine'
                ? { kind: pending.kind, clipId: pending.clipId, prompt: prompt.trim() }
                : { kind: 'newTake', clipId: pending.clipId, prompt: prompt.trim() });
    };

    return (
        <>
            {pending && (
                <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50" onMouseDown={m.cancelAsk}>
                    <div className="w-[420px] max-w-[92vw] bg-zinc-800 border border-zinc-700 rounded-xl shadow-2xl p-4 text-xs text-zinc-300"
                        onMouseDown={(e) => e.stopPropagation()}>
                        <div className="text-sm font-semibold text-zinc-100">{pending.title}</div>
                        <div className="mt-1 text-zinc-400">{pending.hint}</div>
                        <textarea ref={box} value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); }
                                if (e.key === 'Escape') { e.preventDefault(); m.cancelAsk(); }
                                e.stopPropagation();   // typing here must never trigger editor shortcuts
                            }}
                            className="mt-3 w-full resize-none rounded-md bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-zinc-100 outline-none focus:border-blue-500"
                            placeholder="e.g. She turns toward the window, slow push-in, warm morning light" />
                        <div className="mt-3 flex items-center gap-2">
                            <span className="text-[11px] text-zinc-500 flex-1 truncate">Uses {pending.providerName} · your key · lands as a new take</span>
                            <button onClick={m.cancelAsk} className="px-3 py-1.5 rounded-md text-zinc-300 hover:bg-zinc-700">Cancel</button>
                            <button onClick={go} disabled={!prompt.trim()}
                                className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-semibold disabled:opacity-40">Make it</button>
                        </div>
                    </div>
                </div>
            )}
            {m.editing && (
                <ImageEditor sourceUrl={m.editing.src} label={m.editing.label} context="muybridge"
                    onResult={(url, meta) => { lastPicked.current = url; lastRecipe.current = meta?.recipe; }}
                    onClose={() => { const u = lastPicked.current; lastPicked.current = null; void m.finishEdit(u && u !== m.editing?.src ? u : null, lastRecipe.current); }} />
            )}
        </>
    );
}
