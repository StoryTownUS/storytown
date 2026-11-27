/* Draws the certificate (PDF page), the social credit card (4:5) and the end card (16:9) on a canvas — browser only.
   Canvas uses the browser's own fonts, so ANY credit works (accents, other scripts, handles, ₿) — a PDF text font
   would garble them. The PDF holds the certificate as one sharp picture; the machine-readable proof is the record.
   Design = mockup internal/mockups/authorship-phase3-v2.html (owner-approved Nov 5 2026). */

import qrcode from 'qrcode-generator';
import type { CertificateFacts, ProofParts } from './proof.ts';

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const ORANGE = '#f97316';
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
const num = (v: number) => v.toLocaleString('en-US');

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error("This browser can't draw the certificate (no canvas)");
    return [c, ctx];
}

function toBlob(c: HTMLCanvasElement): Promise<Blob> {
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error("The picture couldn't be made"))), 'image/png'));
}

/** Shrinks the font until the text fits `max` px wide. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, max: number): number {
    let size = px;
    ctx.font = font(size);
    while (size > 10 && ctx.measureText(text).width > max) { size -= 2; ctx.font = font(size); }
    return size;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number): number {
    let line = '';
    for (const word of text.split(' ')) {
        const t = line ? `${line} ${word}` : word;
        if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
    }
    if (line) { ctx.fillText(line, x, y); y += lh; }
    return y;
}

function drawQr(ctx: CanvasRenderingContext2D, link: string, x: number, y: number, size: number, dark: string, light: string): void {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    const n = qr.getModuleCount();
    const quiet = 4;
    const cell = size / (n + quiet * 2);
    ctx.fillStyle = light;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = dark;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) ctx.fillRect(Math.floor(x + (c + quiet) * cell), Math.floor(y + (r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
    }
}

const shortLink = (link: string) => link.replace(/^https?:\/\//, '');
const bitcoinLine = (f: CertificateFacts) => (f.bitcoin ? `₿ Block ${num(f.bitcoin.height)}${f.bitcoin.time ? ` · ${day(f.bitcoin.time)}` : ''}` : 'On its way into Bitcoin (takes a few hours)');

/** Letter page at 200 dpi. */
export function drawCertificate(f: CertificateFacts): HTMLCanvasElement {
    const W = 1700, H = 2200, M = 170;
    const [c, ctx] = canvas(W, H);
    ctx.fillStyle = '#f7f5f0'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    let y = 260;
    ctx.fillStyle = '#888'; ctx.font = `600 26px ${SANS}`;
    ctx.fillText('STORY TOWN  ·  PROOF OF AUTHORSHIP', M, y);
    y += 120;
    ctx.fillStyle = '#1c1c1c';
    const t = fit(ctx, f.title, px => `${px}px ${SERIF}`, 96, W - 2 * M);
    ctx.fillText(f.title, M, y); y += Math.round(t * 0.75);
    ctx.font = `46px ${SERIF}`;
    const by = `Directed by ${f.credit}`;
    fit(ctx, by, px => `${px}px ${SERIF}`, 46, W - 2 * M - 440);
    ctx.fillText(by, M, y);
    const byW = ctx.measureText(by).width;
    ctx.fillStyle = '#666'; ctx.font = `28px ${SANS}`;
    ctx.fillText('claimed and signed by the creator', M + byW + 24, y);
    y += 110;
    const rows: [string, string, boolean?][] = [
        ['Made', `${day(f.first)} – ${day(f.last)}`],
        ['Decisions', num(f.decisions)],
        ['AI generations', f.generations ? `${num(f.generations)} · ${f.models.join(', ')}` : '0'],
        ['Imported files', f.imported ? `${num(f.imported)} · marked as imported, not made in Story Town` : '0'],
        ['Signed', `With the creator's own key, on their own device · ${num(f.seals)} ${f.seals === 1 ? 'seal' : 'seals'}`],
        ['Witnessed', `By Story Town · ${num(f.witnessed)} of ${num(f.seals)}`],
        ['Sealed in Bitcoin', bitcoinLine(f), true],
    ];
    for (const [k, v, btc] of rows) {
        ctx.strokeStyle = '#e2ded5'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
        y += 52;
        ctx.fillStyle = '#777'; ctx.font = `32px ${SANS}`; ctx.fillText(k, M, y);
        ctx.fillStyle = btc && f.bitcoin ? '#c25a0c' : '#1c1c1c'; ctx.font = `${btc && f.bitcoin ? '600 ' : ''}32px ${SANS}`;
        y = wrap(ctx, v, M + 380, y, W - 2 * M - 380, 44) + 4;
    }
    y += 90;
    const qr = 300;
    drawQr(ctx, f.link, W - M - qr, y, qr, '#1c1c1c', '#ffffff');
    ctx.fillStyle = '#777'; ctx.font = `26px ${SANS}`; ctx.textAlign = 'center';
    ctx.fillText(shortLink(f.link), W - M - qr / 2, y + qr + 40);
    ctx.textAlign = 'left';
    ctx.font = `28px ${SANS}`;
    let ty = y + 30;
    ty = wrap(ctx, 'This record shows when these decisions were made and that nothing has changed since. It holds fingerprints only: no script, prompts or pictures. It is evidence supporting the creator\'s claim, not a guarantee of identity.', M, ty, W - 2 * M - qr - 70, 42);
    wrap(ctx, `Check it yourself: scan the code, open ${shortLink(f.link)}, or use the open checker. It doesn't need Story Town.`, M, ty + 30, W - 2 * M - qr - 70, 42);
    return c;
}

