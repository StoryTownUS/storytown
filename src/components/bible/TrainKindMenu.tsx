'use client';
/** "What do you want to train?" (owner 2026-11-19) — THE first screen of training: Story Bible → LoRAs "+ New LoRA" and
 *  Settings → Training both open it (the same LoRAs list). Big cards = Lightricks' own LoRA kinds (lib/training/
 *  lora-kinds.ts — ltx.io/blog/when-to-train-a-lora, ltx.io/model/ltx-trainer). A card → a form asking ONLY what that
 *  kind needs (`KIND_FIELDS`) → `onCreate` (= createProjectLora, the AD's newProjectLora door) → the studio's shared
 *  steps (upload → captions → train). Voice / Sound and Control say COMING_NEXT and start nothing. Store-free. */
import { LoadingLine } from '@/components/ui/loading-line';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
    COMING_NEXT, FIELD_WORDS, KIND_FIELDS, LORA_KINDS, isReadyKind, kindName, presetFor, triggerFrom,
    type KindAnswers, type LoraKind, type ReadyKind,
} from '@/lib/training/lora-kinds';
import type { NewLoraAnswers } from '@/lib/project-lora';

export interface TrainKindMenuProps {
    /** Makes the entry; returns the plain error, or null when made (the caller then opens the studio). */
    onCreate: (name: string, kind: ReadyKind, answers: NewLoraAnswers) => Promise<string | null>;
    onCancel: () => void;
    /** Open on a kind's form (tests). */
    start?: LoraKind;
}

/** One hint for yes and no (owner 2026-11-20, plain words). */
export const SOUND_HINT = 'Yes — it learns how the players move to what they hear (bows on the notes, breaths before an entry). When you make a shot you give it music and they play along. No — it learns the movement from the picture only. The LoRA never makes sound either way.';

const HINTS: Partial<Record<keyof KindAnswers, (on: boolean) => string>> = {
    realPerson: (on) => (on ? 'You confirm their consent in the studio before training. Only clips with them alone are tested.' : 'A dog, a product, a made-up thing: no person checks.'),
    soundDrives: () => SOUND_HINT,
    voice: (on) => (on ? 'Learns how they sound too: most clips need their voice in them.' : 'Picture only.'),
};

export function TrainKindMenu({ onCreate, onCancel, start }: TrainKindMenuProps) {
    const [kind, setKind] = useState<LoraKind | null>(start ?? null);
    const [name, setName] = useState('');
    const [trigger, setTrigger] = useState('');
    const [a, setA] = useState<KindAnswers>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const back = () => { setKind(null); setError(null); };

    if (!kind) return (
        <div className="flex flex-col gap-3" data-train-menu="">
            <div className="train-menu-title">What do you want to train?</div>
            <div className="grid grid-cols-2 gap-2">
                {LORA_KINDS.map((k) => (
                    // look copied from the Settings window + house hover (st-design.css .train-menu-card, owner 2026-11-20)
                    <button key={k.id} type="button" className="train-menu-card" data-train-kind={k.id} onClick={() => setKind(k.id)}>
                        <span className="train-menu-card__name">{k.name}</span>
                        <span className="train-menu-card__ex">{k.example}</span>
                        {!isReadyKind(k.id) && <span className="train-menu-card__next" data-train-kind-next="">Coming next</span>}
                    </button>
                ))}
            </div>
            <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div>
        </div>
    );

    if (!isReadyKind(kind)) return (
        <div className="flex flex-col gap-3" data-train-coming-next={kind}>
            <div className="train-menu-title">{kindName(kind)}</div>
            <div className="text-xs text-muted-foreground">{COMING_NEXT}</div>
            <div><Button size="sm" variant="ghost" onClick={back}>Back</Button></div>
        </div>
    );

    const fields = KIND_FIELDS[kind];
    const add = async () => {
        setBusy(true);
        setError(null);
        const err = await onCreate(name, kind, { ...a, trigger: trigger.trim() || undefined });
        setBusy(false);
        if (err) setError(err); // said here AND by the caller's toast — never a quiet no-op
    };
    return (
        <div className="flex flex-col gap-3 text-xs" data-train-form={kind} data-train-preset={presetFor(kind, a)}>
            <div className="train-menu-title">{kindName(kind)}</div>
            {fields.map((f) => {
                if (f === 'name') return (
                    <label key={f} className="flex flex-col gap-1" data-field="name">
                        <span className="text-muted-foreground">Name</span>
                        <Input className="h-8 text-sm" placeholder={kind === 'motion' ? 'e.g. Orchestra' : kind === 'style' ? 'e.g. Night look' : 'e.g. Rex'} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                    </label>
                );
                if (f === 'trigger') return (
                    <label key={f} className="flex flex-col gap-1" data-field="trigger">
                        <span className="text-muted-foreground">Trigger word — a made-up word that calls it in a prompt</span>
                        <Input className="h-8 text-sm font-mono" placeholder={triggerFrom(name || kindName(kind))} value={trigger} onChange={(e) => setTrigger(e.target.value)} />
                    </label>
                );
                const on = !!a[f];
                return (
                    <label key={f} className="flex items-start gap-2" data-field={f}>
                        <Checkbox checked={on} onCheckedChange={(v) => setA((x) => ({ ...x, [f]: v === true }))} aria-label={FIELD_WORDS[f]} />
                        <span className="flex flex-col"><span>{FIELD_WORDS[f]}</span><span className="text-muted-foreground">{HINTS[f]?.(on)}</span></span>
                    </label>
                );
            })}
            {error && <div className="text-destructive" role="alert">{error}</div>}
            <div className="flex items-center justify-end gap-2">
                {/* the window sits above the page's horse, so the wait shows here too (owner 2026-11-29) */}
                {busy && <LoadingLine text="Creating the LoRA…" style={{ marginRight: 'auto' }} />}
                <Button size="sm" variant="ghost" onClick={back}>Back</Button>
                <Button size="sm" className="st-btn" disabled={!name.trim() || busy} onClick={() => void add()} data-train-add="">Add and train</Button>
            </div>
        </div>
    );
}
