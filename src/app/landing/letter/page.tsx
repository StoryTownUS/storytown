/* Server Component — SSR'd for SEO + cache verifiability */

import '@/styles/landing.css';
import '@/styles/public-pages.css';
import PublicNav from '../_shared/PublicNav';
import PublicFooter from '../_shared/PublicFooter';

/* ISR: revalidate every 60s so copy edits go live within a minute
   without manual Vercel/Cloudflare cache purges. */
export const revalidate = 60;

/* Content: the public founder letter.
   Hand-pasted into JSX per Work Order 003 — no Markdown library. */

export default function LetterPage() {
    return (
        <main className="landing-page">
            <div className="landing-ambient ambient--letter" />
            <div className="landing-grid" />
            <div className="landing-vignette" />

            <PublicNav />

            <div className="landing-content">
                <section className="landing-section">
                    <article className="letter-wrap">
                        <h1 className="letter-title">Story Town</h1>
                        <p className="letter-dek">Why I’m building Story Town.</p>
                        <p className="letter-date">June 24, 2026</p>

                        <div className="letter-body">
                            <p>Before we built cities, we told stories. Before we wrote laws, we told stories. Before we invented money... we told stories.</p>
                            <p>Stories are humanity's oldest technology. Every civilization has been built on them. Every religion began with one. Every nation exists because enough people continue believing the same one. Stories are how human beings pass meaning from one generation to the next. They shape memory, culture, identity. Long before we built machines, stories have been the operating system of civilization.</p>
                            <p>The operating system of storytelling has been rewritten before — by the alphabet, by the printing press, by photography, by cinema, by the internet. This time, the rewriter is the machine itself. Not because machines have learned to dream. Not because they hope, or suffer, or love. But because we have built machines capable of generating stories at an industrial scale, by copying the artist work... and the evidence is not hidden. It is written in the public record. Read them in sequence, and the picture becomes impossible to ignore.</p>
                            <p><strong>OpenAI, SoftBank, Oracle, and their partners announced plans to invest $500 billion over four years through Stargate, building AI infrastructure in the United States.</strong> Microsoft. Alphabet. Amazon. Meta. Oracle. <strong>Across the major technology companies, projected capital spending for 2026 exceeds six hundred billion dollars, with AI infrastructure driving much of the expansion.</strong> <em>That is roughly twice the inflation-adjusted cost of the entire Apollo program—in a single year.</em></p>
                            <p>SpaceX has filed to launch <em>one million</em> data-center satellites into Earth orbit, to put AI compute in space, beyond what Earth can power or cool. Tesla announced plans to begin production on its first Optimus humanoid-robot production line before the end of 2026, with an eventual planned capacity of <em>one million humanoid robots per year.</em> And Elon Musk is building a custom-chip foundry in Austin — Terafab — to feed all of it. <em>The same silicon. Three deployments. All of them autonomous.</em></p>
                            <p>And the law is catching up. By the end of 2026, in Argentina, if passed, an algorithm will be able to legally own a company. <em>No human required.</em> President Javier Milei is pushing it through his Minister of Deregulation. Peter Thiel has flown in to back him publicly. Yuval Noah Harari has gone public warning against it.</p>
                            <p>Hundreds of billions of dollars. Satellites. Humanoid robots. Custom silicon. Legal architecture for non-human ownership. <strong><em>What a story.</em></strong> This is not speculation. It is not a prediction. It is a buildout. And while most people see an AI race, I see something concerning.</p>
                            <p>Humanity is building the largest narrative machine ever conceived.</p>
                            <p>The question is no longer whether AI will generate films, books, music, advertisements, games, or worlds. It will. The question is who will decide what those stories become, whose values they carry, whose intentions they express, and whether there is still a human being sitting in the directing chair. Is there still a seat for us? I don't know. Maybe.</p>
                            <p>Best case scenario, abundance creates a new scarcity.</p>
                            <p>If machines can generate infinite images, infinite dialogue, and infinite films, then the rarest thing in the creative process is no longer production.</p>
                            <p>It is intention. to be precise, human intention.</p>
                            <p>Technology promised to democratize storytelling by giving everyone the tools to create. But if the same systems come to dominate both creation and distribution, we risk replacing one generation of gatekeepers with another, only this time at machine scale.</p>
                            <p>The companies investing hundreds of billions of dollars are building extraordinary infrastructure. My concern is how much control the storyteller will keep as these systems become part of the creative process.</p>
                            <p>The storyteller doesn't disappear because humans stop imagining. The storyteller disappears when fewer and fewer humans decide what gets made—and what gets seen. Because proper storytelling has never been about generating more content. It has always been about shaping and transmitting something profoundly human from one to another.</p>
                            <p>Love. Hope. Meaning. Responsibility.</p>
                            <p>No model can decide what is worth saying. Only a human can. I want to help build tools that keep creative decisions in the storyteller’s hands. That’s what we’re working toward.</p>
                            <p>We call it Story Town.</p>
                            <p><strong>The world is investing hundreds of billions of dollars to build machines that can generate stories. We’re building an instrument to help storytellers keep control of what they make.</strong></p>

                            <h2>The instrument</h2>
                            <p>I want Story Town to feel like an instrument—something you learn, practice with, and make your own. Cameras, editing tables, and musical instruments are references for the kind of relationship I hope people develop with it.</p>
                            <p>What it actually does: <strong>takes a story from idea to a finished film, with the structure of cinema built into the shape of the instrument itself.</strong> The artist using it learns the craft as a side effect of using the tool, the way a kid who picks up a Stratocaster eventually learns rock and roll. The pipeline is the structure. The instrument is the teacher.</p>
                            <p>The deeper observation we built it from: <em>the AI models already exist and are widely available. What we’re working on is a method that helps an artist carry their intention through those tools, with fewer interruptions.</em> The aggregators sell access to models. The labs sell models. <strong>Story Town provides a way of working</strong> — the practice of using the tools as an instrument. The app is free, and the methodology will be the same in the free and future paid versions.</p>
                            <p>The instrument has to disappear in two directions at once. <em>Tool-invisibility to the viewer:</em> when the film is playing, the audience must be inside the story, never inside the question <em>"what made this?"</em> <em>Friction-invisibility to the artist:</em> while working, the tool must not interrupt creative flow. Both disappearances are non-negotiable. <strong>Both matter if the tool is going to serve the work.</strong></p>

                            <h2>Three things make this different</h2>
                            <p><strong>You bring your own keys.</strong> The AI labs build the models. The aggregators sell access to them. <em>Story Town doesn&apos;t sit between you and the intelligence.</em> You connect your own accounts — directly to the model providers at raw API cost (a Google key with billing enabled takes a few minutes to set up), or locally on dedicated hardware (NVIDIA&apos;s DGX Spark, Apple&apos;s M-series, Tinybox) when nothing should ever leave the room. You pay the model providers directly for your usage. Models will come and go. Prices will rise and fall. New benchmarks will appear every few months. Story Town isn&apos;t built around a model. <em>We’re building around a way of working that can adapt as the models change.</em> The craft stays with you.</p>
                            <p><strong>The savings stay in the production.</strong> <em>Lower production costs could give filmmakers more time with actors.</em> Doug Liman filmed <em>Bitcoin: Killing Satoshi</em> in London with Gal Gadot, Pete Davidson, and Casey Affleck. The producers estimated that a traditional production would have cost more than $300 million; the reported budget for their AI-assisted production was $70 million. <em>We’re exploring how to bring those savings within reach of smaller productions.</em> Same gray-box capture. Same craft. Locations gone, sets gone, lighting infrastructure gone — that budget comes back to the production. <strong>What you do with it is yours.</strong> <em>The hope is to make that tradeoff less restrictive.</em></p>
                            <p><strong>The instrument disappears.</strong> <em>Tool-invisible to your audience:</em> when the film plays, the viewer sees the story — not the technology that made it. <em>Friction-invisible to you:</em> when you work, the instrument dissolves into the act of making. <strong>The artist keeps the pen from screenplay to final cut.</strong> Your work is yours. Your project files are portable. Your directing decisions don't train someone else's model. Your work outlives our servers. No exclusive provider deals. No engagement-shortening features. <em>These are commitments we need to make concrete in the product and the company’s rules.</em></p>

                            <h2>What this lets a creator do</h2>
                            <p>Imagine a writer in France with a story she has wanted to make for ten years and the budget of a wedding. She opens Story Town. The pipeline walks her through the screenplay, the story bible, the shot list. She captures the performance with a phone and two actors she met at a workshop. The visual world is generated, refined, and bound to her performance frame-accurately. She cuts in Resolve. She exports a film.</p>
                            <p>She is the director, the writer, the producer, the cinematographer-of-record on a film that, two years ago, would have required a crew of forty and a budget she would never raise. The instrument carried her through the structure. The work is hers. The IP is hers. <em>The story she always wanted to tell — exists.</em></p>
                            <p>There are millions of her.</p>
                            <p>Now imagine a production company in São Paulo, a commercial house in London, an indie feature shop in Los Angeles. The instrument is the same. The Studio version lives on their machines, integrates with the finishing pipeline they already use — Resolve, Premiere, Avid — and lets their team capture performance with real actors, regenerate visuals against it frame-accurately, and finish the work without the project ever leaving the room. The IP is theirs. The keys are theirs. The data is theirs.</p>
                            <p>There are thousands of them, too.</p>
                            <p>Our focus is on making an instrument that supports the way they want to work. <em>That is all we have to do. Make the instrument well. The art comes from them.</em></p>

                            <h2>How the work might change</h2>
                            <p>New tools change the work, and sometimes create new roles. That doesn’t mean the disruption is painless, or that new opportunities make up for every job lost.</p>
                            <p>I’m interested in the practitioners learning to work with these systems—people who bring editorial judgment, visual experience, and an understanding of performance to footage they help create. People who direct AI rather than be directed by it.</p>
                            <p>I hope Story Town can support that work. It’s too early to claim what profession will emerge from it, or what the effect on filmmaking jobs will be.</p>

                            <h2>The longer arc</h2>
                            <p>I want to build something people can keep working with for a long time. That means thinking about maintenance, portable projects, and what happens to someone’s work if the company behind the tool changes or disappears.</p>
                            <p>The honest hope is this: <em>fifty years from now, in a world we cannot fully predict but whose direction is already visible from here, a creator somewhere will open Story Town to tell a story they need to tell and the instrument will still play, the structure will still carry them, and what they make will still belong to them.</em> That is the company we are trying to be worth building, and worth protecting from the extraction economy that will try to absorb it.</p>

                            <h2>Why now, why us</h2>
                            <p>The extraction economy worries me. There is what you pay at the front door—subscriptions, credits, charges each time you try again—and what you may give up at the back door. Depending on the provider’s terms, your work and creative decisions can become material for improving its models. And as more of your process lives inside one platform, leaving can become harder.</p>
                            <p>Charging for a useful tool is fair. But paying to use one shouldn’t mean losing control over your work. That concern shapes how we’re building Story Town, and it gives us something to be held accountable for.</p>
                            <p>On <strong>June 22, 2026</strong> — two days ago — <em>Google DeepMind announced a $75 million investment in A24</em> to build AI filmmaking tools. Netflix bought Ben Affleck's InterPositive earlier this year. Amazon MGM launched an AI unit in 2025. <strong>Every major studio and lab is now publicly committed to AI filmmaking tools.</strong> The market we have been building in for two years is now visibly real, validated by named buyers at scale. <em>The category we started this instrument on a year ago is now the category the largest tech companies in the world are buying into.</em></p>
                            <p>The structural difference is the entire game: <em>They will build tools that funnel users into one lab's stack. We built BYOK precisely so no single lab owns the directing layer.</em> They serve the creatives willing to lock in. We serve every creative who refuses to be locked in. Same market; opposite structural commitments. Every prior wave of creative-tool consolidation got beaten by the open alternative eventually. <em>We are the open alternative.</em></p>
                            <p>The labs are shipping <em>&quot;director modes&quot;</em> that, the day they arrive, begin moving the directing signal from the storyteller into the model&apos;s training set. Dedicated AI hardware is moving that capability onto every creator&apos;s desk. At the same time, governments are beginning to rewrite the legal architecture of authorship, introducing frameworks for non-human economic actors.</p>
                            <p><em>The foundations are shifting all at once.</em></p>
                            <p>The seat in front of the human, the directing seat, the place where the artist sits down with the system and decides what gets made — <em>is empty.</em> I want Story Town to help keep that directing seat in the artist’s hands. We still have to earn our place in that process.</p>
                            <p>If something in this letter has named what you were already feeling about the moment we are living in — and you want to be part of what we are making — <em>we want to talk</em>.</p>

                            <p className="letter-sign">— Alejandro Rentería</p>
                        </div>

                    </article>
                </section>

                <PublicFooter />
            </div>
        </main>
    );
}
