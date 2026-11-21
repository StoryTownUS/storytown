'use client';

// Learn sub-bar: Learn · Docs · Tutorials tabs + "Search guides…" ("/" focuses it). Filters content.ts client-side.
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { searchGuides, docHref } from './content';

const TABS = [
    { label: 'Learn', href: '/learn', match: (p: string) => !p.includes('/docs') && !p.includes('/tutorials') },
    { label: 'Docs', href: '/learn/docs', match: (p: string) => p.includes('/docs') },
    { label: 'Tutorials', href: '/learn/tutorials', match: (p: string) => p.includes('/tutorials') },
];

export default function LearnBar() {
    // ponytail: matches on substrings so it works for both /learn/... and the rewritten /landing/learn/...
    const path = usePathname() ?? '';
    const [q, setQ] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const hits = searchGuides(q);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (e.key !== '/' || t?.closest('input, textarea, [contenteditable="true"]')) return;
            e.preventDefault();
            input.current?.focus();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    return (
        <div className="learn-bar">
            <nav className="learn-tabs" aria-label="Learn">
                {TABS.map(t => (
                    <a key={t.label} href={t.href} className="learn-tab" aria-current={t.match(path) ? 'page' : undefined}>{t.label}</a>
                ))}
            </nav>
            <div className="learn-search">
                <input
                    ref={input}
                    type="search"
                    placeholder="Search guides…"
                    aria-label="Search guides"
                    value={q}
                    onChange={e => setQ(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Escape') setQ(''); }}
                />
                <kbd>/</kbd>
                {q.trim() && (
                    <div className="learn-search__results">
                        {hits.length === 0
                            ? <p className="learn-search__empty">No guide matches “{q.trim()}”.</p>
                            : hits.map(g => (
                                <a key={g.id} href={docHref(g)}>
                                    <span className="learn-label">{g.topic}</span>
                                    <strong>{g.title}</strong>
                                    <span>{g.summary}</span>
                                </a>
                            ))}
                    </div>
                )}
            </div>
        </div>
    );
}
