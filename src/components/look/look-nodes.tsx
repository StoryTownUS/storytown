'use client';

/* ═══════════════════════════════════════════════════════════════
   LOOK SPACE — shared canvas nodes (Directive #72 Part B)

   Used by the Look Space canvas (evolved Visual DNA board) and
   the standalone /look page. The recipe graph is FIXED (manifest
   contract): reference cards are free-floating; SOURCE → RECIPE →
   RESULT is the machine.

   #72 design pass: one accent (film gold), drawn icons instead of
   emoji, a real dropzone instead of the browser file input, and a
   type scale with actual hierarchy. All surface styling lives in
   LookSpace.module.css.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';
import { Handle, Position } from '@xyflow/react';
import s from './LookSpace.module.css';
import { INHERITED_FIELDS, KNOB_RANGE, projectFrameSize } from './look-frame';
const isSeedField = (f: string) => f === 'noise_seed' || f === 'seed';

export interface WfInput {
    nodeId: string; fieldName: string;
    type: 'image' | 'video' | 'audio' | 'text' | 'number' | 'lora';
    description: string; required: boolean;
    /** #73 semantic role — e.g. 'identity_image' (PuLID), 'style_image' (Redux). */
    role?: string;
}

/** Role → the plain-language action shown on a reference card. */
const ROLE_LABEL: Record<string, string> = {
    identity_image: 'Use as identity',
    style_image: 'Use as style ref',
};
export interface Wf {
    id: string; capability: string; description: string; version: string;
    inputs: WfInput[];
}
export interface TestOutput { type: string; url: string }

export const FONT = "'DM Sans', system-ui, sans-serif";

/* ── Drawn icon set — replaces the emoji headers. ── */
const PATHS: Record<string, React.ReactNode> = {
    ref: <><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
    clip: <><rect x="2" y="3" width="20" height="18" rx="2" /><path d="M7 3v18M17 3v18M2 9h5M2 15h5M17 9h5M17 15h5" /></>,
    sound: <><path d="M3 12v2M7 8v10M11 4v16M15 9v7M19 11v3" /></>,
    camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3.5" /></>,
    recipe: <><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></>,
    take: <><path d="m4 5 16-2 .6 4L4.6 9z" /><path d="M4 9h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><path d="m9 3.5-1.6 5M14 2.9l-1.6 5" /></>,
    save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><path d="M17 21v-8H7v8M7 3v5h8" /></>,
    feed: <><path d="M5 12h13" /><path d="m12 5 7 7-7 7" /></>,
    close: <><path d="M18 6 6 18M6 6l12 12" /></>,
    upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 9 5-5 5 5M12 4v12" /></>,
    play: <><path d="m6 3 15 9-15 9z" /></>,
    spinner: <><path d="M21 12a9 9 0 1 1-6.2-8.6" /></>,
    warn: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>,
};

export function Ico({ n, size = 13 }: { n: keyof typeof PATHS | string; size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {PATHS[n]}
        </svg>
    );
}

/* ── Plain-language knob translations — the manifest speaks render-machine;
   the owner speaks film. Falls back to the manifest description. ── */
/* Story Town: recipes are named for what they DO. "pulid-character-v1" is the engine
   behind it, not the job — a director asks for the same face in a new shot, not for
   PuLID. The technical id stays visible on the card and in the tooltip, because when a
   render misbehaves that id is what you search for. Keyed by capability so a new
   engine version inherits the name. */
export const RECIPE_NAME: Record<string, { name: string; blurb: string }> = {
    'character-consistent': {
        name: 'Same face, new shot',
        blurb: 'Keep a face from one reference and put it in a scene you describe.',
    },
    'style-transfer': {
        name: 'Borrow a look',
        blurb: 'Carry the mood, palette and grain of one image onto your scene.',
    },
    'styled-generation': {
        name: 'Shoot in a trained look',
        blurb: 'Generate through a look you trained, so every frame matches the film.',
    },
};
export function recipeName(wf: { id: string; capability?: string }): string {
    return RECIPE_NAME[wf.capability ?? '']?.name ?? wf.id;
}

