'use client';

/* ═══════════════════════════════════════════════════════════════
   ReportBugDialog — the "Report a bug…" door in the app (project-name) menu.
   ONE ACTION, TWO DOORS: this dialog and the AD both call sendBugReport()
   (src/lib/reports/client.ts). Nothing here talks to the network itself.
   The screen picture is started by the MENU CLICK (startScreenCapture) before
   this dialog renders, so it shows the screen the user was on — not the dialog.
   ═══════════════════════════════════════════════════════════════ */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { sendBugReport } from '@/lib/reports/client';
import { captureScreen, fileToScreenshot } from '@/lib/reports/capture';
import { REPORT_LIMITS } from '@/lib/reports/contract';
import '@/styles/report-bug.css';

/** How long Send waits for a picture that is still being taken. */
export const SCREENSHOT_WAIT_MS = 60_000;
/** Chars-left shows only once this few are left. */
export const CHARS_LEFT_WARN = 300;

export const CAPTURE_FAILED_LINE = "Couldn't take a picture of the screen — you can attach one instead";

/** Call from the menu click, BEFORE opening the dialog. Never rejects unhandled: the dialog reads the result. */
export function startScreenCapture(): Promise<string> {
    const p = captureScreen();
    // The dialog attaches its own handlers; this one only stops an "unhandled rejection" if it closes first.
    p.catch(() => {});
    return p;
}

type Shot =
    | { state: 'none' }
    | { state: 'pending' }
    | { state: 'ready'; dataUrl: string; source: 'screen' | 'file' }
    | { state: 'failed'; why: string };

type Phase = 'edit' | 'waiting' | 'sending' | 'done';

export interface ReportBugDialogProps {
    open: boolean;
    onClose: () => void;
    /** The screen picture started on the menu click (startScreenCapture). null = none started. */
    capture: Promise<string> | null;
}

