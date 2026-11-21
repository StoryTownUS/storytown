'use client';
/**
 * The AD chat box's text (owner 2026-11-14): a textarea that GROWS with its words from ANY source — typing,
 * dictation (live words + final), Whisper append, paste, a starter prompt — because the height follows the
 * `value`, not the keyboard. 1 line empty, up to COMPOSER_MAX_PX (~8 lines), then it scrolls inside itself.
 * Enter sends; Shift+Enter = new line; never sends mid-IME composition.
 */
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';

/** ~8 lines of 20px + the box's 22px padding (.ad-box-input). */
export const COMPOSER_MAX_PX = 182;

/** Fit the box to its words (capped) and keep the last words in view while they arrive. */
export function fitComposer(el: HTMLTextAreaElement): void {
    el.style.height = 'auto';
    const full = el.scrollHeight;
    el.style.height = `${Math.min(full, COMPOSER_MAX_PX)}px`;
    el.style.overflowY = full > COMPOSER_MAX_PX ? 'auto' : 'hidden';
    // Cursor at the end (dictation, append, starter) → follow the newest words.
    if (el.selectionEnd === el.value.length) el.scrollTop = el.scrollHeight;
}

type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onKeyDown'> & {
    value: string;
    onSend: () => void;
};

export const ADComposerText = forwardRef<HTMLTextAreaElement, Props>(function ADComposerText({ value, onSend, ...rest }, ref) {
    const el = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => el.current as HTMLTextAreaElement);
    useLayoutEffect(() => { if (el.current) fitComposer(el.current); }, [value]);
    return (
        <textarea
            {...rest}
            ref={el}
            rows={1}
            value={value}
            onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                onSend();
            }}
        />
    );
});
