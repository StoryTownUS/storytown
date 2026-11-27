/* ═══════════════════════════════════════════════════════════════
   canvas-card-door.ts — AD-DOOR-1 (2026-11-08): the PURE half of the
   AD's canvas doors (direction cards, sticky notes, groups, Bin items).

   The canvas's own Add Node menu (GraphContextMenu → handleAddPrompt /
   Emotion / Fx / Transition / Reframe / Sticky / Group in
   MuybridgeNodeGraph.tsx) and the card bodies' pickers
   (ModifierBodies.tsx → onTextChange / onEmotionChange / onFxChange /
   onTransitionChange / onCropChange) are the ONE way a card is made and
   changed. The AD reaches them through `CanvasCardDoors`
   (muybridge-handle.ts). This file only CHECKS what the AD asks for
   against the REAL preset lists (modifier-presets.ts — imported, never
   retyped) and turns it into the exact values the card's own picker
   would hand its handler.

   No React, no store, no DOM.
   ═══════════════════════════════════════════════════════════════ */

import type { CropPath } from '@/lib/schema';
import {
    EMOTIONS, FX_PRESETS, TRANSITION_PRESETS, ASPECT_PRESETS, INTENSITY_LABELS, computeDefaultCrop,
} from '../modifier-presets';

/** The direction cards the Add Node menu makes (Prompt / Emotion / FX / Transition / Reframe). */
export const DIRECTION_CARD_KINDS = ['prompt', 'emotion', 'fx', 'transition', 'reframe'] as const;
export type DirectionCardKind = typeof DIRECTION_CARD_KINDS[number];
/** Every card the canvas door can add: the direction cards + a sticky note + an empty group box. */
export type CanvasCardKind = DirectionCardKind | 'sticky' | 'group';

/** The card's name in film words (what the Add Node menu says). */
export const CARD_WORD: Record<CanvasCardKind, string> = {
    prompt: 'Prompt', emotion: 'Emotion', fx: 'FX', transition: 'Transition', reframe: 'Reframe',
    sticky: 'Sticky note', group: 'Group',
};

/** What the AD may ask a card to hold — each field maps onto ONE of the card's own pickers. */
export interface CanvasCardValues {
    /** Prompt card / sticky note: the words. */
    text?: string;
    /** Emotion card: an id or name from EMOTIONS. */
    emotion?: string;
    /** Emotion card: 0/1/2 or subtle/moderate/intense. */
    intensity?: number | string;
    /** FX card: an id or name from FX_PRESETS. */
    fx?: string;
    /** FX card: the preset's own knobs by key (e.g. { warmth: 70 }). */
    fxParams?: Record<string, number>;
    /** Transition card: an id or name from TRANSITION_PRESETS. */
    transition?: string;
    /** Transition card: seconds. */
    seconds?: number;
    /** Reframe card: an aspect value from ASPECT_PRESETS ('16:9', '9:16', 'free'…). */
    aspect?: string;
    /** Group: its name. */
    label?: string;
}

/** The node data patch the card's own handler writes, per kind (the handler signature, never a second shape). */
export type CardWrite =
    | { kind: 'prompt' | 'sticky'; text: string }
    | { kind: 'emotion'; emotionId: string; intensity: number }
    | { kind: 'fx'; presetId: string; params: Record<string, number> }
    | { kind: 'transition'; transitionId: string; duration: number }
    | { kind: 'reframe'; crop: CropPath }
    | { kind: 'group'; label: string };

export type CheckResult = { ok: true; write: CardWrite | null } | { ok: false; error: string };

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, '-');
const byIdOrName = <T extends { id: string; name: string }>(list: readonly T[], said: string): T | undefined => {
    const w = norm(said);
    return list.find((x) => x.id === w) ?? list.find((x) => norm(x.name) === w);
};
const listWords = (list: readonly { id: string; name: string }[]) => list.map((x) => `${x.name} (${x.id})`).join(', ');

export const EMOTION_IDS = EMOTIONS.map((e) => e.id);
export const FX_IDS = FX_PRESETS.map((p) => p.id);
export const TRANSITION_IDS = TRANSITION_PRESETS.map((t) => t.id);
export const ASPECT_VALUES = ASPECT_PRESETS.map((a) => a.value);

/** Which card a canvas node is: the card's own `modifierKind` (a card can be switched kind from its header),
 *  else its node type. null = not a card this door shapes (a shot card, a picture card, a tool card…). */
