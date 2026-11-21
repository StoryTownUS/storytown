/* ─── Story Town — VPB Export Helpers ─── */
/* Pure export functions — no React hooks, no state */

import type { ShotDisplayInput } from '@/lib/shot-display';
import { getShotNumber } from '@/lib/shot-display';
import type { ShotImageState } from '@/lib/imageTypes';

/**
 * Trigger a browser download for a single file (image or video).
 * 
 * Handles three URL types:
 *   - data: URIs → convert to blob → download
 *   - blob: URLs → fetch the blob (may be GC'd!) → re-create object URL → download
 *   - http(s) URLs → fetch with cors → blob → download
 * 
 * The old approach (create <a href=url download=name> + click) fails silently for
 * blob: URLs that have been garbage-collected or cross-origin http URLs — Chrome
 * marks the download "Done" but saves a 0-byte file that never appears in Finder.
 */
export function downloadImage(dataUrl: string, filename: string): void {
    // Helper: trigger download from a Blob
    const downloadBlob = (blob: Blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        // Clean up after a short delay so the browser has time to start the download
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 300);
    };

    if (dataUrl.startsWith('data:')) {
        // data: URI → convert to blob synchronously
        try {
            const [header, b64] = dataUrl.split(',');
            const mime = header.match(/data:(.*?);/)?.[1] || 'image/png';
            const binary = atob(b64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            downloadBlob(new Blob([bytes], { type: mime }));
        } catch (err) {
            console.error('[downloadImage] data: URI conversion failed:', err);
            // Fallback: try the old way
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = filename;
            a.click();
        }
    } else {
        // blob: or http(s) URL → fetch the blob first
        fetch(dataUrl)
            .then(res => {
                if (!res.ok) throw new Error(`Fetch failed: ${res.status}`);
                return res.blob();
            })
            .then(downloadBlob)
            .catch(err => {
                console.error('[downloadImage] fetch failed, trying direct link:', err);
                // Last resort: direct link (works for same-origin http URLs)
                const a = document.createElement('a');
                a.href = dataUrl;
                a.download = filename;
                a.click();
            });
    }
}

/**
 * Download all generated images as individual files with a staggered delay.
 */
export function downloadAllImages(
    shotStates: ShotImageState[],
    conceptTitle: string,
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void,
): void {
    const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
    let downloadCount = 0;
    shotStates.forEach((s, i) => {
        if (s.image?.url) {
            const ext = s.image.url.includes('image/png') ? 'png' : 'jpg';
            setTimeout(() => downloadImage(s.image!.url, `${slug}_shot_${i + 1}.${ext}`), i * 200);
            downloadCount++;
        }
    });
    onToast?.(`Downloading ${downloadCount} images...`, 'success');
}

/**
 * Generate and open a printable storyboard PDF via a new browser window.
 */
export function exportStoryboardPdf(
    shotList: ShotDisplayInput[],
    shotStates: ShotImageState[],
    conceptTitle: string,
): void {
    const shotsHtml = shotList.map((shot, i) => {
        const state = shotStates[i];
        const imgSrc = state?.image?.url || '';
        return `
        <div style="page-break-inside:avoid;margin-bottom:24px;border:1px solid #e8e2da;border-radius:8px;overflow:hidden">
            <div style="display:flex;gap:0">
                ${imgSrc ? `<div style="flex:0 0 280px;max-width:280px;background:#1a1a1a"><img src="${imgSrc}" style="width:100%;height:auto;display:block" /></div>` : ''}
                <div style="flex:1;padding:16px">
                    <div style="font-size:11px;font-weight:700;color:#d4a373;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Shot ${getShotNumber(shot)} — ${shot.beatLabel}</div>
                    <div style="font-size:14px;font-weight:600;margin-bottom:6px">${shot.action}</div>
                    <div style="font-size:12px;color:#666;margin-bottom:4px"><strong>Subject:</strong> ${shot.subjectDescription}</div>
                    <div style="font-size:12px;color:#666;margin-bottom:4px"><strong>Setting:</strong> ${shot.setting}</div>
                    <div style="font-size:12px;color:#888;font-style:italic;margin-bottom:4px">${shot.emotion}</div>
                    <div style="font-size:11px;color:#999">${shot.durationSeconds}s</div>
                </div>
            </div>
        </div>`;
    }).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'"><title>${conceptTitle} — Storyboard</title>
<style>
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Playfair+Display:wght@700&display=swap');
  body{font-family:'DM Sans',sans-serif;color:#2a2522;margin:0;padding:40px 50px;line-height:1.6}
  h1{font-family:'Playfair Display',serif;font-size:24px;margin:0 0 4px}
  .subtitle{font-size:12px;color:#8a7a6e;letter-spacing:1px;text-transform:uppercase;margin-bottom:30px}
  h2{font-family:'Playfair Display',serif;font-size:18px;margin:30px 0 16px;padding-bottom:6px;border-bottom:1px solid #e8e2da}
  .footer{margin-top:40px;padding-top:16px;border-top:1px solid #e8e2da;font-size:11px;color:#b8a99c;text-align:center}
  @media print{body{padding:20px 30px} div{page-break-inside:avoid}}
</style></head><body>
<h1>${conceptTitle}</h1>
<div class="subtitle">Visual Storyboard — ${shotList.length} shots • ${new Date().toLocaleDateString()}</div>
<h2>Shot Breakdown</h2>
${shotsHtml}
<div class="footer">Generated by Story Town — Creative System</div>
</body></html>`;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
        printWindow.document.write(html);
        printWindow.document.close();
        setTimeout(() => printWindow.print(), 600);
    }
}
