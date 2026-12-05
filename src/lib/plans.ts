/* Plans — the ONE source of truth for Free / Pro (Job 50).
 * Spec: ~/StoryTown/internal/plan-billing-build-for-axon-2026-11-02.md §1, §5.4.
 * Everything that shows a plan name, a quota or a price reads it from here.
 * Payments (Job 54): Stripe TEST mode, prices by lookup key — see src/lib/billing/stripe-map.ts.
 * React-free on purpose (headless code may import it). */

export type PlanId = 'free' | 'pro';

/** `Infinity` = unlimited. */
export interface Plan {
    id: PlanId;
    name: string;
    /** Cloud projects at a time (local projects are always unlimited). */
    cloudProjects: number;
    /** Cloud media quota, in bytes. */
    bytes: number;
    /** Version history kept, in days. */
    historyDays: number;
    /** AD-P2 (owner 2026-11-06): may the director switch AD personalities? Free = ONE personality,
     *  picked once (re-picking it and Plain AD stay allowed); Pro = switch anytime. Checked ONLY by
     *  assistant-director/ad-persona-switch.ts decidePersonaSwitch (every door goes through it). */
    personalitySwitch: boolean;
    /** Training Studio (owner 2026-11-12): paid plans only. Checked by the /training page and the AD's training
     *  tools; the storage itself is locked in the database (migration 025, has_paid_plan). */
    trainingStudio: boolean;
    /** What the plan includes, plain words, one line each. */
    includes: string[];
}

export const MB = 1024 ** 2;
export const GB = 1024 ** 3;

export const FREE: Plan = {
    id: 'free',
    name: 'Free',
    cloudProjects: 3,
    bytes: 500 * MB,
    historyDays: 30,
    personalitySwitch: false,
    trainingStudio: false,
    includes: [
        'Every tool',
        'Unlimited projects on this computer',
        '3 projects in the cloud at a time',
        '500 MB of cloud storage, full resolution',
        '30 days of version history',
        'Proof of authorship, always free',
        '1 AD personality, picked once',
    ],
};

/** Pro storage — "Pro, and next to it you select how much space you need" (Job 53).
 *  ONE plan, three stops. Whole US dollars; yearly is shown FIRST, monthly second.
 *  10 GB = minimum and default. */
export const PRO_STORAGE_STOPS = [
    { gb: 10, yearlyPerMonth: 4, yearlyTotal: 48, monthly: 6 },
    { gb: 50, yearlyPerMonth: 6, yearlyTotal: 72, monthly: 10 },
    { gb: 100, yearlyPerMonth: 7, yearlyTotal: 84, monthly: 14 },
] as const;

export type ProStorageStop = (typeof PRO_STORAGE_STOPS)[number];
export type ProStorageGb = ProStorageStop['gb'];

/** The default / minimum stop (10 GB). */
export const PRO_DEFAULT_STOP: ProStorageStop = PRO_STORAGE_STOPS[0];

/** GIVE PRO (owner 2026-11-18): a Pro gift is always this stop. The ONE source — the Guests route reads it;
 *  lock `pro-gift-lock.test.ts` pins it. */
export const PRO_GIFT_STORAGE_GB: ProStorageGb = 10;

/** user_tiers.pro_storage_gb → stop. Missing / unknown → 10 GB (never hand out more by accident). */
export function proStorageStop(gb: number | null | undefined): ProStorageStop {
    return PRO_STORAGE_STOPS.find(s => s.gb === gb) ?? PRO_DEFAULT_STOP;
}

/** Slider stop label, plain numbers: "10 GB". */
export const proStopLabel = (s: ProStorageStop): string => `${s.gb} GB`;

/** A stop's offer, yearly FIRST: "$7/mo, billed $84 a year", then "$9 month-to-month". */
export function proOffer(gb?: number | null): ReadonlyArray<{ id: 'yearly' | 'monthly'; label: string }> {
    const s = proStorageStop(gb);
    return [
        { id: 'yearly', label: `$${s.yearlyPerMonth}/mo, billed $${s.yearlyTotal} a year` },
        { id: 'monthly', label: `$${s.monthly} month-to-month` },
    ];
}

