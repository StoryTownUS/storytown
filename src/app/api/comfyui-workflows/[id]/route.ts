/* ─── Story Town — download one ComfyUI recipe's workflow.json + manifest.json ───
 * GET /api/comfyui-workflows/[id] → a small zip of the two files, so a user who
 * wants to inspect/back up a single recipe doesn't have to grab the whole repo.
 */
import { NextRequest, NextResponse } from 'next/server';
import JSZip from 'jszip';
import { discoverWorkflows, readWorkflowGraph } from '@/lib/ai/comfyui-loader';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const manifest = (await discoverWorkflows()).find(m => m.id === id);
    if (!manifest) {
        return NextResponse.json({ error: `Recipe '${id}' not found.` }, { status: 404 });
    }
    try {
        const graph = await readWorkflowGraph(manifest);
        const zip = new JSZip();
        zip.file('manifest.json', JSON.stringify(manifest, null, 2));
        zip.file('workflow.json', JSON.stringify(graph, null, 2));
        const buf = await zip.generateAsync({ type: 'nodebuffer' });
        return new NextResponse(new Uint8Array(buf), {
            headers: {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${manifest.id}.zip"`,
            },
        });
    } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
    }
}
