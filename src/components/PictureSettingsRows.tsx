'use client';

/* ═══════════════════════════════════════════════════════════════
   PictureSettingsRows — the picked model's picture-settings rows.
   ───────────────────────────────────────────────────────────────
   Renders ONE row per field of the model's PictureSpec
   (src/lib/picture-settings), whichever kind it is:
     slider → the centered slider (double-click = maker's default, number shown)
     onoff  → Off / On text buttons (same look as today)
     choice → plain text options in a row, chosen one highlighted
     text   → one-line text input; empty = the maker's default words
     info   → NEVER drawn (Job 25). Info fields are maker facts for
              developers; a real user warning lives as a field's short
              `hint` under the setting it explains instead.
   Rows are filtered by `showWhen(field, modelId)` — e.g. Thinking level
   shows for Nano Banana 2 only, not Pro. Panel-only: what is SENT is
   unchanged (the manifest gates the wire by model id).
   Owner's panel style: minimal, plain text + numbers, no boxes/bars/
   switches, no reset buttons. Reuses the Kontext rows' classes and
   src/components/ui primitives — nothing new is invented.

   Pure and store-free on purpose: it gets the values that WILL be sent
   (`sent`, person's choice else maker's default) and echoes every change
   up through `onChange` — the host writes the store
   (useImageEngine.setPromptSetting). Rows appear for ANY model with a
   spec, so each new spec file shows up here by itself.
   ═══════════════════════════════════════════════════════════════ */

import { strengthToPos, posToStrength, showWhen, type PictureField, type PictureSpec, type PictureValues } from '@/lib/picture-settings';

export interface PictureSettingsRowsProps {
    spec: PictureSpec;
    /** Values that will be SENT (person's choice when valid, else maker's default) — keyed by field key. */
    sent: PictureValues;
    /** The person's raw choices, keyed by field key (drives text inputs; empty = maker's default). */
    raw?: PictureValues;
    disabled?: boolean;
    modelName?: string;
    /** The picked model id (e.g. gemini-3-pro-image) — drives `showWhen`. Missing = every row shows. */
    modelId?: string;
    /** Set (or unset — pass undefined to fall back to the maker's default) one field. */
    onChange: (key: string, value: number | boolean | string | undefined) => void;
}

/** The short plain hint under a setting, when its spec gives one. */
function Hint({ f }: { f: PictureField }) {
    return f.hint ? <span className="iel-hint iel-promptset-hint">{f.hint}</span> : null;
}

export function PictureSettingsRows({ spec, sent, raw, disabled, modelName, modelId, onChange }: PictureSettingsRowsProps) {
    const who = modelName ?? 'the model';
    return (
        <>
            {spec.fields.filter((f) => showWhen(f, modelId)).map((f) => {
                const current = sent[f.key];
                if (f.kind === 'slider') {
                    const v = typeof current === 'number' ? current : f.def;
                    return (
                        <div key={f.key} className="iel-promptset-row" data-kind="slider"
                            title={`How ${who} is set here; its maker's default is ${f.def}. Double-click the slider to put it back.`}>
                            <label className="iel-field-lbl">{f.label}</label>
                            {/* Centered on the maker's default; double-click puts it back there. */}
                            <input type="range" min={0} max={100} step={1} aria-label={f.label}
                                value={strengthToPos(v, f)} disabled={disabled}
                                onChange={(e) => onChange(f.key, posToStrength(Number(e.target.value), f))}
                                onDoubleClick={() => onChange(f.key, f.def)} />
                            <span className="iel-promptset-num">{v}</span>
                            <Hint f={f} />
                        </div>
                    );
                }
                if (f.kind === 'onoff') {
                    const on = typeof current === 'boolean' ? current : f.def;
                    return (
                        <div key={f.key} className="iel-promptset-row" data-kind="onoff">
                            <label className="iel-field-lbl">{f.label}</label>
                            <div className="iel-seg">
                                <button className={!on ? 'is-active' : ''} disabled={disabled} onClick={() => onChange(f.key, false)}>Off</button>
                                <button className={on ? 'is-active' : ''} disabled={disabled} onClick={() => onChange(f.key, true)}>On</button>
                            </div>
                            <Hint f={f} />
                        </div>
                    );
                }
                if (f.kind === 'choice') {
                    const v = typeof current === 'string' ? current : f.def;
                    return (
                        <div key={f.key} className="iel-promptset-row" data-kind="choice">
                            <label className="iel-field-lbl">{f.label}</label>
                            <div className="iel-seg iel-seg--wrap iel-seg--plain">
                                {f.options.map(o => (
                                    <button key={o.value} className={v === o.value ? 'is-active' : ''} disabled={disabled} onClick={() => onChange(f.key, o.value)}>{o.label}</button>
                                ))}
                            </div>
                            <Hint f={f} />
                        </div>
                    );
                }
                if (f.kind === 'text') {
                    const id = `iel-psr-${f.key}`;
                    const rawText = typeof raw?.[f.key] === 'string' ? (raw[f.key] as string) : '';
                    return (
                        <div key={f.key} className="iel-promptset-row" data-kind="text">
                            <label className="iel-field-lbl" htmlFor={id}>{f.label}</label>
                            {/* Empty = the maker's default words (shown as the placeholder). */}
                            <input type="text" id={id} className="iel-brief-input iel-promptset-text" value={rawText}
                                placeholder={f.def} disabled={disabled} spellCheck
                                onChange={(e) => onChange(f.key, e.target.value.trim() ? e.target.value : undefined)} />
                            <Hint f={f} />
                        </div>
                    );
                }
                /* info — maker facts for developers; showWhen already filtered these out. Never drawn. */
                return null;
            })}
        </>
    );
}

/** shapes-menu (owner 2026-11-25 "picture size 4K ok, same with 2K"): the picked model's own size choices (its maker's
 *  list, Studio Bridge pixelOffers — e.g. Nano Banana 1K / 2K / 4K), each with the REAL W×H it makes for the current
 *  shape (after any trim to the exact shape). The maker's size word is the small note; the pixels are the label.
 *  Unset = the model's TOP size. Shown only when the model offers more than one size. */
export function PictureSizeRow({ choices, value, disabled, onChange }: {
    choices: ReadonlyArray<{ setting: string; pixels: string }>;
    value: string;
    disabled?: boolean;
    onChange: (setting: string) => void;
}) {
    if (choices.length < 2) return null;
    return (
        <div className="iel-promptset-row" data-kind="choice" data-picture-size="">
            <label className="iel-field-lbl">Picture size</label>
            <div className="iel-seg iel-seg--wrap iel-seg--plain">
                {choices.map(c => (
                    <button key={c.setting} className={value === c.setting ? 'is-active' : ''} disabled={disabled}
                        title={`The maker calls this size ${c.setting}`} onClick={() => onChange(c.setting)}>
                        {c.pixels} <span className="iel-promptset-num">{c.setting}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
