// @vitest-environment jsdom
/* @mentions of Story Bible entries in Muybridge prompts (owner 2026-11-09: "same as the Storyboard").
   - ONE resolver (lib/bible-mentions) built on the Storyboard's scanner (shot-ref-resolver mentionNames/mentionMatchesName)
   - picks resolve by id (rename-safe); a removed entry is a plain warning, never a silent drop; the AD's bare "@Sal" = same function
   - ONE @ list (BibleMentions useMentionMenu): ↑/↓ + Enter picks, Esc closes ONLY the list (never reaches the canvas)
   - the Storyboard shot card uses that same list (behaviour unchanged: Enter with the list closed still saves)
   - Muybridge boxes: thumbnails, "sends" strip before spending; the runs read the SAME function. NO paid calls. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async (keys: string[]) => new Map(keys.map(k => [k, `https://pics.test/${k}.png`])),
    resolveMediaUrl: async (k: string) => `https://pics.test/${k}.png`,
    getCachedMediaUrl: () => undefined,
}));
vi.mock('@/lib/image-utils', () => ({ imageUrlToDataUrlForApi: async (u: string) => `data:image/png;base64,${btoa(u)}` }));
const toastWarn = vi.fn();
vi.mock('@/hooks/use-app-toast', () => ({ appToast: { error: vi.fn(), info: vi.fn(), warning: (...a: unknown[]) => toastWarn(...a), success: vi.fn() } }));

import { useProjectStore } from '@/stores/project-store';
import type { BibleEntity, ShotRow } from '@/lib/schema';
import { mentionsIn, mentionWords, keepLinks, mentionReferenceImages, missingWarning } from '@/lib/bible-mentions';
import { parseAndBindMentions } from '@/lib/shot-ref-resolver';
import { useBibleMentionBox, useMentionMenu, type MentionItem } from '@/components/BibleMentions';
import ShotCardName from '@/components/vpb/ShotCardName';
import { segmentWords } from '@/components/vpb/ltx/use-segment-runner';
import { runModifier } from '@/components/vpb/run-modifier';
import type { MentionLink } from '@/lib/bible-mentions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ent = (id: string, type: BibleEntity['type'], name: string, extra: Partial<BibleEntity> = {}): BibleEntity =>
    ({ id, type, name, description: '', shotIds: [], source: 'user', createdAt: 0, updatedAt: 0, ...extra } as BibleEntity);
const SAL = ent('e-sal', 'character', 'Sal', { physicalDescription: 'old man, grey beard', media: { imageRef: 'bible-img:p1:e-sal' } as never });
const DINER = ent('e-diner', 'location', 'Diner', { description: 'chrome counter, neon', media: { imageRef: 'bible-img:p1:e-diner' } as never });
const HAT = ent('e-hat', 'object', 'Hat');
function setBible(list: BibleEntity[]) {
    useProjectStore.setState({ project: { id: 'p1', name: 'Film', bibleEntities: list, concepts: [], selectedConceptId: null, binAssets: [], scenes: [], shotRows: [] } as never });
}

let root: Root | null = null; let host: HTMLDivElement;
function mount(el: React.ReactElement) { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => { root!.render(el); }); }
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    act(() => {
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
        el.setSelectionRange(value.length, value.length);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); });
const menuItems = () => [...document.querySelectorAll('.bm-menu .bm-item')] as HTMLButtonElement[];

beforeEach(() => { setBible([SAL, DINER, HAT]); toastWarn.mockReset(); });
afterEach(() => { if (root) act(() => root!.unmount()); root = null; document.body.innerHTML = ''; });

describe('lib/bible-mentions — the ONE resolver', () => {
    it('a pick resolves by id, so renaming the entry keeps it', () => {
        const links: MentionLink[] = [{ id: 'e-sal', text: 'Sal' }];
        setBible([{ ...SAL, name: 'Salvatore' }, DINER]);
        const r = mentionsIn('@Sal walks into the @Diner', links, useProjectStore.getState().project!.bibleEntities);
        expect(r.found.map(f => f.entity.id)).toEqual(['e-sal', 'e-diner']);
        expect(r.missing).toEqual([]);
        // the words carry the CURRENT name + look
        expect(mentionWords('@Sal walks in', links, useProjectStore.getState().project!.bibleEntities)).toBe('Salvatore (old man, grey beard) walks in');
    });

    it('a removed entry is a plain warning, never a silent drop', () => {
        setBible([DINER]);
        const r = mentionsIn('@Sal at the @Diner', [{ id: 'e-sal', text: 'Sal' }], [DINER]);
        expect(r.found.map(f => f.entity.id)).toEqual(['e-diner']);
        expect(r.missing).toEqual(['Sal']);
        expect(missingWarning('Sal')).toMatch(/not in the Story Bible.*nothing is sent/);
        // a bare name that names nothing (the AD's words, a typo) too
        expect(mentionsIn('@Bob waves', undefined, [DINER]).missing).toEqual(['bob']);
    });

    it("the AD's bare \"@Sal\" resolves by name through the Storyboard's own scanner", () => {
        const all = [SAL, DINER, HAT];
        expect(mentionsIn('Close on @Sal, holding the @Hat', undefined, all).found.map(f => f.entity.id)).toEqual(['e-sal', 'e-hat']);
        // the Storyboard's parseAndBindMentions still binds the same entries (shared mentionNames / mentionMatchesName)
        const shot = { subjectDescription: '@Sal in the @Diner', characterIds: [], propIds: [] } as unknown as ShotRow;
        expect(parseAndBindMentions(shot, all)).toEqual({ characterIds: ['e-sal'], locationId: 'e-diner', propIds: undefined });
    });

    it('words: name only for spoken words; stray @ dropped; "@1" (Image tool references) untouched; links pruned with the words', () => {
        expect(mentionWords('Hello @Sal', undefined, [SAL], false)).toBe('Hello Sal');
        expect(mentionWords('@Sal meets @Sal', undefined, [SAL])).toBe('Sal (old man, grey beard) meets Sal');
        expect(mentionWords('use @1 with @nobody', undefined, [SAL])).toBe('use @1 with nobody');
        expect(keepLinks('just words', [{ id: 'e-sal', text: 'Sal' }])).toEqual([]);
    });

    it('mentionReferenceImages: the entry\'s SAVED picture (bibleReferenceOf, by MediaKey) + warnings for no picture / removed', async () => {
        const m = await mentionReferenceImages('@Sal holds the @Hat near @Ghost');
        expect(m.refs.map(r => [r.entityId, r.label])).toEqual([['e-sal', 'Sal']]);
        expect(m.refs[0].dataUrl).toContain('data:image/png;base64,');
        expect(m.words).toBe('Sal (old man, grey beard) holds the Hat near Ghost');
        expect(m.warnings.join(' ')).toMatch(/Hat has no saved picture yet/);
        expect(m.warnings.join(' ')).toMatch(/"@ghost" is not in the Story Bible/);
    });
});

describe('wardrobe comes with the character (ONE function for pictures AND video)', () => {
    it('words always carry the wardrobe; pictures = character picture FIRST, then the wardrobe picture', async () => {
        setBible([{ ...SAL, wardrobe: 'blue wool coat', media: { imageRef: 'bible-img:p1:e-sal', wardrobeRef: 'bible-wardrobe:p1:e-sal' } as never }, DINER]);
        const m = await mentionReferenceImages('@Sal sits in the @Diner', [{ id: 'e-sal', text: 'Sal' }]);
        expect(m.words).toBe('Sal (old man, grey beard; wearing blue wool coat) sits in the Diner (chrome counter, neon)');
        expect(m.refs.map(r => [r.entityId, r.role, r.label])).toEqual([
            ['e-sal', 'picture', 'Sal'], ['e-sal', 'wardrobe', 'Sal — wardrobe'], ['e-diner', 'picture', 'Diner'],
        ]);
        expect(m.refs[1].dataUrl).toContain(btoa('https://pics.test/bible-wardrobe:p1:e-sal.png'));
        // wardrobe is NOT its own @ entry — the same words without a picture still say what Sal wears
        expect(mentionWords('@Sal', undefined, useProjectStore.getState().project!.bibleEntities)).toContain('wearing blue wool coat');
    });
});

describe('the ONE @ list (useMentionMenu)', () => {
    const ITEMS: MentionItem[] = [
        { key: 'a', type: 'character', label: 'Sal' },
        { key: 'b', type: 'character', label: 'Sally' },
        { key: 'c', type: 'location', label: 'Diner' },
    ];
    /** Wired exactly as VpbShotCard wires it around ShotCardName. */
    function StoryboardName({ onCommit, onCancel, onPick }: { onCommit: (v: string) => void; onCancel: () => void; onPick: (i: MentionItem) => void }) {
        const [v, setV] = React.useState('');
        const m = useMentionMenu({ items: ITEMS, value: v, setValue: setV, onPick });
        return <>
            {m.menu}
            <ShotCardName value={v} onChange={(e) => { setV(e.target.value); m.track(e.target); }} onCommit={() => onCommit(v)} onCancel={onCancel}
                onKeyDown={(e) => { if (m.onKeyDown(e)) return; }} />
        </>;
    }

    it('the Storyboard name: @ opens the list, ↓ + Enter picks (no save), Esc closes ONLY the list, Enter then saves as before', () => {
        const onCommit = vi.fn(); const onCancel = vi.fn(); const onPick = vi.fn();
        const docKeys = vi.fn(); document.addEventListener('keydown', docKeys);
        mount(<StoryboardName onCommit={onCommit} onCancel={onCancel} onPick={onPick} />);
        act(() => (host.querySelector('.vpb-shot-name') as HTMLButtonElement).click());
        const input = host.querySelector('input') as HTMLInputElement;
        type(input, 'Close on @Sa');
        expect(menuItems().map(b => b.textContent)).toEqual(['👤Salcharacter', '👤Sallycharacter']);
        key(input, 'ArrowDown');
        key(input, 'Enter');
        expect(input.value).toBe('Close on @Sally ');
        expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ label: 'Sally' }), 'Close on @Sally ');
        expect(onCommit).not.toHaveBeenCalled();
        type(input, 'Close on @Sally at the @Di');
        expect(menuItems()).toHaveLength(1);
        key(input, 'Escape');
        expect(menuItems()).toHaveLength(0);
        expect(onCancel).not.toHaveBeenCalled();          // the list closed, the field stays
        expect(docKeys).not.toHaveBeenCalled();           // nothing reached the canvas / timeline
        act(() => { input.focus(); });
        key(input, 'Enter');
        act(() => { input.blur(); });
        expect(onCommit).toHaveBeenCalledWith('Close on @Sally at the @Di');
        document.removeEventListener('keydown', docKeys);
    });

    it('the Storyboard shot card uses the shared list (no private copy left)', () => {
        const src = readFileSync(join(__dirname, '../components/vpb/VpbShotCard.tsx'), 'utf8');
        expect(src).toContain("import { useMentionMenu } from '@/components/BibleMentions'");
        expect(src).toContain('{mention.menu}');
        expect(src).not.toContain('mentionStartPosRef');
        expect(src).not.toContain('filteredAssets');
    });
});

