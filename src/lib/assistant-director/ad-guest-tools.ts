/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the GUEST PASS door (KEY-G2, owner only)

   ONE action, TWO doors: these tools call the SAME functions as the
   Guests tab's buttons on /observability (lib/observability/guests-actions:
   addGuestBudget / setGuestActive, both read the list back after the
   change). No copied logic here: only finding the guest by the owner's
   words and the reply sentence.

   Owner only: the server answers 404 to anyone else and that 404 IS the
   guard (the AD says so plainly). Keys are NEVER an AD tool: a key is typed
   only by the owner, on the page.
   Turning a guest OFF asks first (plain yes/no via `destroys`, no money
   talk); adding budget and turning ON just run.
   Department 'guests' (ad-areas): shown on the page /observability lives on
   ('welcome'), behind "More tools" everywhere else. Lazy imports keep this
   module importable headless.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';

const fail = (message: string): ADToolResult => ({ ok: false, message });
const guestWords = (args: Record<string, unknown>) => String(args.guest ?? '').trim();

async function theGuest(args: Record<string, unknown>) {
    const ga = await import('@/lib/observability/guests-actions');
    const list = await ga.loadGuests();
    if (!list.ok) return { ga, error: list.error } as const;
    const hit = ga.findGuest(list.guests, guestWords(args));
    if (!hit.ok) return { ga, error: hit.error } as const;
    return { ga, guest: hit.guest } as const;
}

export const addGuestBudget: ADTool = {
    key: 'addGuestBudget',
    area: 'guests',
    label: 'Give a guest more budget',
    description:
        "Owner only: raise one guest pass's AI budget by some dollars (\"give guest 2 another $5\"). " +
        'Runs at once and reads the new budget back. Only the StoryTown owner can do this; anyone else gets a plain refusal.',
    classification: 'reversible',
    params: [
        { id: 'guest', type: 'string', required: true, description: 'Which guest: their name as listed ("Guest 2"), or their e-mail.' },
        { id: 'dollars', type: 'number', required: true, description: 'How many dollars to ADD to their budget (e.g. 5). More than 0.' },
    ],
    run: async (args) => {
        const dollars = Number(args.dollars);
        if (!Number.isFinite(dollars) || dollars <= 0) return fail('Say how many dollars to add (more than $0).');
        const g = await theGuest(args);
        if ('error' in g) return fail(g.error ?? 'No guest found.');
        const r = await g.ga.addGuestBudget(g.guest, Math.round(dollars * 100));
        if (!r.ok) return fail(r.error);
        const now = r.list.guests.find((x) => x.userId === g.guest.userId)!;
        return {
            ok: true,
            message: `${r.line}. ${g.ga.guestName(now)} has now used ${g.ga.money(now.spentCents)} of ${g.ga.money(now.budgetCents)} (read back from the guest list).`,
            data: { budgetCents: now.budgetCents, spentCents: now.spentCents },
        };
    },
};

export const setGuestOn: ADTool = {
    key: 'setGuestOn',
    area: 'guests',
    label: 'Turn a guest on or off',
    description:
        'Owner only: turn one guest pass on (they can use the AI again) or off (they cannot until turned back on; their work stays). ' +
        'Turning off asks the director first. Reads the new state back.',
    classification: 'reversible',
    params: [
        { id: 'guest', type: 'string', required: true, description: 'Which guest: their name as listed ("Guest 2"), or their e-mail.' },
        { id: 'on', type: 'boolean', required: true, description: 'true = turn on, false = turn off.' },
    ],
    destroys: (args) => (args.on === false
        ? `Turn off ${guestWords(args) || 'this guest'}? They can't use the AI on StoryTown until you turn them back on. Their work stays.`
        : null),
    run: async (args) => {
        if (typeof args.on !== 'boolean') return fail('Say on (true) or off (false).');
        const g = await theGuest(args);
        if ('error' in g) return fail(g.error ?? 'No guest found.');
        const r = await g.ga.setGuestActive(g.guest, args.on);
        if (!r.ok) return fail(r.error);
        return { ok: true, message: `${r.line} (read back from the guest list).`, data: { active: args.on } };
    },
};

export const AD_GUEST_TOOLS: readonly ADTool[] = [addGuestBudget, setGuestOn];
