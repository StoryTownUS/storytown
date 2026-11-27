'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Generate Sheet
   ───────────────────────────────────────────────────────────────
   The DETERMINISTIC generation surface. When the AD finishes a rich
   description, a "Generate" button appears under the reply. Clicking
   it opens THIS sheet — one combined popup where the director:
     • picks the image model (from whatever keys they actually have),
     • sets aspect ratio + quality (HD / 4K),
     • REVIEWS + EDITS the exact prompt before it fires,
   then clicks Generate to hand off to the app's pipeline (studio-bridge).

   the owner's design call: typing + Enter stays pure CONVERSATION;
   an explicit click is the ONLY thing that spends. The click IS the
   approval — this removes the "will the local model emit a tool call?"
   reliability problem entirely.

   MONEY-GRID (H-RUN-72): the list, the opening pick and the price all come
   from THE decider (`pictureCell`, lib/image-tools/picture-cell). The sheet
   opens on exactly the cell the AD quoted (engine + provider), every row
   names its provider, and the price beside Generate is that cell's price
   for this send (`makeImageSend`, the same one the pay card prices).

   STYLING: reuse the app's shared default menu CSS (styles/st-menu.css —
   .st-menu / .st-menu-item), the ONE solid surface every StoryTown menu uses,
   so this reads like every other menu and can never go see-through.
   ═══════════════════════════════════════════════════════════════ */

