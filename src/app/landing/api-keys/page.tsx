'use client';

import { useEffect } from 'react';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';

/* ── Provider data ──
   Signup URLs: src/lib/studio-bridge/manifests/. Steps verified against each
   provider's current key-creation flow (June 2026). Google leads (featured). */

type Provider = {
    name: string;
    badge?: string;
    unlocks: string;
    steps: React.ReactNode[];
    callout?: React.ReactNode;
    cost: string;
    url: string;
    featured?: boolean;
};

const PROVIDERS: Provider[] = [
    {
        name: 'Google',
        badge: 'Start here',
        unlocks: 'One key unlocks Gemini for writing, Veo for video, Imagen for images, and Nano Banana for characters. A billing-enabled key costs pennies per request — enough to make a short film for a few dollars.',
        steps: [
            <>Go to <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a> and sign in with any Google account.</>,
            <>Click <strong>Create API key</strong>.</>,
            <>Pick a project, or let Google make one for you.</>,
            <>Copy the key — a long string of letters and numbers.</>,
            <>Open <a href="https://console.cloud.google.com/billing" target="_blank" rel="noopener noreferrer">Google Cloud billing</a> and add a payment method to enable the full experience. You pay Google directly — Story Town never touches it.</>,
        ],
        callout: <>Enable billing for the full experience. Free keys work for a quick look, but are slow and rate-limited. With billing, you pay roughly $0.001 to $0.075 per request — a short film costs a few dollars.</>,
        cost: 'Pay per use. Pennies per request.',
        url: 'https://aistudio.google.com/apikey',
        featured: true,
    },
    {
        name: 'OpenAI',
        unlocks: 'GPT for writing and reasoning. Sora-class video as it ships.',
        steps: [
            <>Go to <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">platform.openai.com</a> and sign in.</>,
            <>Open <strong>Settings → API keys</strong>, click <strong>Create new secret key</strong>, name it.</>,
            <>Copy it now — it's shown only once (starts with <code>sk-</code>).</>,
            <>Add a payment method under <strong>Billing</strong> before the key will work.</>,
        ],
        cost: 'Pay per use. Payment method required.',
        url: 'https://platform.openai.com/api-keys',
    },
    {
        name: 'Anthropic',
        unlocks: 'Claude, for screenplay and long-form writing.',
        steps: [
            <>Go to <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">console.anthropic.com</a> and sign in.</>,
            <>Open <strong>Settings → API keys</strong>, click <strong>Create key</strong>, name it.</>,
            <>Copy it now — shown only once (starts with <code>sk-ant-</code>).</>,
            <>Add a card under <strong>Settings → Billing</strong>.</>,
        ],
        cost: 'Pay per use. Payment method required.',
        url: 'https://console.anthropic.com/settings/keys',
    },
    {
        name: 'fal.ai',
        unlocks: 'One key, many models — LTX, Nano Banana, ESRGAN, Qwen, and more. One bill instead of seven.',
        steps: [
            <>Sign in at <a href="https://fal.ai/dashboard/keys" target="_blank" rel="noopener noreferrer">fal.ai</a>.</>,
            <>Open <strong>Dashboard → API Keys</strong>, click <strong>Add key</strong>, name it.</>,
            <>Copy the key and keep it private.</>,
            <>Add prepaid credit to run paid models.</>,
        ],
        cost: 'Prepay credits.',
        url: 'https://fal.ai/dashboard/keys',
    },
    {
        name: 'OpenRouter',
        unlocks: 'One key across many writing providers — useful if you want a single bill for multiple LLMs.',
        steps: [
            <>Go to <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">openrouter.ai/keys</a> and sign in.</>,
            <>Click <strong>Create Key</strong>, name it, optionally set a credit limit.</>,
            <>Copy it now — shown only once.</>,
        ],
        cost: 'Pay per use.',
        url: 'https://openrouter.ai/keys',
    },
    {
        name: 'ElevenLabs',
        unlocks: 'Voice, narration, and character voices.',
        steps: [
            <>Sign in at <a href="https://elevenlabs.io" target="_blank" rel="noopener noreferrer">elevenlabs.io</a>.</>,
            <>Click your profile (bottom-left) → <strong>API Keys</strong>.</>,
            <>Click <strong>Create API Key</strong>, name it, choose which features it can use.</>,
            <>Copy it now — shown only once.</>,
        ],
        cost: 'Subscription or pay per use.',
        url: 'https://elevenlabs.io',
    },
    {
        name: 'Kling',
        unlocks: 'Kling video — long-form, strong motion.',
        steps: [
            <>Sign in at <a href="https://klingai.com" target="_blank" rel="noopener noreferrer">klingai.com</a>.</>,
            <>Open the developer console → <strong>API Keys</strong>, click <strong>New API Key</strong>.</>,
            <>Copy it now — shown only once.</>,
            <>Subscribe to an API plan — credits alone don't grant API access.</>,
        ],
        cost: 'Subscription / credits.',
        url: 'https://klingai.com',
    },
    {
        name: 'Luma',
        unlocks: 'Luma Ray video — strong on camera moves and cinematic motion.',
        steps: [
            <>Sign in at <a href="https://lumalabs.ai/api" target="_blank" rel="noopener noreferrer">lumalabs.ai</a>.</>,
            <>Open the Dream Machine <strong>API keys</strong> page and create a key.</>,
            <>Copy the key.</>,
            <>Add billing to generate beyond the free allowance.</>,
        ],
        cost: 'Subscription / credits.',
        url: 'https://lumalabs.ai/api',
    },
    {
        name: 'Runway',
        unlocks: 'Runway video — well-known for camera control and director-style prompting.',
        steps: [
            <>Sign up at the developer portal, <a href="https://runway.com" target="_blank" rel="noopener noreferrer">dev.runwayml.com</a> (separate from the app).</>,
            <>Create an organization, open <strong>API Keys</strong>, create a key, name it.</>,
            <>Copy it now — shown only once.</>,
            <>Add credits under <strong>Billing</strong> ($10 minimum) before it works.</>,
        ],
        cost: 'Credits. $10 minimum.',
        url: 'https://runway.com',
    },
    {
        name: 'LTX',
        unlocks: 'Lightricks LTX video, direct from the provider.',
        steps: [
            <>Sign in to the LTX developer console (linked from <a href="https://ltx.video" target="_blank" rel="noopener noreferrer">ltx.video</a>).</>,
            <>Create an API key — a free key covers text encoding; video generation is paid.</>,
            <>Copy it and keep it safe.</>,
        ],
        cost: 'Free key; video generation is paid.',
        url: 'https://ltx.video',
    },
    {
        name: 'Replicate',
        unlocks: 'Hosts WAN and other models we run through Replicate.',
        steps: [
            <>Sign up at <a href="https://replicate.com" target="_blank" rel="noopener noreferrer">replicate.com</a> (email or GitHub).</>,
            <>Open <strong>Account → API tokens</strong>, click <strong>Create token</strong>, name it.</>,
            <>Copy the token (starts with <code>r8_</code>).</>,
        ],
        cost: 'Pay per use.',
        url: 'https://replicate.com',
    },
];