export default function ReportBugDialog({ open, onClose, capture }: ReportBugDialogProps) {
    const [text, setText] = useState('');
    const [shot, setShot] = useState<Shot>({ state: capture ? 'pending' : 'none' });
    const [phase, setPhase] = useState<Phase>('edit');
    const [error, setError] = useState<string | null>(null);
    const [attachError, setAttachError] = useState<string | null>(null);
    const [sentNote, setSentNote] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    // Which capture the shot belongs to — a Remove / attach / new capture makes an old result stale.
    const shotToken = useRef(0);
    const shotRef = useRef<Shot>(shot);
    shotRef.current = shot;
    // Resolves when the pending screen picture settles (or is dropped) — Send waits on this.
    const settleWaiters = useRef<Array<() => void>>([]);

    const setShotAndWake = useCallback((next: Shot) => {
        shotRef.current = next;
        setShot(next);
        if (next.state !== 'pending') {
            const ws = settleWaiters.current;
            settleWaiters.current = [];
            ws.forEach((w) => w());
        }
    }, []);

    // A new menu open = a fresh dialog: clear the old words/state and follow the new capture.
    useEffect(() => {
        if (!open) return;
        const token = ++shotToken.current;
        setText('');
        setPhase('edit');
        setError(null);
        setAttachError(null);
        setSentNote(null);
        if (!capture) { setShotAndWake({ state: 'none' }); return; }
        setShotAndWake({ state: 'pending' });
        capture.then(
            (dataUrl) => { if (shotToken.current === token) setShotAndWake({ state: 'ready', dataUrl, source: 'screen' }); },
            (e: unknown) => {
                if (shotToken.current !== token) return;
                const why = e instanceof Error && e.message ? e.message : String(e || 'unknown error');
                console.warn('[ReportBug] screen picture failed:', why);
                setShotAndWake({ state: 'failed', why });
            },
        );
    }, [open, capture, setShotAndWake]);

    const removeShot = () => {
        shotToken.current++;
        setShotAndWake({ state: 'none' });
    };

    const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setAttachError(null);
        const token = ++shotToken.current;
        try {
            const dataUrl = await fileToScreenshot(file);
            if (shotToken.current === token) setShotAndWake({ state: 'ready', dataUrl, source: 'file' });
        } catch (err) {
            const msg = err instanceof Error && err.message ? err.message : "Couldn't attach that picture.";
            setAttachError(msg);
            // The old picture (if any) is gone with the new pick's token; say there's none now.
            if (shotToken.current === token && shotRef.current.state === 'pending') setShotAndWake({ state: 'none' });
        }
    };

    /** Wait for a pending picture up to SCREENSHOT_WAIT_MS. true = it settled, false = gave up. */
    const waitForShot = () => new Promise<boolean>((resolve) => {
        if (shotRef.current.state !== 'pending') { resolve(true); return; }
        const timer = setTimeout(() => {
            settleWaiters.current = settleWaiters.current.filter((w) => w !== wake);
            resolve(false);
        }, SCREENSHOT_WAIT_MS);
        const wake = () => { clearTimeout(timer); resolve(true); };
        settleWaiters.current.push(wake);
    });

    const send = async () => {
        if (!text.trim() || phase === 'sending' || phase === 'waiting') return;
        setError(null);
        let note: string | null = null;
        if (shotRef.current.state === 'pending') {
            setPhase('waiting');
            const settled = await waitForShot();
            if (!settled) {
                shotToken.current++; // a late picture must not appear after we gave up on it
                setShotAndWake({ state: 'none' });
                note = 'The screen picture took longer than 60 seconds, so your report was sent without it.';
            }
        }
        const s = shotRef.current;
        const screenshot = s.state === 'ready' ? s.dataUrl : undefined;
        setPhase('sending');
        try {
            await sendBugReport({ text, screenshot, via: 'menu' });
            setSentNote(note);
            setPhase('done');
        } catch (err) {
            const msg = err instanceof Error && err.message ? err.message : "Couldn't send the report.";
            toast.error(msg);
            setError(note ? `${msg} (The screen picture wasn't ready after 60 seconds, so it was left out.)` : msg);
            setPhase('edit');
        }
    };

    const busy = phase === 'sending' || phase === 'waiting';
    const left = REPORT_LIMITS.bugTextChars - text.length;
    const sendLabel = phase === 'waiting'
        ? 'Waiting for the screen picture (up to 60 s)…'
        : phase === 'sending' ? 'Sending…' : 'Send';

    return (
        <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
            {/* data-report-skip: captureScreen's filter leaves this dialog out of the picture, in case the
                capture's DOM clone runs after the dialog has already rendered. */}
            <DialogContent className="rbd max-w-md" data-testid="report-bug-dialog" data-report-skip="">
                <DialogHeader>
                    <DialogTitle>Report a bug</DialogTitle>
                    <DialogDescription className="rbd-muted">
                        Tell us what went wrong. The app version, the screen you were on and the time are added for you.
                    </DialogDescription>
                </DialogHeader>

                {phase === 'done' ? (
                    <>
                        <DialogBody>
                            <p data-testid="report-bug-thanks">Thanks, we got it.</p>
                            {sentNote && <p className="rbd-muted text-sm" data-testid="report-bug-sent-note">{sentNote}</p>}
                        </DialogBody>
                        <DialogFooter>
                            <Button variant="outline" className="rbd-btn" onClick={onClose}>Close</Button>
                        </DialogFooter>
                    </>
                ) : (
                    <>
                        <DialogBody className="gap-4">
                            <div className="flex flex-col gap-2">
                                <label htmlFor="report-bug-text" className="text-sm font-medium">What happened?</label>
                                <Textarea
                                    id="report-bug-text"
                                    className="rbd-text min-h-[120px]"
                                    value={text}
                                    maxLength={REPORT_LIMITS.bugTextChars}
                                    onChange={(e) => setText(e.target.value)}
                                    required
                                    disabled={busy}
                                    autoFocus
                                />
                                {left <= CHARS_LEFT_WARN && (
                                    <span className="rbd-muted text-xs self-end" data-testid="report-bug-chars-left">{left} characters left</span>
                                )}
                            </div>

                            <div className="rbd-shot flex items-center gap-3" data-testid="report-bug-shot">
                                {shot.state === 'pending' && <span className="rbd-muted text-sm">Taking a picture of the screen…</span>}
                                {shot.state === 'ready' && (
                                    <>
                                        <img src={shot.dataUrl} alt="Screen picture to send" className="rbd-thumb" data-testid="report-bug-thumb" />
                                        <Button variant="outline" className="rbd-btn" size="sm" onClick={removeShot} disabled={busy}>Remove</Button>
                                    </>
                                )}
                                {shot.state === 'failed' && <span className="rbd-muted text-sm" data-testid="report-bug-capture-failed" title={shot.why}>{CAPTURE_FAILED_LINE}</span>}
                                {shot.state !== 'ready' && (
                                    <>
                                        <input ref={fileRef} type="file" accept="image/jpeg,image/png" hidden onChange={onPickFile} data-testid="report-bug-file" />
                                        <Button variant="outline" className="rbd-btn" size="sm" onClick={() => fileRef.current?.click()} disabled={busy}>Attach a picture…</Button>
                                    </>
                                )}
                            </div>
                            {attachError && <p className="rbd-bad text-sm" role="alert">{attachError}</p>}
                        </DialogBody>
                        <DialogFooter className="flex-col items-stretch sm:flex-col sm:items-end">
                            <div className="flex gap-3 justify-end">
                                <Button variant="outline" className="rbd-btn" onClick={onClose} disabled={busy}>Cancel</Button>
                                <Button className="rbd-btn-go" onClick={send} disabled={!text.trim() || busy} data-testid="report-bug-send">{sendLabel}</Button>
                            </div>
                            {error && <p className="rbd-bad text-sm text-right" role="alert" data-testid="report-bug-error">{error}</p>}
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
