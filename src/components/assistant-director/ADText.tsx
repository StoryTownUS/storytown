'use client';

/* The AD's words, formatted: **bold**, *italics*, lists and paragraphs render as
   text — never raw asterisks (Alejandro, 2026-10-15). Uses react-markdown, already
   in the app (FAQ). No raw HTML from the model is ever rendered. */

import React from 'react';
import ReactMarkdown from 'react-markdown';

const components = {
    p: (p: React.HTMLAttributes<HTMLParagraphElement>) => <p className="ad-md-p" {...p} />,
    ul: (p: React.HTMLAttributes<HTMLUListElement>) => <ul className="ad-md-list" {...p} />,
    ol: (p: React.HTMLAttributes<HTMLOListElement>) => <ol className="ad-md-list" {...p} />,
    strong: (p: React.HTMLAttributes<HTMLElement>) => <strong className="ad-md-b" {...p} />,
    // Links open outside the app, never replace it.
    a: (p: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...p} target="_blank" rel="noreferrer noopener" />,
    // Headings in a chat reply read as bold lines, not page titles.
    h1: (p: React.HTMLAttributes<HTMLElement>) => <p className="ad-md-p ad-md-b" {...p} />,
    h2: (p: React.HTMLAttributes<HTMLElement>) => <p className="ad-md-p ad-md-b" {...p} />,
    h3: (p: React.HTMLAttributes<HTMLElement>) => <p className="ad-md-p ad-md-b" {...p} />,
};

export function ADText({ text }: { text: string }) {
    return <div className="ad-md"><ReactMarkdown components={components}>{text}</ReactMarkdown></div>;
}