const COMING_SOON = [
    { name: 'Black Forest Labs (Flux)', url: 'https://api.bfl.ml' },
    { name: 'Novita', url: 'https://novita.ai' },
    { name: 'Pixazo', url: 'https://pixazo.com' },
    { name: 'Stability AI', url: 'https://platform.stability.ai' },
    { name: 'Runware', url: 'https://runware.ai' },
    { name: 'Suno', url: 'https://suno.com' },
    { name: 'Sync Labs', url: 'https://synclabs.so' },
    { name: 'Wavespeed', url: 'https://wavespeed.ai' },
    { name: 'Freepik', url: 'https://www.freepik.com' },
    { name: 'Hedra', url: 'https://www.hedra.com' },
    { name: 'MiniMax', url: 'https://www.minimax.io' },
    { name: 'World Labs', url: 'https://www.worldlabs.ai' },
];

const FAQ = [
    { q: 'Do you see my keys?', a: <>Your keys live in your browser or your local app. When you run a tool, the key passes through our server to the AI company for that one request. We never store it, never log it, and never resell anything that touches it.</> },
    { q: "Why don't you just charge for AI and bundle it?", a: <>Because that markup is the thing we exist to remove. Bundling lets an aggregator quietly mark up the model and keep the difference. You pay the provider directly, at cost, and keep the savings. That's the whole point.</> },
    { q: "What if I outgrow Google's free tier?", a: <>You add prepaid credit on Google directly and keep going. No Story Town middleman, no markup — the same key, just funded. Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google's billing page</a>.</> },
    { q: 'Do I need every key?', a: <>No. Start with Google. Add a provider only when you want what it unlocks — another writing model, a different video look, voices.</> },
    { q: 'Do I need Story Town to use these keys?', a: <>No. These keys are yours and work anywhere the provider is supported. With or without Story Town, this is the cheapest way to do AI filmmaking.</> },
    { q: 'What if I think a key was compromised?', a: <>Your keys live in your browser. When you run a tool, the key passes through our server to the AI company for that one request. Story Town never stores it, logs it, or sends it anywhere else. If you suspect a key was exposed, go to the provider's dashboard and rotate (revoke + re-create) it immediately. Then paste the new key in <strong>Settings → Access</strong>. The old key is instantly dead, the new one works in seconds.</> },
];

const Chevron = () => (
    <svg className="ak-box__chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="6 9 12 15 18 9" />
    </svg>
);

function ProviderBox({ p }: { p: Provider }) {
    return (
        <details className={`ak-box${p.featured ? ' ak-box--featured' : ''}`} open={p.featured}>
            <summary className="ak-box__summary">
                <span className="ak-box__heading">
                    {p.badge && <span className="ak-box__badge">{p.badge}</span>}
                    <span className="ak-box__name">{p.name}</span>
                    <span className="ak-box__tag">{p.unlocks}</span>
                </span>
                <Chevron />
            </summary>
            <div className="ak-box__body">
                <div className="ak-box__body-divider" />
                <ol className="ak-steps">
                    {p.steps.map((s, i) => <li key={i}>{s}</li>)}
                    <li>Back in Story Town, open <strong>Settings → Access</strong> and paste it into the <strong>{p.name}</strong> card.</li>
                </ol>
                {p.callout && <div className="ak-callout">{p.callout}</div>}
                <p className="ak-box__cost">{p.cost}</p>
                <a className="ak-box__open" href={p.url} target="_blank" rel="noopener noreferrer">Open {p.name} →</a>
            </div>
        </details>
    );
}

export default function ApiKeysPage() {
    useEffect(() => {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('landing-reveal--visible');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1 });
        document.querySelectorAll('.landing-reveal').forEach((el) => observer.observe(el));
        return () => observer.disconnect();
    }, []);

    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--keys" />
            <div className="landing-grid" />
            <div className="landing-vignette" />
            <div className="landing-particles"><span /><span /><span /><span /><span /><span /></div>

            <PublicNav />

            <div className="landing-content">
                <section className="landing-hero ak-hero">
                    <div className="landing-hero__content">
                        <p className="landing-hero__eyebrow">Step-by-step guide · No login required</p>
                        <h1 className="landing-hero__title">Bring your own keys.</h1>
                        <p className="ak-tagline">You pay AI providers directly. We never store your keys or take a cut. This is the cheapest way to do AI filmmaking, with or without Story Town.</p>
                        <p className="landing-hero__sub">AI tools should cost what the AI costs. Nothing more. An API key is a credential you create with a provider so their models run for you, at their price, with no one in the middle. Click any provider below for the steps. Start with Google — a billing-enabled key takes a few minutes to set up and costs pennies per request.</p>
                    </div>
                </section>

                <section className="landing-section">
                    <div className="ak-block landing-reveal">
                        <h2 className="ak-block__title">Get a key</h2>
                        <p className="ak-block__sub">Click a provider to open the steps. Each key is yours, paid directly to the provider — not to us.</p>
                        <div className="ak-grid">
                            {PROVIDERS.map((p) => <ProviderBox key={p.name} p={p} />)}
                        </div>
                    </div>
                </section>

                <section className="landing-section">
                    <div className="ak-block landing-reveal">
                        <h2 className="ak-block__title">Coming soon</h2>
                        <p className="ak-block__sub">Scaffolded, not yet wired. If you already have one of these keys, it'll work when support lands.</p>
                        <ul className="ak-soon">
                            {COMING_SOON.map((p) => <li key={p.name}><a href={p.url} target="_blank" rel="noopener noreferrer">{p.name}</a></li>)}
                        </ul>
                    </div>
                </section>

                <section className="landing-section">
                    <div className="ak-block landing-reveal">
                        <h2 className="ak-block__title">Questions</h2>
                        <div className="ak-faq">
                            {FAQ.map((item) => (
                                <div key={item.q} className="ak-faq__item">
                                    <h3 className="ak-faq__q">{item.q}</h3>
                                    <p className="ak-faq__a">{item.a}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                <PublicFooter />
            </div>
        </main>
    );
}
