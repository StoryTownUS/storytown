/**
 * Project LoRAs (owner 2026-11-19, docs/ad/project-loras.md) — the Story Bible's LoRAs group as AD doors. Each calls the
 * SAME lib/project-lora function the LoRAs panel button calls (one action, two doors); the shot's Style LoRA is the
 * existing styleLora param of setShotSettings / makeSegment / generateVideo (by Bible NAME). Read-backs: LORA_READ_BACKS
 * below (the entry by id, read from the Story Bible again; the page / Settings window actually open).
 */
import type { ADTool, ADToolResult } from './ad-types';
import type { Confirm } from './ad-read-back-kit';
import { yes, no, data, str } from './ad-read-back-kit';
import { useProjectStore } from '@/stores/project-store';
import { findBibleCard } from '@/lib/entity-name-key';
import {
    createProjectLora, loraKindWords, loraLines, loraOf, projectLoras, setLoraUse, setLoraVersion, trainingHref, versionInUse,
    type LoraUse,
} from '@/lib/project-lora';
import { COMING_NEXT, FIELD_WORDS, LORA_KINDS } from '@/lib/training/lora-kinds';

const fail = (message: string, errorKind: ADToolResult['errorKind'] = 'bad-params'): ADToolResult => ({ ok: false, message, errorKind });
const loras = () => projectLoras(useProjectStore.getState().project);
/** The project LoRA the director named (words first; two that fit = refused with their names). */
function loraNamed(words: unknown) {
    const r = findBibleCard(loras(), String(words ?? '').replace(/\s+lora$/i, ''), { kinds: ['lora'] });
    if ('refusal' in r) {
        const names = loras().map((e) => e.name);
        throw new Error(/could be/.test(r.refusal) ? r.refusal
            : `No project LoRA is called "${String(words ?? '')}". ${names.length ? `This project's LoRAs: ${names.join(', ')}.` : 'This project has no LoRAs yet.'}`);
    }
    return r.entry;
}
const yesNo = (v: unknown) => v === true || /^(true|yes|on|1)$/i.test(String(v ?? '').trim());

export const newProjectLora: ADTool = {
    key: 'newProjectLora',
    area: 'bible',
    label: 'New project LoRA',
    description: `"What do you want to train?" — the same menu as Story Bible → LoRAs → "+ New LoRA" (and Settings → Training): add an EMPTY LoRA entry of one kind (Lightricks' own kinds): ${LORA_KINDS.map((k) => `${k.id} = ${k.name} (${k.example})`).join('; ')}. Subject asks realPerson ("${FIELD_WORDS.realPerson}" — only then the person checks + consent) and voice ("${FIELD_WORDS.voice}"); Motion asks soundDrives ("${FIELD_WORDS.soundDrives}" — yes = Music → picture, the orchestra); Style asks nothing more. voice and control: "${COMING_NEXT}" — nothing is made. Nothing is trained or spent — train it with openTraining. An actor can also be trained from their character card. Pro only.`,
    classification: 'reversible',
    params: [
        { id: 'kind', type: 'enum', required: true, options: LORA_KINDS.map((k) => k.id), description: 'What to train.' },
        { id: 'name', type: 'string', required: true, description: 'Its name, e.g. "Orchestra".' },
        { id: 'trigger', type: 'string', required: false, description: 'Trigger word (2–32 letters, digits or _); left out = from the name, e.g. ORCHESTRA_ST.' },
        { id: 'realPerson', type: 'boolean', required: false, description: `Subject only: ${FIELD_WORDS.realPerson}.` },
        { id: 'voice', type: 'boolean', required: false, description: `Subject only: ${FIELD_WORDS.voice}` },
        { id: 'soundDrives', type: 'boolean', required: false, description: `Motion only: ${FIELD_WORDS.soundDrives}` },
    ],
    run: async (args) => {
        // the SAME function the menu's "Add and train" calls; answers the kind doesn't ask are dropped there
        const r = await createProjectLora(String(args.name ?? ''), String(args.kind ?? '').trim().toLowerCase(), {
            trigger: args.trigger == null ? undefined : String(args.trigger),
            realPerson: yesNo(args.realPerson), voice: yesNo(args.voice), soundDrives: yesNo(args.soundDrives) });
        if (!r.ok) return fail(r.error, /Pro plan/.test(r.error) ? 'permission-denied' : /Coming next/.test(r.error) ? 'tool-unavailable' : 'bad-params');
        return { ok: true, message: `Added the ${r.entry.name} LoRA to the Story Bible (learns ${loraKindWords(loraOf(r.entry))}, not trained yet).`, data: { entryId: r.entry.id, name: r.entry.name } };
    },
};

export const setProjectLora: ADTool = {
    key: 'setProjectLora',
    area: 'bible',
    label: 'Set a project LoRA',
    description: 'A project LoRA\'s own settings, the LoRA entry\'s buttons: which kept version is in use (`version`: its name or step number) and "Use on new shots" (`use`: off / all = every GPU shot in this project / scenes = GPU shots in the scenes named in `scenes`, by number). A shot with its own Style LoRA pick keeps it; "None" on a shot beats the default. One LoRA per scene and one "all": taking it here releases it from any other LoRA. Pro only. Free.',
    classification: 'reversible',
    params: [
        { id: 'lora', type: 'string', required: true, description: 'The LoRA by its Story Bible name.' },
        { id: 'version', type: 'string', required: false, description: 'A kept version: its name or step number.' },
        { id: 'use', type: 'enum', required: false, options: ['off', 'all', 'scenes'], description: 'Use on new shots.' },
        { id: 'scenes', type: 'string', required: false, description: 'With use=scenes: scene numbers, e.g. "2, 3".' },
    ],
    run: async (args) => {
        let e;
        try { e = loraNamed(args.lora); } catch (err) { return fail((err as Error).message, 'wrong-target'); }
        if (args.version == null && args.use == null) return fail('Say the version to use and/or "use on new shots" (off / all / scenes). Nothing changed.');
        const said: string[] = [];
        if (args.version != null) {
            const w = String(args.version).trim().toLowerCase();
            const v = loraOf(e).versions.find((x) => x.name.toLowerCase() === w || String(x.step) === w.replace(/^step\s*/, ''));
            if (!v) return fail(`The ${e.name} LoRA has no kept version "${String(args.version)}". Kept: ${loraOf(e).versions.map((x) => `${x.name} (step ${x.step})`).join(', ') || 'none yet'}. Nothing changed.`);
            const r = await setLoraVersion(e.id, v.step);
            if (!r.ok) return fail(r.error, 'tool-failed');
            said.push(`version in use: ${v.name}`);
        }
        if (args.use != null) {
            let use: LoraUse;
            const u = String(args.use).trim().toLowerCase();
            if (u === 'off' || u === 'all') use = u;
            else if (u === 'scenes') {
                const scenes = [...(useProjectStore.getState().project?.scenes ?? [])].sort((a, b) => a.order - b.order);
                const nums = String(args.scenes ?? '').match(/\d+/g)?.map(Number) ?? [];
                const ids = nums.map((n) => scenes[n - 1]?.id);
                if (!nums.length || ids.some((x) => !x)) return fail(`Name the scenes by number (this project has ${scenes.length}). Nothing changed.`);
                use = { sceneIds: ids as string[] };
            } else return fail('Use on new shots is off, all or scenes. Nothing changed.');
            const r = await setLoraUse(e.id, use);
            if (!r.ok) return fail(r.error, /Pro plan/.test(r.error) ? 'permission-denied' : 'tool-failed');
            said.push(`use on new shots: ${use === 'off' ? 'off' : use === 'all' ? 'all GPU shots' : `GPU shots in scene ${String(args.scenes)}`}`);
        }
        return { ok: true, message: `${e.name} LoRA — ${said.join('; ')}.`, data: { entryId: e.id, name: e.name } };
    },
};

export const openTraining: ADTool = {
    key: 'openTraining',
    area: 'training',
    label: 'Open Training',
    description: 'Open the Training Studio for a project LoRA (`lora` = its Story Bible name: "Train" / "Train more" on the entry), or, with no lora, Settings → Training (the list of this project\'s LoRAs). Opens a page only — nothing is trained or spent. Training is Pro (on Free the page says so).',
    classification: 'reversible',
    params: [{ id: 'lora', type: 'string', required: false, description: 'The LoRA by its Story Bible name; leave out for Settings → Training.' }],
    run: async (args) => {
        if (args.lora == null || !String(args.lora).trim()) {
            const { openSettingsOn } = await import('@/components/assistant-director/ADPersonaMenu');
            openSettingsOn('training');
            return { ok: true, message: 'Opened Settings → Training.', data: { opened: 'settings' } };
        }
        let e;
        try { e = loraNamed(args.lora); } catch (err) { return fail((err as Error).message, 'wrong-target'); }
        const href = trainingHref(e);
        const { getADNavigator } = await import('./ad-page-wait');
        const nav = getADNavigator();
        if (!nav) return { ok: true, message: `Opening the Training Studio for ${e.name}.`, data: { navigateTo: href, entryId: e.id, opened: 'studio' } };
        nav.go(href);
        for (let i = 0; i < 100 && nav.path() !== '/training'; i++) await new Promise((r) => setTimeout(r, 100));
        if (nav.path() !== '/training') return fail(`The Training Studio didn't open${nav.failed?.(href) ? `: ${nav.failed(href)}` : ''}.`, 'tool-failed');
        return { ok: true, message: `Opened the Training Studio for the ${e.name} LoRA.`, data: { entryId: e.id, opened: 'studio', openedPage: '/training' } };
    },
};

export const AD_LORA_TOOLS: ADTool[] = [newProjectLora, setProjectLora, openTraining];

/* ── Read-backs (CONFIRMS): the entry by id, read from the Story Bible AGAIN; the page / window really open. ── */
const entryNow = (id: string) => projectLoras(useProjectStore.getState().project).find((e) => e.id === id);
export const LORA_READ_BACKS: Readonly<Record<string, Confirm>> = {
    newProjectLora: async (_a, r) => {
        const e = entryNow(str(data(r).entryId));
        return e ? yes(`the Story Bible holds it: ${loraLines({ bibleEntities: [e] })[0].slice(2)}`) : no('the Story Bible holds no such LoRA entry');
    },
    setProjectLora: async (args, r) => {
        const e = entryNow(str(data(r).entryId));
        if (!e) return no('the LoRA entry is gone from the Story Bible');
        const l = loraOf(e);
        if (args.use != null) {
            const u = String(args.use).trim().toLowerCase();
            const ok = u === 'off' ? !l.useOn : u === 'all' ? l.useOn === 'all' : typeof l.useOn === 'object';
            if (!ok) return no(`the entry's "Use on new shots" did not change (it is ${l.useOn ? JSON.stringify(l.useOn === 'all' ? 'all' : 'scenes') : 'off'})`);
        }
        if (args.version != null) {
            const w = String(args.version).trim().toLowerCase();
            const v = versionInUse(e);
            if (!v || (v.name.toLowerCase() !== w && String(v.step) !== w.replace(/^step\s*/, ''))) return no(`the version in use is ${v ? v.name : 'none'}`);
        }
        return yes(`the Story Bible holds: ${loraLines({ bibleEntities: [e], scenes: useProjectStore.getState().project?.scenes ?? [] })[0].slice(2)}`);
    },
    openTraining: async (_a, r) => {
        const d = data(r);
        if (d.opened === 'settings') {
            const { usePipelineUIStore } = await import('@/stores/pipeline-ui-store');
            return usePipelineUIStore.getState().showSettings ? yes('the Settings window is open (Training)') : no('the Settings window is not open');
        }
        if (d.navigateTo) return yes('the page move was handed to the app (no navigator here)');
        const path = typeof window !== 'undefined' ? window.location.pathname : '';
        return path === '/training' ? yes('the Training Studio page is open') : no(`the app is on ${path || 'another page'}, not the Training Studio`);
    },
};
