// @vitest-environment jsdom
/* OBS-2 · the People tab's clicks: People → a person → their project (by name) → a conversation
   (the SAME ConversationDetail as before) → "← <project>" lands back on that project.
   A failed load says why; a failed name read shows its note; the Guests-tab door opens the person. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { useState } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ Authorization: 'Bearer t' }) }));

import { ConversationsTab } from '@/app/observability/ConversationsTab';
import type { PersonRow } from '@/lib/observability/people-shape';

const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';
const line = (sessionId: string, startedAt: string) => ({ sessionId, startedAt, projectId: 'f1f1f1f1-2222-4333-8444-555555555555', who: 'You', jobs: 1, calls: 2, cost: 0.01 });
const PEOPLE: PersonRow[] = [
    { key: 'k-me', label: 'the owner (you)', isYou: true, research: false, conversations: 2, jobs: 2, cost: 0.02, lastSeen: '2026-11-05T11:30:00Z',
        projects: [{ key: 'f1f1f1f1-2222-4333-8444-555555555555', name: 'The Long Night', conversations: 2, jobs: 2, cost: 0.02, lastSeen: '2026-11-05T11:30:00Z',
            sessions: [line(S2, '2026-11-05T11:29:00Z'), line(S1, '2026-11-05T10:00:00Z')] }] },
    { key: 'k-other', label: 'Person 4821', isYou: false, research: true, conversations: 0, jobs: 1, cost: 0.5, lastSeen: '2026-11-04T09:20:00Z', projects: [] },
];

let listBody: Record<string, unknown>;
let listStatus: number;
const urls: string[] = [];
function fakeFetch(url: string) {
    urls.push(url);
    const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
    if (url.includes('session=')) {
        return json(200, { ok: true, notes: [], conversation: { sessionId: S2, who: 'You', projectId: 'f1f1f1f1-2222-4333-8444-555555555555', projectName: 'The Long Night', startedAt: '2026-11-05T11:29:00Z', items: [], unmatchedCalls: [], cost: 0.01 } });
    }
    return json(listStatus, listBody);
}

function Harness({ userId }: { userId?: string | null }) {
    const [session, setSession] = useState<string | null>(null);
    const [person, setPerson] = useState<string | null>(userId ?? null);
    return <ConversationsTab range="7d" sessionId={session} onOpen={setSession} userId={person} personLabel="Guest 2" onClearPerson={() => setPerson(null)} />;
}

let host: HTMLDivElement;
let root: Root;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const q = (sel: string) => host.querySelector(sel) as HTMLElement | null;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLElement | undefined;
const click = async (el: HTMLElement | null | undefined) => { expect(el).toBeTruthy(); await act(async () => { el!.click(); }); await flush(); };
async function mount(userId?: string | null) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => { root.render(<Harness userId={userId} />); });
    await flush();
}

beforeEach(() => {
    listStatus = 200;
    listBody = { ok: true, range: '7d', sessions: [], jobs: [], people: PEOPLE, notes: [] };
    urls.length = 0;
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
});
afterEach(() => {
    act(() => root?.unmount());
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
});

describe('OBS-2 · People tab clicks', () => {
    it('People → person → project → conversation → back to the project → back to People', async () => {
        await mount();
        expect(host.querySelectorAll('[data-testid="person-row"]')).toHaveLength(2);
        expect(q('[data-testid="people-tz"]')?.textContent).toMatch(/^Times in your time zone \(.+\)\.$/);
        await click(button('the owner (you)'));
        expect(q('[data-testid="people-crumbs"]')?.textContent).toBe('People › the owner (you)');
        expect(q('[data-testid="person-projects"]')?.textContent).toContain('The Long Night');
        expect(host.textContent).not.toContain('f1f1f1f1');
        await click(button('The Long Night'));
        const rows = host.querySelectorAll('[data-testid="project-conv-row"]');
        expect(rows).toHaveLength(2);
        await click(rows[0].querySelector('button') as HTMLElement);
        expect(urls.some((u) => u.includes(`session=${S2}`))).toBe(true);
        expect(q('[data-testid="conv-detail"]')?.textContent).toContain('The Long Night');
        await click(button('← The Long Night'));
        expect(q('[data-testid="people-crumbs"]')?.textContent).toBe('People › the owner (you) › The Long Night');
        await click(button('People'));
        expect(host.querySelectorAll('[data-testid="person-row"]')).toHaveLength(2);
    });

    it('a person with jobs but no recorded conversation says so (not an empty table)', async () => {
        await mount();
        await click(button('Person 4821'));
        expect(q('[data-testid="person-no-projects"]')?.textContent).toMatch(/Person 4821 has AD jobs in this range but no recorded conversation/);
    });

    it('a failed load shows the server\'s reason; a failed name read shows its note', async () => {
        listStatus = 502; listBody = { ok: false, error: 'The StoryTown cloud refused the read of ad_model_calls: boom' };
        await mount();
        expect(host.textContent).toContain('The StoryTown cloud refused the read of ad_model_calls: boom');
        act(() => root.unmount());
        listStatus = 200; listBody = { ok: true, sessions: [], jobs: [], people: PEOPLE, notes: ['The project names could not be read: permission denied'] };
        await mount();
        expect(q('[data-testid="people-note"]')?.textContent).toBe('The project names could not be read: permission denied');
    });

    it('from the Guests tab (?user=): that person opens straight away; "People" shows everyone again', async () => {
        listBody = { ok: true, sessions: [], jobs: [], people: [PEOPLE[1]], notes: [] };
        await mount('22222222-2222-4222-8222-222222222222');
        expect(urls[0]).toContain('&user=22222222-2222-4222-8222-222222222222');
        expect(q('[data-testid="conv-person"]')?.textContent).toContain('Showing Guest 2');
        expect(q('[data-testid="people-crumbs"]')?.textContent).toBe('People › Person 4821');
        listBody = { ok: true, sessions: [], jobs: [], people: PEOPLE, notes: [] };
        await click(button('People'));
        expect(q('[data-testid="conv-person"]')).toBeNull();
        expect(host.querySelectorAll('[data-testid="person-row"]')).toHaveLength(2);
    });
});