export function canvasCardKindOf(node: { type?: string; data?: Record<string, unknown> } | undefined): CanvasCardKind | null {
    if (!node) return null;
    if (node.type === 'stickyNote') return 'sticky';
    if (node.type === 'groupNode') return 'group';
    const mk = node.data?.modifierKind;
    if (typeof mk === 'string' && (DIRECTION_CARD_KINDS as readonly string[]).includes(mk)) return mk as DirectionCardKind;
    const byType: Record<string, DirectionCardKind> = {
        promptNode: 'prompt', emotionNode: 'emotion', fxNode: 'fx', transitionNode: 'transition', reframeNode: 'reframe',
    };
    return node.type ? byType[node.type] ?? null : null;
}

/** Fields that belong to each kind — a field meant for another card is refused, never ignored. */
const FIELDS: Record<CanvasCardKind, (keyof CanvasCardValues)[]> = {
    prompt: ['text'], sticky: ['text'], emotion: ['emotion', 'intensity'], fx: ['fx', 'fxParams'],
    transition: ['transition', 'seconds'], reframe: ['aspect'], group: ['label'],
};

/**
 * Check the AD's values for a card of `kind` and build the write its own picker would make.
 * `current` = the card's node data now (so "intensity 2" on an Emotion card keeps its emotion, exactly like
 * the card's intensity buttons). `cardId` names the crop (the Reframe body does the same).
 * `write: null` = nothing asked (an add with the card's defaults).
 */
export function checkCardValues(kind: CanvasCardKind, values: CanvasCardValues, current: Record<string, unknown> = {}, cardId = ''): CheckResult {
    const given = (Object.keys(values) as (keyof CanvasCardValues)[]).filter((k) => values[k] !== undefined && values[k] !== null);
    const wrong = given.filter((k) => !FIELDS[kind].includes(k));
    if (wrong.length) {
        return { ok: false, error: `A ${CARD_WORD[kind]} card has no ${wrong.join(' / ')} — it takes ${FIELDS[kind].join(' / ')}.` };
    }
    if (!given.length) return { ok: true, write: null };

    switch (kind) {
        case 'prompt':
        case 'sticky': {
            if (typeof values.text !== 'string') return { ok: false, error: 'The words must be text.' };
            return { ok: true, write: { kind, text: values.text } };
        }
        case 'group': {
            if (typeof values.label !== 'string') return { ok: false, error: 'The group\'s name must be text.' };
            return { ok: true, write: { kind, label: values.label } };
        }
        case 'emotion': {
            let emotionId = typeof current.emotionId === 'string' ? current.emotionId : 'joy';
            if (values.emotion != null) {
                const e = byIdOrName(EMOTIONS, String(values.emotion));
                if (!e) return { ok: false, error: `There is no "${String(values.emotion)}" emotion. The Emotion card offers: ${listWords(EMOTIONS)}.` };
                emotionId = e.id;
            }
            let intensity = typeof current.intensity === 'number' ? current.intensity : 1;
            if (values.intensity != null) {
                const w = String(values.intensity).trim().toLowerCase();
                const at = INTENSITY_LABELS.findIndex((l) => l.toLowerCase() === w);
                const n = at >= 0 ? at : Number(w);
                if (!Number.isInteger(n) || n < 0 || n > 2) {
                    return { ok: false, error: `Intensity must be ${INTENSITY_LABELS.map((l, i) => `${l} (${i})`).join(', ')}.` };
                }
                intensity = n;
            }
            return { ok: true, write: { kind, emotionId, intensity } };
        }
        case 'fx': {
            const curId = typeof current.presetId === 'string' ? current.presetId : 'warm-grade';
            const preset = values.fx != null ? byIdOrName(FX_PRESETS, String(values.fx)) : FX_PRESETS.find((p) => p.id === curId);
            if (!preset) return { ok: false, error: `There is no "${String(values.fx)}" effect. The FX card offers: ${listWords(FX_PRESETS)}.` };
            // A new look starts from the look's own defaults — the SAME thing the card's picker does (handleSelect).
            const params: Record<string, number> = {};
            const keep = preset.id === curId && current.params && typeof current.params === 'object' ? current.params as Record<string, number> : {};
            for (const p of preset.params) params[p.key] = typeof keep[p.key] === 'number' ? keep[p.key] : p.default;
            for (const [k, raw] of Object.entries(values.fxParams ?? {})) {
                const def = preset.params.find((p) => p.key === k || norm(p.label) === norm(k));
                if (!def) {
                    const knobs = preset.params.map((p) => `${p.label} (${p.key}, ${p.min}–${p.max})`).join(', ');
                    return { ok: false, error: `${preset.name} has no "${k}" knob — its knobs: ${knobs || 'none'}.` };
                }
                const v = Number(raw);
                if (!Number.isFinite(v) || v < def.min || v > def.max) {
                    return { ok: false, error: `${preset.name}'s ${def.label} goes from ${def.min} to ${def.max}.` };
                }
                params[def.key] = v;
            }
            return { ok: true, write: { kind, presetId: preset.id, params } };
        }
        case 'transition': {
            const curId = typeof current.transitionId === 'string' ? current.transitionId : 'dissolve';
            const t = values.transition != null ? byIdOrName(TRANSITION_PRESETS, String(values.transition)) : TRANSITION_PRESETS.find((x) => x.id === curId);
            if (!t) return { ok: false, error: `There is no "${String(values.transition)}" transition. The Transition card offers: ${listWords(TRANSITION_PRESETS)}.` };
            // Picking a transition resets the length to its own default (the card's handleSelect); seconds wins when given.
            let duration = values.transition != null ? t.defaultDuration : (typeof current.duration === 'number' ? current.duration : t.defaultDuration);
            if (values.seconds != null) {
                const s = Number(values.seconds);
                if (!Number.isFinite(s) || s < 0 || s > 10) return { ok: false, error: 'A transition lasts from 0 to 10 seconds.' };
                duration = s;
            }
            return { ok: true, write: { kind, transitionId: t.id, duration } };
        }
        case 'reframe': {
            const a = ASPECT_PRESETS.find((p) => p.value === String(values.aspect).trim().toLowerCase() || p.label.toLowerCase() === String(values.aspect).trim().toLowerCase());
            if (!a) return { ok: false, error: `The Reframe card's shapes are ${ASPECT_PRESETS.map((p) => p.label).join(', ')}.` };
            const old = (current.crop ?? {}) as Partial<CropPath>;
            const crop: CropPath = {
                ...(old as CropPath),
                id: old.id || cardId,
                aspectRatio: a.value,
                ...computeDefaultCrop(a.value, 1),
                rotation: old.rotation ?? 0,
            };
            return { ok: true, write: { kind, crop } };
        }
    }
}

