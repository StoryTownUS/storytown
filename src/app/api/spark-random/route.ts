/**
 * /api/spark-random — Dynamic spark idea generator
 *
 * Fetches a random story-worthy idea from external APIs.
 * Sources: Wikipedia (random featured article), Met Museum (random artwork).
 *
 * Query params:
 *   source=wikipedia  — random Wikipedia article summary
 *   source=met        — random Met Museum artwork description
 */

import { NextRequest, NextResponse } from 'next/server';

/* ── Wikipedia: random article summary ── */
async function fetchWikipediaSpark(): Promise<{ title: string; vision: string }> {
    const res = await fetch('https://en.wikipedia.org/api/rest_v1/page/random/summary', {
        headers: {
            'Api-User-Agent': 'StoryTown/1.0 (storytown.us; creative-tool)',
            Accept: 'application/json',
        },
    });

    if (!res.ok) throw new Error(`Wikipedia API error: ${res.status}`);

    const data = await res.json();
    const title = data.title || 'Untitled';
    const extract = data.extract || '';

    // Build a cinematic vision from the article summary
    const vision = extract.length > 400 ? extract.slice(0, 400) + '...' : extract;

    return { title, vision };
}

/* ── Met Museum: random artwork ── */

// Curated departments with visually rich artworks
const MET_DEPARTMENTS = [
    11, // European Paintings
    6,  // Asian Art
    21, // Modern and Contemporary Art
    13, // Greek and Roman Art
    3,  // Ancient Near Eastern Art
    10, // Egyptian Art
    15, // The American Wing — Paintings
    17, // Medieval Art
    19, // Photographs
];

// The Met retired /v1/search on 2026-10-01 (410 Gone); /v1.1/search is the paginated replacement.
async function fetchMetMuseumSpark(): Promise<{ title: string; vision: string }> {
    // Pick a random department for variety
    const deptId = MET_DEPARTMENTS[Math.floor(Math.random() * MET_DEPARTMENTS.length)];

    // Search for highlighted works (isHighlight=true gives masterpieces)
    const searchRes = await fetch(
        `https://collectionapi.metmuseum.org/public/collection/v1.1/search?isHighlight=true&hasImages=true&departmentId=${deptId}&q=*&limit=200`
    );

    if (!searchRes.ok) throw new Error(`Met search error: ${searchRes.status}`);
    const searchData = await searchRes.json();

    if (!searchData.objectIDs?.length) {
        // Fallback: broader search without department filter
        const fallbackRes = await fetch(
            'https://collectionapi.metmuseum.org/public/collection/v1.1/search?isHighlight=true&hasImages=true&q=*&limit=200'
        );
        if (!fallbackRes.ok) throw new Error('Met fallback search error');
        const fallbackData = await fallbackRes.json();
        if (!fallbackData.objectIDs?.length) throw new Error('No artworks found');
        searchData.objectIDs = fallbackData.objectIDs;
    }

    // Pick a random object from the results
    const randomId = searchData.objectIDs[Math.floor(Math.random() * searchData.objectIDs.length)];

    const objRes = await fetch(
        `https://collectionapi.metmuseum.org/public/collection/v1/objects/${randomId}`
    );
    if (!objRes.ok) throw new Error(`Met object error: ${objRes.status}`);
    const obj = await objRes.json();

    const title = obj.title || 'Untitled Artwork';
    const artist = obj.artistDisplayName || 'Unknown artist';
    const date = obj.objectDate || '';
    const medium = obj.medium || '';
    const department = obj.department || '';
    const culture = obj.culture || '';

    // Build a cinematic vision from the artwork metadata
    const parts: string[] = [];
    parts.push(`"${title}" by ${artist}${date ? ` (${date})` : ''}.`);
    if (medium) parts.push(`Medium: ${medium}.`);
    if (culture) parts.push(`Culture: ${culture}.`);
    if (department) parts.push(`From the ${department} collection at The Metropolitan Museum of Art.`);
    parts.push('A visual exploration of this work — its textures, details, and the world it came from.');

    return { title, vision: parts.join(' ') };
}

/* ── Route handler ── */

export async function GET(req: NextRequest) {
    const source = req.nextUrl.searchParams.get('source') || 'wikipedia';

    try {
        let result: { title: string; vision: string };

        if (source === 'met') {
            result = await fetchMetMuseumSpark();
        } else {
            result = await fetchWikipediaSpark();
        }

        return NextResponse.json(result);
    } catch (err) {
        console.error('[spark-random] Error:', err);
        return NextResponse.json(
            { error: 'Failed to fetch random spark. Try again.' },
            { status: 500 }
        );
    }
}
