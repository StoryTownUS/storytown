/* ═══════════════════════════════════════════════════════════════
   Story Town — Zone Graph Engine
   
   Topological location maps for spatial prompt consistency.
   Instead of AI models hallucinating random backgrounds,
   the system knows what's visible from each area of a location.
   
   Pipeline position:
     LocationBible → Zone Graph → Active Zone → Neighbor Context → Prompt
   
   Real sets work the same way: the DP (head of department) has
   a floorplan. This is Story Town's floorplan, simplified to
   a topological graph instead of exact geometry.
   
   All inference is deterministic. No LLM.
   
   Reference: docs/future-versions.md → Spatial Continuity Engine
   ═══════════════════════════════════════════════════════════════ */

import type { LocationBible, LocationAngle } from '@/lib/agents/types';
import { clientPipelineStart, clientPipelineDone } from '@/lib/pipeline-client';

/* ─── Types ─── */

export interface LocationZone {
    id: string;                // "counter", "entrance", "window-booth"
    label: string;             // "Counter Area"
    description: string;       // "espresso machine, cash register, pastry display"
    objects: string[];          // ["espresso machine", "cash register"]
    lightingHint?: string;     // "warm overhead spot"
    /** Source — how this zone was inferred */
    source: 'angle' | 'feature' | 'manual';
    /** Framing type from source angle (if angle-derived) */
    framingType?: LocationAngle['framingType'];
}

export type ZoneRelationship = 'adjacent' | 'visible-from' | 'behind' | 'across';

export interface ZoneEdge {
    from: string;              // zone id
    to: string;                // zone id
    relationship: ZoneRelationship;
}

export interface LocationZoneGraph {
    locationId: string;        // matches LocationBible.id
    locationName: string;      // human-readable
    zones: LocationZone[];
    edges: ZoneEdge[];
}

/* ─── Cache ─── */

const graphCache = new Map<string, LocationZoneGraph>();

/**
 * Clear the zone graph cache (useful when bibles are updated).
 */
export function clearZoneGraphCache(): void {
    graphCache.clear();
}

/* ─── Zone ID Helpers ─── */

function slugify(text: string): string {
    return text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .trim();
}

/* ─── Feature → Zone Clustering ─── */

/**
 * Known area keywords that imply a distinct zone.
 * Features containing these words cluster into named zones.
 */
const ZONE_KEYWORDS: Record<string, string> = {
    'counter': 'Counter',
    'bar': 'Bar',
    'entrance': 'Entrance',
    'door': 'Entrance',
    'window': 'Window Area',
    'booth': 'Booth',
    'table': 'Seating Area',
    'seating': 'Seating Area',
    'kitchen': 'Kitchen',
    'stage': 'Stage',
    'hallway': 'Hallway',
    'patio': 'Patio',
    'balcony': 'Balcony',
    'garden': 'Garden',
    'staircase': 'Staircase',
    'corridor': 'Corridor',
    'desk': 'Desk Area',
    'bed': 'Bed Area',
    'fireplace': 'Fireplace Area',
    'living': 'Living Area',
    'dining': 'Dining Area',
    'bathroom': 'Bathroom',
    'closet': 'Closet',
    'shelf': 'Shelf Area',
    'parking': 'Parking',
    'sidewalk': 'Sidewalk',
    'street': 'Street',
    'roof': 'Rooftop',
};

/**
 * Try to match a feature string to a zone keyword.
 * Returns the zone label or null.
 */
function featureToZoneLabel(feature: string): string | null {
    const lower = feature.toLowerCase();
    for (const [keyword, label] of Object.entries(ZONE_KEYWORDS)) {
        if (lower.includes(keyword)) return label;
    }
    return null;
}

/* ─── Build Zone Graph ─── */

/**
 * Auto-infers a zone graph from a LocationBible.
 * Uses two sources:
 *   1. LocationAngle[] — each angle becomes a zone
 *   2. keyFeatures[] — features cluster into zones
 * 
 * Cached per locationId — call clearZoneGraphCache() when bibles update.
 */
