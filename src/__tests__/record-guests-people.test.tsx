// @vitest-environment jsdom
/* record-guests: the People tab marks a guest "Recorded (guest)" (from the Guests tab's list), says so loudly when the
   guest list can't be read, and the browser's person key is the server's personKey. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let guests: { ok: true; guests: { userId: string }[] } | { ok: false; error: string } = { ok: true, guests: [] };
vi.mock('@/lib/observability/guests-actions', () => ({ loadGuests: async () => guests }));

import { PeopleList, personKeyInBrowser } from '@/app/observability/PeopleView';
import { personKey } from '@/lib/observability/people';
import type { PersonRow } from '@/lib/observability/people-shape';

const G = '33333333-3333-4333-8333-333333333333';
const row = (key: string, research: boolean | null): PersonRow => ({ key, label: key, isYou: false, research, conversations: 0, jobs: 1, cost: 0, lastSeen: '', projects: [] });

let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; });
async function show(people: PersonRow[]) {
    const div = document.body.appendChild(document.createElement('div'));
    root = createRoot(div);
    await act(async () => { root!.render(<PeopleList people={people} />); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    return div;
}

describe('People tab: guests', () => {
    it('the browser person key is the server personKey', async () => {
        expect(await personKeyInBrowser(G)).toBe(personKey(G));
    });
    it('a guest shows "Recorded (guest)"; others keep the research word', async () => {
        guests = { ok: true, guests: [{ userId: G }] };
        const div = await show([row(personKey(G), false), row('k-other', true)]);
        const cells = [...div.querySelectorAll('[data-testid="person-row"]')].map((r) => r.textContent);
        expect(cells[0]).toContain('Recorded (guest)');
        expect(cells[1]).not.toContain('guest');
        expect(cells[1]).toContain('on');
    });
    it('the guest list cannot be read → said, never silent', async () => {
        guests = { ok: false, error: 'The guest passes could not be reached: boom' };
        const div = await show([row('k-other', true)]);
        expect(div.querySelector('[data-testid="people-guests-error"]')?.textContent).toContain('boom');
    });
});