describe('a Muybridge prompt box (useBibleMentionBox)', () => {
    function Box({ initialLinks = [] as MentionLink[], onLinks = (_: MentionLink[]) => {} }) {
        const [v, setV] = React.useState('');
        const [links, setLinks] = React.useState<MentionLink[]>(initialLinks);
        const b = useBibleMentionBox({ value: v, setValue: setV, links, setLinks: (l) => { setLinks(l); onLinks(l); }, note: 'sent as reference pictures' });
        return <div onKeyDown={() => { throw new Error('key reached the card'); }}>
            <textarea value={v} onChange={b.onChange} onKeyDown={b.onKeyDown} />
            {b.menu}{b.sends}
        </div>;
    }

    it('lists characters · locations · props by id with their picture; a click picks and saves the id; the strip shows what is sent', async () => {
        const onLinks = vi.fn();
        mount(<Box onLinks={onLinks} />);
        await flush();
        const ta = host.querySelector('textarea')!;
        type(ta, '@');
        expect(menuItems().map(b => b.querySelector('.bm-name')!.textContent)).toEqual(['Sal', 'Diner', 'Hat']);
        expect(menuItems().map(b => b.querySelector('.bm-kind')!.textContent)).toEqual(['character', 'location', 'prop']);
        expect((menuItems()[0].querySelector('img') as HTMLImageElement).src).toBe('https://pics.test/bible-img:p1:e-sal.png');
        act(() => { menuItems()[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); });
        expect(ta.value).toBe('@Diner ');
        expect(onLinks).toHaveBeenLastCalledWith([{ id: 'e-diner', text: 'Diner' }]);
        const strip = host.querySelector('[data-testid="bible-mention-sends"]')!;
        expect(strip.textContent).toContain('Story Bible — sent as reference pictures:');
        expect(strip.textContent).toContain('Diner');
    });

    it('Esc closes the list only — the key never reaches the card or the canvas', async () => {
        const docKeys = vi.fn(); document.addEventListener('keydown', docKeys);
        mount(<Box />);
        const ta = host.querySelector('textarea')!;
        type(ta, 'a @S');
        expect(menuItems()).toHaveLength(1);
        key(ta, 'Escape');                                 // the wrapper's onKeyDown would throw if it got it
        expect(menuItems()).toHaveLength(0);
        expect(docKeys).not.toHaveBeenCalled();
        document.removeEventListener('keydown', docKeys);
    });

    it('renamed entry keeps resolving by id; a removed one shows the plain warning', async () => {
        mount(<Box initialLinks={[{ id: 'e-sal', text: 'Sal' }]} />);
        const ta = host.querySelector('textarea')!;
        type(ta, '@Sal at the counter');
        act(() => { setBible([{ ...SAL, name: 'Salvatore' }, DINER]); });
        expect(host.querySelector('.bm-chip')!.textContent).toContain('Salvatore');
        act(() => { setBible([DINER]); });
        expect(host.querySelector('.bm-sends__warn')!.textContent).toBe(missingWarning('Sal'));
    });
});