export function buildZoneGraph(location: LocationBible): LocationZoneGraph {
    // Check cache first
    const cached = graphCache.get(location.id);
    if (cached) return cached;

    // Layer 3 choke point — emit once per uncached location build
    clientPipelineStart('zone-graph-engine', 'Zone Graph Engine', {
        locationId: location.id,
        locationName: location.name,
        angleCount: location.angles?.length || 0,
        featureCount: location.keyFeatures?.length || 0,
    });

    const zones: LocationZone[] = [];
    const edges: ZoneEdge[] = [];
    const usedFeatures = new Set<string>();

    // ── Source 1: Derive zones from angles ──
    if (location.angles?.length) {
        for (const angle of location.angles) {
            const zoneId = slugify(angle.label);
            if (!zoneId) continue;

            zones.push({
                id: zoneId,
                label: angle.label,
                description: angle.cameraPosition || angle.label,
                objects: [],
                source: 'angle',
                framingType: angle.framingType,
            });
        }
    }

    // ── Source 2: Derive zones from keyFeatures ──
    // Group features into zones by keyword matching
    const featureGroups = new Map<string, string[]>(); // zoneLabel → features[]

    for (const feature of location.keyFeatures || []) {
        const zoneLabel = featureToZoneLabel(feature);
        if (zoneLabel) {
            const existing = featureGroups.get(zoneLabel) || [];
            existing.push(feature);
            featureGroups.set(zoneLabel, existing);
            usedFeatures.add(feature);
        }
    }

    // Assign features to existing angle-derived zones, or create new ones
    for (const [zoneLabel, features] of featureGroups) {
        const existingZone = zones.find(z =>
            z.label.toLowerCase().includes(zoneLabel.toLowerCase()) ||
            zoneLabel.toLowerCase().includes(z.label.toLowerCase())
        );

        if (existingZone) {
            // Merge features into existing zone
            existingZone.objects.push(...features);
            if (!existingZone.description.includes(features[0])) {
                existingZone.description += ', ' + features.join(', ');
            }
        } else {
            // Create new zone from features
            const zoneId = slugify(zoneLabel);
            zones.push({
                id: zoneId,
                label: zoneLabel,
                description: features.join(', '),
                objects: [...features],
                source: 'feature',
            });
        }
    }

    // Remaining unmatched features → add to first zone (general/wide)
    const unmatchedFeatures = (location.keyFeatures || []).filter(f => !usedFeatures.has(f));
    if (unmatchedFeatures.length > 0) {
        const generalZone = zones.find(z => z.framingType === 'wide') || zones[0];
        if (generalZone) {
            generalZone.objects.push(...unmatchedFeatures);
        }
    }

    // ── Fallback: If no zones could be inferred, create one from the location itself ──
    if (zones.length === 0) {
        zones.push({
            id: slugify(location.name),
            label: location.name,
            description: (location.keyFeatures || []).join(', ') || location.name,
            objects: [...(location.keyFeatures || [])],
            source: 'feature',
        });
    }

    // ── Edge inference using distance heuristic ──
    // Wide angles → visible-from all other zones
    // Medium angles → adjacent to 1-2 zones
    // Detail angles → only parent zone connection
    for (let i = 0; i < zones.length; i++) {
        for (let j = i + 1; j < zones.length; j++) {
            const a = zones[i];
            const b = zones[j];

            let relationship: ZoneRelationship = 'adjacent';

            // Wide angles can see everything
            if (a.framingType === 'wide' || b.framingType === 'wide') {
                relationship = 'visible-from';
            }
            // Detail shots have limited visibility
            else if (a.framingType === 'detail' && b.framingType === 'detail') {
                // Two detail zones — only adjacent if they share keywords
                const aWords = new Set(a.objects.flatMap(o => o.toLowerCase().split(/\s+/)));
                const bWords = new Set(b.objects.flatMap(o => o.toLowerCase().split(/\s+/)));
                const overlap = [...aWords].filter(w => bWords.has(w));
                if (overlap.length === 0) continue; // skip — too far apart
            }

            edges.push({ from: a.id, to: b.id, relationship });
            edges.push({ from: b.id, to: a.id, relationship }); // bidirectional
        }
    }

    const graph: LocationZoneGraph = {
        locationId: location.id,
        locationName: location.name,
        zones,
        edges,
    };

    // Cache the result
    graphCache.set(location.id, graph);

    clientPipelineDone('zone-graph-engine', 'Zone Graph Engine', {
        output: {
            locationName: location.name,
            zones: zones.length,
            edges: edges.length,
        },
    });

    return graph;
}

