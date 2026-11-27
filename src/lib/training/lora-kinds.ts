/**
 * "What do you want to train?" (owner 2026-11-19) — THE first screen of training. The kinds are LIGHTRICKS' OWN
 * (ltx.io/blog/when-to-train-a-lora · ltx.io/model/ltx-trainer): Subject / Character · Style · Motion · Voice / Sound ·
 * Control (IC-LoRA). The menu (bible/TrainKindMenu), the AD (`newProjectLora` kind + options) and the readers
 * (`loraLines`) all read this one list. Each kind maps onto an EXISTING pod preset (training-choices.ts) — no new
 * GPU presets. Lock: src/__tests__/train-kind-menu.test.tsx.
 */
import type { TrainPreset } from './training-choices';

export type LoraKind = 'subject' | 'style' | 'motion' | 'voice' | 'control';
/** The kinds that train today (the GPU side exists). Voice / Sound and Control are the next build. */
export type ReadyKind = 'subject' | 'style' | 'motion';

export const LORA_KINDS: readonly { id: LoraKind; name: string; example: string }[] = [
    { id: 'subject', name: 'Subject / Character', example: 'One person, a dog, a product — how it looks (and can sound).' },
    { id: 'style', name: 'Style', example: 'A look: the grade, the grain, the light.' },
    { id: 'motion', name: 'Motion', example: 'How something moves: an orchestra playing, ants digging, cars moving.' },
    { id: 'voice', name: 'Voice / Sound', example: 'One singer, one engine.' },
    { id: 'control', name: 'Control', example: 'Follow the pose or depth of a video you give it (IC-LoRA).' },
];
export const isReadyKind = (k: unknown): k is ReadyKind => k === 'subject' || k === 'style' || k === 'motion';
export const isLoraKind = (k: unknown): k is LoraKind => LORA_KINDS.some((x) => x.id === k);
export const kindName = (k: LoraKind) => LORA_KINDS.find((x) => x.id === k)!.name;
/** Said for Voice / Sound and Control — they start nothing (no fake flow). */
export const COMING_NEXT = 'Coming next — needs the GPU side built (Lightricks trainer supports it).';

/** ONLY what each kind asks, in this order (the form and the AD's params read this). */
export type KindField = 'name' | 'trigger' | 'voice' | 'realPerson' | 'soundDrives';
export const KIND_FIELDS: Readonly<Record<ReadyKind, readonly KindField[]>> = {
    subject: ['name', 'trigger', 'voice', 'realPerson'],
    style: ['name', 'trigger'],
    motion: ['name', 'trigger', 'soundDrives'],
};
export const FIELD_WORDS: Readonly<Record<Exclude<KindField, 'name' | 'trigger'>, string>> = {
    voice: 'Include their voice?',
    realPerson: 'This is a real person',
    soundDrives: 'Should the movement follow the music?',
};
export interface KindAnswers { voice?: boolean; realPerson?: boolean; soundDrives?: boolean }

/** Kind + answers → the existing pod preset. Subject = the Actor preset (voice on/off = its "Learn the voice");
 *  Style = Film look; Motion + the sound drives it = Music → picture (Lightricks' A2V, configs/a2v_lora.yaml);
 *  Motion without = a standard video LoRA (the Film look preset: picture only, no voice, no reference video). */
export function presetFor(kind: ReadyKind, a: KindAnswers): TrainPreset {
    if (kind === 'subject') return 'actor';
    if (kind === 'motion' && a.soundDrives) return 'music';
    return 'look';
}
/** An entry saved before the menu (no kind): its preset says the kind. Performance transfer (your take → this
 *  character, paired clips) IS a Control LoRA (IC-LoRA) — old Performance entries keep training as they are. */
export const kindOfPreset = (p: TrainPreset): LoraKind =>
    p === 'actor' ? 'subject' : p === 'music' ? 'motion' : p === 'performance' ? 'control' : 'style';

/** A trigger word from a name, in the pod's rule (2–32 letters, digits or _): "Orchestra" → ORCHESTRA_ST. */
export const triggerFrom = (name: string) =>
    (name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'LORA') + '_ST';
export const TRIGGER_OK = /^[A-Za-z0-9_]{2,32}$/; // same rule as training-choices checkChoices / the pod

/** The plain words for what a LoRA learns (the entry, the AD's Bible read). */
export function kindWords(kind: LoraKind, a: KindAnswers & { preset?: TrainPreset }): string {
    if (kind === 'subject') return `Subject${a.realPerson ? ', a real person' : ''}${a.voice === false ? '' : ', with their voice'}`;
    if (kind === 'motion') return a.soundDrives || a.preset === 'music' ? 'Motion, the sound drives it (Music → picture)' : 'Motion';
    if (kind === 'control') return a.preset === 'performance' ? 'Control — Performance transfer' : 'Control';
    return kindName(kind);
}
