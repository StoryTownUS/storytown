'use client';

/* ═══════════════════════════════════════════════════════════════
   Coverage C10 — the Story Bible's "Background" section (plan §20).

   Background groups (an orchestra, a concert audience): name, how many, their look, and
   their seats. The seat list folds. "Feature" on a seat = promote that one person to a
   featured performer with their own Bible card (+ prop) — the seat stays in the group.
   "Back to group" = demote (their card is kept, only the link goes).
   C12: the seats fold by SECTION ("Violins, row 1"); "Break apart" on one section gives its seats
   person cards (look + a picture through the Story Bible's own picture maker). Never all at once.

   Every button calls the SAME function as the AD tool (components/coverage/background-actions.ts).
   The group's reference picture is its ordinary Bible card picture (it shows on the canvas
   like any character card), so no second picture path lives here.
   Job 18: this box IS the Cast panel — three folders Principal / Supporting / Background. A folder is
   open exactly when its tier is shown on the canvas (bible-view-store hiddenTiers, the same list the
   AD's showCastTiers writes). Click a name = pick it (Shift/Ctrl adds); right-click a picked name →
   Principal / Supporting / Background moves every picked person (cast-folders moveCast = the AD door).
   The background GROUPS block sits inside the Background folder (groups are not a tier).
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { appToast } from '@/hooks/use-app-toast';
import { backgroundGroups, speakingNames, CAST_TIERS, CAST_TIER_WORDS, type CastTier, type SeatCard } from '@/lib/background-cast';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useBibleViewStore } from '@/stores/bible-view-store';
import { castFolders, moveCast, moveReport, EMPTY_CAST_FOLDERS, type CastFolders } from '@/components/bible/cast-folders';
import { useMediaUrl } from '@/hooks/use-media-url';
import { OFF_SCREEN_WORDS } from '@/lib/character-kind';
import {
    addSeatsToGroup, breakApartSection, createGroup, featureFromCard, featureSeat, makeSeatPicture, setSeatLook,
    summarizeGroup, unfeature, type GroupSummary,
} from '@/components/coverage/background-actions';

export interface BackgroundCastViewProps {
    groups: readonly GroupSummary[];
    /** Open the section (and these groups' seat lists) from the start — for tests / deep links. */
    defaultOpen?: boolean;
    openSeatsOf?: readonly string[];
    onCreateGroup: (a: { name: string; headcount: number; look: string }) => void;
    onAddSeats: (a: { groupId: string; section: string; rows: number; perRow: number }) => void;
    onFeature: (a: { groupId: string; seatId: string; name: string; prop?: string }) => void;
    onUnfeature: (characterId: string) => void;
    /** C12 casting step (optional: an old caller without them shows the plain seat list). */
    onBreakApart?: (a: { groupId: string; sectionId: string }) => void;
    onSetSeatLook?: (a: { groupId: string; seatId: string; look: string }) => void;
    onFeatureFromCard?: (a: { groupId: string; seatId: string; name: string; prop?: string }) => void;
    onMakeSeatPicture?: (a: { groupId: string; seatId: string }) => void;
    error?: string | null;
    /** Job 18: the people by tier (castFolders). Missing = no one yet. */
    folders?: CastFolders;
    /** Tiers hidden on the canvas = folders shown closed. */
    hiddenTiers?: readonly CastTier[];
    /** Click a folder line = show/hide that tier (bible-view-store toggleTier). */
    onToggleTier?: (t: CastTier) => void;
    /** Move every picked person to a tier (cast-folders moveCast). */
    onMoveCast?: (ids: string[], tier: CastTier) => void;
}

