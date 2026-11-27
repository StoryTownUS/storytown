import type { Metadata } from 'next';
import '@/styles/landing.css';
import '@/styles/public-pages.css';
import './verify.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';
import VerifyDrop from './VerifyDrop';

/* storytown.us/verify (Authorship Phase 3 step 3). Anyone drops a proof package or a .storytown file and sees each
   claim checked IN THEIR BROWSER: nothing is uploaded. Same checker as the open command-line tool. */

export const metadata: Metadata = {
    title: 'Check a proof of authorship — Story Town',
    description: 'Drop a Story Town proof of authorship. It is checked in your browser; nothing is uploaded.',
    alternates: { canonical: 'https://storytown.us/verify' },
    openGraph: { title: 'Check a proof of authorship — Story Town', url: 'https://storytown.us/verify', siteName: 'Story Town', type: 'website' },
};

export default function VerifyPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--letter" />
            <div className="landing-grid" />
            <div className="landing-vignette" />
            <PublicNav />
            <div className="landing-content">
                <article className="landing-section verify-wrap">
                    <header>
                        <p className="verify-eyebrow">Story Town · Proof of authorship</p>
                        <h1 className="letter-title">Check a proof</h1>
                        <p className="verify-lead">
                            Drop a proof package (or a .storytown project file). It&apos;s checked right here, in your browser.
                            Nothing is uploaded to Story Town.
                        </p>
                    </header>
                    <VerifyDrop />
                    <section className="verify-about">
                        <h2>What this checks</h2>
                        <p>
                            That the record of decisions hasn&apos;t changed since it was sealed, that it was signed with the creator&apos;s own
                            key, that Story Town witnessed it, and that its fingerprint is in Bitcoin&apos;s public record. To check Bitcoin,
                            your browser asks two public Bitcoin sites, mempool.space and blockstream.info, for the block. Only the block
                            number is sent, never your file.
                        </p>
                        <p>
                            The name on a proof is the creator&apos;s own claim, signed with their key. No technology proves who sat at the
                            keyboard; this proves the record and its dates. It&apos;s evidence that supports the claim.
                        </p>
                        <p>
                            The same check runs without this website, on your own computer: the{' '}
                            <a href="https://github.com/StoryTownUS/authorship-verify" target="_blank" rel="noopener noreferrer">open checker</a>{' '}
                            is free and open source (MIT licence).
                        </p>
                    </section>
                </article>
            </div>
            <PublicFooter />
        </main>
    );
}