describe('the runs read the SAME function', () => {
    it("a shot's prompt (use-segment-runner segmentWords): picks by id → name + look; spoken words → name; removed → loud", async () => {
        setBible([{ ...SAL, name: 'Salvatore' }]);
        const { useToastStore } = await import('@/stores/toast-store');
        const show = vi.spyOn(useToastStore.getState(), 'showToast');
        expect(segmentWords({ prompt: '@Sal sits. ', mentions: [{ id: 'e-sal', text: 'Sal' }] }, true)).toBe('Salvatore (old man, grey beard) sits.');
        expect(segmentWords({ prompt: 'Hi @Sal', mentions: [{ id: 'e-sal', text: 'Sal' }] }, false)).toBe('Hi Salvatore');
        setBible([]);
        expect(segmentWords({ prompt: '@Sal sits', mentions: [{ id: 'e-sal', text: 'Sal' }] }, true)).toBe('Sal sits');
        expect(show).toHaveBeenCalledWith(missingWarning('Sal'), 'warning');
    });

    it('the Edit tool card (run-modifier) sends the entry picture as a reference + the resolved words — fetch stubbed, no paid call', async () => {
        const bodies: Array<Record<string, unknown>> = [];
        const realFetch = globalThis.fetch;
        globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body ?? '{}')));
            return new Response(JSON.stringify({ outputUrl: 'https://out.test/x.png' }), { status: 200 });
        }) as unknown as typeof fetch;
        vi.doMock('@/lib/image-utils', () => ({
            imageUrlToDataUrlForApi: async (u: string) => `data:image/png;base64,${btoa(u)}`,
            ensureDataUrl: (s: string) => s,
        }));
        // jsdom has no image decoding / 2D canvas: the full-frame mask is built from a stub
        const RealImage = globalThis.Image;
        globalThis.Image = class { onload?: () => void; naturalWidth = 8; naturalHeight = 8; set src(_: string) { setTimeout(() => this.onload?.(), 0); } } as unknown as typeof Image;
        const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: () => {}, fillStyle: '' } as never);
        const toUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,MASK');
        try {
            const tool = { key: 'edit', runState: 'byok', label: 'Edit' } as never;
            await runModifier(tool, { imageUrl: 'data:image/png;base64,AAAA', sourceMediaKey: 'k' }, { prompt: 'give @Sal a red scarf' });
            const req = bodies.find(b => b.request)?.request as Record<string, unknown> | undefined;
            expect(req?.prompt).toBe('give Sal (old man, grey beard) a red scarf');
            expect((req?.allReferenceImages as Array<{ label: string }>).map(r => r.label)).toEqual(['Sal']);
        } finally {
            globalThis.fetch = realFetch;
            globalThis.Image = RealImage; ctx.mockRestore(); toUrl.mockRestore();
            vi.doUnmock('@/lib/image-utils');
        }
    });

    it('the AD generateImage reads the same resolver (source contract)', () => {
        const src = readFileSync(join(__dirname, '../lib/assistant-director/ad-media.ts'), 'utf8');
        expect(src).toContain('mentionReferenceImages(clean)');
        expect(src).toContain('prompt: mentioned.words');
    });
});
