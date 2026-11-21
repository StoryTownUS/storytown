'use client';
/**
 * <textarea> that always fits its text — grows on mount, on value change and when its width
 * changes (narrow panel → more wrapped lines). Never clips. Used by Story tab beats + treatment.
 */
import React from 'react';
import { useAutosizeTextarea } from '@/hooks/use-autosize-textarea';

type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & { value: string };

export function AutosizeTextarea({ value, ...rest }: Props) {
    const ref = useAutosizeTextarea(value);
    return <textarea {...rest} value={value} ref={ref} />;
}