import React, { useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { extractImagePrompt, pictureWordsOnly } from '@/lib/assistant-director/ad-media';
import { pictureCell, makeImageSend, makeImageCell, engineWords } from '@/lib/image-tools/picture-cell';
import { NB2_SHAPES } from '@/lib/studio-bridge/manifests/fal-nano-banana';
import { engineMenu } from '@/lib/studio-bridge/tool-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { pictureEngine } from '@/lib/image-tools/picture-actions';
import { SHOT_ASPECTS } from '@/lib/aspect-options';
import '@/styles/st-menu.css';

// leftovers-fix A (live 2026-11-26: asked 2.39:1, the sheet opened on 16:9): the film shapes the rest of the app offers
// (aspect-options SHOT_ASPECTS, incl. 4:5 / 2.39:1) first, then Nano Banana 2's extra shapes. A shape the engine can't make
// is made at its nearest and trimmed (makeImageCell → shape-fit, the Storyboard's path) — the size line says the trim.
const ASPECTS: readonly string[] = [...new Set([...SHOT_ASPECTS.map((a) => a.v), ...NB2_SHAPES])];
const QUALITIES: { id: 'hd' | '4k'; label: string }[] = [
    { id: 'hd', label: 'HD' },
    { id: '4k', label: '4K' },
];

export interface GenerateSheetProps {
    /** The picture description to pre-fill (the AD call's `prompt`). Editable. Engine/price lines are dropped. */
    initialPrompt: string;
    /** Fallback only (empty `initialPrompt`): the recent conversation, the AD's description pulled from it. */
    conversation?: { role: 'user' | 'assistant'; content: string }[];
    /** The grid cell the AD quoted (its `providerId` arg: "manifest|model" or a name). Empty = the Image tool's pick. */
    want?: string;
    /** The AD call's frame shape + quality — part of the price, so the sheet opens on the same ones. */
    aspectRatio?: string;
    quality?: 'hd' | '4k';
    /** Called with the final choices when the director clicks Generate. `providerId` = the exact cell id. */
    onGenerate: (args: { prompt: string; providerId: string; aspectRatio: string; quality: 'hd' | '4k'; changedFrom?: string }) => void;
    /** Close the sheet without generating. */
    onClose: () => void;
}

/**
 * The combined generate popup. Self-contained: reads the user's available
 * image engines on mount. Renders a loud empty-state when none are configured.
 * Uses the app's own solid dropdown CSS so it reads like every other menu.
 */
export function GenerateSheet({ initialPrompt, conversation, want, aspectRatio: askedAspect, quality: askedQuality, onGenerate, onClose }: GenerateSheetProps) {
    // The Image tool's OWN list — the one pictureCell decides from. One row per grid cell, keyed by its id.
    const engines = useMemo(() => pictureEngine('text-to-image').options, []);
    const providers = useMemo(() => engines.map((o) => ({ id: `${o.providerId}|${o.modelId}`, label: engineWords(o) })), [engines]);
    // GRAYED-MENUS lock: every text-to-image model in the grid is listed; the ones these keys can't reach are
    // grayed (not selectable) with what unlocks them — never hidden.
    const locked = useMemo(() => {
        const runnable = new Set(providers.map((p) => p.id));
        return engineMenu('text-to-image', browserTruthContext()).filter((e) => e.disabled && !runnable.has(e.id));
    }, [providers]);
    // H-RUN-73: the description only — the AD call's prompt first, the conversation as a fallback.
    // Engine/price lines ("Nano Banana 2 through OpenRouter — $0. 067.") never go to the model.
    const initial = useMemo(() => {
        const text = initialPrompt.trim() || (conversation?.length ? extractImagePrompt(conversation) : '');
        return pictureWordsOnly(text, engines.map((o) => o.modelName));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [prompt, setPrompt] = useState(initial);
    const offered = !askedAspect || ASPECTS.includes(askedAspect);
    const [aspectRatio, setAspectRatio] = useState<string>(askedAspect && offered ? askedAspect : '16:9');
    const [quality, setQuality] = useState<'hd' | '4k'>(askedQuality === '4k' ? '4k' : 'hd');
    // Open on the quoted cell (or the Image tool's pick when the AD named none). A name the keys can't run →
    // nothing preselected + the decider's own refusal shown — never a silent swap to another cell.
    const [opening] = useState(() => pictureCell('text-to-image', want, makeImageSend(aspectRatio, quality), 'Make an image'));
    const [providerId, setProviderId] = useState(() => ('error' in opening ? '' : opening.cellId));
    // model-names-1 B: the pick the window OPENED on (= the AD's card). The director may change it — the run uses the
    // window (their choice) and the receipt says what it opened on (`changedFrom`), never a silent difference.
    const [openedAs] = useState(() => ({ providerId, aspectRatio, quality }));
    const changedFrom = want && (providerId !== openedAs.providerId || aspectRatio !== openedAs.aspectRatio || quality !== openedAs.quality)
        ? `${'error' in opening ? 'no engine' : opening.words}, ${openedAs.aspectRatio}, ${openedAs.quality === '4k' ? '4K' : 'HD'}`
        : undefined;
    // The price beside Generate: the SAME decider + the SAME send object the run gets (adGenerateImage builds it
    // with makeImageSend from these args), re-read when the pick/shape/quality change (H-RUN-77).
    // Step 4d: makeImageCell — a shape the engine can't make is re-priced on its closest shape + said in `pixels`.
    const made = useMemo(() => (providerId ? makeImageCell(providerId, aspectRatio, quality) : null), [providerId, aspectRatio, quality]);
    const cell = made?.cell ?? opening;
    const refusal = 'error' in cell ? cell.error : null;
    // NO-PRICES lock (owner 2026-11-11): no price beside Generate — the decider still prices the send (Usage records it).
    // The REAL pixels this send makes ("2752×1536") — never a tier label.
    const pixels = 'error' in cell ? null : made?.text ?? null;
    // H-RUN-75: close ONCE. The X, Cancel and the scrim all land here; a second call (a click that reaches the
    // scrim too, or a re-render while the parent is still closing) must never decline/close again.
    const closed = useRef(false);
    const close = () => { if (closed.current) return; closed.current = true; onClose(); };

    const noEngine = providers.length === 0;
    const canGenerate = !noEngine && prompt.trim().length >= 3 && !!providerId && !refusal;

    return (
        <>
            {/* dim scrim so the sheet reads as a real modal. NO backdrop blur here:
                this sheet already sits over the overlay's heavy blur, so a third
                stacked blur re-composites every layer on each click = laggy option
                selection. Dim only → instant, snappy picking. */}
            <div className="st-menu-scrim" style={{ position: 'absolute', zIndex: 40, backdropFilter: 'none', WebkitBackdropFilter: 'none' }} onClick={close} />
            {/* Shared solid menu surface (.st-menu) — centered as a panel via .ad-gen-sheet. */}
            <div className="st-menu ad-gen-sheet" role="dialog" aria-label="Generate image">
                <div style={S.header}>
                    <span style={S.title}><Sparkles size={14} /> Generate image</span>
                    <button className="st-menu-item ad-gen-x" onClick={close} aria-label="Close"><X size={15} /></button>
                </div>

                {noEngine ? (
                    <div style={S.emptyEngine}>
                        No image engine is set up yet. Add an image provider key (Google, OpenAI, fal,
                        Replicate) in <strong>Settings → Access</strong>, or turn on your local ComfyUI —
                        then try again.
                    </div>
                ) : (
                    <>
                        {/* ── Model (engine · provider — two rows can share a model name) ── */}
                        <div style={S.field}>
                            <div style={S.label}>Model{providers.length > 1 ? ' — pick which one' : ''}</div>
                            {providers.map((p) => (
                                <button
                                    key={p.id}
                                    data-cell={p.id}
                                    aria-pressed={providerId === p.id}
                                    className={`st-menu-item ${providerId === p.id ? 'st-menu-item--active' : ''}`}
                                    onClick={() => setProviderId(p.id)}
                                >
                                    {p.label}
                                </button>
                            ))}
                            {locked.map((e) => (
                                <button key={e.id} data-cell={e.id} disabled aria-disabled className="st-menu-item" style={S.locked} title={e.engine.truth.reason}>
                                    {e.label}
                                </button>
                            ))}
                        </div>
                        {refusal && <div style={S.refusal} role="alert">{refusal}</div>}

                        {/* ── Aspect + Quality (chips, same option styling inline) ── */}
                        <div style={S.row2}>
                            <div style={S.field}>
                                <div style={S.label}>Aspect</div>
                                {/* Loud, never a quiet swap: the asked shape isn't on the list → said, 16:9 picked until the director picks. */}
                                {!offered && <div style={S.refusal} data-testid="ad-gen-shape-note">The AD asked for {askedAspect} — this sheet can't make that shape, so it shows 16:9. Pick the shape you want.</div>}
                                <div style={S.chips}>
                                    {ASPECTS.map((a) => (
                                        <button
                                            key={a}
                                            className={`st-menu-item ad-gen-chip ${aspectRatio === a ? 'st-menu-item--active' : ''}`}
                                            onClick={() => setAspectRatio(a)}
                                        >
                                            {a}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div style={S.field}>
                                <div style={S.label}>Quality</div>
                                <div style={S.chips}>
                                    {QUALITIES.map((q) => (
                                        <button
                                            key={q.id}
                                            className={`st-menu-item ad-gen-chip ${quality === q.id ? 'st-menu-item--active' : ''}`}
                                            onClick={() => setQuality(q.id)}
                                        >
                                            {q.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* ── Editable prompt (review before spend) ── */}
                        <div style={S.field}>
                            <div style={S.label}>Prompt — edit before you generate</div>
                            <textarea
                                style={S.textarea}
                                value={prompt}
                                onChange={(e) => setPrompt(e.target.value)}
                                rows={7}
                                placeholder="Describe the image…"
                            />
                        </div>

                        <div style={S.actions}>
                            {pixels && <span style={S.price} data-testid="ad-gen-pixels">{pixels}</span>}
                            <button className="st-menu-item ad-gen-cancel" onClick={close}>Cancel</button>
                            <button
                                style={{ ...S.generate, ...(canGenerate ? {} : S.generateDisabled) }}
                                disabled={!canGenerate}
                                onClick={() => onGenerate({ prompt: pictureWordsOnly(prompt, engines.map((o) => o.modelName)), providerId, aspectRatio, quality, ...(changedFrom ? { changedFrom } : {}) })}
                            >
                                <Sparkles size={14} /> Generate
                            </button>
                        </div>
                    </>
                )}
            </div>
        </>
    );
}

/* Only layout + the primary Generate button are inline; the menu surface and
   option rows come from the app's solid .spe-element-dropdown / .spe-element-option. */
const ORANGE = '#f97316';
const GRAY = 'color-mix(in srgb, var(--foreground) 14%, transparent)';

const S: Record<string, React.CSSProperties> = {
    header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
    title: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--foreground)' },
    field: { display: 'flex', flexDirection: 'column', gap: 4, flex: 1, marginTop: 6 },
    row2: { display: 'flex', gap: 12 },
    label: { fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
    building: { textTransform: 'none', letterSpacing: 0, marginLeft: 8, color: '#f97316', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 },
    chips: { display: 'flex', flexWrap: 'wrap', gap: 4 },
    textarea: {
        width: '100%', resize: 'vertical', padding: 10, borderRadius: 8,
        border: '1px solid rgba(148,163,184,0.22)', background: GRAY, color: 'var(--foreground)',
        fontSize: 13, lineHeight: 1.45, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 4,
    },
    actions: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
    locked: { opacity: 0.45, cursor: 'not-allowed' },
    price: { marginRight: 'auto', alignSelf: 'center', fontSize: 13, fontWeight: 600, color: 'var(--foreground)' },
    pixels: { fontWeight: 400, color: 'var(--muted-foreground)' },
    refusal: { padding: 8, borderRadius: 8, fontSize: 12, lineHeight: 1.45, color: 'var(--accent-red, #ef4444)' },
    generate: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: ORANGE, color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
    generateDisabled: { opacity: 0.5, cursor: 'not-allowed' },
    emptyEngine: { padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 1.5, color: 'var(--foreground)' },
};

export default GenerateSheet;
