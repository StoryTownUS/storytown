/* app-events — the shape both sides share (PURE, no stores: api-auth-fetch loads it on every page).
   One event = one row of public.app_events (supabase/migrations/034_app_events.sql). */

export type AppEventKind = 'page' | 'action' | 'ai-call' | 'error';
export type AppEventLevel = 'ok' | 'question' | 'warning' | 'error';

/** One event as the browser sends it. The user id is never in it: the server takes it from the checked sign-in. */
export interface AppEvent {
    /** Made where the event happened: a second send of the same id is refused by the table. */
    id: string;
    sessionId: string;
    adSessionId: string | null;
    adTurn: number | null;
    projectId: string | null;
    page: string | null;
    kind: AppEventKind;
    name: string;
    part: string | null;
    level: AppEventLevel;
    detail: Record<string, unknown>;
    /** When it happened, ISO. */
    at: string;
}

export const BATCH_MAX = 50;
/** Kept small: the queue lives in localStorage (a few hundred bytes a row). */
export const QUEUE_MAX = 500;

/* ─── Sections: path → what `page` says, its plain name, its X-Ray part (a test checks every part exists) ─── */

export interface Section { page: string; name: string; part: string }
export const SETTINGS_SECTION: Section = { page: 'settings', name: 'Opened Settings', part: 'accounts' };
export const SECTIONS: readonly (Section & { path: string })[] = [
    { path: '/develop', page: 'write', name: 'Opened Write', part: 'writing' },
    { path: '/bible', page: 'visualize', name: 'Opened Visualize: Story Bible', part: 'story-bible' },
    { path: '/coverage', page: 'visualize', name: 'Opened Visualize: Coverage', part: 'coverage' },
    { path: '/storyboard', page: 'visualize', name: 'Opened Visualize: Storyboard', part: 'storyboard' },
    { path: '/muybridge', page: 'muybridge', name: 'Opened Muybridge', part: 'muybridge' },
    { path: '/training', page: 'training', name: 'Opened Training', part: 'lab' },
    { path: '/observability', page: 'observability', name: 'Opened Observability', part: 'owner-observability' },
    { path: '/academy', page: 'academy', name: 'Opened Academy', part: 'academy' },
    { path: '/lab', page: 'lab', name: 'Opened Lab', part: 'lab' },
    { path: '/look', page: 'look', name: 'Opened Look', part: 'lab' },
    { path: '/ltx-editor', page: 'ltx-editor', name: 'Opened the LTX editor', part: 'editing-timeline' },
    { path: '/mobile', page: 'mobile', name: 'Opened the mobile page', part: 'app-shell' },
    { path: '/account', page: 'account', name: 'Opened Account', part: 'accounts' },
    { path: '/connect', page: 'connect', name: 'Opened Connect', part: 'accounts' },
    { path: '/dev', page: 'dev', name: 'Opened a developer page', part: 'dev-tools' },
    { path: '/test', page: 'dev', name: 'Opened a developer page', part: 'dev-tools' },
    { path: '/landing', page: 'landing', name: 'Opened a public page', part: 'public-site' },
];
export function sectionOf(pathname: string): Section {
    const s = SECTIONS.find((x) => pathname === x.path || pathname.startsWith(`${x.path}/`));
    if (s) return { page: s.page, name: s.name, part: s.part };
    return pathname === '/' ? { page: 'home', name: 'Opened Home', part: 'app-shell' } : { page: 'other', name: 'Opened another page', part: 'app-shell' };
}

/* ─── One header on a recorded person's own /api calls: which tab / page / AD turn a server-side AI call belongs to ─── */

export const APP_EVENT_HEADER = 'x-app-event';
export type AppEventFrom = Pick<AppEvent, 'sessionId' | 'adSessionId' | 'adTurn' | 'projectId' | 'page'>;

let source: (() => AppEventFrom | null) | null = null;
export function setAppEventSource(fn: (() => AppEventFrom | null) | null): void { source = fn; }
export function appEventHeader(): string | null {
    const from = source?.();
    return from ? encodeURIComponent(JSON.stringify(from)) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const text = (v: unknown, max: number): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);

/** The "where it came from" fields, checked (never trusted as sent). null = no browser session = nothing to record. */
export function checkFrom(v: unknown): AppEventFrom | null {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    if (!isUuid(o.sessionId)) return null;
    const inTurn = isUuid(o.adSessionId) && Number.isInteger(o.adTurn) && (o.adTurn as number) > 0 && (o.adTurn as number) < 2 ** 31;
    return {
        sessionId: o.sessionId,
        adSessionId: inTurn ? (o.adSessionId as string) : null,
        adTurn: inTurn ? (o.adTurn as number) : null,
        projectId: text(o.projectId, 200),
        page: text(o.page, 60),
    };
}
export function readAppEventHeader(raw: string | null): AppEventFrom | null {
    if (!raw) return null;
    try { return checkFrom(JSON.parse(decodeURIComponent(raw))); } catch { return null; } // not a header this app wrote
}
