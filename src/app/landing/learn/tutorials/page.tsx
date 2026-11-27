import type { Metadata } from 'next';

export const metadata: Metadata = {
    title: 'Tutorials — Learn — Story Town',
    description: 'Short video lessons for Story Town.',
    alternates: { canonical: 'https://storytown.us/learn/tutorials' },
};

// Tutorials (shaped like martini.film/learn/tutorials: lesson list left, big video, lesson cards).
// No videos yet → one honest line, no placeholder cards and no empty lesson list (the list comes with the first video).
export default function Tutorials() {
    return (
        <div className="learn-docs learn-docs--single">
            <article className="learn-main">
                <p className="learn-label">Tutorials</p>
                <h1 className="learn-title">Video lessons</h1>
                <p className="learn-sub">Video lessons are being recorded.</p>
            </article>
        </div>
    );
}
