/* Shared nav for the public marketing pages (/api-keys, /letter, /bill-of-rights).
   English-only by design — i18n lives on the main landing page for now. */

export default function PublicNav() {
    return (
        <nav className="landing-nav">
            <a className="landing-nav__brand" href="/">Story Town</a>
            <div className="landing-nav__links">
                <a className="landing-nav__link" href="/letter">Why Story Town</a>
                <a className="landing-nav__link" href="/bill-of-rights">Bill of Rights</a>
                <a className="landing-nav__link" href="/api-keys">API keys</a>
                <a className="landing-nav__link" href="/faq">FAQ</a>
                <a className="landing-nav__link" href="/learn">Learn</a>
            </div>
            <a className="landing-nav__cta" href="https://app.storytown.us">Open Story Town</a>
        </nav>
    );
}