export const KNOB_HELP: Record<string, { label: string; hint: string }> = {
    text: { label: 'Prompt', hint: 'Describe the shot in plain words.' },
    prompt: { label: 'Prompt', hint: 'Describe the shot in plain words.' },
    image: { label: 'Starting image', hint: 'The picture the machine works from.' },
    source_image: { label: 'Starting image', hint: 'The picture the machine works from.' },
    noise_seed: { label: 'Variation', hint: 'Leave it empty and every test rolls fresh. Type a number to get that exact take back.' },
    seed: { label: 'Variation', hint: 'Leave it empty and every test rolls fresh. Type a number to get that exact take back.' },
    weight: { label: 'Likeness', hint: 'How much of the reference face to hold on to. Empty is the recipe\u2019s own setting \u2014 lower if it looks pasted on, higher if it drifts.' },
    steps: { label: 'Effort', hint: 'More = sharper but slower. Empty = default.' },
    strength: { label: 'Faithfulness', hint: 'Near 0 keeps your image; near 1 lets the machine run. Empty uses the recipe\u2019s own setting.' },
    strength_model: { label: 'Polish amount', hint: 'How hard the second pass refines. Default is fine.' },
    value: { label: 'Length (frames)', hint: '121 ≈ 5 seconds.' },
    width: { label: 'Width (px)', hint: 'Image width in pixels.' },
    height: { label: 'Height (px)', hint: 'Image height in pixels.' },
    ckpt_name: { label: 'Engine file', hint: 'Leave alone unless told otherwise.' },
    lora_name: { label: 'Style add-on (LoRA)', hint: 'A style file installed on the render PC — exact filename.' },
};

/** #71 lesson: full-res base64 makes multi-MB JSON bodies. Downscale to ≤2048px JPEG. */
export async function fileToDownscaledDataUri(file: Blob, maxDim = 2048): Promise<string> {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.92);
}

export { s };
/* ponytail: kept for callers that still pass an accent; surfaces are class-driven now. */
export const card = (_accent?: string): React.CSSProperties => ({});

/* ═══ REFERENCE card — any dropped visual/audio inspiration ═══ */
export function RefNode({ id, data }: { id: string; data: any }) {
    const icon = data.kind === 'video' ? 'clip' : data.kind === 'audio' ? 'sound' : 'ref';
    const label = data.kind === 'video' ? 'Clip' : data.kind === 'audio' ? 'Sound' : 'Reference';
    return (
        <div className={s.node} style={{ width: 186 }}>
            <div className={s.nodeHead}>
                <Ico n={icon} />
                <span>{label}</span>
                <span className={s.headSpacer} />
                <button className={`nodrag ${s.ghostBtn}`} onClick={() => data.remove(id)} title="Remove">
                    <Ico n="close" size={12} />
                </button>
            </div>
            <div className={s.body}>
                {data.kind === 'image' && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={data.url} alt={data.name} className={s.media} />
                )}
                {data.kind === 'video' && (
                    <video src={data.url} controls muted loop className={`nodrag ${s.media}`} />
                )}
                {data.kind === 'audio' && (
                    <audio src={data.url} controls className="nodrag" style={{ width: '100%' }} />
                )}
                <div className={`${s.mono} ${s.truncate}`} style={{ marginTop: 7 }} title={data.name}>
                    {data.name}
                </div>
                {data.kind === 'image' && (data.imageTargets?.length ?? 0) > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                        {(data.imageTargets as { fieldName: string; role?: string }[]).map(t => (
                            <button key={t.fieldName} className={`nodrag ${s.btn}`}
                                onClick={() => data.useAsTarget(t.fieldName, data.url)}
                                title="Feed this image into the recipe"
                                style={{ width: '100%', fontSize: 11, padding: '7px 10px' }}>
                                <Ico n="feed" size={12} /> {(t.role && ROLE_LABEL[t.role]) || 'Use as source'}
                            </button>
                        ))}
                    </div>
                )}
                {data.kind === 'image' && data.toggleLora && (
                    <button className={`nodrag ${data.inLora ? s.chipActive : s.btn}`}
                        onClick={() => data.toggleLora()}
                        title={data.inLora ? 'In the LoRA training set — click to remove' : 'Add this image to the LoRA training set'}
                        style={{ width: '100%', fontSize: 11, padding: '7px 10px', marginTop: 6, justifyContent: 'center' }}>
                        {data.inLora ? '✓ In train set' : '＋ Train set'}
                    </button>
                )}
            </div>
        </div>
    );
}

