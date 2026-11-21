/* ═══════════════════════════════════════════════════════════════
   Assistant Director — ONE wait helper (AD-P1, t_923def36)
   ───────────────────────────────────────────────────────────────
   Every wait the AD does on the app (a tool's run, the storyboard's
   picture answer, a background re-cut) ends in one of four plain ways:
   done · error · stopped (the director pressed Stop) · timeout.
   Never a silent hang: the timer and the Stop listener are ALWAYS
   cleared, whichever way it ends. The work itself is not cancelled
   (an engine call can't be recalled) — the AD just stops waiting.
   ═══════════════════════════════════════════════════════════════ */

export type WaitOutcome<T> =
    | { kind: 'done'; value: T }
    | { kind: 'error'; error: unknown }
    | { kind: 'stopped' }
    | { kind: 'timeout' };

export interface WaitOptions {
    /** The AD run's Stop signal (ad-stop currentADSignal). Absent = Stop can't end this wait. */
    signal?: AbortSignal;
    /** Give up after this long with a loud timeout. Absent = no time limit. */
    limitMs?: number;
}

export function waitStoppable<T>(work: Promise<T> | T, opts: WaitOptions): Promise<WaitOutcome<T>> {
    const { signal, limitMs } = opts;
    if (signal?.aborted) return Promise.resolve({ kind: 'stopped' });
    return new Promise<WaitOutcome<T>>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = (o: WaitOutcome<T>) => {
            if (settled) return;
            settled = true;
            if (timer !== undefined) clearTimeout(timer);
            signal?.removeEventListener('abort', onStop);
            resolve(o);
        };
        const onStop = () => finish({ kind: 'stopped' });
        signal?.addEventListener('abort', onStop);
        if (limitMs !== undefined && limitMs > 0) timer = setTimeout(() => finish({ kind: 'timeout' }), limitMs);
        Promise.resolve(work).then(
            (value) => finish({ kind: 'done', value }),
            (error) => finish({ kind: 'error', error }),
        );
    });
}

/** What the director (and the model) read when Stop ended a wait. Starts with "Stopped" on purpose. */
export function stoppedWhileLine(label: string): string {
    return `Stopped while "${label}" was running — I stopped waiting at once. If the app had already started it, it may still finish on its own; look at the card.`;
}

/** What they read when a wait ran past its limit. Loud, with the real numbers — never a spinner. */
export function tookTooLongLine(label: string, limitMs: number): string {
    return `"${label}" didn't finish in ${Math.round(limitMs / 1000)} seconds, so I stopped waiting. The app may still finish it on its own — look at the card before trying again.`;
}
