// @vitest-environment jsdom
/* AD-F13 · the welcome on an empty project the AD made. ★3 live: "make a new empty project called Star3 Empty"
   → createProject made it, the project is empty, but no welcome (not even after a reload). Cause: the AD's own
   reply ("Made and opened Star3 Empty.") lands in the NEW project's chat (AD-F6 switches the chat first), so
   `chatHasMessages` said "this project has a chat" and AD-F5 kept the welcome off, and the turn is saved.
   Rule now (ONE copy: `chatBlocksWelcome`): only the director's own words in this project, a carried document,
   a waiting OK card, the AD at work, or something to look at / answer keep the welcome off. The AD's plain reply
   does not, and it stays readable INSIDE the welcome (`welcomeReplyLine`). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { startNewProject } from '@/lib/project-open';
import { useProjectStore } from '@/stores/project-store';
import {
    useADConversationStore, isProjectEmptyForWelcome, chatHasMessages, chatBlocksWelcome, welcomeReplyLine,
    DOCUMENT_NOTE_LEAD, type ADTurn,
} from '@/stores/ad-conversation-store';
import { documentNote } from '@/lib/assistant-director/ad-loop';
import { adWelcomeShows, chatBlocksWelcome as fromWelcome } from '@/components/assistant-director/ad-welcome';
import { ADWelcome } from '@/components/assistant-director/ADWelcome';

const ROOT = join(__dirname, '..', '..');
const overlaySrc = readFileSync(join(ROOT, 'src/components/assistant-director/AssistantDirectorOverlay.tsx'), 'utf8');

const MADE: ADTurn = { role: 'assistant', content: '', action: { message: 'Made and opened Star3 Empty.', ok: true } };
const SAID: ADTurn = { role: 'assistant', content: 'Made **Star3 Empty**. It is empty and open.\nWhat are we making?' };
const STEP: ADTurn = { role: 'assistant', content: '', step: 'Made a new project' };
const NOTE: ADTurn = { role: 'user', hidden: true, content: '[studio] createProject done' };

/** What the overlay decides, from the live store (the same inputs it reads). */
function welcomeNow(hasBrain = true): boolean {
    const c = useADConversationStore.getState();
    return c.overlayOpen && adWelcomeShows({
        hasBrain, overlayMode: c.overlayMode,
        projectEmpty: isProjectEmptyForWelcome(useProjectStore.getState().project),
        hasChat: chatBlocksWelcome(c.turns, { pending: !!c.pending, busy: c.busy, streaming: !!c.streaming }),
    });
}

beforeEach(() => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Current Film');
    useADConversationStore.setState({
        suppressAutoOpen: true, overlayOpen: false, overlayMode: 'converse', welcomedProjectId: null,
        pending: null, busy: false, streaming: '',
    });
});

describe('AD-F13 · the cause, confirmed', () => {
    it('the AD\'s own "made it" reply alone made chatHasMessages true → AD-F5 hid the welcome', () => {
        expect(chatHasMessages([MADE, NOTE, SAID])).toBe(true); // the old rule (kept for what it says)
        expect(chatBlocksWelcome([MADE, NOTE, SAID])).toBe(false); // the welcome rule
    });
});

