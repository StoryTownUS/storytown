// REPORTS-B1: browser half of in-app reports — context, sendBugReport, automatic error reporter.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screenOf, reportContext, sendBugReport, postReport } from '@/lib/reports/client';
import {
    installErrorReporter,
    __resetErrorReporterForTests,
    AUTO_REPORT_CAP_PER_MIN,
    REPORTER_TAG,
} from '@/lib/reports/auto-errors';
import { REPORT_LIMITS } from '@/lib/reports/contract';
import { useErrorLogStore } from '@/stores/error-log-store';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';
import { APP_VERSION } from '@/lib/version';

const okResponse = (body: unknown = { ok: true, result: 'posted' }, status = 200) =>
    ({ ok: status >= 200 && status < 300, status, statusText: '', json: async () => body }) as unknown as Response;

let fetchMock: ReturnType<typeof vi.fn>;
const sentBodies = () => fetchMock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string));
const ownWarns = (w: { mock: { calls: unknown[][] } }) => w.mock.calls.map((c) => String(c[0])).filter((s) => s.includes(REPORTER_TAG));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
    fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal('fetch', fetchMock);
    useErrorLogStore.setState({ entries: [], unreadCount: 0 });
    useEditorPrefsStore.setState({ sendErrorReports: true });
    __resetErrorReporterForTests();
});
afterEach(() => {
    __resetErrorReporterForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('reportContext / screenOf', () => {
    it('maps the real routes to screens', () => {
        expect(screenOf('/develop')).toBe('write');
        expect(screenOf('/develop?tab=write'.split('?')[0])).toBe('write');
        expect(screenOf('/write/abc')).toBe('write');
        expect(screenOf('/bible')).toBe('visualize');
        expect(screenOf('/coverage')).toBe('visualize');
        expect(screenOf('/storyboard')).toBe('visualize');
        expect(screenOf('/visualize')).toBe('visualize');
        expect(screenOf('/muybridge')).toBe('muybridge');
        expect(screenOf('/muybridge/x')).toBe('muybridge');
        expect(screenOf('/')).toBe('other');
        expect(screenOf('/developer-notes')).toBe('other');
        expect(screenOf('/academy')).toBe('other');
    });

    it('fills version, UTC + local time, and cuts the browser string to the limit', () => {
        vi.stubGlobal('navigator', { userAgent: 'x'.repeat(1000) });
        const now = new Date('2026-11-08T16:40:00.000Z');
        const c = reportContext(now);
        expect(c.version).toBe(APP_VERSION);
        expect(c.timeUtc).toBe('2026-11-08T16:40:00.000Z');
        expect(c.timeLocal.length).toBeGreaterThan(5);
        expect(c.browser.length).toBe(REPORT_LIMITS.userAgentChars);
        expect(c.screen).toBe('other'); // no window in node
    });
});

describe('sendBugReport', () => {
    it('posts the bug body to /api/report and returns the ok result', async () => {
        const r = await sendBugReport({ text: '  the play button froze  ', via: 'menu', screenshot: 'data:image/jpeg;base64,AAAA' });
        expect(r).toEqual({ ok: true, result: 'posted' });
        expect(fetchMock.mock.calls[0][0]).toBe('/api/report');
        const b = sentBodies()[0];
        expect(b).toMatchObject({ kind: 'bug', text: 'the play button froze', via: 'menu', screenshot: 'data:image/jpeg;base64,AAAA' });
        expect(b.context.version).toBe(APP_VERSION);
    });

    it("throws the server's own words on ok:false", async () => {
        fetchMock.mockResolvedValueOnce(okResponse({ ok: false, error: 'Too many reports — try again in a few minutes.' }, 429));
        await expect(sendBugReport({ text: 'x', via: 'ad' })).rejects.toThrow('Too many reports — try again in a few minutes.');
    });

    it('throws plain words when the server answers without a body', async () => {
        fetchMock.mockResolvedValueOnce({ ok: false, status: 502, statusText: 'Bad Gateway', json: async () => { throw new Error('no json'); } } as unknown as Response);
        await expect(sendBugReport({ text: 'x', via: 'menu' })).rejects.toThrow(/502/);
    });

    it('throws plain words on a network failure', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await expect(sendBugReport({ text: 'x', via: 'menu' })).rejects.toThrow(/no connection/i);
    });

    it('never treats a 200 with ok:false as success', async () => {
        fetchMock.mockResolvedValueOnce(okResponse({ ok: false, error: 'Reports are not set up.' }, 200));
        await expect(postReport({ kind: 'error', message: 'm', context: reportContext() })).rejects.toThrow('Reports are not set up.');
    });

    it('refuses empty text before sending', async () => {
        await expect(sendBugReport({ text: '   ', via: 'menu' })).rejects.toThrow(/write what happened/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('automatic error reporter', () => {
    const log = (msg: string, detail?: string, source?: string, kind?: 'error' | 'warning' | 'info' | 'success') =>
        useErrorLogStore.getState().log(msg, detail, source, kind);

    it('sends a new error entry: scrubbed message, stack top only, source, context', async () => {
        installErrorReporter();
        const stack = ['Error: boom sk-abcdefghijklmnopqrstuvwxyz123456', ...Array.from({ length: 20 }, (_, i) => `    at f${i} (app.js:${i}:1)`)].join('\n');
        log('boom with key sk-abcdefghijklmnopqrstuvwxyz123456', stack, 'Uncaught');
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const b = sentBodies()[0];
        expect(Object.keys(b).sort()).toEqual(['context', 'kind', 'message', 'source', 'stackTop']);
        expect(b.kind).toBe('error');
        expect(b.source).toBe('Uncaught');
        expect(b.message).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
        const lines = b.stackTop.split('\n');
        expect(lines.length).toBeLessThanOrEqual(REPORT_LIMITS.stackLines);
        expect(b.stackTop).not.toContain('f10');
        expect(b.stackTop).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');
    });

    it('sends again when the same entry is counted 1 → 2', async () => {
        installErrorReporter();
        log('save failed', undefined, 'VPB');
        log('save failed', undefined, 'VPB');
        await flush();
        expect(useErrorLogStore.getState().entries).toHaveLength(1);
        expect(useErrorLogStore.getState().entries[0].count).toBe(2);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('ignores warning / info / success entries', async () => {
        installErrorReporter();
        log('careful', undefined, undefined, 'warning');
        log('fyi', undefined, undefined, 'info');
        log('saved', undefined, undefined, 'success');
        await flush();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends nothing when the setting is off', async () => {
        useEditorPrefsStore.getState().setSendErrorReports(false);
        installErrorReporter();
        log('boom');
        await flush();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('is idempotent: installing twice sends once', async () => {
        installErrorReporter();
        installErrorReporter();
        log('boom once');
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not re-send entries that were already in the log before install', async () => {
        log('old error');
        installErrorReporter();
        await flush();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it(`respects the ${AUTO_REPORT_CAP_PER_MIN}/minute cap`, async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-11-08T12:00:00Z'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        installErrorReporter();
        for (let i = 0; i < 30; i++) log(`error ${i}`);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(AUTO_REPORT_CAP_PER_MIN);
        expect(ownWarns(warn)).toHaveLength(1);
        vi.setSystemTime(new Date('2026-11-08T12:01:01Z'));
        log('error after a minute');
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(AUTO_REPORT_CAP_PER_MIN + 1);
    });

    it('ignores its own send failures: console.warn once, nothing logged, no loop', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        fetchMock.mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
        installErrorReporter();
        log('first');
        log('second');
        await flush();
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(ownWarns(warn)).toHaveLength(1);
        expect(ownWarns(warn)[0]).toContain("couldn't send");
        // The failures did not land in the error log (that would loop).
        expect(useErrorLogStore.getState().entries.map((e) => e.message)).toEqual(['second', 'first']);
        // And if a reporter-tagged error ever reaches the log, it is not sent.
        log(`${REPORTER_TAG} something`);
        await flush();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
