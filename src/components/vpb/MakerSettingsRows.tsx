'use client';
/* ═══════════════════════════════════════════════════════════════
   Maker settings — ONE row per manifest `settings` entry (owner rule 2026-11-14: "Defaults = how the manufacturer
   says"; every documented setting visible and choosable). Drawn in the shot's Properties (Advanced tab, GPU engine)
   and in the GPU tool window. Built ONLY from the rows a manifest has — never per recipe.

   Each row: the maker's label · the control (choices = one-click buttons / the shared menu, on-off, a slider CENTERED on
   the maker default, words) · the number · "maker: X" · ↺ back to the maker's default. A changed value is marked •.
   The write is `onSet` = maker-choices setMakerChoice (the AD's setRecipeSetting calls the same); a refusal is loud.
   ═══════════════════════════════════════════════════════════════ */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { StSelect } from '@/components/ui/select';
import { settingRowsFor, recipeManifest, choicesFor, setMakerChoice, subscribeMakerChoices, makerChoicesVersion, type SettingRow, type ChoiceTarget } from '@/lib/maker-choices';
import { useSegments } from '@/stores/segment-store';
import { ltxFramesFor, sourceLine, actualLengthWords, type MakerChoices, type MakerManifestPart, type MakerSettingKey, type MakerValue } from '@/lib/maker-settings';
import type { WorkflowManifest } from '@/lib/ai/comfyui-loader';
import { useToastStore } from '@/stores/toast-store';
import { valueWords } from '@/lib/maker-readback';
import './maker-settings.css';

/** The recipe's manifest (the installed list), or the loud reason it could not be read. */
export function useRecipeManifest(id: string | null | undefined): { manifest?: WorkflowManifest; error?: string } {
    const [st, setSt] = useState<{ id?: string; manifest?: WorkflowManifest; error?: string }>({});
    useEffect(() => {
        if (!id) return;
        let live = true;
        recipeManifest(id).then((m) => { if (live) setSt({ id, manifest: m }); },
            (e) => { if (live) setSt({ id, error: e instanceof Error ? e.message : String(e) }); });
        return () => { live = false; };
    }, [id]);
    return st.id === id ? st : {};
}

/** The maker's range / choices in plain words — ONE wording for every door (the rows, the card summary, the lock). */
export function rangeWords(s: SettingRow['setting']): string {
    return s.options ? s.options.map((o) => valueWords(s, o.value)).join(' / ')
        : typeof s.makerDefault === 'number' ? `${s.min ?? '?'}–${s.max ?? '?'}` : typeof s.makerDefault === 'boolean' ? 'On / Off' : 'words';
}

/** A slider centred on the maker's default: the default sits in the middle; values outside the maker's range are never offered. */
export function centredRange(def: number, min?: number, max?: number): { lo: number; hi: number } {
    const span = Math.max(min !== undefined ? def - min : 0, max !== undefined ? max - def : 0) || Math.abs(def) || 1;
    return { lo: def - span, hi: def + span };
}

/** Rows a door draws: a row with `onlyWhen` hides while its condition is off (Auto's min/max, the Dev build's steps). */
export function shownRows(rows: SettingRow[]): SettingRow[] {
    return rows.filter((r) => !r.setting.onlyWhen || rows.find((x) => x.setting.key === r.setting.onlyWhen!.key)?.value === r.setting.onlyWhen.value);
}

/** The 8n+1 rule, said beside a length row (never hidden): "actual: 5.04 s (121 frames)". `seconds` = the door's own
 *  length (the shot's), when it has one. */
export function lengthActual(row: SettingRow, rows: SettingRow[], seconds?: number): string | null {
    const fpsRow = rows.find((x) => x.setting.key === 'fps')?.value;
    const fps = typeof fpsRow === 'number' ? fpsRow : 24;
    const num = (k: MakerSettingKey) => Number(rows.find((x) => x.setting.key === k)?.value);
    switch (row.setting.key) {
        case 'lengthMode':
            if (row.value === 'auto') return `LTX picks ${num('minSeconds')}–${num('maxSeconds')} s from the prompt; the take shows what it picked`;
            return seconds ? `${seconds} s → ${actualLengthWords(ltxFramesFor(seconds, fps), fps)}` : `made as 1 + a multiple of 8 frames at ${fps} fps; the take shows the exact length`;
        case 'seconds':
            return actualLengthWords(ltxFramesFor(Number(row.value), fps), fps);
        case 'extendSeconds': {
            const added = 8 * Math.ceil((Number(row.value) * 24) / 8 - 1e-9);
            return `at 24 fps: +${(added / 24).toFixed(2)} s (${added} frames); at the clip's own rate it is 8·ceil(seconds·fps / 8) frames`;
        }
        default: return null;
    }
}

