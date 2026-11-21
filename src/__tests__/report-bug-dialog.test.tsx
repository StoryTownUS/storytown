// @vitest-environment jsdom
/* REPORTS-B2: the "Report a bug…" dialog (menu door) + the Settings → Profile line
   "Send error reports automatically". The reports lib is mocked — no network, no Discord. */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';

const sendBugReport = vi.fn();
const captureScreen = vi.fn();
const fileToScreenshot = vi.fn();
const toastError = vi.fn();

vi.mock('@/lib/reports/client', () => ({ sendBugReport: (...a: unknown[]) => sendBugReport(...a) }));
vi.mock('@/lib/reports/capture', () => ({
    captureScreen: (...a: unknown[]) => captureScreen(...a),
    fileToScreenshot: (...a: unknown[]) => fileToScreenshot(...a),
}));
vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/auth', () => ({
    useAuth: () => ({
        user: null, tier: 'free', proStorageGb: null, proStorageError: null,
        refreshTier: async () => 'free', signOut: async () => {},
    }),
}));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ReportBugDialog, { SCREENSHOT_WAIT_MS, CAPTURE_FAILED_LINE } from '@/components/ReportBugDialog';
import SettingsPanel from '@/components/SettingsPanel';
import { useEditorPrefsStore } from '@/stores/editor-prefs-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
beforeEach(() => { sendBugReport.mockReset(); captureScreen.mockReset(); fileToScreenshot.mockReset(); toastError.mockReset(); });
afterEach(() => { act(() => root?.unmount()); host?.remove(); host = null; root = null; vi.useRealTimers(); });

const PIC = 'data:image/jpeg;base64,AAAA';

function mount(el: React.ReactElement) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root!.render(el); });
}
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const send = () => q('report-bug-send') as HTMLButtonElement;
const textBox = () => document.getElementById('report-bug-text') as HTMLTextAreaElement;
function typeInto(el: HTMLTextAreaElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
}
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const buttonByText = (t: string) => [...document.querySelectorAll('button')].find(b => b.textContent === t) as HTMLButtonElement | undefined;

