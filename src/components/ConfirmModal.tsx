'use client';

/* App-themed replacement for window.confirm.
 * Usage:  const ok = await confirmModal({ title, message, confirmLabel, danger });
 * Renders itself into document.body, resolves true/false, cleans up. */

import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';

export interface ConfirmOptions {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    danger?: boolean; // red confirm button for destructive actions
}

export function confirmModal(opts: ConfirmOptions): Promise<boolean> {
    return new Promise(resolve => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = createRoot(host);
        const close = (ok: boolean) => {
            root.unmount();
            host.remove();
            resolve(ok);
        };
        root.render(<Modal {...opts} onClose={close} />);
    });
}

function Modal({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, onClose }:
    ConfirmOptions & { onClose: (ok: boolean) => void }) {

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose(false);
            if (e.key === 'Enter') onClose(true);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div
            onClick={() => onClose(false)}
            style={{
                position: 'fixed', inset: 0, zIndex: 100001, /* above --z-system (settings panel) */
                background: 'rgba(8, 10, 20, 0.65)', backdropFilter: 'blur(4px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
        >
            <div
                onClick={e => e.stopPropagation()}
                style={{
                    width: 440, maxWidth: '90vw',
                    background: '#161b2e', border: '1px solid rgba(255,255,255,0.09)',
                    borderRadius: 12, padding: '22px 24px', color: '#e8eaf2',
                    boxShadow: '0 20px 60px rgba(0,0,0,0.5)', fontSize: 14, lineHeight: 1.55,
                }}
            >
                <div style={{ fontWeight: 600, fontSize: 16, marginBottom: 10 }}>{title}</div>
                <div style={{ whiteSpace: 'pre-line', opacity: 0.85, marginBottom: 22 }}>{message}</div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                    <button
                        autoFocus
                        onClick={() => onClose(false)}
                        style={{
                            padding: '8px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
                            background: 'transparent', color: '#e8eaf2',
                            border: '1px solid rgba(255,255,255,0.18)',
                        }}
                    >
                        {cancelLabel}
                    </button>
                    <button
                        onClick={() => onClose(true)}
                        style={{
                            padding: '8px 16px', borderRadius: 8, fontSize: 13, cursor: 'pointer',
                            fontWeight: 600, border: 'none', color: '#fff',
                            background: danger ? '#e5484d' : '#f97316',
                        }}
                    >
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}
