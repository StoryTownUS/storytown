import type { Metadata } from 'next';
import { NO_FEES_LINE, FREE, MB, PRO_STORAGE_STOPS } from '@/lib/plans';

// Plan numbers come from plans.ts only (never typed here).
const FREE_MB = Math.round(FREE.bytes / MB);
const PRO_FROM = PRO_STORAGE_STOPS[0].yearlyPerMonth;

// "What is Story Town" — the first page of Learn (owner 2026-11-21: our advantages only — no "where others are ahead";
// Pro = paying us to keep the app running + up to date, storage is a perk, never "we sell storage"). The rival table stays INTERNAL: ~/StoryTown/internal/story-town-vs-rivals-2026-11-21.md).
// Every claim here was checked against the code (~/StoryTown/internal/storytown-facts-checked-2026-11-20.md) —
// change a claim only after re-checking it. No "viral" promises, no fake examples, no upsell (owner's stance).
export const metadata: Metadata = {
    title: 'What is Story Town — Learn',
    description: 'A story-first place to take a script all the way to a finished film, on your own AI keys, with no credits.',
    alternates: { canonical: 'https://storytown.us/learn/what-is-story-town' },
};

const DIFFERENT: { title: string; text: string }[] = [
    { title: 'The story comes first', text: 'Bring a screenplay (Final Draft, Fountain, PDF or plain text) or just write. Story Town reads it, then builds the Story Bible, Coverage, the storyboard and the shots from it. Every picture starts from your words, not from a prompt box.' },
    { title: 'A Story Bible that remembers', text: 'Your characters, places and props are found in the script and kept in one place, so the same face, room and prop show up from the first scene to the last.' },
    { title: 'Your keys, the makers’ price', text: 'You use your own keys with the AI makers, and their bill goes straight to you at their price. Story Town never adds a fee to your generations.' },
    { title: 'The exact model you want', text: 'Pick from more than 130 models, each under its maker\u2019s own name. Nothing is hidden behind a house brand or chosen for you.' },
    { title: 'Your own GPU, your own LoRAs', text: 'Connect your own ComfyUI machine for free, or rent a cloud GPU in one click on Pro. Train LoRAs of your actors, a performance, a film look or music-driven motion, on your own rented GPU.' },
    { title: 'An AD that can run free on your computer', text: 'On any plan, including Free, a guided setup installs a local AI model on your own computer, so your Assistant Director runs there with no keys and no bills. A good computer is all it needs.' },
    { title: 'A real editor, and a way out', text: 'Cut in Muybridge with Premiere-style keys. Export your cut as a video, or as one package with Premiere XML, Final Cut XML and the media, ready for Premiere, DaVinci Resolve or Final Cut.' },
    { title: 'One AD that uses the app', text: 'Your Assistant Director works with the same tools as the buttons you click, checks its own work, and asks before anything costs money.' },
    { title: 'Proof that you made it', text: 'Story Town keeps a record of your authorship, free on every plan. It is sealed into your project file and stamped on the public Bitcoin ledger, so anyone can check it.' },
];

export default function WhatIsStoryTown() {
    return (
        <div className="learn-docs learn-docs--single">
            <article className="learn-main">
                <p className="learn-label">Start here</p>
                <h1 className="learn-title">What is Story Town</h1>
                <p className="learn-sub">A place to take a story from the first page of the script to the finished film, for creatives telling longer stories.</p>
                <div className="faq-prose learn-prose">
                    <p>Most AI video tools are built around the next clip. Story Town is built around the whole story: the script, the people in it, every scene and every shot, and the edit at the end. You choose the models, you use your own keys, and you keep what you make.</p>
                    <p>Why we built it this way is in our <a href="/letter">letter</a>. This page is the short, practical version.</p>
                </div>

                <h2 className="learn-related">Why it&rsquo;s different</h2>
                <div className="learn-grid learn-grid--2">
                    {DIFFERENT.map(d => (
                        <div key={d.title} className="learn-box learn-box--plain">
                            <h3>{d.title}</h3>
                            <p>{d.text}</p>
                        </div>
                    ))}
                </div>

                <h2 className="learn-related">What it costs</h2>
                <div className="faq-prose learn-prose">
                    <p>Story Town is free to use, with {FREE.cloudProjects} projects in the cloud and {FREE_MB} MB.</p>
                    <p>{NO_FEES_LINE}</p>
                    <p>We stay on your side: we keep bringing the newest tech into Story Town so you spend the least time and money possible. Pro adds unlimited cloud projects, the Training Studio and one-click cloud GPUs, with the cloud space you need, from ${PRO_FROM} a month (billed yearly).</p>
                </div>

                <nav className="learn-pager" aria-label="Next">
                    <a className="learn-pager__next" href="/learn/docs"><span className="learn-label">Next</span>Read the docs</a>
                </nav>
            </article>
        </div>
    );
}
