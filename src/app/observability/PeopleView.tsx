/* ═══════════════════════════════════════════════════════════════
   PeopleView — the People tab of /observability (OBS-2; was the
   flat Conversations list). PURE render, no fetch (ConversationsTab
   owns those) — ONE exception: PeopleList reads the guest list
   (loadGuests, the Guests tab's door) to mark guests "Recorded (guest)"
   (record-guests 2026-12-01; the people rows carry no guest flag).
   Three levels, each a plain table:
     PeopleList            one row per person (name / "Person 1234",
                           research, projects, last seen, AD jobs, AD cost)
     PersonProjects        that person's projects, by NAME
     ProjectConversations  that project's conversations, newest first
                           → opens ConversationDetail (ConversationsView)
   Times: `when` (ConversationsView) = the viewer's own time zone.
   OBS-READ (2026-12-01): a summary strip on the people list, each table in a quiet
   card (`.obs-card` + `.obs-t` rows), research as a status word with a dot.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useState, type ReactNode } from 'react';
import { loadGuests } from '@/lib/observability/guests-actions';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { PersonProject, PersonRow } from '@/lib/observability/people-shape';
import { money } from './ADReportView';
import { when } from './ConversationsView';

const int = (n: number) => Math.round(n).toLocaleString('en-US');


/** The viewer's own time zone name (the browser's), e.g. "America/New_York". */
export function yourTimeZone(): string {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your time zone'; } catch { return 'your time zone'; }
}

/** "Times in your time zone (America/New_York)." — one dim line under the range picker. */
export function TimeZoneLine() {
    return <p data-testid="people-tz" className="mb-3 text-[12px] text-muted-foreground">Times in your time zone ({yourTimeZone()}).</p>;
}

/** "People › Person 1234 › The Long Night" — each earlier step is a text button back. */
export function Crumbs({ steps }: { steps: { label: string; onClick?: () => void }[] }) {
    return (
        <p data-testid="people-crumbs" className="mb-3 text-[13px]">
            {steps.map((s, i) => (
                <span key={i}>
                    {i > 0 && <span className="text-muted-foreground"> › </span>}
                    {s.onClick
                        ? <button type="button" className="text-muted-foreground hover:text-foreground" onClick={s.onClick}>{s.label}</button>
                        : <span>{s.label}</span>}
                </span>
            ))}
        </p>
    );
}

function Num({ children }: { children: ReactNode }) {
    return <TableCell className="obs-num">{children}</TableCell>;
}
const N = 'obs-num';

/** A table in a quiet card, so it never floats in the wide page. */
function Card({ children }: { children: ReactNode }) {
    return <div className="obs-card" style={{ paddingTop: 6, paddingBottom: 6 }}>{children}</div>;
}

/** personKey (lib/observability/people.ts) made in the browser: sha256 of "person-key:<id>", first 16 hex.
 *  A test pins it equals personKey. */
export async function personKeyInBrowser(userId: string): Promise<string> {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`person-key:${userId}`));
    return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Person keys of every guest (on or off — all are recorded), or why the guest list could not be read. */
function useGuestKeys(): { keys: ReadonlySet<string>; error: string | null } {
    const [state, setState] = useState<{ keys: ReadonlySet<string>; error: string | null }>({ keys: new Set(), error: null });
    useEffect(() => {
        let live = true;
        void (async () => {
            const r = await loadGuests();
            const next = r.ok
                ? { keys: new Set(await Promise.all(r.guests.map((g) => personKeyInBrowser(g.userId)))), error: null }
                : { keys: new Set<string>(), error: r.error };
            if (live) setState(next);
        })().catch((e: unknown) => { if (live) setState({ keys: new Set(), error: e instanceof Error ? e.message : String(e) }); });
        return () => { live = false; };
    }, []);
    return state;
}

export function PeopleList({ people, onOpen }: { people: PersonRow[]; onOpen?: (personKey: string) => void }) {
    if (people.length === 0) {
        return <p data-testid="people-empty" className="text-[13px] text-muted-foreground">No AD conversations in this range. Only your account, guest accounts and people who turned research on are recorded.</p>;
    }
    return <PeopleTable people={people} onOpen={onOpen} />;
}