/* ─── Shot → Zone Matching ─── */

/**
 * Matches a shot's text (action + setting) to the best zone.
 * Uses keyword overlap on zone labels, descriptions, AND objects.
 * Falls back to the widest zone.
 */
export function matchShotToZone(
    graph: LocationZoneGraph,
    shotText: string,
): LocationZone | null {
    if (graph.zones.length === 0) return null;

    const lower = shotText.toLowerCase();
    let bestZone: LocationZone | null = null;
    let bestScore = 0;

    for (const zone of graph.zones) {
        let score = 0;

        // Match zone label words
        const labelWords = zone.label.toLowerCase().split(/\s+/);
        for (const word of labelWords) {
            if (word.length > 2 && lower.includes(word)) score += 2;
        }

        // Match zone description words
        const descWords = zone.description.toLowerCase().split(/[\s,]+/);
        for (const word of descWords) {
            if (word.length > 2 && lower.includes(word)) score += 1;
        }

        // Match objects (strongest signal — specific physical things)
        for (const obj of zone.objects) {
            if (lower.includes(obj.toLowerCase())) score += 3;
        }

        if (score > bestScore) {
            bestScore = score;
            bestZone = zone;
        }
    }

    // Fallback: widest zone, or first zone
    if (!bestZone) {
        bestZone = graph.zones.find(z => z.framingType === 'wide')
            || graph.zones[0];
    }

    return bestZone;
}

/* ─── Neighbor Context ─── */

/**
 * Returns a prompt-ready string of what's visible from the active zone.
 * Capped at MAX_NEIGHBORS to avoid prompt dilution.
 */
const MAX_NEIGHBORS = 2;

export function getNeighborContext(
    graph: LocationZoneGraph,
    activeZoneId: string,
): string {
    // Find all edges FROM the active zone
    const outEdges = graph.edges
        .filter(e => e.from === activeZoneId)
        .slice(0, MAX_NEIGHBORS); // cap

    if (outEdges.length === 0) return '';

    const parts: string[] = [];

    for (const edge of outEdges) {
        const neighbor = graph.zones.find(z => z.id === edge.to);
        if (!neighbor) continue;

        // Build a compact description
        const desc = neighbor.objects.length > 0
            ? neighbor.objects.slice(0, 2).join(' and ')
            : neighbor.label.toLowerCase();

        const relation = edge.relationship === 'visible-from'
            ? 'visible in background'
            : edge.relationship === 'behind'
            ? 'behind'
            : edge.relationship === 'across'
            ? 'visible across the room'
            : 'nearby';

        parts.push(`${desc} ${relation}`);
    }

    return parts.join(', ');
}

/* ─── Debug Logger ─── */

/**
 * Prints the zone graph topology for debugging.
 */
export function logZoneGraph(graph: LocationZoneGraph): void {
    console.log(`\n┌─── Zone Graph: ${graph.locationName} ───┐`);
    console.log(`  Zones (${graph.zones.length}):`);
    for (const zone of graph.zones) {
        const objects = zone.objects.length > 0 ? ` [${zone.objects.join(', ')}]` : '';
        console.log(`    • ${zone.label} (${zone.id})${objects}`);
    }
    console.log(`  Edges (${graph.edges.length / 2} bidirectional):`);
    const seen = new Set<string>();
    for (const edge of graph.edges) {
        const key = [edge.from, edge.to].sort().join('-');
        if (seen.has(key)) continue;
        seen.add(key);
        console.log(`    ${edge.from} ↔ ${edge.to} (${edge.relationship})`);
    }
    console.log(`└${'─'.repeat(37)}┘\n`);
}
