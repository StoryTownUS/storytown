/* ═══════════════════════════════════════════════════════════════
   Story Town — Screenplay export (plain functions, no React)

   ONE action, TWO doors (AD-E1): the File menu (useFountainIO in
   hooks/use-fountain-io.ts) and the AD's exportScreenplay tool both call
   `exportScreenplay(format)`. The PDF generator and the download helper
   were lifted here unchanged from the hook, so the files are the same.
   ═══════════════════════════════════════════════════════════════ */

import { useScreenplayStore } from '@/stores/screenplay-store';
import { serializeLinesToFountain, serializeLinesToFdx } from '@/lib/screenplay-model';
import type { ScreenplayLine } from '@/lib/screenplay-model';

/* ═══════════════════════════════════════════════════════════════
   PDF Export — Client-side screenplay PDF generation
   
   Uses a hidden iframe with proper Courier Prime formatting
   and standard US Letter screenplay margins.
   ═══════════════════════════════════════════════════════════════ */

export function generateScreenplayHtml(lines: ScreenplayLine[], title: string): string {
    const htmlLines: string[] = [];

    for (const line of lines) {
        const text = line.text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

        if (!text.trim()) {
            htmlLines.push('<div class="sp-blank">&nbsp;</div>');
            continue;
        }

        switch (line.type) {
            case 'scene-heading':
                htmlLines.push(`<div class="sp-scene-heading">${text.toUpperCase()}</div>`);
                break;
            case 'character':
                htmlLines.push(`<div class="sp-character">${text.toUpperCase()}</div>`);
                break;
            case 'dialogue':
                htmlLines.push(`<div class="sp-dialogue">${text}</div>`);
                break;
            case 'parenthetical':
                htmlLines.push(`<div class="sp-parenthetical">${text.startsWith('(') ? text : `(${text})`}</div>`);
                break;
            case 'transition':
                htmlLines.push(`<div class="sp-transition">${text.toUpperCase()}</div>`);
                break;
            default:
                htmlLines.push(`<div class="sp-action">${text}</div>`);
                break;
        }
    }

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Courier+Prime&display=swap');

@page {
    size: letter;
    margin: 1in 1in 1in 1.5in;
}

* { margin: 0; padding: 0; box-sizing: border-box; }

body {
    font-family: 'Courier Prime', 'Courier New', monospace;
    font-size: 12pt;
    line-height: 1;
    color: #000;
    background: #fff;
}

.sp-title-page {
    text-align: center;
    padding-top: 3in;
    page-break-after: always;
}
.sp-title-page h1 {
    font-size: 24pt;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.05em;
}

.sp-scene-heading {
    font-weight: bold;
    text-transform: uppercase;
    margin-top: 24pt;
    margin-bottom: 12pt;
}

.sp-action {
    margin-bottom: 12pt;
}

.sp-character {
    text-transform: uppercase;
    margin-left: 2.2in;
    margin-top: 12pt;
    margin-bottom: 0;
}

.sp-dialogue {
    margin-left: 1in;
    margin-right: 1.5in;
    margin-bottom: 12pt;
}

.sp-parenthetical {
    margin-left: 1.6in;
    margin-right: 2in;
    margin-bottom: 0;
}

.sp-transition {
    text-align: right;
    text-transform: uppercase;
    margin-top: 12pt;
    margin-bottom: 12pt;
}

.sp-blank {
    height: 12pt;
}
</style>
</head>
<body>
<div class="sp-title-page">
    <h1>${title}</h1>
</div>
${htmlLines.join('\n')}
</body>
</html>`;
}


export const SCREENPLAY_EXPORT_FORMATS = ['pdf', 'fdx', 'fountain'] as const;
export type ScreenplayExportFormat = typeof SCREENPLAY_EXPORT_FORMATS[number];

export interface ScreenplayExportResult {
    format: ScreenplayExportFormat;
    /** The downloaded file's name; null for PDF (the print window saves it). */
    fileName: string | null;
    sizeBytes: number | null;
    via: 'download' | 'print-window';
}

/**
 * Export the open screenplay. fountain / fdx download a file; pdf opens the print window
 * (the director picks "Save as PDF" there). Throws the real reason when it can't.
 */
export function exportScreenplay(format: ScreenplayExportFormat): ScreenplayExportResult {
    if (!(SCREENPLAY_EXPORT_FORMATS as readonly string[]).includes(format)) {
        throw new Error(`"${String(format)}" is not a screenplay export format. Use pdf, fdx or fountain.`);
    }
    const document = useScreenplayStore.getState().document;
    if (!document?.lines) throw new Error('There is no screenplay open to export.');
    const title = document.title || 'Untitled';

    if (format === 'fountain') {
        const fountainText = serializeLinesToFountain(document.lines);
        const filename = `${title.replace(/[^a-z0-9]+/gi, '_')}.fountain`;
        const sizeBytes = downloadFile(fountainText, filename, 'text/plain;charset=utf-8');
        return { format, fileName: filename, sizeBytes, via: 'download' };
    }

    if (format === 'fdx') {
        const fdxXml = serializeLinesToFdx(document.lines, title);
        const filename = `${title.replace(/[^a-z0-9]+/gi, '_')}.fdx`;
        const sizeBytes = downloadFile(fdxXml, filename, 'application/xml;charset=utf-8');
        return { format, fileName: filename, sizeBytes, via: 'download' };
    }

    // pdf — a hidden iframe with proper Courier Prime formatting, then the print dialog
    const html = generateScreenplayHtml(document.lines, title);
    const iframe = window.document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.top = '-10000px';
    iframe.style.left = '-10000px';
    iframe.style.width = '8.5in';
    iframe.style.height = '11in';
    window.document.body.appendChild(iframe);

    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) {
        window.document.body.removeChild(iframe);
        throw new Error('The print window could not open (the browser gave no page to print into).');
    }

    iframeDoc.open();
    iframeDoc.write(html);
    iframeDoc.close();

    // Wait for fonts to load, then trigger print
    iframe.onload = () => {
        setTimeout(() => {
            iframe.contentWindow?.print();
            // Clean up after print dialog closes
            setTimeout(() => {
                window.document.body.removeChild(iframe);
            }, 2000);
        }, 500);
    };
    return { format, fileName: null, sizeBytes: null, via: 'print-window' };
}

/* ─── Download helper ─── */
/** Downloads `content` as `filename`; returns the file size in bytes. */
export function downloadFile(content: string, filename: string, mimeType: string): number {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return blob.size;
}