function Control({ row, set }: { row: SettingRow; set: (v: MakerValue) => void }) {
    const s = row.setting;
    if (s.options?.length) {
        if (s.options.length <= 3) {
            return (
                <span className="dv-seg">
                    {s.options.map((o) => (
                        <button type="button" key={String(o.value)} className={o.value === row.value ? 'is-on' : ''} onClick={() => set(o.value)}>{valueWords(s, o.value)}</button>
                    ))}
                </span>
            );
        }
        const pick = s.options.findIndex((o) => o.value === row.value);
        return (
            <StSelect style={{ width: '100%' }} aria-label={s.label} value={String(pick)} onChange={(e) => set(s.options![Number(e.target.value)].value)}>
                {s.options.map((o, i) => <option key={i} value={String(i)}>{valueWords(s, o.value)}</option>)}
            </StSelect>
        );
    }
    if (typeof s.makerDefault === 'boolean') {
        return (
            <span className="dv-seg">
                <button type="button" className={row.value === true ? 'is-on' : ''} onClick={() => set(true)}>On</button>
                <button type="button" className={row.value === false ? 'is-on' : ''} onClick={() => set(false)}>Off</button>
            </span>
        );
    }
    if (typeof s.makerDefault === 'number') {
        const { lo, hi } = centredRange(s.makerDefault, s.min, s.max);
        const clamp = (n: number) => Math.min(s.max ?? n, Math.max(s.min ?? n, n));
        return (
            <span className="dv-slider">
                <input type="range" aria-label={s.label} min={lo} max={hi} step={s.step ?? 0.01} value={Number(row.value)}
                    onChange={(e) => set(clamp(Number(e.target.value)))} />
                <span className="dv-num">{String(row.value)}</span>
            </span>
        );
    }
    return <input className="dv-input" aria-label={s.label} value={String(row.value)} onChange={(e) => set(e.target.value)} />;
}

export function MakerSettingsRows({ manifest, choices, onSet, seconds }: {
    manifest: MakerManifestPart;
    choices: MakerChoices;
    /** undefined = back to the maker's default. Throws loudly on a refused value. */
    onSet: (key: MakerSettingKey, value: MakerValue | undefined) => void;
    /** The door's own length in seconds (a shot's), for the "actual: … (N frames)" line beside Length. */
    seconds?: number;
}) {
    const all = settingRowsFor(manifest, choices);
    const rows = shownRows(all);
    if (!all.length) return <div className="dv-note" data-maker-settings="none">This recipe has no maker settings to choose.</div>;
    const set = (key: MakerSettingKey, v: MakerValue | undefined) => {
        try { onSet(key, v); } catch (e) { useToastStore.getState().showToast(e instanceof Error ? e.message : String(e), 'error'); }
    };
    return (
        <div className="maker-settings" data-maker-settings={manifest.id}>
            {sourceLine(manifest.source) && <div className="dv-note" data-maker-source="">{sourceLine(manifest.source)}</div>}
            {rows.map((r) => (
                <div key={r.setting.key} className={`dv-row maker-row${r.changed ? ' is-changed' : ''}`} data-maker-key={r.setting.key} data-maker-range={rangeWords(r.setting)} data-maker-now={r.words}>
                    <span className="dv-row__k dv-tip" data-tip={[r.setting.note, `Maker: ${r.makerWords}`, r.setting.doc].filter(Boolean).join(' · ')}>
                        {r.changed && <span className="maker-row__mark" aria-label="changed">• </span>}{r.setting.label}
                    </span>
                    <span className="dv-row__v">
                        <Control row={r} set={(v) => set(r.setting.key, v)} />
                        <span className="maker-row__def" data-maker-default="">maker: {r.makerWords}</span>
                        {lengthActual(r, all, seconds) && <span className="maker-row__def" data-maker-actual="">{lengthActual(r, all, seconds)}</span>}
                        <button type="button" className="maker-row__reset" data-maker-reset="" disabled={!r.changed}
                            title={`Back to the maker's default (${r.makerWords})`} aria-label={`Reset ${r.setting.label} to the maker's default`}
                            onClick={() => set(r.setting.key, undefined)}>↺</button>
                    </span>
                </div>
            ))}
            <MakerDifferences manifest={manifest} />
        </div>
    );
}

/** One collapsed line under the settings: where this recipe differs from LTX's official file, in plain words
 *  (manifest.makerDifferences, written from workflows/<recipe>/maker-diff.json; lock maker-official-match.test.ts). */