type CastMenu = { x: number; y: number } & ({ kind: 'move' } | { kind: 'folder'; tier: CastTier });

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** The plain view (no store) — the connected panel below passes the real actions. */
export function BackgroundCastView(props: BackgroundCastViewProps) {
    const { groups } = props;
    const [open, setOpen] = useState(!!props.defaultOpen);
    const [adding, setAdding] = useState(false);
    const [featuring, setFeaturing] = useState<{ groupId: string; seatId: string } | null>(null);

    const folders = props.folders ?? EMPTY_CAST_FOLDERS;
    const hidden = props.hiddenTiers ?? [];
    const [picked, setPicked] = useState<string[]>([]);
    const [menu, setMenu] = useState<CastMenu | null>(null);
    useEffect(() => {
        if (!menu) return;
        const close = () => setMenu(null);
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [menu]);
    const pick = (id: string, add: boolean) => setPicked((p) => (add ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));
    // H-RUN-19: a background group counts in "background" (it said "0 background" while a group existed).
    const counts = CAST_TIERS.map((t) => `${folders[t].length + (t === 'background' ? groups.length : 0)} ${t}`).join(' · ')
        + (folders.voices?.length ? ` · ${folders.voices.length} off screen` : '');
    const onScreen = CAST_TIERS.reduce((n, t) => n + folders[t].length, 0) + groups.length;

    // The background GROUPS (crowds): unchanged C10/C12 UI, shown inside the Background folder.
    const groupsBlock = (
        <div className="flex flex-col gap-2" data-background-groups="">
                    {groups.length === 0 && <div className="text-muted-foreground">No background groups yet. An orchestra or an audience goes here.</div>}
                    {groups.map((g) => (
                        <div key={g.id} className="flex flex-col gap-1 border-t pt-2" data-background-group={g.id}>
                            <div className="font-medium">{g.name}</div>
                            <div className="text-muted-foreground">{g.headcount} people{g.featuredCount ? ` · ${g.featuredCount} featured` : ''}</div>
                            {g.look && <div>{g.look}</div>}
                            <Collapsible defaultOpen={props.openSeatsOf?.includes(g.id)}>
                                <CollapsibleTrigger className="text-left text-muted-foreground underline-offset-2 hover:underline">
                                    Seats ({g.seats.length})
                                </CollapsibleTrigger>
                                <CollapsibleContent>
                                    {/* C12: the group opens like a folder — one block per section. */}
                                    {g.sections.map((sec) => (
                                        <div key={sec.id} className="mt-1 flex flex-col gap-0.5" data-section-id={sec.id}>
                                            <div className="flex items-center justify-between gap-1 text-muted-foreground">
                                                <span>{sec.label}{sec.cards ? ` · ${sec.cards} card${sec.cards === 1 ? '' : 's'}` : ''}</span>
                                                {props.onBreakApart && sec.cards < sec.seatIds.length && (
                                                    <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" data-break-apart={sec.id}
                                                        title="Give each seat in this row its own person (look + picture)"
                                                        onClick={() => props.onBreakApart!({ groupId: g.id, sectionId: sec.id })}>Break apart</Button>
                                                )}
                                            </div>
                                            <ul className="flex flex-col gap-0.5">
                                                {sec.seatIds.map((sid) => {
                                                    const s = g.seats.find((x) => x.id === sid);
                                                    if (!s) return null;
                                                    const here = featuring?.groupId === g.id && featuring.seatId === s.id;
                                                    const feature = (name: string, prop: string) => {
                                                        const a = { groupId: g.id, seatId: s.id, name, ...(prop ? { prop } : {}) };
                                                        if (s.card && props.onFeatureFromCard) props.onFeatureFromCard(a); else props.onFeature(a);
                                                        setFeaturing(null);
                                                    };
                                                    const buttons = (
                                                        <>
                                                            {s.featured
                                                                ? <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" data-unfeature={s.featured.id} onClick={() => props.onUnfeature(s.featured!.id)}>Back to group</Button>
                                                                : !here && <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" data-feature-seat={s.id} onClick={() => setFeaturing({ groupId: g.id, seatId: s.id })}>Feature</Button>}
                                                            {here && <FeatureForm onCancel={() => setFeaturing(null)} onSave={feature} />}
                                                        </>
                                                    );
                                                    const name = `${s.label}${s.featured ? ` — ${s.featured.name}${s.featured.prop ? ` (${s.featured.prop})` : ''}` : ''}`;
                                                    if (s.card) {
                                                        return (
                                                            <li key={s.id} data-seat-id={s.id}>
                                                                <PersonCard groupId={g.id} seatId={s.id} name={name} featured={!!s.featured} card={s.card}
                                                                    onSetLook={props.onSetSeatLook} onPicture={props.onMakeSeatPicture} buttons={buttons} />
                                                            </li>
                                                        );
                                                    }
                                                    return (
                                                        <li key={s.id} className="flex items-center justify-between gap-1" data-seat-id={s.id}>
                                                            <span className={s.featured ? 'font-medium' : ''}>{name}</span>
                                                            {buttons}
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </div>
                                    ))}
                                    <SeatsForm onAdd={(section, rows, perRow) => props.onAddSeats({ groupId: g.id, section, rows, perRow })} />
                                </CollapsibleContent>
                            </Collapsible>
                        </div>
                    ))}
                    {adding
                        ? <GroupForm onCancel={() => setAdding(false)} onSave={(a) => { props.onCreateGroup(a); setAdding(false); }} />
                        : <Button size="sm" variant="secondary" className="h-6 text-xs" onClick={() => setAdding(true)}>Add group</Button>}
        </div>
    );

    // Owner 2026-11-20: a one-line chip in the dock-button look; the full breakdown is its hover title (ONE string).
    return (
        <div className="bible-background-cast absolute left-6 top-6 z-20" data-background-cast="" onMouseDown={stop} onWheel={stop} onContextMenu={stop}>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <button type="button" className="bible-dock-mood-btn bible-cast-chip" title={`Cast · ${counts}`}>
                        {`Cast · ${onScreen}${folders.voices?.length ? ` · ${folders.voices.length} off screen` : ''}`}
                    </button>
                </PopoverTrigger>
                {/* no DOM (static-markup tests) = render in place; the app portals like every popover */}
                <PopoverContent side="bottom" align="start" portal={typeof document !== 'undefined'}
                    className="w-[300px] max-h-[70vh] overflow-y-auto p-3 text-xs"
                    onMouseDown={stop} onWheel={stop} onClick={(e) => { stop(e); setMenu(null); }} onContextMenu={stop}>
                <div className="flex flex-col gap-1.5">
                    {props.error && <div className="text-destructive" role="alert">{props.error}</div>}
                    {CAST_TIERS.map((t) => {
                        const isOpen = !hidden.includes(t);
                        const people = folders[t];
                        return (
                            <div key={t} className="flex flex-col gap-0.5" data-cast-folder={t}>
                                <button type="button" className="text-left font-medium hover:underline" aria-expanded={isOpen}
                                    title={isOpen ? 'Shown on the board — click to hide' : 'Hidden on the board — click to show'}
                                    onClick={() => props.onToggleTier?.(t)}
                                    onContextMenu={(e) => { e.preventDefault(); stop(e); setMenu({ kind: 'folder', tier: t, x: e.clientX, y: e.clientY }); }}>
                                    {isOpen ? '▾' : '▸'} {CAST_TIER_WORDS[t]} · {people.length}
                                </button>
                                {isOpen && (
                                    <div className="flex flex-col gap-0.5 pl-3">
                                        {people.length === 0 && <div className="text-muted-foreground">No one yet.</div>}
                                        {people.map((p) => {
                                            const on = picked.includes(p.id);
                                            return (
                                                <button key={p.id} type="button" data-cast-person={p.id} aria-pressed={on}
                                                    className={`text-left ${on ? 'font-medium text-foreground underline underline-offset-2' : 'text-muted-foreground hover:text-foreground'}`}
                                                    onClick={(e) => pick(p.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                                                    onContextMenu={(e) => {
                                                        e.preventDefault(); stop(e);
                                                        if (!on) setPicked([p.id]);
                                                        setMenu({ kind: 'move', x: e.clientX, y: e.clientY });
                                                    }}>
                                                    {p.name}
                                                </button>
                                            );
                                        })}
                                        {t === 'background' && <div className="-ml-3 mt-1">{groupsBlock}</div>}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    {/* KLOTHO-A2: off-screen people — voices, seen in photos, mentioned only. No tier, never on the floor plan. */}
                    {(folders.voices?.length ?? 0) > 0 && (
                        <div className="flex flex-col gap-0.5" data-cast-folder="voices">
                            <div className="font-medium">Off screen · {folders.voices!.length}</div>
                            <div className="flex flex-col gap-0.5 pl-3">
                                {folders.voices!.map((v) => <span key={v.id} data-cast-voice={v.id} data-off-screen={v.kind} className="text-muted-foreground">{v.name} · {OFF_SCREEN_WORDS[v.kind]}</span>)}
                            </div>
                        </div>
                    )}
                </div>
            {/* body portal: `fixed` inside the popover's transformed wrapper would sit off the mouse */}
            {menu && typeof document !== 'undefined' && createPortal(
                <div className="st-ctx fixed z-50 flex flex-col py-1" role="menu"
                    style={{ left: menu.x, top: menu.y }} onClick={stop} onPointerDown={stop}>
                    {menu.kind === 'folder' ? (
                        <button type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-muted"
                            onClick={() => { setPicked(folders[menu.tier].map((p) => p.id)); setMenu(null); }}>
                            Pick everyone in {CAST_TIER_WORDS[menu.tier]}
                        </button>
                    ) : CAST_TIERS.map((t) => (
                        <button key={t} type="button" role="menuitem" className="px-3 py-1 text-left hover:bg-muted"
                            onClick={() => { const ids = picked; setPicked([]); setMenu(null); props.onMoveCast?.(ids, t); }}>
                            {CAST_TIER_WORDS[t]}
                        </button>
                    ))}
                </div>, document.body,
            )}
                </PopoverContent>
            </Popover>
        </div>
    );
}

/** C12: one broken-apart seat — small portrait, editable look, Picture / Feature. */
function PersonCard(p: {
    groupId: string; seatId: string; name: string; featured: boolean; card: SeatCard; buttons: React.ReactNode;
    onSetLook?: (a: { groupId: string; seatId: string; look: string }) => void;
    onPicture?: (a: { groupId: string; seatId: string }) => void;
}) {
    const url = useMediaUrl(p.card.pictureKey);
    const [editing, setEditing] = useState(false);
    const [look, setLook] = useState(p.card.look ?? '');
    return (
        <div className="flex gap-1.5 rounded border p-1" data-person-card={p.seatId}>
            <div className="h-10 w-8 shrink-0 overflow-hidden rounded bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url && <img src={url} alt={p.name} className="h-full w-full object-cover" />}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={p.featured ? 'font-medium' : ''}>{p.name}</span>
                {editing ? (
                    <span className="flex items-center gap-1">
                        <Input className="h-5 px-1 text-xs" aria-label="Look" value={look} onChange={(e) => setLook(e.target.value)} />
                        <Button size="sm" className="h-5 px-1.5 text-xs" onClick={() => { p.onSetLook?.({ groupId: p.groupId, seatId: p.seatId, look }); setEditing(false); }}>Save</Button>
                    </span>
                ) : (
                    <button type="button" className="text-left text-muted-foreground hover:underline" data-seat-look={p.seatId}
                        disabled={!p.onSetLook} onClick={() => { setLook(p.card.look ?? ''); setEditing(true); }}>{p.card.look || 'Add a look'}</button>
                )}
                <span className="flex items-center gap-1">
                    {p.onPicture && (
                        <Button size="sm" variant="ghost" className="h-5 px-1.5 text-xs" data-seat-picture={p.seatId}
                            title="Make this person's picture (uses your picture key)" onClick={() => p.onPicture!({ groupId: p.groupId, seatId: p.seatId })}>
                            {p.card.pictureKey ? 'Redo picture' : 'Picture'}
                        </Button>
                    )}
                    {p.buttons}
                </span>
            </div>
        </div>
    );
}

function GroupForm({ onSave, onCancel }: { onSave: (a: { name: string; headcount: number; look: string }) => void; onCancel: () => void }) {
    const [name, setName] = useState('');
    const [count, setCount] = useState('');
    const [look, setLook] = useState('');
    return (
        <div className="flex flex-col gap-1 border-t pt-2" data-new-group="">
            <Input className="h-6 px-2 text-xs" placeholder="Name (e.g. Concert audience)" value={name} onChange={(e) => setName(e.target.value)} />
            <Input className="h-6 px-2 text-xs" placeholder="How many people" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            <Input className="h-6 px-2 text-xs" placeholder="Look: ages, wardrobe, era" value={look} onChange={(e) => setLook(e.target.value)} />
            <div className="flex gap-1">
                <Button size="sm" className="h-6 text-xs" onClick={() => onSave({ name, headcount: Number(count), look })}>Save group</Button>
                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={onCancel}>Cancel</Button>
            </div>
        </div>
    );
}

function SeatsForm({ onAdd }: { onAdd: (section: string, rows: number, perRow: number) => void }) {
    const [section, setSection] = useState('');
    const [rows, setRows] = useState('1');
    const [per, setPer] = useState('');
    return (
        <div className="mt-1 flex items-center gap-1" data-add-seats="">
            <Input className="h-6 w-24 px-1.5 text-xs" placeholder="Section" value={section} onChange={(e) => setSection(e.target.value)} />
            <Input className="h-6 w-10 px-1.5 text-xs" aria-label="Rows" inputMode="numeric" value={rows} onChange={(e) => setRows(e.target.value)} />
            <span>×</span>
            <Input className="h-6 w-10 px-1.5 text-xs" aria-label="Seats per row" placeholder="seats" inputMode="numeric" value={per} onChange={(e) => setPer(e.target.value)} />
            <Button size="sm" variant="ghost" className="h-6 px-1.5 text-xs" onClick={() => onAdd(section, Number(rows), Number(per))}>Add seats</Button>
        </div>
    );
}

function FeatureForm({ onSave, onCancel }: { onSave: (name: string, prop: string) => void; onCancel: () => void }) {
    const [name, setName] = useState('');
    const [prop, setProp] = useState('');
    return (
        <span className="flex items-center gap-1" data-feature-form="">
            <Input className="h-5 w-20 px-1 text-xs" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input className="h-5 w-16 px-1 text-xs" placeholder="Prop" value={prop} onChange={(e) => setProp(e.target.value)} />
            <Button size="sm" className="h-5 px-1.5 text-xs" onClick={() => onSave(name, prop.trim())}>Feature</Button>
            <Button size="sm" variant="ghost" className="h-5 px-1 text-xs" aria-label="Cancel" onClick={onCancel}>×</Button>
        </span>
    );
}

/** The connected section: reads the Story Bible, calls the shared actions, shows errors loudly. */
export default function BackgroundCastPanel() {
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    const lines = useScreenplayStore((s) => s.document?.lines);
    const hiddenTiers = useBibleViewStore((s) => s.hiddenTiers);
    const scenes = useProjectStore((s) => s.project?.scenes);
    const folders = useMemo(() => castFolders(entities ?? [], speakingNames(lines ?? []), scenes), [entities, lines, scenes]);
    const groups = useMemo(() => {
        const es = entities ?? [];
        return backgroundGroups(es).map((g) => summarizeGroup(es, g));
    }, [entities]);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const fail = (what: string, err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(`${what}: ${msg}`);
        appToast.error(`${what}.`, msg, 'Story Bible');
    };
    const run = (what: string, fn: () => void) => {
        try { fn(); setError(null); }
        catch (err) { fail(what, err); }
    };
    return (
        <BackgroundCastView
            groups={groups}
            error={error}
            folders={folders}
            hiddenTiers={hiddenTiers}
            onToggleTier={(t) => useBibleViewStore.getState().toggleTier(t)}
            onMoveCast={(ids, tier) => {
                // Same action as the AD's setCastTier (names: [..]): moveCast → setCastTier per person.
                const r = moveCast(ids, tier);
                if (r.failed.length === 0) { setError(null); return; }
                const msg = moveReport(r, (id) => (entities ?? []).find((e) => e.id === id)?.name);
                setError(msg);
                appToast.error(`Could not move everyone to ${CAST_TIER_WORDS[tier]}.`, msg, 'Story Bible');
            }}
            onCreateGroup={(a) => run('Could not add the group', () => { createGroup(a); })}
            onAddSeats={(a) => run('Could not add the seats', () => { addSeatsToGroup(a); })}
            onFeature={(a) => run('Could not feature that person', () => { featureSeat(a); })}
            onUnfeature={(id) => run('Could not put them back in the group', () => { unfeature(id); })}
            onBreakApart={(a) => run('Could not break that section apart', () => { breakApartSection(a); })}
            onSetSeatLook={(a) => run('Could not save the look', () => { setSeatLook(a); })}
            onFeatureFromCard={(a) => run('Could not feature that person', () => { featureFromCard(a); })}
            onMakeSeatPicture={(a) => {
                const k = `${a.groupId}:${a.seatId}`;
                if (busy) return; // one picture at a time (each costs money)
                setBusy(k);
                makeSeatPicture(a).then(() => setError(null), (err) => fail('Could not make the picture', err)).finally(() => setBusy(null));
            }}
        />
    );
}