/** What Upgrade will charge for a stop + interval, before tax (Job 54): "$84 a year" / "$9 a month". */
export function proChargeWords(gb: number | null | undefined, interval: 'yearly' | 'monthly'): string {
    const s = proStorageStop(gb);
    return interval === 'yearly' ? `$${s.yearlyTotal} a year` : `$${s.monthly} a month`;
}

/** Yearly saving vs paying month-to-month for 12 months, whole percent (Job 55): 10 GB → 33. */
export function yearlySavingPercent(gb: number | null | undefined): number {
    const s = proStorageStop(gb);
    const twelve = s.monthly * 12;
    return twelve > 0 ? Math.round(((twelve - s.yearlyTotal) / twelve) * 100) : 0;
}

/** The stop that saves the most paying yearly — gets the small "Best value" label (Job 55). Today: 100 GB. */
export function bestValueGb(): ProStorageGb {
    return PRO_STORAGE_STOPS.reduce((best, s) => (yearlySavingPercent(s.gb) > yearlySavingPercent(best.gb) ? s : best)).gb;
}

/** Short price for a button (Job 55): "$84/yr" / "$9/mo". */
export function proShortPrice(gb: number | null | undefined, interval: 'yearly' | 'monthly'): string {
    const s = proStorageStop(gb);
    return interval === 'yearly' ? `$${s.yearlyTotal}/yr` : `$${s.monthly}/mo`;
}

const STOP_WORDS = PRO_STORAGE_STOPS.map(proStopLabel);

const proPlan = (s: ProStorageStop): Plan => ({
    id: 'pro',
    name: 'Pro',
    cloudProjects: Infinity,
    bytes: s.gb * GB,
    historyDays: Infinity,
    personalitySwitch: true,
    trainingStudio: true,
    includes: [
        'Everything in Free',
        'Unlimited projects in the cloud',
        `Cloud storage you choose: ${STOP_WORDS.slice(0, -1).join(', ')} or ${STOP_WORDS[STOP_WORDS.length - 1]}`,
        'Sync between web and desktop on every device',
        'Full version history',
        'Switch AD personalities anytime',
        'Training Studio: train your actors and film looks on your own cloud GPU',
        'Rent a cloud GPU for your shots in one click, billed by the hour on your own RunPod account', // canRentGpu() (cloud-gpu.ts)
    ],
});

/** One Plan object per stop, identity-stable (`planFor('pro') === PRO`). */
const PRO_BY_GB: ReadonlyMap<number, Plan> = new Map(PRO_STORAGE_STOPS.map(s => [s.gb, proPlan(s)]));

/** Pro at the default stop (10 GB). A user's real quota: `planFor(tier, proStorageGb)`. */
export const PRO: Plan = PRO_BY_GB.get(PRO_DEFAULT_STOP.gb)!;

export const PLANS: Record<PlanId, Plan> = { free: FREE, pro: PRO };

/** Every quota the server can enforce: Free + Pro at each stop. */
export const ALL_PLANS: ReadonlyArray<Plan> = [FREE, ...PRO_BY_GB.values()];

/** Pro prices at the default stop (10 GB). Per stop: `PRO_STORAGE_STOPS` / `proOffer(gb)`. */
export const PRO_PRICES = {
    yearly: { perYear: PRO_DEFAULT_STOP.yearlyTotal, perMonth: PRO_DEFAULT_STOP.yearlyPerMonth },
    monthly: { perMonth: PRO_DEFAULT_STOP.monthly },
} as const;

/** Offer lines at the default stop: yearly first, monthly second. */
export const PRO_OFFER = proOffer(PRO_DEFAULT_STOP.gb);