/* ═══ RECIPE SLOT — one image input of the recipe, filled by a reference
   card's "Use as…" button or a direct drop. Replaces the old Source station. ═══ */
function RecipeSlot({ inp, value, setVal }: { inp: WfInput; value?: string; setVal: (f: string, v: string) => void }) {
    const [over, setOver] = React.useState(false);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const take = async (f?: File | null) => {
        if (f?.type.startsWith('image/')) setVal(inp.fieldName, await fileToDownscaledDataUri(f));
    };
    const roleLabel = inp.role === 'identity_image' ? 'Identity reference'
        : inp.role === 'style_image' ? 'Style reference'
            : KNOB_HELP[inp.fieldName]?.label || 'Starting image';
    const roleHint = inp.role === 'identity_image' ? 'The face/look to keep — describe everything else in the prompt.'
        : inp.role === 'style_image' ? 'The look, mood and palette to carry onto your scene.'
            : KNOB_HELP[inp.fieldName]?.hint || inp.description;
    const filled = value?.startsWith('data:');
    return (
        <div style={{ marginBottom: 12 }}>
            <span className={s.label}>
                {roleLabel}{inp.required && <span style={{ color: 'var(--lk-accent)' }}> *</span>}
                <span className={s.mono} style={{ marginLeft: 6 }}>{inp.role || inp.fieldName}</span>
            </span>
            <div className={s.hint} style={{ marginBottom: 6 }}>{roleHint}</div>
            {filled ? (
                <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={value} alt={roleLabel} className={s.media} />
                    <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <button className={`nodrag ${s.btn}`} style={{ flex: 1, fontSize: 11, padding: '6px 10px' }}
                            onClick={() => inputRef.current?.click()}>Replace</button>
                        <button className={`nodrag ${s.btnQuiet}`} style={{ fontSize: 11, padding: '6px 10px' }}
                            onClick={() => setVal(inp.fieldName, '')}>Clear</button>
                    </div>
                </>
            ) : (
                <div
                    className={`nodrag ${s.drop} ${over ? s.dropOver : ''}`}
                    onClick={() => inputRef.current?.click()}
                    onDragOver={e => { e.preventDefault(); e.stopPropagation(); setOver(true); }}
                    onDragLeave={() => setOver(false)}
                    onDrop={async e => {
                        e.preventDefault(); e.stopPropagation(); setOver(false);
                        await take(e.dataTransfer.files?.[0]);
                    }}
                >
                    <Ico n="upload" size={16} />
                    <div><b style={{ color: 'var(--lk-ink-2)', fontWeight: 600 }}>Use a reference’s “{roleLabel}” button</b></div>
                    <div style={{ fontSize: 10 }}>…or drop / click to add an image</div>
                </div>
            )}
            <input ref={inputRef} type="file" accept="image/*" hidden
                onChange={async e => { await take(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
    );
}

/* ═══ RECIPE node — the locked workflow + its knobs ═══ */
export function RecipeNode({ data }: { data: any }) {
    const wf: Wf = data.workflow;
    if (!wf) return null;
    return (
        <div className={s.nodeAccent} style={{ width: 306 }}>
            <div className={s.nodeHead}>
                <Ico n="recipe" />
                <span>Recipe</span>
                <span className={s.headSpacer} />
                <span className={s.headMeta}>{wf.capability}</span>
            </div>
            <div className={`nodrag nowheel ${s.body} ${s.scroll}`} style={{ maxHeight: 380, overflowY: 'auto' }}>
                <div className={s.hint} style={{ marginBottom: 12 }}>{wf.description}</div>
                {wf.inputs.some(i => i.type === 'image') && (
                    <div className={s.overline} style={{ marginBottom: 8 }}>Image inputs</div>
                )}
                {wf.inputs.filter(i => i.type === 'image').map(inp => (
                    <RecipeSlot key={`slot-${inp.nodeId}-${inp.fieldName}`} inp={inp}
                        value={data.values?.[inp.fieldName] as string | undefined} setVal={data.setVal} />
                ))}
                {wf.inputs.some(i => i.type === 'image')
                    && wf.inputs.some(i => i.type !== 'image' && i.type !== 'video' && i.type !== 'audio'
                        && !INHERITED_FIELDS.has(i.fieldName)) && (
                        <div className={s.overline} style={{ margin: '6px 0 8px' }}>Settings</div>
                    )}
                {/* The frame is the film's, not a question. Shown so it's never a mystery. */}
                {wf.inputs.some(i => INHERITED_FIELDS.has(i.fieldName)) && (
                    <div className={s.hint} style={{ marginBottom: 12 }}>Frame {projectFrameSize().note}</div>
                )}
                {wf.inputs.filter(i => i.type !== 'image' && i.type !== 'video' && i.type !== 'audio'
                    && !INHERITED_FIELDS.has(i.fieldName)).map(inp => {
                    const help = KNOB_HELP[inp.fieldName];
                    return (
                        <div key={`${inp.nodeId}-${inp.fieldName}`} style={{ marginBottom: 12 }}>
                            <span className={s.label}>
                                {help?.label || inp.fieldName}
                                {inp.required && <span style={{ color: 'var(--lk-accent)' }}> *</span>}
                                <span className={s.mono} style={{ marginLeft: 6 }}>{inp.fieldName}</span>
                            </span>
                            <div className={s.hint} style={{ marginBottom: 5 }}>{help?.hint || inp.description}</div>
                            {KNOB_RANGE[inp.fieldName] ? (() => {
                                // A dial, not a box: it always sits somewhere sensible.
                                const r = KNOB_RANGE[inp.fieldName];
                                const v = Number(data.values?.[inp.fieldName] ?? r.def);
                                return (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                        <input type="range" min={r.min} max={r.max} step={r.step} value={v}
                                            className="nodrag" style={{ flex: 1, accentColor: 'var(--lk-accent)' }}
                                            onChange={e => data.setVal(inp.fieldName, Number(e.target.value))} />
                                        <span className={s.mono} style={{ minWidth: 34, textAlign: 'right' }}>
                                            {v.toFixed(2)}
                                        </span>
                                    </div>
                                );
                            })() : isSeedField(inp.fieldName) ? (
                                // A seed isn't a dial — it's a dice roll. Always filled, one click to re-roll.
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span className={s.mono} style={{ flex: 1 }}>
                                        {data.values?.[inp.fieldName] ?? 'rolls fresh each test'}
                                    </span>
                                    <button className={`nodrag ${s.btn}`} style={{ fontSize: 11, padding: '5px 10px' }}
                                        onClick={() => data.setVal(inp.fieldName, Math.floor(Math.random() * 2_000_000_000))}>
                                        Roll
                                    </button>
                                    {data.values?.[inp.fieldName] !== undefined && (
                                        <button className={`nodrag ${s.btn}`} style={{ fontSize: 11, padding: '5px 10px' }}
                                            onClick={() => data.setVal(inp.fieldName, '')}>
                                            Free
                                        </button>
                                    )}
                                </div>
                            ) : inp.type === 'number' ? (
                                <input type="number" className={s.field}
                                    value={data.values?.[inp.fieldName] ?? ''}
                                    onChange={e => data.setVal(inp.fieldName, e.target.value === '' ? '' : Number(e.target.value))} />
                            ) : (inp.fieldName.includes('text') || (help?.label === 'Prompt')) ? (
                                <textarea rows={3} className={s.field} style={{ resize: 'vertical', lineHeight: 1.5 }}
                                    placeholder="A slow push-in on the doorway, late-afternoon light…"
                                    value={(data.values?.[inp.fieldName] as string) ?? ''}
                                    onChange={e => data.setVal(inp.fieldName, e.target.value)} />
                            ) : (
                                <input type="text" className={s.field}
                                    placeholder={inp.type === 'lora' ? 'my-style.safetensors' : undefined}
                                    value={(data.values?.[inp.fieldName] as string) ?? ''}
                                    onChange={e => data.setVal(inp.fieldName, e.target.value)} />
                            )}
                        </div>
                    );
                })}
            </div>
            {/* The primary action names what's missing — guidance without a paragraph. */}
            <div className={`nodrag ${s.foot}`}>
                <button onClick={data.runTest}
                    disabled={data.testing || !data.connected || data.missingSource}
                    className={data.missingSource ? s.btn : s.btnPrimary}
                    style={{ width: '100%', cursor: data.testing ? 'wait' : undefined }}>
                    {data.testing
                        ? <><span className={s.spin}><Ico n="spinner" /></span> Rendering…</>
                        : data.missingSource
                            ? <><Ico n="camera" size={11} /> Add a starting image first</>
                            : <><Ico n="play" size={11} /> Test — free, your GPU</>}
                </button>
                {!data.connected && data.connected !== undefined && (
                    <div className={s.hint} style={{ color: 'var(--lk-danger)', marginTop: 8 }}>
                        Render server unreachable — is ComfyUI running?
                    </div>
                )}
            </div>
            <Handle type="target" position={Position.Left} />
            <Handle type="source" position={Position.Right} />
        </div>
    );
}

/* ═══ TAKE card — one test render on the contact sheet ═══ */
export function TakeNode({ id, data }: { id: string; data: any }) {
    const outputs: TestOutput[] = data.outputs || [];
    return (
        <div className={s.node} style={{ width: 236 }}>
            <div className={s.nodeHead}>
                <Ico n="take" />
                <span>Take {String(data.takeNumber).padStart(2, '0')}</span>
                <span className={s.headSpacer} />
                <button className={`nodrag ${s.ghostBtn}`} onClick={() => data.remove(id)} title="Discard this take">
                    <Ico n="close" size={12} />
                </button>
            </div>
            <div className={`nodrag ${s.body}`}>
                {outputs.map((o, i) => o.type === 'video' ? (
                    <video key={i} src={o.url} controls className={s.media} style={{ marginBottom: 7 }} />
                ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={o.url} alt={`Take ${data.takeNumber}`} className={s.media} style={{ marginBottom: 7 }} />
                ))}
                {data.paramSummary && (
                    <div className={`${s.mono} ${s.truncate}`} style={{ marginBottom: 9 }} title={data.paramSummary}>
                        {data.paramSummary}
                    </div>
                )}
                <div style={{ display: 'flex', gap: 6 }}>
                    <input type="text" placeholder="Name this look…" className={s.field} style={{ flex: 1 }}
                        value={data.name ?? ''}
                        onChange={e => data.setTakeName(id, e.target.value)} />
                    <button onClick={() => data.saveTake(id)} disabled={!data.name?.trim()}
                        title="Graduate this take — it becomes a Look the film inherits"
                        className={s.iconBtn}><Ico n="save" size={14} /></button>
                </div>
            </div>
        </div>
    );
}

/* ═══ GHOST zone — shows the contact-sheet model before the first take ═══ */
export function GhostNode() {
    return (
        <div className={s.ghostZone}>
            <Handle type="target" position={Position.Left} style={{ opacity: 0.5 }} />
            <div className={s.overline} style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                Test frames
            </div>
            <div className={s.ghostGrid}>
                <div className={s.ghostCellLit} />
                <div className={s.ghostCell} />
                <div className={s.ghostCell} />
                <div className={s.ghostCell} />
                <div className={s.ghostCell} />
                <div className={s.ghostCell} />
            </div>
            <div className={s.hint} style={{ maxWidth: 360, fontSize: 12 }}>
                Every test lands here as a take card — free, on your own GPU.
                Render a few, compare them side by side, then name the winner and
                save it into the film&apos;s looks.
            </div>
        </div>
    );
}

export const lookNodeTypes = {
    lookGhost: GhostNode,
    lookRef: RefNode,
    lookRecipe: RecipeNode,
    lookTake: TakeNode,
};
