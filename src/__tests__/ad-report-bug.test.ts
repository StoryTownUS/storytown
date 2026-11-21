/* REPORTS-C · reportBug — one action, two doors.
   The menu's "Report a bug" dialog and the AD's reportBug tool both call `sendBugReport` (lib/reports/client);
   the picture comes from the same `captureScreen` (lib/reports/capture). The tool copies no logic.
   It sends the director's words OUTSIDE the app → ask first (plain yes/no, never money). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const sendBugReport = vi.fn();
const captureScreen = vi.fn();
vi.mock('@/lib/reports/client', () => ({
    sendBugReport: (...a: unknown[]) => sendBugReport(...a),
}));
vi.mock('@/lib/reports/capture', () => ({
    captureScreen: (...a: unknown[]) => captureScreen(...a),
}));

import { getADTool, toolsFor, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { NO_SPEND_ASK_FIRST } from '@/lib/assistant-director/ad-budget';
import { SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';

const PIC = 'data:image/jpeg;base64,/9j/AAAA';
const tool = () => getADTool('reportBug')!;
const run = (args: Record<string, unknown>) => Promise.resolve(tool().run(args));

beforeEach(() => {
    sendBugReport.mockReset();
    captureScreen.mockReset();
    sendBugReport.mockResolvedValue({ ok: true, result: 'posted', messageId: 'm-123' });
    captureScreen.mockResolvedValue(PIC);
});

describe('reportBug is registered right', () => {
    it('one row, area project, ask-first with no money talk, SELF_CHECKED', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'reportBug')).toHaveLength(1);
        const t = tool();
        expect(t.area).toBe('project');
        expect(t.classification).toBe('costly');
        expect(NO_SPEND_ASK_FIRST.has('reportBug')).toBe(true);
        expect(t.params.map((p) => [p.id, p.type, !!p.required])).toEqual([
            ['text', 'string', true],
            ['includeScreenshot', 'boolean', false],
        ]);
        expect(SELF_CHECKED.reportBug).toMatch(/sendBugReport/);
    });
    it('reachable from every page', () => {
        for (const page of AD_PAGES) expect(toolsFor(page).some((t) => t.key === 'reportBug'), page).toBe(true);
    });
    it('the description tells the model to keep the director\'s own words', () => {
        expect(tool().description).toMatch(/never invent/i);
    });
});

describe('asks first', () => {
    it('asks with the text and the screen-picture note (default includeScreenshot)', async () => {
        const out = await executeADTool({ tool: 'reportBug', args: { text: 'The play button froze on Shot 3.' } });
        expect(out.status).toBe('needs-approval');
        if (out.status !== 'needs-approval') return;
        expect(out.prompt).toBe('Send this bug report to the Story Town team? "The play button froze on Shot 3." (with a picture of your screen)');
        expect(out.prompt).not.toMatch(/\$|price|cost|budget|AI engine/i);
        expect(sendBugReport).not.toHaveBeenCalled();
        expect(captureScreen).not.toHaveBeenCalled();
    });
    it('no picture note when includeScreenshot is false; text cut to 140 chars', () => {
        const long = 'x'.repeat(200);
        const q = tool().ask!({ text: long, includeScreenshot: false });
        expect(q).toBe(`Send this bug report to the Story Town team? "${'x'.repeat(140)}"`);
    });
    it('the director saying "send it" does not skip the card (the AD can never say yes for him)', async () => {
        const out = await executeADTool({ tool: 'reportBug', args: { text: 'Crash on export.' } }, { directorAsked: true });
        expect(out.status).toBe('needs-approval');
        expect(sendBugReport).not.toHaveBeenCalled();
    });
});

describe('sends through the one function (approved)', () => {
    it('calls sendBugReport with via "ad", the words and the screen picture; the app says thanks', async () => {
        const out = await executeADTool({ tool: 'reportBug', args: { text: '  The play button froze.  ' } }, { approved: true });
        expect(captureScreen).toHaveBeenCalledTimes(1);
        expect(sendBugReport).toHaveBeenCalledTimes(1);
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'The play button froze.', screenshot: PIC, via: 'ad' });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(out.result.ok).toBe(true);
        expect(out.result.say).toBe('Bug report sent — thanks.');
        expect(out.result.data).toEqual({ messageId: 'm-123' });
    });
    it('includeScreenshot false → no capture, words only', async () => {
        const r = await run({ text: 'Crash.', includeScreenshot: false });
        expect(captureScreen).not.toHaveBeenCalled();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'Crash.', via: 'ad' });
        expect(r.ok).toBe(true);
    });
    it('a screenshot failure still sends the words and says so, with the reason', async () => {
        captureScreen.mockRejectedValue(new Error('The screen picture took too long.'));
        const r = await run({ text: 'Crash.' });
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'Crash.', via: 'ad' });
        expect(r.ok).toBe(true);
        expect(r.say).toBe('Bug report sent without a picture: The screen picture took too long.');
        expect(r.message).toContain('without a picture');
        expect(r.message).toContain('The screen picture took too long.');
        expect(r.data).toEqual({ messageId: 'm-123' });
    });
    it('a send failure → ok:false with the real thrown words, never "sent"', async () => {
        sendBugReport.mockRejectedValue(new Error('Too many reports — please wait a few minutes and try again.'));
        const r = await run({ text: 'Crash.' });
        expect(r.ok).toBe(false);
        expect(r.message).toContain('Too many reports — please wait a few minutes and try again.');
        expect(r.message).not.toMatch(/\bsent\b/i);
        expect(r.say).toBeUndefined();
        const out = await executeADTool({ tool: 'reportBug', args: { text: 'Crash.' } }, { approved: true });
        expect(out.status).toBe('error');
        if (out.status === 'error') expect(out.result.message).toContain('Too many reports');
    });
});

describe('empty text', () => {
    const QUESTION = /What went wrong\?/;
    it('blank words are refused with a plain question before any card', async () => {
        const out = await executeADTool({ tool: 'reportBug', args: { text: '   ' } });
        expect(out.status).toBe('error');
        if (out.status === 'error') {
            expect(out.result.ok).toBe(false);
            expect(out.result.message).toMatch(QUESTION);
        }
        expect(sendBugReport).not.toHaveBeenCalled();
    });
    it('run() refuses empty words too (an approved card can never send nothing)', async () => {
        const r = await run({ text: '' });
        expect(r.ok).toBe(false);
        expect(r.message).toMatch(QUESTION);
        expect(sendBugReport).not.toHaveBeenCalled();
        expect(captureScreen).not.toHaveBeenCalled();
    });
});