/** The Bill-of-Rights line shown on the Plan tab. */
/** Owner 2026-11-02: the motto from the Bill of Rights, shown on the Plan tab. */
export const PLAN_MOTTO = 'Invisible to your audience, frictionless for you.';
/** Owner 2026-11-02: honest, patron-style. NOT "free" (users pay providers on their own keys) and NOT
 *  "we only charge for storage" — Pro is support for the people building it. */
export const NO_FEES_LINE = 'Story Town never adds a fee to your generations — you pay the AI companies directly with your own keys. Pro is how you support us: it keeps the software improving and your cloud running. Thank you for backing the work.';

/** A plan's price in words, at that plan's own stop: "$0" / "$4/mo, billed $48 a year or $6 month-to-month". */
export function priceWords(p: Plan): string {
    return p.id === 'free' ? '$0' : proOffer(p.bytes / GB).map(o => o.label).join(' or ');
}

/** user_tiers.tier (+ user_tiers.pro_storage_gb) → plan.
 *  'free' → Free; 'pro' and legacy 'solo'/'studio' → Pro at the chosen stop (missing/unknown stop → 10 GB).
 *  Unknown / missing tier → Free (never hand out Pro by accident). */
/** The tier read failed (owner 2026-11-29: said plainly, never a silent fall back to Free). */
export const PLAN_READ_ERROR_LINE = "Couldn't read your plan — check your connection";

export function planFor(tier: string | null | undefined, storageGb?: number | null): Plan {
    switch (tier) {
        case 'pro':
        case 'solo':
        case 'studio':
            return PRO_BY_GB.get(proStorageStop(storageGb).gb)!;
        default:
            return FREE;
    }
}

/** Bytes as the meter shows them: "100 MB", "50 GB", "1.25 GB". */
export function formatBytes(b: number): string {
    if (b >= GB) {
        const g = b / GB;
        return (Number.isInteger(g) ? String(g) : g.toFixed(2)) + ' GB';
    }
    return Math.max(1, Math.round(b / MB)) + ' MB';
}

/** "3 cloud projects" / "Unlimited projects", "30 days" / "Unlimited" — plain words. */
export function cloudProjectsWords(p: Plan): string {
    return p.cloudProjects === Infinity ? 'Unlimited cloud projects' : `${p.cloudProjects} cloud project${p.cloudProjects === 1 ? '' : 's'} at a time`;
}
export function historyWords(p: Plan): string {
    return p.historyDays === Infinity ? 'Full version history' : `${p.historyDays} days of version history`;
}

/** The Cloud storage line: "200 MB of 500 MB · 40% full" (Free) / "of 10 GB" (Pro). */
export function storageLine(usedBytes: number, plan: Plan, hasFiles = usedBytes > 0): { text: string; pct: number; over: boolean } {
    const pct = Math.min(100, (usedBytes / plan.bytes) * 100);
    const over = usedBytes > plan.bytes;
    const text = !hasFiles
        ? `Nothing in the cloud yet · ${formatBytes(plan.bytes)} free`
        : `${formatBytes(usedBytes)} of ${formatBytes(plan.bytes)} · ${Math.round(pct)}% full${over ? ' — over' : ''}`;
    return { text, pct, over };
}

/** Payments switch (owner 2026-11-02): until the LIVE Stripe account is activated, the Plan tab shows
 *  everything but buying/changing is closed ("Payments open soon"). Set NEXT_PUBLIC_PAYMENTS_OPEN=1
 *  (Vercel + .env.local) to open. Not a secret — just a public on/off. */
export const PAYMENTS_OPEN = process.env.NEXT_PUBLIC_PAYMENTS_OPEN === '1';
export const PAYMENTS_SOON_NOTE = 'Payments open soon — thank you for your patience.';

/** Biggest yearly saving across the stops — the "Save up to 50%" next to the Yearly toggle. */
export function maxYearlySavingPercent(): number {
    return Math.max(...PRO_STORAGE_STOPS.map(s => yearlySavingPercent(s.gb)));
}