describe('ReportBugDialog', () => {
    it('Send is disabled while the text is empty (spaces count as empty)', () => {
        mount(<ReportBugDialog open capture={null} onClose={() => {}} />);
        expect(document.body.textContent).toContain('Report a bug');
        expect(document.body.textContent).toContain('What happened?');
        expect(send().disabled).toBe(true);
        act(() => typeInto(textBox(), '   '));
        expect(send().disabled).toBe(true);
        act(() => typeInto(textBox(), 'The canvas froze'));
        expect(send().disabled).toBe(false);
    });

    it('success: sends the words + the screen picture via "menu", then shows "Thanks, we got it."', async () => {
        sendBugReport.mockResolvedValue({ ok: true });
        mount(<ReportBugDialog open capture={Promise.resolve(PIC)} onClose={() => {}} />);
        await flush();
        expect((q('report-bug-thumb') as HTMLImageElement).src).toBe(PIC);
        act(() => typeInto(textBox(), 'The canvas froze'));
        await act(async () => { send().click(); });
        await flush();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'The canvas froze', screenshot: PIC, via: 'menu' });
        expect(q('report-bug-thanks')?.textContent).toBe('Thanks, we got it.');
        expect(buttonByText('Close')).toBeTruthy();
    });

    it('failure: the words stay, the error shows under the button, toast.error gets the thrown words', async () => {
        sendBugReport.mockRejectedValue(new Error('Too many reports — try again in a minute.'));
        mount(<ReportBugDialog open capture={null} onClose={() => {}} />);
        act(() => typeInto(textBox(), 'It crashed when I pressed play'));
        await act(async () => { send().click(); });
        await flush();
        expect(toastError).toHaveBeenCalledWith('Too many reports — try again in a minute.');
        expect(q('report-bug-error')?.textContent).toBe('Too many reports — try again in a minute.');
        expect(textBox().value).toBe('It crashed when I pressed play');
        expect(q('report-bug-thanks')).toBeNull();
        expect(send().disabled).toBe(false);
    });

    it('Remove drops the screenshot from the send', async () => {
        sendBugReport.mockResolvedValue({ ok: true });
        mount(<ReportBugDialog open capture={Promise.resolve(PIC)} onClose={() => {}} />);
        await flush();
        expect(q('report-bug-thumb')).toBeTruthy();
        act(() => { buttonByText('Remove')!.click(); });
        expect(q('report-bug-thumb')).toBeNull();
        expect(buttonByText('Attach a picture…')).toBeTruthy();
        act(() => typeInto(textBox(), 'No picture please'));
        await act(async () => { send().click(); });
        await flush();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'No picture please', screenshot: undefined, via: 'menu' });
    });

    it('a capture failure is one plain line and never blocks sending', async () => {
        sendBugReport.mockResolvedValue({ ok: true });
        mount(<ReportBugDialog open capture={Promise.reject(new Error('boom'))} onClose={() => {}} />);
        await flush();
        expect(q('report-bug-capture-failed')?.textContent).toBe(CAPTURE_FAILED_LINE);
        act(() => typeInto(textBox(), 'words only'));
        expect(send().disabled).toBe(false);
        await act(async () => { send().click(); });
        await flush();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'words only', screenshot: undefined, via: 'menu' });
    });

    it('a picture still being taken: Send waits for it, then sends it', async () => {
        sendBugReport.mockResolvedValue({ ok: true });
        let resolvePic: (v: string) => void = () => {};
        const pending = new Promise<string>((r) => { resolvePic = r; });
        mount(<ReportBugDialog open capture={pending} onClose={() => {}} />);
        expect(document.body.textContent).toContain('Taking a picture of the screen…');
        act(() => typeInto(textBox(), 'slow picture'));
        await act(async () => { send().click(); });
        expect(send().textContent).toContain('Waiting for the screen picture');
        expect(send().disabled).toBe(true);
        expect(sendBugReport).not.toHaveBeenCalled();
        await act(async () => { resolvePic(PIC); });
        await flush();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'slow picture', screenshot: PIC, via: 'menu' });
    });

    it('a picture that takes over 60 s: sends without it and says so', async () => {
        vi.useFakeTimers();
        sendBugReport.mockResolvedValue({ ok: true });
        mount(<ReportBugDialog open capture={new Promise<string>(() => {})} onClose={() => {}} />);
        act(() => typeInto(textBox(), 'never ready'));
        await act(async () => { send().click(); });
        await act(async () => { vi.advanceTimersByTime(SCREENSHOT_WAIT_MS + 10); });
        await flush();
        expect(sendBugReport).toHaveBeenCalledWith({ text: 'never ready', screenshot: undefined, via: 'menu' });
        expect(q('report-bug-sent-note')?.textContent).toContain('sent without it');
    });

    it('Attach a picture… runs the file through fileToScreenshot', async () => {
        fileToScreenshot.mockResolvedValue(PIC);
        mount(<ReportBugDialog open capture={null} onClose={() => {}} />);
        const input = q('report-bug-file') as HTMLInputElement;
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
        await flush();
        expect(fileToScreenshot).toHaveBeenCalledWith(file);
        expect((q('report-bug-thumb') as HTMLImageElement).src).toBe(PIC);
    });
});

describe('Settings → Profile: "Send error reports automatically"', () => {
    it('toggles the sendErrorReports store field', () => {
        useEditorPrefsStore.setState({ sendErrorReports: true });
        mount(<SettingsPanel onClose={() => {}} />);
        const profileTab = [...document.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'Profile') as HTMLButtonElement;
        act(() => { profileTab.click(); });
        const line = q('settings-error-reports')!;
        expect(line.textContent).toContain('Send error reports automatically');
        expect(line.textContent).toContain('Only the error message and where it happened — never your script, pictures, prompts or keys.');
        const sw = q('settings-error-reports-toggle') as HTMLButtonElement;
        expect(sw.getAttribute('role')).toBe('switch');
        expect(sw.getAttribute('aria-checked')).toBe('true');
        act(() => { sw.click(); });
        expect(useEditorPrefsStore.getState().sendErrorReports).toBe(false);
        expect(sw.getAttribute('aria-checked')).toBe('false');
        act(() => { sw.click(); });
        expect(useEditorPrefsStore.getState().sendErrorReports).toBe(true);
    });
});
