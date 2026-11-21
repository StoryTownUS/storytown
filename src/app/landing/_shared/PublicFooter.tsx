/* Persistent site footer for the public marketing pages.
   Links every public page per Work Order 003 §6. */

import PrivacyDialog from './PrivacyDialog';

export default function PublicFooter() {
    return (
        <footer className="landing-section">
            <div className="landing-footer public-footer">
                <nav className="public-footer__links">
                    <a href="/letter">Why Story Town</a>
                    <span aria-hidden="true">·</span>
                    <a href="/bill-of-rights">Bill of Rights</a>
                    <span aria-hidden="true">·</span>
                    <a href="/api-keys">API keys</a>
                    <span aria-hidden="true">·</span>
                    <a href="/faq">FAQ</a>
                    <span aria-hidden="true">·</span>
                    <a href="/learn">Learn</a>
                    <span aria-hidden="true">·</span>
                    <a href="/credits">Credits</a>
                    <span aria-hidden="true">·</span>
                    <a href="/history">History</a>
                    <span aria-hidden="true">·</span>
                    <a href="https://app.storytown.us">Open Story Town</a>
                    <span aria-hidden="true">·</span>
                    <PrivacyDialog />
                    <span aria-hidden="true">·</span>
                    <a href="/terms">Terms</a>
                </nav>
                <span className="public-footer__mark">Story Town 2026, The Narrative Generative System.</span>
            </div>
        </footer>
    );
}
