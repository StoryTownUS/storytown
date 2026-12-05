/* ═══════════════════════════════════════════════════════════════
   AD struggles shape (OBS-3) — types + tiny constants only, CLIENT-SAFE.
   The AD tab imports this; the detectors live in ad-struggles.ts
   (server only: person labels hash ids with node:crypto).
   ═══════════════════════════════════════════════════════════════ */

/** The kinds, in the order the section lists them. */
export const STRUGGLE_KINDS = ['tool-failed', 'garbled', 'cant', 'asked-again', 'stopped'] as const;
export type StruggleKind = (typeof STRUGGLE_KINDS)[number];

/** Plain words for each kind (the group headings). */
export const STRUGGLE_LABEL: Record<StruggleKind, string> = {
    'tool-failed': 'Tool failed',
    garbled: 'Tool call garbled',
    cant: 'Said it can’t',
    'asked-again': 'Asked again',
    stopped: 'Stopped / errored',
};

export interface StruggleLine {
    kind: StruggleKind;
    /** ISO time of the moment (the page shows it in the viewer's own time zone). */
    at: string;
    /** Same label as the People tab ("the owner (you)" / "Person 1234"). */
    person: string;
    /** The project's NAME (never its id). */
    project: string;
    /** The short line. Research-off people: only the kind + tool + reason code, never their words. */
    text: string;
    /** OBS-MORE: the same line uncut (≤ 2000 chars) for "More" — only set when it is longer than `text`, and
     *  only for people whose words may be shown (same rule as `text`). */
    full?: string;
    /** The conversation to open (null = no recorded conversation to open). */
    sessionId: string | null;
    /** The exact spot in that conversation: `turn-<seq>` (a chat item) or `call-<id>` (a model call). */
    anchor: string | null;
    /** OBS-4: only set on `kind: 'tool-failed'` lines — which of the 6 reasons this refusal was. */
    category?: FailureCategory;
}

/* ─── OBS-4: splitting "Tool failed" into real problems vs honest no's ───
   Every `tool-step` failure is sorted into one of 6 reasons (`FailureCategory`), which then roll up
   into one of 4 top-line buckets (`StruggleBucket`): REAL problems first, then honest no's, quality
   catches, tests on purpose (hidden by default). Only `kind: 'tool-failed'` lines carry a category —
   every other kind (garbled / cant / asked-again / stopped) always counts as a real problem. */

/** The 6 reasons a `tool-step` failed, in display order within the "Tool failed" group. */
export const FAILURE_CATEGORIES = ['asked-wrongly', 'app-crash', 'provider-failed', 'honest-no', 'quality-check', 'test-on-purpose'] as const;
export type FailureCategory = (typeof FAILURE_CATEGORIES)[number];

/** Plain words for each reason (the sub-heading under "Tool failed"). */
export const FAILURE_CATEGORY_LABEL: Record<FailureCategory, string> = {
    'asked-wrongly': 'Asked wrongly',
    'app-crash': 'App crash',
    'provider-failed': 'Provider failed',
    'honest-no': 'Honest no (rule or limit)',
    'quality-check': 'Quality check caught it',
    'test-on-purpose': 'Test on purpose',
};

/** The 4 top-line buckets, in the order the top line lists them (real problems first). */
export const STRUGGLE_BUCKETS = ['real', 'honest-no', 'quality', 'test'] as const;
export type StruggleBucket = (typeof STRUGGLE_BUCKETS)[number];

export const BUCKET_LABEL: Record<StruggleBucket, string> = {
    real: 'Real problems',
    'honest-no': "Honest no's",
    quality: 'Quality catches',
    test: 'Tests',
};

/** Which top-line bucket each of the 6 reasons rolls up into. */
export const CATEGORY_BUCKET: Record<FailureCategory, StruggleBucket> = {
    'asked-wrongly': 'real',
    'app-crash': 'real',
    'provider-failed': 'real',
    'honest-no': 'honest-no',
    'quality-check': 'quality',
    'test-on-purpose': 'test',
};

/** A line's bucket: every non-`tool-failed` kind is always a real problem. */
export function bucketOf(l: Pick<StruggleLine, 'kind' | 'category'>): StruggleBucket {
    return l.kind === 'tool-failed' ? CATEGORY_BUCKET[l.category ?? 'app-crash'] : 'real';
}

export interface FailingTool {
    tool: string;
    label: string;
    failures: number;
    lastReason: string;
    /** obs-buttons: the same reason uncut (≤ 2000 chars) — what the reason cell opens to. Absent on older servers. */
    lastFull?: string;
    lastAt: string;
}

export interface StrugglesReport {
    /** Newest first. */
    lines: StruggleLine[];
    totals: Record<StruggleKind, number>;
    /** OBS-4: the top line — real problems, honest no's, quality catches, tests (line counts). */
    buckets: Record<StruggleBucket, number>;
    /** The tools that fail most (at most 5), most failures first — REAL problems only (OBS-4). */
    topTools: FailingTool[];
    /** obs-honest-counts: tool steps that were the app asking the director to approve (pay card / change question,
     *  recorded `status: 'needs-approval'`). Neutral — never a failure, never in a bucket. Absent on older servers. */
    asked?: number;
}

/** obs-honest-counts: a recorded tool step that is the app asking the director's yes (the executor's own status). */
export const isApprovalQuestion = (p: { status?: unknown } | null | undefined): boolean => p?.status === 'needs-approval';
/** The plain words for that neutral count, on every observability page. */
export const ASKED_LABEL = 'Asked you to approve';

/** Where a turn / call lives in the open conversation (ConversationsView puts these ids on the elements). */
export const turnAnchor = (seq: number) => `turn-${seq}`;
export const callAnchor = (callId: string) => `call-${callId}`;