function PeopleTable({ people, onOpen }: { people: PersonRow[]; onOpen?: (personKey: string) => void }) {
    const guests = useGuestKeys();
    const sum = (f: (p: PersonRow) => number) => people.reduce((a, p) => a + f(p), 0);
    return (
        <>
        <div data-testid="people-sum" className="obs-sum">
            <div><b>{int(people.length)}</b>{people.length === 1 ? 'person' : 'people'}</div>
            <div><b>{int(sum((p) => p.projects.length))}</b>projects</div>
            <div><b>{int(sum((p) => p.jobs))}</b>AD jobs</div>
            <div><b>{money(sum((p) => p.cost))}</b>AD cost</div>
        </div>
        <Card>
        <Table data-testid="people-list" className="obs-t">
            <TableHeader>
                <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Research</TableHead>
                    <TableHead className={N}>Projects</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className={N}>AD jobs</TableHead>
                    <TableHead className={N}>AD cost</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {people.map((p) => (
                    <TableRow key={p.key} data-testid="person-row">
                        <TableCell>
                            <button type="button" className="font-medium hover:underline" onClick={() => onOpen?.(p.key)}>{p.label}</button>
                            {p.personalCopy && <div data-testid="person-personal-copy" className="obs-dim2 text-[11.5px]">{p.personalCopy}</div>}
                        </TableCell>
                        <TableCell>{guests.keys.has(p.key) ? <span data-testid="person-guest" className="obs-st obs-st--ok"><i className="mx-dot" />Recorded (guest)</span> : p.research == null ? <span className="obs-dim2">—</span> : <span className={`obs-st ${p.research ? 'obs-st--ok' : 'obs-st--nc'}`}><i className="mx-dot" />{p.research ? 'on' : 'off'}</span>}</TableCell>
                        <Num>{int(p.projects.length)}</Num>
                        <TableCell className="obs-dim">{when(p.lastSeen || null)}</TableCell>
                        <Num>{int(p.jobs)}</Num>
                        <Num>{money(p.cost)}</Num>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
        </Card>
        {guests.error && <p data-testid="people-guests-error" className="mt-2 text-[12px] text-[#f3a3a3]">Guests are not marked: {guests.error}</p>}
        </>
    );
}

export function PersonProjects({ person, onOpen }: { person: PersonRow; onOpen?: (projectKey: string) => void }) {
    if (person.projects.length === 0) {
        return <p data-testid="person-no-projects" className="text-[13px] text-muted-foreground">{person.label} has AD jobs in this range but no recorded conversation.</p>;
    }
    return (
        <Card>
        <Table data-testid="person-projects" className="obs-t">
            <TableHeader>
                <TableRow>
                    <TableHead>Project</TableHead>
                    <TableHead className={N}>Conversations</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className={N}>AD jobs</TableHead>
                    <TableHead className={N}>AD cost</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {person.projects.map((pr) => (
                    <TableRow key={pr.key || 'none'} data-testid="project-row">
                        <TableCell>
                            <button type="button" className="hover:underline" onClick={() => onOpen?.(pr.key)}>{pr.name}</button>
                        </TableCell>
                        <Num>{int(pr.conversations)}</Num>
                        <TableCell className="obs-dim">{when(pr.lastSeen || null)}</TableCell>
                        <Num>{int(pr.jobs)}</Num>
                        <Num>{money(pr.cost)}</Num>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
        </Card>
    );
}

export function ProjectConversations({ project, onOpen }: { project: PersonProject; onOpen?: (sessionId: string) => void }) {
    return (
        <Card>
            <Table data-testid="project-convs" className="obs-t">
                <TableHeader>
                    <TableRow>
                        <TableHead>Started</TableHead>
                        <TableHead className={N}>Jobs</TableHead>
                        <TableHead className={N}>Calls</TableHead>
                        <TableHead className={N}>Cost</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {project.sessions.map((s) => (
                        <TableRow key={s.sessionId} data-testid="project-conv-row">
                            <TableCell>
                                <button type="button" className="hover:underline" onClick={() => onOpen?.(s.sessionId)}>{when(s.startedAt || null)}</button>
                            </TableCell>
                            <Num>{int(s.jobs)}</Num>
                            <Num>{int(s.calls)}</Num>
                            <Num>{money(s.cost)}</Num>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            {/* Later (one-record plan step 5): this person's steps on Write / Visualize / Muybridge in this
                project go HERE, in one timeline with the conversations above. */}
        </Card>
    );
}