describe('AD-F13 · an empty project the AD made opens with the welcome', () => {
    it('createProject → the AD\'s reply lands in the new chat → the welcome still shows, live and after a reload', async () => {
        await startNewProject('Star3 Empty');
        const c = useADConversationStore.getState();
        // the rest of the AD's move, in the NEW project's chat (AD-F6)
        for (const t of [STEP, NOTE, MADE, SAID]) c.addTurn(t);
        expect(welcomeNow()).toBe(true);
        // reload: the chat is saved, the session marker is not
        const id = useProjectStore.getState().project!.id;
        expect(useADConversationStore.getState().byProject[id]?.length).toBe(4);
        useADConversationStore.setState({ welcomedProjectId: null, overlayOpen: false, overlayMode: 'converse' });
        expect(useADConversationStore.getState().welcomeEmptyProject(useProjectStore.getState().project)).toBe(true);
        expect(welcomeNow()).toBe(true);
    });

    it('the AD\'s last reply is one plain line inside the welcome (never hidden behind it)', () => {
        expect(welcomeReplyLine([STEP, MADE, NOTE])).toBe('Made and opened Star3 Empty.');
        expect(welcomeReplyLine([MADE, SAID, NOTE])).toBe('Made Star3 Empty. It is empty and open. What are we making?');
        expect(welcomeReplyLine([NOTE, STEP])).toBeNull();
        const html = renderToStaticMarkup(
            <ADWelcome onWrite={() => {}} onGenerate={() => {}} replyLine={welcomeReplyLine([MADE, SAID])} />,
        );
        expect(html).toContain('Welcome. What are we making today?');
        expect(html).toContain('Made Star3 Empty. It is empty and open. What are we making?');
        expect(html.indexOf('What are we making today?')).toBeLessThan(html.indexOf('Made Star3 Empty.'));
        expect(html.indexOf('Made Star3 Empty.')).toBeLessThan(html.indexOf('Start writing'));
        // no reply → no extra line (the welcome is exactly as before)
        expect(renderToStaticMarkup(<ADWelcome onWrite={() => {}} onGenerate={() => {}} />)).not.toContain('ad-welcome-reply');
    });

    it('the overlay feeds the welcome its reply line and the ONE rule', () => {
        expect(overlaySrc).toMatch(/const hasChat = chatBlocksWelcome\(turns, \{ pending: !!pending, busy, streaming: !!streaming \}\)/);
        expect(overlaySrc).toMatch(/replyLine=\{welcomeLine\}/);
        expect(fromWelcome).toBe(chatBlocksWelcome);
    });
});

describe('AD-F13 · AD-F5 kept: the welcome never covers what the director must read or answer', () => {
    const base = { hasBrain: true, overlayMode: 'doors' as const, projectEmpty: true };
    const shows = (turns: ADTurn[], live?: Parameters<typeof chatBlocksWelcome>[1], over = {}) =>
        adWelcomeShows({ ...base, ...over, hasChat: chatBlocksWelcome(turns, live) });

    it('empty project + only the AD\'s "made project" reply → welcome', () => {
        expect(shows([STEP, NOTE, MADE])).toBe(true);
    });
    it('a director turn → no welcome', () => {
        expect(shows([MADE, { role: 'user', content: 'Thanks. Now a western.' }])).toBe(false);
    });
    it('a pending OK card → no welcome; the AD at work → no welcome', () => {
        expect(shows([MADE], { pending: true })).toBe(false);
        expect(shows([MADE], { busy: true })).toBe(false);
        expect(shows([MADE], { streaming: true })).toBe(false);
    });
    it('a carried pasted script / dropped document → no welcome', () => {
        expect(shows([{ role: 'user', content: '📄 Pasted text' }, { role: 'user', hidden: true, content: '[studio] document' }, MADE])).toBe(false);
        // a carried hidden document note alone (no visible line) still counts — the note the loop really writes
        const note = documentNote('x.fountain', 'INT. ROOM - DAY');
        expect(note.startsWith(DOCUMENT_NOTE_LEAD)).toBe(true);
        expect(shows([{ role: 'user', hidden: true, content: note }, MADE])).toBe(false);
    });
    it('a picture / clip / sound or a question to answer in the chat → no welcome', () => {
        expect(shows([{ ...MADE, image: { url: '', mediaKey: 'm', prompt: 'p' } }])).toBe(false);
        expect(shows([{ ...MADE, action: { message: 'Could not open it.', ok: false } }])).toBe(false);
    });
    it('a non-empty project → no welcome; no key → the key message wins', () => {
        expect(shows([MADE], undefined, { projectEmpty: false })).toBe(false);
        expect(shows([MADE], undefined, { hasBrain: false })).toBe(false);
    });
    it('reload: a project whose saved chat has a director turn stays in the chat (AD-F5)', () => {
        useADConversationStore.setState({
            activeProjectId: 'p-x', welcomedProjectId: null, overlayMode: 'converse',
            byProject: { 'p-x': [{ role: 'user', content: 'Make it a western' }, MADE] },
            turns: [{ role: 'user', content: 'Make it a western' }, MADE],
        });
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p-x', concepts: [], scenes: [] })).toBe(false);
    });
});
