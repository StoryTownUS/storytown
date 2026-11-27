// @vitest-environment jsdom
/* AD-P2 · Switch the AD personality from the chat header + the AD's switchPersonality tool (Pro only;
   shared memory; misfile wording). One switch (ad-persona-switch switchADPersonality) behind three doors:
   Settings → AD, the header picker, the AD tool. The cloud (notebooks, the account pick) is a fake. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Settings folds render their body only when open; open them all so the static render shows the picker.
vi.mock('@/components/settings/Fold', async () => {
    const React = await import('react');
    return { default: ({ children }: { children?: unknown }) => React.createElement('div', null, children as never) };
});
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { FREE, PRO, planFor } from '@/lib/plans';
import {
    PLAIN_AD_ID, decidePersonaSwitch, personaLocked, proRefusal, switchADPersonality, switchLine,
    setPersonaPickBackend, usePersonaAccountStore, setPersonaAccount, pickOfUser, currentPersonalityId,
    type PersonaAccount,
} from '@/lib/assistant-director/ad-persona-switch';
import { switchPersonality, PRO_OFFER_WORDS } from '@/lib/assistant-director/ad-persona-tools';
import { AD_NOTEBOOK_TOOLS } from '@/lib/assistant-director/ad-notebook-tools';
import { AD_PERSONA_PRESETS, activeCharacterId } from '@/lib/assistant-director/ad-persona-presets';
import { AD_TOOLS, getADTool, toolsFor } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { setNotebookBackend, _resetNotebooksForTests, notebookBlockFor } from '@/lib/assistant-director/ad-notebooks';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { ADPersonaMenuList, ADPersonaHeaderButton, personaRows, pickPersonaFromHeader } from '@/components/assistant-director/ADPersonaMenu';
import ADSettingsTab from '@/components/settings/ADSettingsTab';
import type { ADToolResult } from '@/lib/assistant-director/ad-types';
import { fakeCloud, type FakeRow } from './ad-notebook-fake-cloud';

const P = Object.fromEntries(AD_PERSONA_PRESETS.map((p) => [p.id, p]));
let saves: string[];
let cloud: ReturnType<typeof fakeCloud>;

function account(a: Partial<PersonaAccount>) {
    usePersonaAccountStore.setState({ account: { userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null, ...a } });
}
function setOn(id: string | null) {
    useADSettingsStore.setState({ personalityNotes: id ? P[id].notes : '', name: id ? P[id].suggestedName : 'AD' } as never);
}
let rowN = 0;
function row(r: Partial<FakeRow> & Pick<FakeRow, 'notebook' | 'text'>) {
    rowN += 1;
    cloud.rows.push({ id: `00000000-0000-4000-8000-${String(rowN).padStart(12, '0')}`, projectId: null, personaId: null, author: 'ad', createdAt: '2026-11-06T10:00:00Z', userId: 'u1', archivedAt: null, ...r } as FakeRow);
}
const appLines = () => useADConversationStore.getState().turns.filter((t) => t.appLine).map((t) => t.step);
const runTool = (id: string) => switchPersonality.run({ id }) as Promise<ADToolResult>;

beforeEach(() => {
    _resetNotebooksForTests();
    cloud = fakeCloud();
    setNotebookBackend(cloud.b);
    saves = [];
    setPersonaPickBackend({ async save(id) { saves.push(id); } });
    usePersonaAccountStore.setState({ account: null });
    useADConversationStore.setState({ turns: [], activeProjectId: null } as never);
    useProjectStore.setState({ project: { id: 'p1', name: 'Film p1' } as never });
    setOn('pyotr');
});

describe('plans.ts: the ONE plan source has the rule', () => {
    it('Free cannot switch, Pro can, with the plain includes lines', () => {
        expect(FREE.personalitySwitch).toBe(false);
        expect(PRO.personalitySwitch).toBe(true);
        expect(planFor('pro', 100).personalitySwitch).toBe(true);
        expect(planFor('solo').personalitySwitch).toBe(true);
        expect(planFor(null).personalitySwitch).toBe(false);
        expect(FREE.includes).toContain('1 AD personality, picked once');
        expect(PRO.includes).toContain('Switch AD personalities anytime');
        for (const gb of [10, 50, 100]) expect(planFor('pro', gb).includes).toContain('Switch AD personalities anytime');
    });
});

describe('Free: one personality, picked once', () => {
    it('the refusal sentence, word for word', () => {
        expect(proRefusal('Pyotr')).toBe("Switching AD personalities is part of Pro. You're on Free, with Pyotr.");
    });

    it('first pick is allowed and saved to the account; a second, different one is refused', async () => {
        setOn(null);                                  // nothing picked yet (Plain AD)
        account({ savedPick: null });
        const r = await switchADPersonality('walt');
        expect(r.ok).toBe(true);
        expect(saves).toEqual(['walt']);
        expect(usePersonaAccountStore.getState().account?.savedPick).toBe('walt');
        const no = await switchADPersonality('margaux');
        expect(no).toEqual({ ok: false, needsPro: true, reason: "Switching AD personalities is part of Pro. You're on Free, with Walt." });
        expect(currentPersonalityId()).toBe('walt');  // nothing changed
    });

    it('existing accounts: whoever is set now counts as the pick (and is saved on the first refusal)', async () => {
        account({ savedPick: null });                  // Pyotr set in Settings, nothing saved yet
        expect(decidePersonaSwitch('pyotr').ok).toBe(true);
        const no = await switchADPersonality('margaux');
        expect(no.ok).toBe(false);
        expect(!no.ok && no.reason).toBe(proRefusal('Pyotr'));
        expect(saves).toEqual(['pyotr']);
        expect(currentPersonalityId()).toBe('pyotr');
    });

    it('re-picking the same one, and Plain AD off / on, stay allowed — Plain never frees a second pick', async () => {
        account({ savedPick: 'pyotr' });
        expect((await switchADPersonality('pyotr')).ok).toBe(true);
        const off = await switchADPersonality(PLAIN_AD_ID);
        expect(off.ok).toBe(true);
        expect(currentPersonalityId()).toBe(PLAIN_AD_ID);
        expect(useADSettingsStore.getState().personalityNotes).toBe('');
        expect((await switchADPersonality('dani')).ok).toBe(false);   // still Pyotr's account
        expect((await switchADPersonality('pyotr')).ok).toBe(true);
        expect(currentPersonalityId()).toBe('pyotr');
    });

    it('a pick saved on the account wins over what this browser has set (second computer)', () => {
        setOn('dani');
        account({ savedPick: 'pyotr' });
        expect(personaLocked('dani')).toBe(true);
        expect(personaLocked('pyotr')).toBe(false);
        expect(personaLocked(PLAIN_AD_ID)).toBe(false);
    });

    it('the pick is read off the account (user_metadata) and a saved pick survives a stale auth user', () => {
        expect(pickOfUser({ user_metadata: { ad_personality_pick: 'walt' } })).toBe('walt');
        expect(pickOfUser({ user_metadata: { ad_personality_pick: 'nobody' } })).toBe(null);
        account({ savedPick: 'walt' });
        setPersonaAccount({ userId: 'u1', tier: 'free', proStorageGb: null, savedPick: null });
        expect(usePersonaAccountStore.getState().account?.savedPick).toBe('walt');
    });

    it('a failed account save is said, never silent (the switch itself happened)', async () => {
        setOn(null);
        account({ savedPick: null });
        setPersonaPickBackend({ async save() { throw new Error('offline'); } });
        const r = await switchADPersonality('walt');
        expect(r.ok && r.saveProblem).toBe('Your AD pick was not saved to your account (offline).');
        expect(appLines()[0]).toContain('Your AD pick was not saved to your account (offline).');
    });
});

describe('Pro: switch anytime; a downgrade keeps the current one as the pick', () => {
    it('switches freely and saves every pick', async () => {
        account({ tier: 'pro', savedPick: 'pyotr' });
        for (const id of ['walt', 'dani', 'margaux', 'pyotr']) expect((await switchADPersonality(id)).ok).toBe(true);
        expect(saves).toEqual(['walt', 'dani', 'margaux', 'pyotr']);
        await switchADPersonality('margaux');
        account({ tier: 'free', savedPick: usePersonaAccountStore.getState().account!.savedPick });
        expect(personaLocked('margaux')).toBe(false);
        expect(personaLocked('walt')).toBe(true);
    });
});

describe('the three doors reach the same switch, refusals too', () => {
    it('Settings, the header and the AD tool all call switchADPersonality; only it calls applyADPersonaPreset', () => {
        const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
        expect(src('src/components/settings/ADSettingsTab.tsx')).toMatch(/switchADPersonality\(presetId\)/);
        expect(src('src/components/assistant-director/ADPersonaMenu.tsx')).toMatch(/await switchADPersonality\(id\)/);
        expect(src('src/lib/assistant-director/ad-persona-tools.ts')).toMatch(/switchADPersonality\(/);
        expect(src('src/components/assistant-director/AssistantDirectorOverlay.tsx')).toContain('<ADPersonaHeaderButton');
        // No door may skip the plan rule: applyADPersonaPreset( is called ONLY inside the switch.
        const callers: string[] = [];
        const walk = (dir: string) => {
            for (const f of readdirSync(dir)) {
                const p = join(dir, f);
                if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'vendor') walk(p); continue; }
                if (!/\.(ts|tsx)$/.test(f)) continue;
                const s = readFileSync(p, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '');
                if (/applyADPersonaPreset\(/.test(s) && !/export function applyADPersonaPreset/.test(s)) callers.push(p.replace(process.cwd() + '/', ''));
            }
        };
        walk(join(process.cwd(), 'src'));
        expect(callers).toEqual(['src/lib/assistant-director/ad-persona-switch.ts']);
    });

    it('header pick and AD tool set the same character (applyADPersonaPreset: notes, name, voice, directing style)', async () => {
        account({ tier: 'pro' });
        await pickPersonaFromHeader('walt');
        const byHeader = { ...useADSettingsStore.getState() };
        expect(byHeader.personalityNotes).toBe(P.walt.notes);
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe(P.walt.directingStyle);
        setOn('pyotr');
        const r = await runTool('walt');
        expect(r.ok).toBe(true);
        const byTool = useADSettingsStore.getState();
        for (const k of ['personalityNotes', 'name', 'presentation', 'voiceId'] as const) expect(byTool[k]).toBe(byHeader[k]);
    });

    it('a Free refusal is the same sentence on every door; the tool offers the Plan tab and never claims a switch', async () => {
        account({ savedPick: 'pyotr' });
        const header = await pickPersonaFromHeader('margaux');
        expect(!header.ok && header.reason).toBe(proRefusal('Pyotr'));
        expect(usePipelineUIStore.getState().showSettings).toBe(true);           // opened Settings…
        expect(sessionStorage.getItem('storytown-settings-tab')).toBe('plan');  // …on the Plan tab
        const tool = await runTool('margaux');
        expect(tool.ok).toBe(false);
        expect(tool.message).toBe(`${proRefusal('Pyotr')} ${PRO_OFFER_WORDS}`);
        expect(tool.message).toContain('Settings → Plan');
        expect(currentPersonalityId()).toBe('pyotr');
        expect(appLines()).toEqual([]);
    });

    it('the tool reports exactly who is on now (read back), takes plain, and names a bad id', async () => {
        account({ tier: 'pro' });
        const r = await runTool('margaux');
        expect(r.message).toMatch(/^Margaux is on now\./);
        expect(r.data).toMatchObject({ on: 'margaux', name: 'Margaux', changed: true });
        expect((await runTool('margaux')).message).toBe('Margaux was already on; nothing changed.');
        expect((await runTool('plain')).data).toMatchObject({ on: PLAIN_AD_ID });
        const bad = await runTool('gandalf');
        expect(bad.ok).toBe(false);
        expect(bad.message).toContain('There is no AD personality "gandalf"');
    });

    it('is in the registry, reachable on every page, self-checked, right before the notebook tools', () => {
        expect(getADTool('switchPersonality')).toBe(switchPersonality);
        for (const page of AD_PAGES) expect(toolsFor(page).some((t) => t.key === 'switchPersonality')).toBe(true);
        expect(CONFIRMS.switchPersonality).toBeTruthy();
        const i = AD_TOOLS.findIndex((t) => t.key === 'switchPersonality');
        expect(AD_TOOLS[i + 1].key).toBe(AD_NOTEBOOK_TOOLS[0].key);
    });
});

describe('the switch line (the APP writes it) and the memory after a switch', () => {
    it('words: N decisions, one decision, none, signed out, a failed load', () => {
        expect(switchLine('Walt', { decisions: 3 })).toBe('Walt is on the picture. Briefed from the production book (3 decisions) and your director sheet.');
        expect(switchLine('Walt', { decisions: 1 })).toBe('Walt is on the picture. Briefed from the production book (1 decision) and your director sheet.');
        expect(switchLine('Walt', { decisions: 0 })).toBe('Walt is on the picture. Briefed from your director sheet.');
        expect(switchLine('Walt', { decisions: null, signedOut: true })).toBe('Walt is on the picture. Not briefed: sign in to keep notes.');
        expect(switchLine('Walt', { decisions: null, problem: 'no network' })).toBe('Walt is on the picture. Not briefed: the notebooks could not be opened (no network).');
    });

    it('shows the REAL count of this project\'s production book, once, as an app line (never sent to the model)', async () => {
        account({ tier: 'pro' });
        row({ notebook: 'production', projectId: 'p1', text: 'Coo is a pigeon, never a dove' });
        row({ notebook: 'production', projectId: 'p1', text: 'Shot on 16mm' });
        row({ notebook: 'production', projectId: 'p2', text: 'another film' });
        row({ notebook: 'production', projectId: 'p1', text: 'archived', archivedAt: '2026-11-05T00:00:00Z' });
        await switchADPersonality('walt');
        expect(appLines()).toEqual(['Walt is on the picture. Briefed from the production book (2 decisions) and your director sheet.']);
        const t = useADConversationStore.getState().turns.at(-1)!;
        expect(t.step).toBeTruthy();   // a step: use-assistant-director sends turns.filter(t => !t.step)
        useProjectStore.setState({ project: { id: 'p9', name: 'Empty' } as never });
        await switchADPersonality('dani');
        expect(appLines().at(-1)).toBe('Dani is on the picture. Briefed from your director sheet.');
    });

    it('the conversation stays: the old turns are untouched by a switch', async () => {
        account({ tier: 'pro' });
        useADConversationStore.setState({ turns: [{ role: 'user', content: 'quick drafts please' }, { role: 'assistant', content: 'Sure.' }] } as never);
        await switchADPersonality('margaux');
        const turns = useADConversationStore.getState().turns;
        expect(turns.slice(0, 2).map((t) => t.content)).toEqual(['quick drafts please', 'Sure.']);
        expect(turns).toHaveLength(3);
    });

    it('after Pyotr → Margaux the notebooks sent hold Margaux\'s notes + director sheet + production book, NOT Pyotr\'s', async () => {
        account({ tier: 'pro' });
        row({ notebook: 'director', text: 'quick drafts first' });
        row({ notebook: 'production', projectId: 'p1', text: 'Coo is a pigeon, never a dove' });
        row({ notebook: 'personality', personaId: 'pyotr', text: 'PYOTR-OWN-TAKE' });
        row({ notebook: 'personality', personaId: 'margaux', text: 'MARGAUX-OWN-TAKE' });
        const before = await notebookBlockFor({ projectId: 'p1', personaId: activeCharacterId(), personaName: 'Pyotr' });
        expect(before.block).toContain('PYOTR-OWN-TAKE');
        await switchADPersonality('margaux');
        // exactly what use-assistant-director sends for the next reply
        const { block } = await notebookBlockFor({ projectId: 'p1', personaId: activeCharacterId(), personaName: useADSettingsStore.getState().name });
        expect(block).toContain('MARGAUX-OWN-TAKE');
        expect(block).toContain('quick drafts first');
        expect(block).toContain('Coo is a pigeon, never a dove');
        expect(block).not.toContain('PYOTR-OWN-TAKE');
        expect(useADSettingsStore.getState().personalityNotes).toBe(P.margaux.notes);
        // Pyotr's own notes stay saved and untouched.
        expect(cloud.rows.find((r) => r.text === 'PYOTR-OWN-TAKE')).toMatchObject({ archivedAt: null, personaId: 'pyotr' });
    });
});

describe('the header picker', () => {
    it('lists the 4 personalities with taglines + Plain AD + a divider + Edit personalities…', () => {
        const rows = personaRows('pyotr', () => false);
        expect(rows.map((r) => r.id)).toEqual(['pyotr', 'walt', 'dani', 'margaux', PLAIN_AD_ID]);
        const html = renderToStaticMarkup(createElement(ADPersonaMenuList, { rows, onPick: () => {}, onEdit: () => {} }));
        for (const p of AD_PERSONA_PRESETS) {
            expect(html).toContain(`data-persona="${p.id}"`);
            expect(html).toContain(p.tagline.replace(/&/g, '&amp;'));
        }
        expect(html).toContain('Plain AD (no personality)');
        expect(html).toContain('role="separator"');
        expect(html).toContain('Edit personalities…');
        expect(html).not.toContain('>Pro<');
    });

    it('picking a row calls the shared switch (applyADPersonaPreset behind it)', async () => {
        account({ tier: 'pro' });
        let picked = '';
        const el = ADPersonaMenuList({ rows: personaRows('pyotr', () => false), onPick: (id) => { picked = id; }, onEdit: () => {} });
        const kids = (el.props.children as unknown[]).flat() as { props: { onClick: () => void; 'data-persona': string } }[];
        kids.find((k) => k?.props?.['data-persona'] === 'margaux')!.props.onClick();
        expect(picked).toBe('margaux');
        await pickPersonaFromHeader(picked);
        expect(useADSettingsStore.getState().personalityNotes).toBe(P.margaux.notes);
    });

    it('Free: the other personalities carry a small "Pro" word; the pick and Plain do not', () => {
        account({ savedPick: 'pyotr' });
        const rows = personaRows(currentPersonalityId(), personaLocked);
        expect(rows.filter((r) => r.locked).map((r) => r.id)).toEqual(['walt', 'dani', 'margaux']);
        const html = renderToStaticMarkup(createElement(ADPersonaMenuList, { rows, onPick: () => {}, onEdit: () => {} }));
        expect(html.match(/data-testid="persona-pro"/g)).toHaveLength(3);
    });

    it('the header NAME is the button (no new icon)', () => {
        const html = renderToStaticMarkup(createElement(ADPersonaHeaderButton, { name: 'Pyotr' }));
        expect(html).toMatch(/<button[^>]*class="ad-head-persona"/);
        expect(html).toContain('<span class="ad-head-name">Pyotr</span>');
        expect(html).toContain('· Assistant Director');
        expect(html).not.toContain('<svg');
    });

    it('Settings → AD shows the same "Pro" word on Free', () => {
        account({ savedPick: 'pyotr' });
        const html = renderToStaticMarkup(createElement(ADSettingsTab));
        expect(html.match(/data-testid="persona-pro"/g)).toHaveLength(3);
        account({ tier: 'pro', savedPick: 'pyotr' });
        expect(renderToStaticMarkup(createElement(ADSettingsTab))).not.toContain('data-testid="persona-pro"');
    });
});

describe('misfile fix: the notebook tools say where each kind of note goes', () => {
    const d = (k: string) => AD_NOTEBOOK_TOOLS.find((t) => t.key === k)!.description;
    it("the director's way of working → the director sheet; the project → the production book; own notes = only own take", () => {
        expect(d('proposeForDirectorSheet')).toMatch(/DIRECTOR's way of working/);
        expect(d('proposeForDirectorSheet')).toContain('quick drafts first');
        expect(d('proposeForDirectorSheet')).toMatch(/every AD personality/);
        expect(d('rememberInProductionBook')).toMatch(/THIS project/);
        expect(d('rememberInProductionBook')).toMatch(/every AD personality reads it after a switch/);
        expect(d('rememberInMyNotes')).toMatch(/ONLY for your own take or your own style/);
        expect(d('rememberInMyNotes')).toMatch(/NEVER for the director's way of working[^.]*proposeForDirectorSheet/);
        expect(d('rememberInMyNotes')).toMatch(/NEVER for facts about this project: rememberInProductionBook/);
        expect(d('rememberInMyNotes')).not.toMatch(/how to work with this director/);
    });
});
