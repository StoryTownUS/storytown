/* ═══════════════════════════════════════════════════════════════
   previs-2b (owner GO 2026-11-30: "a menu you type in, self-completing, like a search — there will be 2,000 actions")
   — the rows of the directing box (components/coverage/ActionPick DirectBox): every movement of every library + the
   host's direction commands (Walk to… / Stays put / Face… / Body… in the room; the Blocking's own in 2D).
     directRows(commands)       all rows (commands first, then the movements in catalogue order)
     COMMON_MOVEMENT_IDS        the ~8 the empty box shows
     rankDirectRows(rows, q)    what the box lists for the typing: cmdk's OWN scorer (`defaultFilter`, Paco Coursey, MIT —
                                https://github.com/pacocoursey/cmdk) over name + `words` + group, best first; empty = the
                                commands + the common ones. The box renders exactly this list (shouldFilter off) so the
                                lock test and the screen are one path.
   PURE data (+ cmdk's pure scorer). No store.
   ═══════════════════════════════════════════════════════════════ */

import { defaultFilter } from 'cmdk';
import { MOVEMENTS, MOVEMENT_GROUPS } from './movements';

export interface DirectRow {
    /** 'cmd:<id>' (a host command) or the movement id ('ual:Walk_Loop'). Unique. */
    key: string;
    kind: 'command' | 'movement';
    /** The command id / movement id. */
    id: string;
    label: string;
    /** The small grey word on the right ("direct", "sit", "weapon"). */
    group: string;
    keywords: readonly string[];
}

export interface DirectCommand { id: string; label: string; keywords?: readonly string[]; group?: string }

/** The empty box (owner: Stand, Talk, Walk, Walk slowly, Sit down, Sitting, Stand up, Run). The library has no slow
 *  walk yet — "Walk — formal" (paces, strides) stands in its slot; Run = Sprint (its words: runs, run). */
export const COMMON_MOVEMENT_IDS: readonly string[] = [
    'ual:Idle_Loop', 'ual:Idle_Talking_Loop', 'ual:Walk_Loop', 'ual:Walk_Formal_Loop',
    'ual:Sitting_Enter', 'ual:Sitting_Idle_Loop', 'ual:Sitting_Exit', 'ual:Sprint_Loop',
];

const groupLabel = new Map(MOVEMENT_GROUPS.map((g) => [g.id, g.label.toLowerCase()]));

export function directRows(commands: readonly DirectCommand[] = []): DirectRow[] {
    return [
        ...commands.map((c): DirectRow => ({ key: `cmd:${c.id}`, kind: 'command', id: c.id, label: c.label, group: c.group ?? 'direct', keywords: c.keywords ?? [] })),
        ...MOVEMENTS.map((m): DirectRow => {
            const group = groupLabel.get(m.group) ?? m.group;
            return { key: m.id, kind: 'movement', id: m.id, label: m.name, group, keywords: [...m.words, group] };
        }),
    ];
}

/** What the box lists for `query`: empty = commands + COMMON_MOVEMENT_IDS (in that order); else every row cmdk's
 *  defaultFilter scores above 0, best first (a tie keeps catalogue order). */
export function rankDirectRows(rows: readonly DirectRow[], query: string): DirectRow[] {
    const q = query.trim();
    if (!q) {
        const common = COMMON_MOVEMENT_IDS.map((id) => rows.find((r) => r.kind === 'movement' && r.id === id)).filter((r): r is DirectRow => !!r);
        return [...rows.filter((r) => r.kind === 'command'), ...common];
    }
    return rows
        .map((r, i) => ({ r, i, s: defaultFilter(r.label, q, [...r.keywords]) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .map((x) => x.r);
}