function MakerDifferences({ manifest }: { manifest: MakerManifestPart }) {
    const diffs = (manifest as MakerManifestPart & { makerDifferences?: { reason: string; doc?: string; places: number }[] }).makerDifferences ?? [];
    if (!diffs.length) return null;
    return (
        <details className="dv-note maker-diffs" data-maker-differences={diffs.length}>
            <summary>{diffs.length} difference{diffs.length === 1 ? '' : 's'} from LTX&apos;s recipe ›</summary>
            <ul>
                {diffs.map((d) => (
                    <li key={d.reason} title={d.doc}>{d.reason}{d.places > 1 ? ` (${d.places} places)` : ''}</li>
                ))}
            </ul>
        </details>
    );
}

/** The same rows, read-only: label · what runs now · maker default · the maker's range / choices. Changed in Properties. */
export function MakerSettingsSummary({ manifest, choices, seconds }: { manifest: MakerManifestPart; choices: MakerChoices; seconds?: number }) {
    const all = settingRowsFor(manifest, choices);
    return (
        <div className="maker-settings maker-settings--read" data-maker-settings={manifest.id}>
            {sourceLine(manifest.source) && <div className="maker-row__def" data-maker-source="">{sourceLine(manifest.source)}</div>}
            {shownRows(all).map((r) => {
                const s = r.setting;
                const range = rangeWords(s);
                return (
                    <div key={s.key} className={`take-settings__row maker-row${r.changed ? ' is-changed' : ''}`} data-maker-key={s.key} data-maker-range={range} data-maker-now={r.words}>
                        <span className="take-settings__k">{r.changed ? '• ' : ''}{s.label}</span>
                        <span className="take-settings__v">{r.words} <span className="maker-row__def" data-maker-default="">maker: {r.makerWords}</span> <span className="maker-row__def">· {range}</span>{lengthActual(r, all, seconds) ? <span className="maker-row__def" data-maker-actual=""> · {lengthActual(r, all, seconds)}</span> : null}</span>
                    </div>
                );
            })}
            <div className="maker-row__def">Change these in the shot&apos;s Properties (Advanced).</div>
        </div>
    );
}

/** The live choices of a target for a recipe — redraws on a write at ANY door (shot store + the session choices). */
export function useMakerChoices(target: ChoiceTarget | null, recipe: string | null): MakerChoices {
    useSyncExternalStore(subscribeMakerChoices, makerChoicesVersion, makerChoicesVersion);
    useSegments((s) => (target && 'shotId' in target ? s.segments.find((x) => x.id === target.shotId)?.makerChoices : undefined));
    return target && recipe ? choicesFor(target, recipe) : {};
}

/**
 * THE maker-settings door for the Make box and the canvas cards (owner rule 2026-11-14): collapsed under "Settings"
 * with a count of changed values; open = the SAME MakerSettingsRows, reading + writing the SAME saved choices
 * (setMakerChoice) as Properties, the GPU tool window and the AD. A recipe without settings draws nothing.
 * `target` null = the door has no shot yet (a new card): `makeTarget` makes it on the first change.
 */
export function MakerSettingsFold({ recipe, target, makeTarget, heading = 'Settings', readOnly = false }: {
    recipe: string | null;
    target: ChoiceTarget | null;
    makeTarget?: () => ChoiceTarget | null;
    heading?: string;
    /** A read-only summary (the shot card's BACK — owner lock CARD BACK = READ-ONLY SUMMARY): the same rows and values,
     *  changed in the card's Properties. */
    readOnly?: boolean;
}) {
    const { manifest, error } = useRecipeManifest(recipe);
    const choices = useMakerChoices(target, recipe);
    const seconds = useSegments((s) => (target && 'shotId' in target ? s.segments.find((x) => x.id === target.shotId)?.duration : undefined));
    if (!recipe) return null;
    if (error) return <div className="seg-notice is-warn" role="alert" data-maker-fold-error="">The maker settings could not be read: {error}</div>;
    if (!manifest?.settings?.length) return null;
    const changed = settingRowsFor(manifest, choices).filter((r) => r.changed).length;
    return (
        <details className="maker-fold nodrag" data-maker-fold={recipe}>
            <summary>{heading}{changed ? <span className="maker-fold__count" data-maker-changed={changed}> · {changed} changed</span> : null}</summary>
            {readOnly ? <MakerSettingsSummary manifest={manifest} choices={choices} seconds={seconds} /> : <div className="seg-settings maker-window">
                <MakerSettingsRows manifest={manifest} choices={choices} seconds={seconds} onSet={(key, value) => {
                    const t = target ?? makeTarget?.();
                    if (!t) throw new Error('Make the card first — its settings live on the shot.');
                    setMakerChoice(t, manifest, key, value);
                }} />
            </div>}
        </details>
    );
}

export default MakerSettingsRows;
