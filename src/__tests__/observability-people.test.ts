/* OBS-2 — Observability → People (owner only).
   - The People tab (was Conversations): one row per person — the owner's own name, anyone else "Person 1234"
     (stable, from the user id, never the id / e-mail), research on/off, projects, last seen, AD jobs, AD cost.
   - A person → their projects by NAME ("Project (name not saved)" when it can't be read, never the raw id)
     → that project's conversations, newest first.
   - Grouped on the server (GET /api/observability/conversations → `people`), same owner-only 404.
   - Times in the viewer's own time zone, with the date.
   No network, no keys. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const OWNER_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = '99999999-2222-4333-8444-555555555555';
const QUIET_ID = '77777777-2222-4333-8444-555555555555';
const P_FILM = 'f1f1f1f1-2222-4333-8444-555555555555';
const P_LOST = 'f2f2f2f2-2222-4333-8444-555555555555';
const P_OTHER = 'f3f3f3f3-2222-4333-8444-555555555555';
const S1 = 'a1a1a1a1-2222-4333-8444-555555555555';
const S2 = 'a2a2a2a2-2222-4333-8444-555555555555';
const S3 = 'a3a3a3a3-2222-4333-8444-555555555555';
const S4 = 'a4a4a4a4-2222-4333-8444-555555555555';
const J1 = '0f8fad5b-d9cb-469f-a165-70867728950e';
const J2 = '1f8fad5b-d9cb-469f-a165-70867728950e';
const J3 = '2f8fad5b-d9cb-469f-a165-70867728950e';

const h = vi.hoisted(() => ({
    users: {} as Record<string, { id: string; email: string; user_metadata?: Record<string, unknown> }>,
    tables: {} as Record<string, Record<string, unknown>[]>,
    reads: [] as string[],
    failTable: null as null | string,
}));

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            getUser: async (token: string) => {
                const u = h.users[token];
                return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } };
            },
            admin: {
                getUserById: async (id: string) => {
                    h.reads.push('auth.users');
                    const u = Object.values(h.users).find((x) => x.id === id);
                    return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { message: 'User not found' } };
                },
            },
        },
        from: (table: string) => {
            let rows = [...(h.tables[table] ?? [])];
            const chain = {
                select: () => chain,
                gte: () => chain,
                order: () => chain,
                eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return chain; },
                in: async (c: string, vs: unknown[]) => {
                    h.reads.push(table);
                    if (h.failTable === table) return { data: null, error: { message: `permission denied for table ${table}` } };
                    return { data: rows.filter((r) => vs.includes(r[c])), error: null };
                },
                range: async (a: number, b: number) => {
                    h.reads.push(table);
                    return { data: rows.slice(a, b + 1), error: null };
                },
            };
            return chain;
        },
    }),
}));

import { GET } from '@/app/api/observability/conversations/route';
import { groupPeople, personLabel, NAME_NOT_SAVED } from '@/lib/observability/people';
import { whoLabel } from '@/lib/observability/conversations';
import { PeopleList, PersonProjects, ProjectConversations, yourTimeZone } from '@/app/observability/PeopleView';
import { ConversationDetail, when } from '@/app/observability/ConversationsView';
import { OBS_TABS } from '@/app/observability/ObservabilityClient';
import { NextRequest } from 'next/server';
import { money } from '@/app/observability/ADReportView';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({}) }));

const call = (id: string, user: string, at: string, session: string | null, job: string | null, project: string | null, cost: number | string) =>
    ({ id, user_id: user, created_at: at, session_id: session, job_id: job, step_index: 0, project_id: project, page: 'write', cost });
const ev = (id: string, user: string, session: string, project: string | null, seq: number, at: string) =>
    ({ id, user_id: user, session_id: session, project_id: project, seq, kind: 'director-message', payload: { text: 'hi' }, client_at: at });

function seed() {
    h.tables = {
        ad_model_calls: [
            call('c1', OWNER_ID, '2026-11-05T10:00:05Z', S1, J1, P_FILM, 0.004),
            call('c2', OWNER_ID, '2026-11-05T11:30:00Z', S2, J2, P_FILM, '0.01'),
            call('c3', OWNER_ID, '2026-11-04T08:00:00Z', S3, J2, P_LOST, 0.002),
            call('c4', OTHER_ID, '2026-11-04T09:00:05Z', S4, J3, P_OTHER, 0.5),
        ],
        ad_session_events: [
            ev('e1', OWNER_ID, S1, P_FILM, 1, '2026-11-05T10:00:00Z'),
            ev('e2', OWNER_ID, S2, P_FILM, 1, '2026-11-05T11:29:00Z'),
            ev('e3', OTHER_ID, S4, P_OTHER, 1, '2026-11-04T09:00:00Z'),
            ev('e4', OTHER_ID, S4, P_OTHER, 2, '2026-11-04T09:20:00Z'),
        ],
        projects: [
            { id: P_FILM, title: 'The Long Night' },
            { id: P_OTHER, title: 'Harbour Lights' },
            // P_LOST has no row: its name can't be read.
        ],
        user_tiers: [
            { id: OWNER_ID, research_consent: false },
            { id: OTHER_ID, research_consent: true },
        ],
    };
}

const req = (token: string | null, qs = 'range=7d') => new NextRequest(`http://localhost/api/observability/conversations?${qs}`, {
    method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {},
});

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-11-05T12:00:00Z'));
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-SECRET';
    h.users = {
        'owner-token': { id: OWNER_ID, email: 'Owner@Example.com', user_metadata: { full_name: 'the owner' } },
        'other-token': { id: OTHER_ID, email: 'contributor@example.com', user_metadata: { full_name: 'Secret Name' } },
    };
    h.reads = [];
    h.failTable = null;
    seed();
});

describe('people labels', () => {
    it('"Person 1234": 4 digits, stable, never the id', () => {
        const a = personLabel(OTHER_ID);
        expect(a).toMatch(/^Person \d{4}$/);
        expect(personLabel(OTHER_ID)).toBe(a);
        expect(personLabel(QUIET_ID)).not.toBe(a);
        expect(a).not.toContain(OTHER_ID.slice(0, 4));
    });
    it('a conversation says the same name as the People row (one person = one name)', () => {
        expect(whoLabel(OTHER_ID, OWNER_ID)).toBe(personLabel(OTHER_ID));
        expect(whoLabel(OWNER_ID, OWNER_ID)).toBe('You');
    });
});

describe('groupPeople (pure)', () => {
    const ctx = () => ({
        projectNames: new Map([[P_FILM, 'The Long Night'], [P_OTHER, 'Harbour Lights']]),
        research: new Map([[OWNER_ID, false], [OTHER_ID, true]]),
        ownerName: 'the owner',
    });
    it('one row per person, newest seen first, with research, projects, last seen, jobs and cost', () => {
        seed();
        const people = groupPeople(h.tables.ad_model_calls as never, h.tables.ad_session_events as never, OWNER_ID, ctx());
        expect(people).toHaveLength(2);
        const [me, other] = people;
        expect(me).toMatchObject({ label: 'the owner (you)', isYou: true, research: false, conversations: 3, jobs: 2, lastSeen: '2026-11-05T11:30:00Z' });
        expect(me.cost).toBeCloseTo(0.016);
        expect(me.projects).toHaveLength(2);
        expect(other).toMatchObject({ label: personLabel(OTHER_ID), isYou: false, research: true, conversations: 1, jobs: 1, lastSeen: '2026-11-04T09:20:00Z' });
        expect(other.cost).toBeCloseTo(0.5);
        expect(me.key).not.toBe(other.key);
        expect(JSON.stringify(people)).not.toContain(OWNER_ID);
        expect(JSON.stringify(people)).not.toContain(OTHER_ID);
    });
    it('projects by name, newest first; an unreadable name says so (never the raw id as the title)', () => {
        seed();
        const [me] = groupPeople(h.tables.ad_model_calls as never, h.tables.ad_session_events as never, OWNER_ID, ctx());
        expect(me.projects.map((p) => p.name)).toEqual(['The Long Night', NAME_NOT_SAVED]);
        expect(NAME_NOT_SAVED).toBe('Project (name not saved)');
        expect(me.projects[0]).toMatchObject({ conversations: 2, jobs: 2, lastSeen: '2026-11-05T11:30:00Z' });
        // A project's conversations, newest first.
        expect(me.projects[0].sessions.map((s) => s.sessionId)).toEqual([S2, S1]);
    });
    it('no owner name → "You"; a session with no project → "No project"', () => {
        const people = groupPeople([call('c9', OWNER_ID, '2026-11-05T10:00:00Z', S1, J1, null, 0) as never], [], OWNER_ID, { projectNames: new Map(), research: new Map(), ownerName: null });
        expect(people[0].label).toBe('You');
        expect(people[0].research).toBeNull();
        expect(people[0].projects[0].name).toBe('No project');
    });
});

describe('GET /api/observability/conversations → people (server-side grouping)', () => {
    it('a non-owner still gets the plain 404 and nothing is read', async () => {
        for (const token of [null, 'nope', 'other-token']) expect((await GET(req(token))).status).toBe(404);
        expect(h.reads).toEqual([]);
    });
    it('the owner gets people with names, research and project names; no user id, e-mail or other person\'s name goes out', async () => {
        const res = await GET(req('owner-token'));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.people.map((p: { label: string }) => p.label)).toEqual(['the owner (you)', personLabel(OTHER_ID)]);
        expect(body.people[1].research).toBe(true);
        expect(body.people[1].projects[0].name).toBe('Harbour Lights');
        expect(body.notes).toEqual([]);
        const raw = JSON.stringify(body);
        expect(raw).not.toContain(OWNER_ID);
        expect(raw).not.toContain(OTHER_ID);
        expect(raw).not.toMatch(/@/);
        expect(raw).not.toContain('Secret Name');
        // The old list stays (the AD tab's job links read it).
        expect(body.sessions).toHaveLength(4);
        expect(body.jobs).toHaveLength(3);
    });
    it('a failed name read is said plainly (never a silent "name not saved")', async () => {
        h.failTable = 'projects';
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const body = await (await GET(req('owner-token'))).json();
        expect(body.ok).toBe(true);
        expect(body.notes.join(' ')).toMatch(/project names could not be read: permission denied for table projects/);
        err.mockRestore();
    });
    it('a failed research read is said plainly, and research shows as unknown', async () => {
        h.failTable = 'user_tiers';
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const body = await (await GET(req('owner-token'))).json();
        expect(body.notes.join(' ')).toMatch(/research switch could not be read/);
        expect(body.people[0].research).toBeNull();
        err.mockRestore();
    });
    it('?user=<id> (from the Guests tab) gives just that person', async () => {
        const body = await (await GET(req('owner-token', `range=7d&user=${OTHER_ID}`))).json();
        expect(body.people).toHaveLength(1);
        expect(body.people[0].label).toBe(personLabel(OTHER_ID));
    });
    it('one conversation carries its project name', async () => {
        const body = await (await GET(req('owner-token', `session=${S1}`))).json();
        expect(body.conversation.projectName).toBe('The Long Night');
        const lost = await (await GET(req('owner-token', `session=${S3}`))).json();
        expect(lost.conversation.projectName).toBeNull();
    });
});

describe('the view (plain text + numbers, your time zone)', () => {
    async function people() {
        return (await (await GET(req('owner-token'))).json()).people;
    }
    it('the tab is called People (its key stays "conversations")', () => {
        expect(OBS_TABS.find((t) => t.id === 'conversations')?.label).toBe('People');
    });
    it('People list: one row per person with research, projects, last seen, AD jobs, AD cost', async () => {
        const html = renderToStaticMarkup(createElement(PeopleList, { people: await people() }));
        for (const w of ['Person', 'Research', 'Projects', 'Last seen', 'AD jobs', 'AD cost', 'the owner (you)', personLabel(OTHER_ID), '$0.50']) expect(html).toContain(w);
        expect(html.match(/data-testid="person-row"/g)).toHaveLength(2);
        expect(html).toMatch(/>on</);
        expect(html).toMatch(/>off</);
        expect(html).not.toMatch(/<svg|<canvas/);
    });
    it('OBS-READ: the people list opens with summary tiles (people · projects · AD jobs · AD cost)', async () => {
        const ps = await people();
        const html = renderToStaticMarkup(createElement(PeopleList, { people: ps }));
        const sum = /data-testid="people-sum"[^>]*>([\s\S]*?)<\/div><div class="obs-card"/.exec(html)![1];
        const tiles = [...sum.matchAll(/<b>([^<]*)<\/b>([^<]*)/g)].map((m) => [m[1], m[2]]);
        const total = (f: (p: { jobs: number; cost: number; projects: unknown[] }) => number) => ps.reduce((a: number, p: { jobs: number; cost: number; projects: unknown[] }) => a + f(p), 0);
        expect(tiles).toEqual([
            [String(ps.length), 'people'],
            [String(total((p) => p.projects.length)), 'projects'],
            [String(total((p) => p.jobs)), 'AD jobs'],
            [money(total((p) => p.cost)), 'AD cost'],
        ]);
        expect(html).toMatch(/class="[^"]*\bobs-t\b/);
    });
    it('a person\'s projects by name, never the raw id as a title', async () => {
        const [me] = await people();
        const html = renderToStaticMarkup(createElement(PersonProjects, { person: me }));
        expect(html).toContain('The Long Night');
        expect(html).toContain('Project (name not saved)');
        expect(html).not.toContain(P_LOST);
        expect(html).not.toContain(P_FILM);
    });
    it('a project\'s conversations, newest first, with local date + time', async () => {
        const [me] = await people();
        const html = renderToStaticMarkup(createElement(ProjectConversations, { project: me.projects[0] }));
        const rows = [...html.matchAll(/data-testid="project-conv-row"[^]*?<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
        expect(rows).toEqual([when('2026-11-05T11:29:00Z'), when('2026-11-05T10:00:00Z')]);
    });
    it('times are in the browser\'s own time zone, with the date', () => {
        const iso = '2026-11-05T23:30:00Z';
        const local = new Date(iso);
        const text = when(iso);
        expect(text).toContain(String(local.getFullYear()));
        expect(text).toContain(String(local.getDate()));
        expect(text).toMatch(new RegExp(`\\b0?${local.getHours() % 12 || 12}:${String(local.getMinutes()).padStart(2, '0')}`));
        expect(when(null)).toBe('—');
        expect(yourTimeZone()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    });
    it('one conversation shows its project name; an unreadable one says "name not saved", never the id', async () => {
        const body = await (await GET(req('owner-token', `session=${S3}`))).json();
        const html = renderToStaticMarkup(createElement(ConversationDetail, { conversation: body.conversation, x: { texts: {}, open: new Set() } }));
        expect(html).toContain('Project (name not saved)');
        expect(html).not.toContain(P_LOST);
    });
});
