/* ═══════════════════════════════════════════════════════════════
   PeopleView — the People tab of /observability (OBS-2; was the
   flat Conversations list). PURE render, no hooks, no fetch
   (ConversationsTab owns those), so it renders headless in tests.
   Three levels, each a plain table:
     PeopleList            one row per person (name / "Person 1234",
                           research, projects, last seen, AD jobs, AD cost)
     PersonProjects        that person's projects, by NAME
     ProjectConversations  that project's conversations, newest first
                           → opens ConversationDetail (ConversationsView)
   Times: `when` (ConversationsView) = the viewer's own time zone.
   Owner's minimal rule (DaVinci): plain text + numbers, no boxes/badges.
   ═══════════════════════════════════════════════════════════════ */

import type { ReactNode } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { PersonProject, PersonRow } from '@/lib/observability/people-shape';
import { money } from './ADReportView';
import { when } from './ConversationsView';

const int = (n: number) => Math.round(n).toLocaleString('en-US');
const ROW = 'obs-row hover:bg-transparent';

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
    return <TableCell className="text-right tabular-nums">{children}</TableCell>;
}

export function PeopleList({ people, onOpen }: { people: PersonRow[]; onOpen?: (personKey: string) => void }) {
    if (people.length === 0) {
        return <p data-testid="people-empty" className="text-[13px] text-muted-foreground">No AD conversations in this range. Only your account and people who turned research on are recorded.</p>;
    }
    return (
        <Table data-testid="people-list" className="text-[13px]">
            <TableHeader>
                <TableRow className={ROW}>
                    <TableHead>Person</TableHead>
                    <TableHead>Research</TableHead>
                    <TableHead className="text-right">Projects</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className="text-right">AD jobs</TableHead>
                    <TableHead className="text-right">AD cost</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {people.map((p) => (
                    <TableRow key={p.key} data-testid="person-row" className={ROW}>
                        <TableCell>
                            <button type="button" className="hover:underline" onClick={() => onOpen?.(p.key)}>{p.label}</button>
                            {p.personalCopy && <div data-testid="person-personal-copy" className="text-[12px] text-muted-foreground">{p.personalCopy}</div>}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{p.research == null ? '—' : p.research ? 'on' : 'off'}</TableCell>
                        <Num>{int(p.projects.length)}</Num>
                        <TableCell className="text-muted-foreground">{when(p.lastSeen || null)}</TableCell>
                        <Num>{int(p.jobs)}</Num>
                        <Num>{money(p.cost)}</Num>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

export function PersonProjects({ person, onOpen }: { person: PersonRow; onOpen?: (projectKey: string) => void }) {
    if (person.projects.length === 0) {
        return <p data-testid="person-no-projects" className="text-[13px] text-muted-foreground">{person.label} has AD jobs in this range but no recorded conversation.</p>;
    }
    return (
        <Table data-testid="person-projects" className="text-[13px]">
            <TableHeader>
                <TableRow className={ROW}>
                    <TableHead>Project</TableHead>
                    <TableHead className="text-right">Conversations</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className="text-right">AD jobs</TableHead>
                    <TableHead className="text-right">AD cost</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {person.projects.map((pr) => (
                    <TableRow key={pr.key || 'none'} data-testid="project-row" className={ROW}>
                        <TableCell>
                            <button type="button" className="hover:underline" onClick={() => onOpen?.(pr.key)}>{pr.name}</button>
                        </TableCell>
                        <Num>{int(pr.conversations)}</Num>
                        <TableCell className="text-muted-foreground">{when(pr.lastSeen || null)}</TableCell>
                        <Num>{int(pr.jobs)}</Num>
                        <Num>{money(pr.cost)}</Num>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}

export function ProjectConversations({ project, onOpen }: { project: PersonProject; onOpen?: (sessionId: string) => void }) {
    return (
        <>
            <Table data-testid="project-convs" className="text-[13px]">
                <TableHeader>
                    <TableRow className={ROW}>
                        <TableHead>Started</TableHead>
                        <TableHead className="text-right">Jobs</TableHead>
                        <TableHead className="text-right">Calls</TableHead>
                        <TableHead className="text-right">Cost</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {project.sessions.map((s) => (
                        <TableRow key={s.sessionId} data-testid="project-conv-row" className={ROW}>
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
        </>
    );
}
