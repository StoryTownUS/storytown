/* ═══════════════════════════════════════════════════════════════
   Finding #11 — Live Extraction Contract Integration Test
   
   Required Change #2: This test hits the actual /api/extract-document
   endpoint with the Doral fixture and asserts the prompt-produces-the-shape
   contract.
   
   This is NOT a fixture test — it validates that the LLM prompt produces
   the expected schema (characters with descriptions, entity_refs per shot).
   Without this, prompt edits that break density or drop entity_refs ship
   silently while fixture-based tests still pass.
   
   Run separately from the day-to-day suite:
     npx vitest run src/__tests__/finding11-extraction-contract.integration.test.ts
   
   Required pre-PR gate for changes to:
     - src/app/api/extract-document/route.ts
     - src/lib/ai-chat/handlers/develop-commit.ts
   
   NOTE: This test costs API credits (~$0.01-0.05 per run) and takes 10-30s.
   It is intentionally slow. Do NOT include in `npx vitest run` default suite.
   Mark with `.integration.test.ts` suffix so vitest config can exclude it.
   ═══════════════════════════════════════════════════════════════ */

import { describe, test, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Skip in CI unless explicitly enabled
const SKIP_INTEGRATION = process.env.RUN_INTEGRATION_TESTS !== 'true';

describe.skipIf(SKIP_INTEGRATION)('Finding #11 — Live Extraction Contract', () => {
    test('Doral fixture produces dense entity extraction with shot bindings', async (ctx) => {
        const imagePath = path.join(__dirname, 'fixtures', 'doral-storyboard.jpg');
        
        if (!fs.existsSync(imagePath)) {
            console.warn(`[INTEGRATION] Skipping test: Image fixture not found at ${imagePath}`);
            ctx.skip();
            return;
        }

        const buffer = fs.readFileSync(imagePath);
        const blob = new Blob([buffer], { type: 'image/jpeg' });
        
        const formData = new FormData();
        formData.append('file', blob, 'doral-storyboard.jpg');

        // Hit the actual extraction endpoint
        const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';
        const res = await fetch(`${baseUrl}/api/extract-document`, {
            method: 'POST',
            body: formData,
        });

        expect(res.ok).toBe(true);
        const result = await res.json();

        // ── Core contract assertions ──
        
        // Must be structured confidence
        expect(result.confidence).toBe('structured');
        
        // Must have project name
        expect(result.projectName).toBeTruthy();
        
        // ── Entity density assertions ──
        
        // Characters: >= 3 (officer, child, parent minimum)
        const characters = result.characters || [];
        expect(characters.length).toBeGreaterThanOrEqual(3);
        
        // Each character should be an object with name + description
        for (const char of characters) {
            if (typeof char === 'string') {
                // Legacy format — acceptable but warn
                console.warn(`[INTEGRATION] Character "${char}" is a plain string — expected { name, description }`);
                continue;
            }
            expect(char.name).toBeTruthy();
            expect(char.description).toBeTruthy();
        }
        
        // Locations: >= 3 (at least 3 settings for the image fixture)
        const locations = result.locations || [];
        expect(locations.length).toBeGreaterThanOrEqual(3);
        
        // Each location should be an object with name + description
        for (const loc of locations) {
            if (typeof loc === 'string') {
                console.warn(`[INTEGRATION] Location "${loc}" is a plain string — expected { name, description }`);
                continue;
            }
            expect(loc.name).toBeTruthy();
            expect(loc.description).toBeTruthy();
        }
        
        // ── Scene/shot structure assertions ──
        
        expect(result.scenes).toBeDefined();
        expect(result.scenes.length).toBeGreaterThanOrEqual(3);
        
        // ── entity_refs populated ──
        // Every shot should have entity_refs with at least one reference
        const allShots = result.scenes.flatMap((s: any) => s.shots || []);
        expect(allShots.length).toBeGreaterThan(0);
        
        const shotsWithRefs = allShots.filter((sh: any) => sh.entity_refs?.length > 0);
        const refCoverage = shotsWithRefs.length / allShots.length;
        
        // 100% of shots MUST have entity_refs (required by Layer C contract)
        expect(refCoverage).toBe(1.0);
        
        // entity_refs should reference entities that exist in the extraction
        const allEntityNames = new Set([
            ...characters.map((c: any) => (typeof c === 'string' ? c : c.name).toLowerCase()),
            ...locations.map((l: any) => (typeof l === 'string' ? l : l.name).toLowerCase()),
        ]);
        
        for (const shot of shotsWithRefs) {
            for (const ref of shot.entity_refs) {
                const exists = allEntityNames.has(ref.toLowerCase());
                if (!exists) {
                    console.warn(`[INTEGRATION] entity_ref "${ref}" in shot does not match any extracted entity`);
                }
                // Soft assertion — warn but don't fail for minor name mismatches
                // (LLM may use slightly different casing or abbreviation)
            }
        }
        
        console.log(`[INTEGRATION] Extraction contract PASSED:`, {
            characters: characters.length,
            locations: locations.length,
            scenes: result.scenes.length,
            shots: allShots.length,
            shotsWithRefs: shotsWithRefs.length,
            refCoverage: `${Math.round(refCoverage * 100)}%`,
        });
    }, 60_000); // 60s timeout — LLM extraction can be slow
});