/** What a card holds now, in film words (the AD reports what the card SHOWS, read back — never its own args). */
export function cardShownWords(kind: CanvasCardKind, d: Record<string, unknown>): string {
    switch (kind) {
        case 'prompt': case 'sticky': {
            const t = String(d.text ?? '').trim();
            return t ? `“${t.length > 80 ? `${t.slice(0, 80)}…` : t}”` : 'no words yet';
        }
        case 'emotion': {
            const e = EMOTIONS.find((x) => x.id === d.emotionId);
            return `${e?.name ?? String(d.emotionId)}, ${INTENSITY_LABELS[Number(d.intensity)] ?? String(d.intensity)}`;
        }
        case 'fx': {
            const p = FX_PRESETS.find((x) => x.id === d.presetId);
            const knobs = Object.entries((d.params ?? {}) as Record<string, number>).map(([k, v]) => `${p?.params.find((q) => q.key === k)?.label ?? k} ${v}`).join(', ');
            return `${p?.name ?? String(d.presetId)}${knobs ? ` (${knobs})` : ''}`;
        }
        case 'transition': {
            const t = TRANSITION_PRESETS.find((x) => x.id === d.transitionId);
            return `${t?.name ?? String(d.transitionId)}, ${Number(d.duration ?? 0)} s`;
        }
        case 'reframe': {
            const c = d.crop as CropPath | undefined;
            return `shape ${ASPECT_PRESETS.find((a) => a.value === c?.aspectRatio)?.label ?? c?.aspectRatio ?? 'not set'}`;
        }
        case 'group': return d.label ? `named “${String(d.label)}”` : 'no name';
    }
}

/** Did the card take the write? Compared field by field against the card's node data (read back). */
export function cardHolds(write: CardWrite, d: Record<string, unknown>): boolean {
    switch (write.kind) {
        case 'prompt': case 'sticky': return d.text === write.text;
        case 'group': return d.label === write.label;
        case 'emotion': return d.emotionId === write.emotionId && d.intensity === write.intensity;
        case 'fx': return d.presetId === write.presetId
            && Object.entries(write.params).every(([k, v]) => (d.params as Record<string, number> | undefined)?.[k] === v);
        case 'transition': return d.transitionId === write.transitionId && d.duration === write.duration;
        case 'reframe': return (d.crop as CropPath | undefined)?.aspectRatio === write.crop.aspectRatio;
    }
}

/** Cards a prompt/emotion cable can feed (resolveConnectionMeaning: only prompt/emotion → shot). */
export const CABLED_KINDS: readonly CanvasCardKind[] = ['prompt', 'emotion'];
