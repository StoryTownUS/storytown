/* X-Ray job 6 — the map of StoryTown's systems, coloured by evidence. Developer-only: 404 outside development.
   Data: src/lib/xray/xray-data.ts (reads xray/systems.json, Knip, coverage sessions, traces). UI: src/components/xray/.
   ?embedded=1 previews the map as it sits in the /observability X-Ray tab (same component, same width). */

import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import XRayMap from '@/components/xray/XRayMap';
import { loadXRayData } from '@/lib/xray/xray-data';

export const metadata = { title: 'X-Ray · StoryTown (dev)', robots: { index: false, follow: false } };

export default async function XRayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
    if (process.env.NODE_ENV !== 'development') notFound();
    await connection(); // read the evidence files on every request, never at build time
    const data = loadXRayData();
    if ((await searchParams).embedded !== '1') return <XRayMap data={data} />;
    return (
        <div style={{ height: '100vh', overflow: 'auto', background: 'var(--background)' }}>
            <main className="mx-auto max-w-[1180px] px-8 py-6 text-foreground">
                <h1 className="mb-3 text-[15px] font-semibold">Observability · X-Ray tab preview</h1>
                <XRayMap data={data} embedded sourceNote="Preview of the /observability X-Ray tab (live evidence from this computer)." />
            </main>
        </div>
    );
}
