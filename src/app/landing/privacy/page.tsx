import type { Metadata } from 'next';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';

export const metadata: Metadata = {
    title: 'Privacy Policy — Story Town',
    description: 'Privacy Policy for Story Town: your work, connected providers and your choices.',
    alternates: { canonical: 'https://storytown.us/privacy' },
};

export default function LegalPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient" />
            <div className="landing-grid" />
            <div className="landing-vignette" />
            <PublicNav />
            <div className="landing-content">
                <section className="landing-section">
                    <article className="letter-wrap">
                        <h1 className="letter-title">Privacy Policy</h1>
                        <p className="letter-dek">Your work. Your choices. Clear terms.</p>
                        <p className="letter-date">Last updated November 6, 2026</p>
                        <div className="letter-body">
                            <section><h2>Who operates Story Town.</h2><p>Thinking Monkeys Films LLC, based in Florida, United States, operates Story Town and is responsible for the personal information described in this policy. Contact us at ale@thinkingmonkeys.us.</p></section>
                            <section><h2>Your work, your decisions.</h2><p>Story Town does not use your work or directing decisions to train AI models without your explicit consent. Using the product is not consent to research. Independent AI providers operate under their own terms and your account settings.</p></section>
                            <section><h2>What you provide.</h2><p>Account information includes your email, sign-in details and, when supplied by your sign-in provider, your name and profile information. We process projects, screenplays, prompts, conversations, uploaded images, audio and video, generated media, settings, and messages you send for support to provide and maintain the service.</p></section>
                            <section><h2>Directing records.</h2><p>The product records creative intentions and decisions, including acceptances, rejections, edits, decision timing, prompts, outputs and related project context. These records support project memory, continuity, directing features and authorship evidence. They are stored in browser databases; signed-in workflows also send decision records to account-linked cloud project memory. Recording decisions for these features is separate from optional research.</p></section>
                            <section><h2>Where information goes.</h2><p>Browser storage holds settings, provider keys and local project data. Signed-in workflows can synchronize projects and media to cloud storage using Supabase. AI requests send the prompts, files and context needed for the requested feature to the connected provider. Some requests pass through Story Town servers, including the provider key needed to authorize them. We therefore do not promise that keys never reach our servers. Revoke exposed keys through the provider dashboard.</p></section>
                            <section><h2>The personal copy.</h2><p>The personal copy of Story Town runs on your own computer. Your projects, media and provider keys stay on that computer; it has no cloud sync. It uses a free Story Town account, and it sends our servers: your account email and name when you sign in; your agreement to the Story Town Community License with its date and version; the app version you run and the date you last opened it (at most about twice a day, to tell you when a new version is out); and the authorship log and witness requests you make for your proofs of authorship.</p></section>
                            <section><h2>Website and product analytics.</h2><p>When configured, PostHog collects page visits, interaction events and technical information. Signed-in activity can be associated with your account ID, email and name. The current configuration enables session replay and console capture, with input masking disabled, so recordings may include on-screen content and information entered into the interface. This is not anonymous analytics. The configuration respects browser Do Not Track signals. Analytics choices are separate from research consent; agreeing to these terms does not itself provide consent where the law requires a separate choice. Browser storage is also used for sign-in, preferences and analytics; blocking it may affect features.</p></section>
                            <section><h2>Why we process information.</h2><p>We use information to authenticate accounts, save and synchronize work, carry out requested AI operations, maintain project memory, respond to support, diagnose problems and protect the service. Where applicable law requires a legal basis, these purposes rely on performance of our agreement, legitimate interests in operating and securing the service, legal obligations, or consent where required. Optional research requires a separate choice.</p></section>
                            <section><h2>Optional research.</h2><p>Any invitation to contribute work or directing records to research must explain the data requested, purpose, recipients, retention and withdrawal limits before you choose. Participation is optional; declining is not permission to use your work for research or model training. We do not promise complete anonymization or that every contribution or resulting model can be deleted. Contact us to withdraw consent for future consent-based use; rights concerning prior contributions depend on the study notice and applicable law.</p></section>
                            <section><h2>Service providers and disclosures.</h2><p>Supabase supports account and cloud data services; PostHog supports analytics when enabled. Hosting, security and support providers may process information needed to operate the service. Connected AI providers receive information for requests you make and apply their own privacy policies. Stripe processes subscription payments; card details go to Stripe and are not stored by Story Town. Information may also be disclosed as legally required, to protect rights and security, or in a business transfer subject to applicable privacy obligations. We do not sell personal information or share it for cross-context behavioral advertising.</p></section>
                            <section><h2>Retention and deletion.</h2><p>We retain information for the service purposes described here and applicable legal, security and dispute-resolution needs. We have not established a universal deletion deadline. Deleting browser data does not delete cloud copies, and account deletion does not necessarily remove local exports, backups, provider records or public timestamp records. Contact us for an account or data deletion request and the scope that applies. Keep your own exports of work you need. Ending a subscription and requesting account deletion are separate actions. A deletion request may require verification and assessment of legal retention exceptions.</p></section>
                            <section><h2>Your choices and rights.</h2><p>Depending on your location, you may request access, correction, a copy, deletion, restriction or objection to processing, or withdraw consent where processing relies on it. Send requests to ale@thinkingmonkeys.us. We may need to verify your identity and explain legal exceptions. You may complain to your local data protection authority. Withdrawing consent does not change the lawfulness of earlier processing.</p></section>
                            <section><h2>Security and international processing.</h2><p>No storage or transmission system is completely secure. Limit sensitive information in uploads and prompts and protect your accounts and keys. Our service providers may process information outside your country, where privacy laws may differ. Contact us for information about international processing and applicable safeguards.</p></section>
                            <section><h2>Children, updates and contact.</h2><p>Story Town is not intended for anyone under 18, or under the age of majority where they live if higher. If you are a parent or guardian and believe a child has provided personal information through the service, contact ale@thinkingmonkeys.us so we can review the report and take action required by applicable law. Contact the same address with privacy questions or requests. Material changes to this policy will be identified on this page and communicated as required by law.</p></section>
                        </div>
                    </article>
                </section>
                <PublicFooter />
            </div>
        </main>
    );
}
