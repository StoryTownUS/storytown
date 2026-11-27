'use client';

import { useRef } from 'react';

/* Short privacy notice as a popup — native <dialog>, no state lib.
   Renders the footer "Privacy" link; click opens the modal. */

export default function PrivacyDialog() {
    const ref = useRef<HTMLDialogElement>(null);
    return (
        <>
            <a href="#privacy" onClick={(e) => { e.preventDefault(); ref.current?.showModal(); }}>Privacy</a>
            <dialog
                ref={ref}
                className="privacy-dialog"
                onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
            >
                <div className="privacy-dialog__inner">
                    <button type="button" className="privacy-dialog__close" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
                    <h2 className="privacy-dialog__title">Privacy</h2>
                    <p>Your work belongs to you. Research and AI model training are off by default. If you separately and explicitly opt in, Story Town may use the work and directing decisions you agree to contribute for research, including training and improving AI models. Before you choose, we will explain what data would be used and how. Using Story Town does not opt you in.</p>
                    <p>The service processes account details, projects and directing records. Connected AI providers apply their own terms. Some AI requests, including their provider keys, pass through Story Town servers.</p>
                    <p>When configured, analytics can include account-linked activity and session recordings. Read the full policy for storage, retention and your choices.</p>
                    <p><a href="/privacy">Read the Privacy Policy →</a></p>
                    <p><a href="/terms">Terms of Service →</a></p>
                </div>
            </dialog>
        </>
    );
}
