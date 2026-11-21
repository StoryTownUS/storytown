'use client';

/* ═══════════════════════════════════════════════════════════════
   Lightweight Markdown Renderer for Open Thought
   
   Handles: headers, bullets, blockquotes, bold, italic,
   horizontal rules, inline code, and paragraphs.
   No external dependencies.
   ═══════════════════════════════════════════════════════════════ */

import React from 'react';

interface MarkdownProps {
    content: string;
    className?: string;
}

/** Parse inline formatting: **bold**, *italic*, `code` */
function parseInline(text: string): React.ReactNode[] {
    const nodes: React.ReactNode[] = [];
    // Regex: **bold**, *italic*, `code`
    const regex = /(\*\*(.+?)\*\*)|(\*(.+?)\*)|(`(.+?)`)/g;
    let lastIndex = 0;
    let match;
    let key = 0;

    while ((match = regex.exec(text)) !== null) {
        // Text before match
        if (match.index > lastIndex) {
            nodes.push(text.slice(lastIndex, match.index));
        }

        if (match[1]) {
            // **bold**
            nodes.push(<strong key={key++}>{match[2]}</strong>);
        } else if (match[3]) {
            // *italic*
            nodes.push(<em key={key++}>{match[4]}</em>);
        } else if (match[5]) {
            // `code`
            nodes.push(<code key={key++} className="ot-md-code">{match[6]}</code>);
        }

        lastIndex = match.index + match[0].length;
    }

    // Remaining text
    if (lastIndex < text.length) {
        nodes.push(text.slice(lastIndex));
    }

    return nodes.length > 0 ? nodes : [text];
}

export function MarkdownContent({ content, className }: MarkdownProps) {
    const lines = content.split('\n');
    const elements: React.ReactNode[] = [];
    let key = 0;
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();

        // Skip empty lines
        if (!trimmed) {
            i++;
            continue;
        }

        // Horizontal rule
        if (/^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed)) {
            elements.push(<hr key={key++} className="ot-md-hr" />);
            i++;
            continue;
        }

        // Headers
        const headerMatch = trimmed.match(/^(#{1,4})\s+(.+)/);
        if (headerMatch) {
            const level = headerMatch[1].length;
            const inline = parseInline(headerMatch[2]);
            if (level === 1) elements.push(<h1 key={key++} className="ot-md-h1">{inline}</h1>);
            else if (level === 2) elements.push(<h2 key={key++} className="ot-md-h2">{inline}</h2>);
            else if (level === 3) elements.push(<h3 key={key++} className="ot-md-h3">{inline}</h3>);
            else elements.push(<h4 key={key++} className="ot-md-h4">{inline}</h4>);
            i++;
            continue;
        }

        // Blockquote
        if (trimmed.startsWith('> ')) {
            const quoteLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('> ')) {
                quoteLines.push(lines[i].trim().slice(2));
                i++;
            }
            elements.push(
                <blockquote key={key++} className="ot-md-quote">
                    {parseInline(quoteLines.join(' '))}
                </blockquote>
            );
            continue;
        }

        // Unordered list (- or *)
        if (/^[-*]\s+/.test(trimmed)) {
            const items: React.ReactNode[] = [];
            while (i < lines.length && /^\s*[-*]\s+/.test(lines[i].trim())) {
                const itemText = lines[i].trim().replace(/^[-*]\s+/, '');
                items.push(<li key={key++}>{parseInline(itemText)}</li>);
                i++;
            }
            elements.push(<ul key={key++} className="ot-md-list">{items}</ul>);
            continue;
        }

        // Numbered list
        if (/^\d+\.\s+/.test(trimmed)) {
            const items: React.ReactNode[] = [];
            while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i].trim())) {
                const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
                items.push(<li key={key++}>{parseInline(itemText)}</li>);
                i++;
            }
            elements.push(<ol key={key++} className="ot-md-list">{items}</ol>);
            continue;
        }

        // Regular paragraph — collect consecutive non-special lines
        const paraLines: string[] = [];
        while (i < lines.length) {
            const pl = lines[i].trim();
            if (!pl || /^#{1,4}\s/.test(pl) || /^[-*]\s/.test(pl) || /^\d+\.\s/.test(pl) || pl.startsWith('> ') || /^-{3,}$/.test(pl)) break;
            paraLines.push(pl);
            i++;
        }
        if (paraLines.length > 0) {
            elements.push(
                <p key={key++} className="ot-md-p">
                    {parseInline(paraLines.join(' '))}
                </p>
            );
        }
    }

    return <div className={`ot-md ${className || ''}`}>{elements}</div>;
}
