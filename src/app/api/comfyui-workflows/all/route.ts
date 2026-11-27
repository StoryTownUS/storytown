/* ─── Story Town — download ALL ComfyUI recipes as one zip ───
 * GET /api/comfyui-workflows/all → every recipe's manifest.json + workflow.json,
 * one folder per recipe id, zipped. "Download all recipes" button in Settings.
 */
import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import { discoverWorkflows, readWorkflowGraph } from '@/lib/ai/comfyui-loader';

export async function GET() {
    const manifests = await discoverWorkflows();
    const zip = new JSZip();
    for (const manifest of manifests) {
        const folder = zip.folder(manifest.id);
        if (!folder) continue;
        folder.file('manifest.json', JSON.stringify(manifest, null, 2));
        try {
            const graph = await readWorkflowGraph(manifest);
            folder.file('workflow.json', JSON.stringify(graph, null, 2));
        } catch (err) {
            folder.file('workflow.json.error.txt', err instanceof Error ? err.message : String(err));
        }
    }
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    return new NextResponse(new Uint8Array(buf), {
        headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="storytown-comfyui-recipes.zip"',
        },
    });
}