/** 4:5 social post, 1080×1350. */
export function drawCreditCard(f: CertificateFacts): HTMLCanvasElement {
    const W = 1080, H = 1350;
    const [c, ctx] = canvas(W, H);
    const g = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H * 0.9);
    g.addColorStop(0, '#2a1f17'); g.addColorStop(1, '#0d0d10');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    let y = 470;
    ctx.fillStyle = '#a89f92'; ctx.font = `600 30px ${SANS}`;
    ctx.fillText('A   F I L M   B Y', W / 2, y);
    y += 100;
    ctx.fillStyle = '#efe9df';
    fit(ctx, f.credit, px => `${px}px ${SERIF}`, 88, W - 160);
    ctx.fillText(f.credit, W / 2, y);
    y += 190;
    const title = f.title.toUpperCase();
    const ts = fit(ctx, title, px => `${px}px ${SERIF}`, 132, W - 140);
    ctx.fillText(title, W / 2, y);
    y += Math.max(90, ts * 0.6);
    ctx.fillStyle = '#5a5148'; ctx.fillRect(W / 2 - 60, y, 120, 3);
    y += 80;
    ctx.font = `36px ${SANS}`;
    const seal = f.bitcoin ? `Sealed in Bitcoin${f.bitcoin.time ? ` · ${day(f.bitcoin.time)}` : ''}` : 'Sealing in Bitcoin';
    const sw = ctx.measureText(seal).width;
    ctx.fillStyle = ORANGE; ctx.font = `700 42px ${SANS}`; ctx.fillText('₿', W / 2 - sw / 2 - 30, y);
    ctx.fillStyle = '#d6cfc4'; ctx.font = `36px ${SANS}`; ctx.fillText(seal, W / 2 + 20, y);
    y += 56;
    ctx.fillStyle = '#8a8278'; ctx.font = `32px ${SANS}`;
    ctx.fillText(`Proof of authorship · ${num(f.decisions)} decisions`, W / 2, y);
    ctx.font = `30px ${SANS}`; ctx.fillText(shortLink(f.link), W / 2, H - 60);
    return c;
}

/** 16:9 end card, 1920×1080, big QR to scan from the video. */
export function drawEndCard(f: CertificateFacts): HTMLCanvasElement {
    const W = 1920, H = 1080, M = 140;
    const [c, ctx] = canvas(W, H);
    ctx.fillStyle = '#0b0b0d'; ctx.fillRect(0, 0, W, H);
    const qr = 420;
    ctx.fillStyle = '#efe9df';
    const title = f.title.toUpperCase();
    fit(ctx, title, px => `${px}px ${SERIF}`, 104, W - 2 * M - qr - 120);
    ctx.fillText(title, M, 470);
    ctx.fillStyle = '#bdb5a9';
    fit(ctx, `A film by ${f.credit}`, px => `${px}px ${SERIF}`, 58, W - 2 * M - qr - 120);
    ctx.fillText(`A film by ${f.credit}`, M, 560);
    ctx.fillStyle = ORANGE; ctx.font = `700 46px ${SANS}`; ctx.fillText('₿', M, 690);
    ctx.fillStyle = '#a89f92'; ctx.font = `42px ${SANS}`;
    ctx.fillText(f.bitcoin ? 'Sealed in Bitcoin · check the proof' : 'Sealing in Bitcoin · check the proof', M + 50, 690);
    drawQr(ctx, f.link, W - M - qr, (H - qr) / 2 - 30, qr, '#0b0b0d', '#efe9df');
    ctx.fillStyle = '#8a8278'; ctx.font = `34px ${SANS}`; ctx.textAlign = 'center';
    ctx.fillText(shortLink(f.link), W - M - qr / 2, (H + qr) / 2 + 40);
    return c;
}

export async function drawProofParts(f: CertificateFacts): Promise<ProofParts> {
    const { jsPDF } = await import('jspdf');
    const cert = drawCertificate(f);
    const pdf = new jsPDF({ unit: 'in', format: 'letter', orientation: 'portrait', compress: true });
    pdf.setProperties({ title: `${f.title} — proof of authorship`, author: f.credit, creator: 'Story Town' });
    pdf.addImage(cert.toDataURL('image/png'), 'PNG', 0, 0, 8.5, 11, undefined, 'FAST');
    const [card, endCard] = await Promise.all([toBlob(drawCreditCard(f)), toBlob(drawEndCard(f))]);
    return { pdf: pdf.output('blob'), card, endCard };
}
