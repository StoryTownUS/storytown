// @vitest-environment jsdom
// TRAINING ENTRY MENU LOCK (owner 2026-11-19) — "What do you want to train?" is the FIRST screen of training (Story
// Bible "+ New LoRA" and Settings → Training: the same list). Lightricks' own kinds; each kind's form asks only its
// fields; Motion + the sound drives it = Music → picture (A2V); Voice / Sound and Control say "Coming next" and start
// nothing; the kind is saved on the entry so Train more skips the menu; the AD door is the same function; person checks
// key off Subject + "This is a real person". Map: src/lib/training/MAP.md.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

vi.mock('@/lib/training/training-storage', () => ({ uploadClip: vi.fn(), clipDownloadUrls: vi.fn(async () => ({})), versionUploadUrl: vi.fn(), storedSize: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { useProjectStore } from '@/stores/project-store';
import { useTrainingStore } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { COMING_NEXT, KIND_FIELDS, LORA_KINDS, presetFor } from '@/lib/training/lora-kinds';
import { createProjectLora, loraOf, projectLoras, trainTargetOf, trainingHref } from '@/lib/project-lora';
import { checksOf, readiness } from '@/lib/training/training-readiness';
import { TrainKindMenu } from '@/components/bible/TrainKindMenu';
import { ProjectLorasView } from '@/components/bible/ProjectLorasPanel';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, confirmChange } from '@/lib/assistant-director/ad-change-check';
import type { DatasetClip } from '@/lib/training/training-readiness';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
// no testing library here (not installed) — react-dom/client + act, like the other jsdom locks
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
const cleanup = () => { if (root) act(() => root!.unmount()); root = null; document.body.innerHTML = ''; };
const render = (ui: React.ReactElement) => { const box = document.body.appendChild(document.createElement('div')); root = createRoot(box); act(() => root!.render(ui)); };
const $ = (sel: string) => document.querySelector(sel);
const click = (el: Element | null) => act(() => { (el as HTMLElement).click(); });
const type = (el: Element | null, v: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
    el!.dispatchEvent(new Event('input', { bubbles: true }));
});
const text = () => document.body.textContent ?? '';
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const loras = () => projectLoras(useProjectStore.getState().project);
beforeEach(() => {
    cleanup();
    setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
    useProjectStore.setState({ project: { id: 'p1', name: 'Klotho', bibleEntities: [], scenes: [], shotRows: [], binAssets: [] } as never });
});
const menu = (onCreate = vi.fn(async () => null)) => { render(<TrainKindMenu onCreate={onCreate} onCancel={() => {}} />); return onCreate; };
const fieldsShown = () => [...document.querySelectorAll('[data-field]')].map((n) => n.getAttribute('data-field'));

describe('the menu: Lightricks\' five kinds, each lands on its own form', () => {
    it('five big cards, kind name + one-line example', () => {
        menu();
        expect(text()).toContain('What do you want to train?');
        expect([...document.querySelectorAll('[data-train-kind]')].map((n) => n.getAttribute('data-train-kind'))).toEqual(['subject', 'style', 'motion', 'voice', 'control']);
        for (const k of LORA_KINDS) { expect(text()).toContain(k.name); expect(text()).toContain(k.example); }
    });
    it.each([
        ['subject', ['name', 'trigger', 'voice', 'realPerson']],
        ['style', ['name', 'trigger']],
        ['motion', ['name', 'trigger', 'soundDrives']],
    ] as const)('%s → only its fields', (kind, fields) => {
        menu();
        click(document.querySelector(`[data-train-kind="${kind}"]`)!);
        expect(document.querySelector(`[data-train-form="${kind}"]`)).toBeTruthy();
        expect(fieldsShown()).toEqual(fields);
        expect(KIND_FIELDS[kind]).toEqual(fields);
        expect(document.body.textContent).not.toMatch(/frames|clip length|Auto/i); // no clip lengths on this flow
    });
    it('Subject asks "Include their voice?" and "This is a real person"; Motion asks "Should the movement follow the music?"', () => {
        menu();
        click(document.querySelector('[data-train-kind="subject"]')!);
        expect(text()).toContain('Include their voice?');
        expect(text()).toContain('This is a real person');
        cleanup(); menu();
        click(document.querySelector('[data-train-kind="motion"]')!);
        expect(text()).toContain('Should the movement follow the music?');
        expect(text()).toContain('The LoRA never makes sound either way.'); // owner 2026-11-20 plain hint
    });
    it('"Add and train" sends name + kind + answers to onCreate (the same createProjectLora the AD calls)', async () => {
        const onCreate = menu();
        click(document.querySelector('[data-train-kind="motion"]')!);
        type($('input[placeholder="e.g. Orchestra"]'), 'Orchestra');
        click($('[aria-label="Should the movement follow the music?"]'));
        expect(document.querySelector('[data-train-form]')!.getAttribute('data-train-preset')).toBe('music');
        click(document.querySelector('[data-train-add]')!);
        await flush();
        expect(onCreate).toHaveBeenCalledWith('Orchestra', 'motion', { soundDrives: true, trigger: undefined });
        expect(read('src/components/bible/ProjectLorasPanel.tsx')).toMatch(/await createProjectLora\(n, k, a\)/);
    });
    it('a refusal is said on the form (loud, never a quiet no-op)', async () => {
        menu(vi.fn(async () => 'This project already has a LoRA called Orchestra. Nothing was made.'));
        click(document.querySelector('[data-train-kind="style"]')!);
        type($('input[placeholder="e.g. Night look"]'), 'Orchestra');
        click(document.querySelector('[data-train-add]')!);
        await flush();
        expect($('[role="alert"]')!.textContent).toMatch(/already has a LoRA called Orchestra/);
    });
});

describe('Motion + the sound drives it = Music → picture (A2V); without = a standard video LoRA', () => {
    it('presets', () => {
        expect(presetFor('motion', { soundDrives: true })).toBe('music');
        expect(presetFor('motion', { soundDrives: false })).toBe('look');
        expect(presetFor('style', {})).toBe('look');
        expect(presetFor('subject', {})).toBe('actor');
    });
    it('the orchestra: entry learns music, the studio opens on music, the music default size stays (97 frames)', async () => {
        const r = await createProjectLora('Orchestra', 'motion', { soundDrives: true });
        expect(r.ok).toBe(true);
        const e = loras()[0];
        expect(loraOf(e)).toMatchObject({ kind: 'motion', learns: 'music', trigger: 'ORCHESTRA_ST', versions: [] });
        expect(loraOf(e)).not.toHaveProperty('realPerson'); // answers the kind doesn't ask are never stored
        expect(trainingHref(e)).toBe(`/training?entity=${encodeURIComponent(e.id)}&kind=music`);
        useTrainingStore.getState().setTarget({ ...trainTargetOf(e, 'actor'), entityId: e.id, name: e.name });
        expect(useTrainingStore.getState().choices).toEqual({ preset: 'music', trigger: 'ORCHESTRA_ST', length: 'normal', strength: 'normal' });
    });
});

describe('Voice / Sound and Control: shown, plain "Coming next", start nothing', () => {
    it.each(['voice', 'control'] as const)('%s card → the line, no form, no Add', (kind) => {
        const onCreate = menu();
        click(document.querySelector(`[data-train-kind="${kind}"]`)!);
        expect(document.querySelector(`[data-train-coming-next="${kind}"]`)!.textContent).toContain(COMING_NEXT);
        expect(document.querySelector('[data-train-form], [data-train-add]')).toBeNull();
        expect(onCreate).not.toHaveBeenCalled();
    });
    it.each(['voice', 'control'] as const)('%s through the function / the AD → refused, nothing made', async (kind) => {
        expect(await createProjectLora('Singer', kind)).toMatchObject({ ok: false, error: expect.stringContaining(COMING_NEXT) });
        const r = await getADTool('newProjectLora')!.run({ kind, name: 'Singer' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain(COMING_NEXT);
        expect(loras()).toHaveLength(0);
    });
});

describe('the kind is saved on the entry → Train / Train more skip the menu', () => {
    it('the entry\'s button goes straight to the studio; no menu in the list', async () => {
        await createProjectLora('Rex', 'subject', { voice: true });
        const e = { ...loras()[0], lora: { ...loraOf(loras()[0]), versions: [{ step: 2000, path: 'u1/d/v.safetensors', bytes: 1, name: 'Rex v1', keptAt: '' }] } };
        render(<ProjectLorasView entries={[e]} scenes={[]} paid onCreate={async () => null} onVersion={() => {}} onUse={() => {}} onInstall={() => {}} />);
        const train = document.querySelector(`[data-lora-train="${e.id}"]`)!;
        expect(train.textContent).toBe('Train more');
        expect(train.getAttribute('href')).toBe(`/training?entity=${encodeURIComponent(e.id)}&kind=actor`);
        expect(document.querySelector('[data-train-menu]')).toBeNull();
        expect(trainTargetOf(e, 'look')).toEqual({ kind: 'actor', person: false, voice: true, trigger: 'REX_ST' }); // the URL's kind never wins
    });
    it('"+ New LoRA" opens the menu', () => {
        render(<ProjectLorasView entries={[]} scenes={[]} paid onCreate={async () => null} onVersion={() => {}} onUse={() => {}} onInstall={() => {}} />);
        click(document.querySelector('[data-lora-add]')!);
        expect(document.querySelector('[data-train-menu]')).toBeTruthy();
    });
});

describe('the AD: same menu as a tool arg, same function, same words, read back', () => {
    it('newProjectLora kind + options → the same entry the menu makes; described in the menu\'s words', async () => {
        const t = getADTool('newProjectLora')!;
        for (const k of LORA_KINDS) { expect(t.description).toContain(k.name); expect(t.description).toContain(k.example); }
        expect(t.params.map((p) => p.id)).toEqual(['kind', 'name', 'trigger', 'realPerson', 'voice', 'soundDrives']);
        const r = await t.run({ kind: 'motion', name: 'Orchestra', soundDrives: true });
        expect(r.ok, r.message).toBe(true);
        expect('newProjectLora' in CONFIRMS).toBe(true);
        expect((await confirmChange('newProjectLora', {}, r)).ok).toBe(true);
        expect(loraOf(loras()[0])).toMatchObject({ kind: 'motion', learns: 'music' });
        expect(r.message).toMatch(/learns Motion, the sound drives it/);
        expect(read('src/lib/assistant-director/ad-lora-tools.ts')).toMatch(/await createProjectLora\(/);
        expect((await t.run({ kind: 'style', name: 'Night', trigger: 'no spaces!' })).message).toMatch(/trigger word must be 2–32/);
    });
});

describe('person checks key off Subject + "This is a real person" — never the preset name alone', () => {
    const clips = (o: Partial<DatasetClip> = {}): DatasetClip[] => Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, name: `c${i}.mp4`, seconds: 6,
        hasVoice: false, people: null, caption: 'x', captionBy: 'person', reviewed: true, leftOut: false, heldOut: false, uploaded: true, ...o }));
    const linesFor = async (answers: { realPerson?: boolean; voice?: boolean }) => {
        useProjectStore.setState({ project: { id: 'p1', name: 'K', bibleEntities: [], scenes: [], shotRows: [], binAssets: [] } as never });
        await createProjectLora('Rex', 'subject', answers);
        const e = loras()[0];
        useTrainingStore.setState({ target: null });
        useTrainingStore.getState().setTarget({ ...trainTargetOf(e, 'actor'), entityId: e.id, name: e.name });
        const s = useTrainingStore.getState();
        return readiness(clips(), { ...checksOf(s.choices, s.target!.person), consent: false, podReady: true }).map((l) => l.id);
    };
    it('a dog (Subject, not a real person, no voice): no people, no consent, no voice line', async () => {
        const ids = await linesFor({});
        expect(ids).not.toEqual(expect.arrayContaining(['checked']));
        for (const id of ['checked', 'people', 'voice', 'consent']) expect(ids).not.toContain(id);
        expect(useTrainingStore.getState().choices.voice).toBe(false); // "Include their voice?" no → the Actor preset's voice off
    });
    it('a dog with "Include their voice?": the voice line only', async () => {
        const ids = await linesFor({ voice: true });
        expect(ids).toContain('voice');
        for (const id of ['checked', 'people', 'consent']) expect(ids).not.toContain(id);
    });
    it('a real person: people + consent (+ voice when included)', async () => {
        expect(await linesFor({ realPerson: true })).toEqual(expect.arrayContaining(['checked', 'people', 'consent']));
        expect(await linesFor({ realPerson: true })).not.toContain('voice');
        expect(await linesFor({ realPerson: true, voice: true })).toEqual(expect.arrayContaining(['checked', 'people', 'voice', 'consent']));
    });
    it('a character\'s "Train this actor" = a real person with their voice', () =>
        expect(trainTargetOf({ type: 'character' }, 'actor')).toEqual({ kind: 'actor', person: true, voice: undefined, trigger: undefined }));
});
