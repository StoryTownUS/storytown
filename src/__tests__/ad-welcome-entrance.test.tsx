/* AD-W1 · the welcome entrance on an empty project: Storyi artwork, "Welcome. What are we making today?",
   two doors (Start writing / Start generating), one plain line, composer always there. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
// The AD stores persist to localStorage; give the node test run an in-memory one before they load.
vi.hoisted(() => {
    const m = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
        removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(), key: () => null, length: 0,
    };
});
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { ADWelcome } from '@/components/assistant-director/ADWelcome';
import {
    adWelcomeShows, isProjectEmptyForWelcome, welcomeFadeSeconds, startWriting, startGenerating,
    looksLikePastedDocument, WELCOME_ART_SRC,
} from '@/components/assistant-director/ad-welcome';
import { goToStage } from '@/components/AppHeader';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';

const ROOT = join(__dirname, '..', '..');
const overlaySrc = readFileSync(join(ROOT, 'src/components/assistant-director/AssistantDirectorOverlay.tsx'), 'utf8');
const headerSrc = readFileSync(join(ROOT, 'src/components/AppHeader.tsx'), 'utf8');

const WRITE_SUB = 'Start with the story: write, shape it, plan every shot. The full road from idea to film.';
const GEN_SUB = 'Jump straight in. Make pictures, video and sound from nothing, or from your own files.';
const LINE = 'Have an idea, a script or notes? Just type it or share it below.';

function fakeRouter() { const pushed: string[] = []; return { pushed, push: (h: string) => { pushed.push(h); } }; }

describe('AD-W1 welcome — what it shows', () => {
    const html = renderToStaticMarkup(<ADWelcome onWrite={() => {}} onGenerate={() => {}} />)
        .replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

    it('empty project shows the welcome with the artwork, the question and both doors (exact words)', () => {
        expect(html).toContain(`src="${WELCOME_ART_SRC}"`);
        expect(WELCOME_ART_SRC).toBe('/brand/storyi-welcome.png');
        expect(html).toContain('alt="Storyi"');
        expect(html).toContain('Welcome. What are we making today?');
        expect(html).toContain('Start writing');
        expect(html).toContain(WRITE_SUB);
        expect(html).toContain('Start generating');
        expect(html).toContain(GEN_SUB);
        expect(html).toContain(LINE);
    });

    it('the plain line has no links, and only the two doors are buttons', () => {
        expect(html).not.toMatch(/<a[\s>]/);
        expect((html.match(/<button/g) ?? []).length).toBe(2);
    });

    it('the old three doors are gone (material / idea buttons and their words)', () => {
        expect(overlaySrc).not.toMatch(/doorMaterial|doorIdea/);
        expect(overlaySrc).not.toContain('Where are you starting from?');
        expect(overlaySrc).not.toContain('I&apos;ve got material');
    });

    it('the artwork file exists (one image, drop-in swap) and is ≤1200 px wide', () => {
        const png = readFileSync(join(ROOT, 'public', WELCOME_ART_SRC));
        expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
        expect(png.readUInt32BE(16)).toBeLessThanOrEqual(1200);
    });
});

describe('AD-W1 welcome — when it shows', () => {
    it('empty project + a key + the doors posture → welcome', () => {
        expect(adWelcomeShows({ hasBrain: true, overlayMode: 'doors', projectEmpty: true })).toBe(true);
    });
    it('no AI key → the key message instead (the welcome never shows)', () => {
        expect(adWelcomeShows({ hasBrain: false, overlayMode: 'doors', projectEmpty: true })).toBe(false);
        // the key message is still the same words, and it renders before the welcome is even considered
        expect(overlaySrc).toContain('I need an AI key to work.');
        expect(overlaySrc).toMatch(/hasBrain[^\n]*overlayMode[^\n]*projectEmpty|adWelcomeShows\(\{ hasBrain/);
    });
    it('non-empty project → no welcome', () => {
        expect(adWelcomeShows({ hasBrain: true, overlayMode: 'doors', projectEmpty: false })).toBe(false);
        expect(isProjectEmptyForWelcome({ concepts: [], scenes: [] })).toBe(true);
        expect(isProjectEmptyForWelcome(null)).toBe(true);
        expect(isProjectEmptyForWelcome({ concepts: [{}], scenes: [] })).toBe(false);
        expect(isProjectEmptyForWelcome({ concepts: [], scenes: [{}] })).toBe(false);
    });
    it('the chat posture → no welcome', () => {
        expect(adWelcomeShows({ hasBrain: true, overlayMode: 'converse', projectEmpty: true })).toBe(false);
    });
});

describe('AD-W1 welcome — typing fades it', () => {
    it('typing (or attaching) leaves the welcome posture', () => {
        // composer onChange and the file drop both switch to the chat posture
        expect(overlaySrc).toMatch(/onChange=\{\(e\) => \{[\s\S]{0,200}setOverlayMode\('converse'\)/);
        expect(overlaySrc).toMatch(/handleFile = useCallback\(async[\s\S]{0,200}setOverlayMode\('converse'\)/);
    });
    it('the welcome fades out over ~0.6 s, instantly when the system asks for reduced motion', () => {
        expect(welcomeFadeSeconds(false)).toBe(0.6);
        expect(welcomeFadeSeconds(true)).toBe(0);
        expect(overlaySrc).toContain('useReducedMotion');
        expect(overlaySrc).toMatch(/welcomeFadeSeconds\(/);
    });
    it('a pasted script or notes goes down the same read-the-document road as a dropped file', () => {
        expect(looksLikePastedDocument('hi there')).toBe(false);
        expect(looksLikePastedDocument('one line\ntwo')).toBe(false);
        const script = 'INT. DINER - NIGHT\n\nMARA sits alone.\n\nMARA\nYou came back.\n\nJOE\nI never left, not really. ' + 'x'.repeat(200);
        expect(looksLikePastedDocument(script)).toBe(true);
        expect(overlaySrc).toMatch(/onPaste=/);
        expect(overlaySrc).toMatch(/routeDocumentText\(/);
    });
});

describe('AD-W1 welcome — the two doors', () => {
    beforeEach(() => {
        useADSettingsStore.setState({ adDocked: false });
        useADConversationStore.setState({ overlayOpen: true, overlayMode: 'doors', cleanThinking: true });
    });

    it('Start writing → the Writer\'s room (the Write tab\'s own function) + the AD docked at the side', () => {
        const r = fakeRouter();
        startWriting(r);
        expect(r.pushed).toEqual(['/develop?tab=write']);
        expect(useADSettingsStore.getState().adDocked).toBe(true);
        const c = useADConversationStore.getState();
        expect(c.overlayOpen).toBe(true);
        expect(c.overlayMode).toBe('converse');
        expect(c.cleanThinking).toBe(false); // the page is not left dimmed behind the docked AD
    });

    it('Start generating → Muybridge (the Muybridge tab\'s own function) + the AD docked at the side', () => {
        const r = fakeRouter();
        startGenerating(r);
        expect(r.pushed).toEqual(['/muybridge']);
        expect(useADSettingsStore.getState().adDocked).toBe(true);
        expect(useADConversationStore.getState().overlayMode).toBe('converse');
    });

    it('no copies: the doors and the header tabs share goToStage', () => {
        const r = fakeRouter();
        expect(goToStage(r, 'write')).toBe(true);
        expect(goToStage(r, 'muybridge')).toBe(true);
        expect(goToStage(r, 'visualize')).toBe(false); // a menu tab, no page of its own
        expect(r.pushed).toEqual(['/develop?tab=write', '/muybridge']);
        expect(headerSrc).toMatch(/goToStage\(stageRouter, stage\.id\)/);
        const welcomeSrc = readFileSync(join(ROOT, 'src/components/assistant-director/ad-welcome.ts'), 'utf8');
        expect(welcomeSrc).not.toMatch(/\/develop\?tab=write|['"]\/muybridge['"]/);
        expect(overlaySrc).not.toMatch(/router\.push\('\/develop\?tab=write'\)/);
    });
});
