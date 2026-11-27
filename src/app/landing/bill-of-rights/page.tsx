/* Server Component — SSR'd for SEO + cache verifiability */

import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';

export const revalidate = 60;

/* Five promises + intro/closing rendered verbatim per Work Order 003 §4.1. */

const PROMISES = [
    { h: `You bring your keys. We take no margin on your AI spend.`, s: `You pay AI providers directly, at cost. Story Town never sees the inference bill.` },
    { h: `Your work belongs to you. Your creative decisions remain yours.`, s: `Research and AI model training are off by default. If you separately and explicitly opt in, Story Town may use the work and directing decisions you agree to contribute for research, including training and improving AI models. Before you choose, we will explain what data would be used and how. Using Story Town does not opt you in. Connected AI providers have their own terms.` },
    { h: `Your project file is portable.`, s: `Standard formats. Export anywhere. Open in any tool that supports them. No proprietary lock-in.` },
    { h: `No exclusive provider deals. Ever.`, s: `We will never sign a contract that says "Story Town only uses X." That's the day BYOK becomes a lie.` },
    { h: `No credits. No per-generation tax. You see every cent you spend.`, s: `The number on your provider's bill is the cost. We add nothing.` },
    { h: `The instrument will disappear when it needs to.`, s: `Tool-invisible to your audience. Friction-invisible to you. We will never ship a feature that asks your viewer to admire the AI — or asks you to fight the interface.` },
    { h: `No engagement-shortening features. Ever.`, s: `No infinite scroll. No "make it shorter for the algorithm." Our economics don't depend on attention extraction; yours don't either.` },
    { h: `The mission cannot be sold away.`, s: `This is our commitment to creators. Any legal protections for the mission must be confirmed in the company's governing documents.` },
    { h: `Your work outlives our servers.`, s: `Even if Story Town shuts down tomorrow, your project files remain readable in standard formats. Nothing important to your work depends on our continued existence.` },
];

export default function BillOfRightsPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--bor" />
            <div className="landing-grid" />
            <div className="landing-vignette" />

            <PublicNav />

            <div className="landing-content">
                <section className="landing-section">
                    <article className="bor-wrap">
                        <h1 className="bor-title">The Creator's Bill of Rights</h1>
                        <p className="bor-subtitle">Nine promises. Non-negotiable.</p>

                        <p className="bor-intro">Most software companies have a Terms of Service. We have something simpler. Nine promises we make to every creator who uses Story Town. They are non-negotiable. They guide how we build Story Town. They are the reason we exist.</p>

                        <ol className="bor-promises">
                            {PROMISES.map((p, i) => (
                                <li key={i} className="bor-promise">
                                    <span className="bor-promise__num" aria-hidden="true" />
                                    <div className="bor-promise__body">
                                        <p className="bor-promise__text">{p.h}</p>
                                        <p className="bor-promise__sub">{p.s}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>

                    </article>
                </section>

                <PublicFooter />
            </div>
        </main>
    );
}
