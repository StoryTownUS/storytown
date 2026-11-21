#!/usr/bin/env node
/**
 * Doral Storyboard Round-Trip Verification
 *
 * Run against a live dev server to prove /api/extract-document
 * returns confidence: 'structured' with 9 scenes for the actual
 * Doral storyboard content.
 *
 * Usage:
 *   npm run dev  (in another terminal)
 *   npx tsx src/__tests__/verify-doral-fixture.ts
 *
 * Exit 0 = pass, Exit 1 = fail
 */

import { DORAL_STORYBOARD_TEXT, DORAL_EXPECTED } from './fixtures/doral-storyboard';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function main() {
    console.log('─── Doral Storyboard Round-Trip Verification ───\n');
    console.log(`Target: ${BASE_URL}/api/extract-document`);
    console.log(`Fixture: ${DORAL_STORYBOARD_TEXT.length} chars, 9 expected scenes\n`);

    // Build FormData with the storyboard as a text file
    const blob = new Blob([DORAL_STORYBOARD_TEXT], { type: 'text/plain' });
    const formData = new FormData();
    formData.append('file', blob, 'doral-school-zone-storyboard.txt');

    const start = Date.now();

    try {
        const res = await fetch(`${BASE_URL}/api/extract-document`, {
            method: 'POST',
            body: formData,
        });

        const elapsed = ((Date.now() - start) / 1000).toFixed(1);

        if (!res.ok) {
            console.error(`FAIL: API returned ${res.status}`);
            const text = await res.text();
            console.error(text.slice(0, 500));
            process.exit(1);
        }

        const data = await res.json();
        console.log(`Response received in ${elapsed}s\n`);

        // ── Verify confidence ──
        const pass = (label: string, ok: boolean, detail?: string) => {
            const icon = ok ? 'PASS' : 'FAIL';
            console.log(`  [${icon}] ${label}${detail ? ` — ${detail}` : ''}`);
            return ok;
        };

        let allPassed = true;

        allPassed = pass(
            'Confidence is "structured"',
            data.confidence === 'structured',
            `got: "${data.confidence}"`,
        ) && allPassed;

        // ── Verify scene count ──
        const sceneCount = data.scenes?.length || 0;
        allPassed = pass(
            `Scene count is ${DORAL_EXPECTED.sceneCount}`,
            sceneCount === DORAL_EXPECTED.sceneCount,
            `got: ${sceneCount}`,
        ) && allPassed;

        // ── Verify scenes have content ──
        if (data.scenes && data.scenes.length > 0) {
            const allHaveHeadings = data.scenes.every((s: any) => s.heading && s.heading.length > 0);
            allPassed = pass(
                'All scenes have headings',
                allHaveHeadings,
            ) && allPassed;

            const allHaveDescriptions = data.scenes.every((s: any) => s.description && s.description.length > 0);
            allPassed = pass(
                'All scenes have descriptions',
                allHaveDescriptions,
            ) && allPassed;

            const scenesWithTimecodes = data.scenes.filter((s: any) =>
                s.timeStartSec !== undefined || s.timeEndSec !== undefined
            ).length;
            allPassed = pass(
                'Most scenes have timecodes',
                scenesWithTimecodes >= 7,
                `${scenesWithTimecodes}/${sceneCount} have timecodes`,
            ) && allPassed;

            const scenesWithShots = data.scenes.filter((s: any) =>
                s.shots && s.shots.length > 0
            ).length;
            allPassed = pass(
                'Most scenes have shots',
                scenesWithShots >= 7,
                `${scenesWithShots}/${sceneCount} have shots`,
            ) && allPassed;

            // Print scene summary
            console.log('\n  Scene breakdown:');
            for (const scene of data.scenes) {
                const tc = scene.timeStartSec !== undefined
                    ? ` [${scene.timeStartSec}s–${scene.timeEndSec}s]`
                    : '';
                const shots = scene.shots?.length || 0;
                console.log(`    ${scene.order}. ${scene.heading}${tc} — ${shots} shot(s)`);
            }
        }

        // ── Verify project name extracted ──
        allPassed = pass(
            'Project name extracted',
            !!data.projectName,
            `"${data.projectName}"`,
        ) && allPassed;

        console.log(`\n─── ${allPassed ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED'} ───\n`);

        if (!allPassed) {
            console.log('Full response:');
            console.log(JSON.stringify(data, null, 2));
        }

        process.exit(allPassed ? 0 : 1);
    } catch (err) {
        console.error('FAIL: Could not reach the API');
        console.error(err instanceof Error ? err.message : err);
        console.error('\nIs the dev server running? (npm run dev)');
        process.exit(1);
    }
}

main();
