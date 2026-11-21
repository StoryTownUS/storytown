import { describe, it, expect } from 'vitest';
import { PROVIDERS } from '../lib/studio-bridge/registry';

// ═══════════════════════════════════════════════════════════════
//  t_eb012690 — a key card's organization is WHO ISSUES THE KEY.
//
//  THE BUG THIS PREVENTS (owner, 2026-11-03): Settings groups key cards by
//  manifest `organization`. Several fal-served manifests (FAL_KEY) claimed
//  the MAKER as organization ('Black Forest Labs', 'Kuaishou', 'MiniMax'),
//  so Settings showed cards with those names that SILENTLY wrote the fal
//  key. A user pasting a real BFL/MiniMax key there corrupted their fal
//  key; a bad fal key then looked like 4 separate "didn't work" providers.
//
//  THE INVARIANT: organization identifies the ISSUER of the credential, one
//  envVar per organization and vice versa. Every FAL_KEY manifest declares
//  organization 'fal.ai' — the maker stays visible in name/description only.
//  `comingSoon` stub manifests (coming-soon.ts) are excluded: they carry no
//  real envVar yet (auth.type 'none' / envVar ''), so they can't tangle a
//  live key — see provider-keys-never-silently-dropped.test.ts for that set.
// ═══════════════════════════════════════════════════════════════

function liveManifests() {
    return PROVIDERS.filter((p) => p.comingSoon !== true && !!p.auth && !!p.auth.envVar);
}

describe('t_eb012690 — key ownership: organization = who issues the key', () => {
    it('every FAL_KEY manifest declares organization "fal.ai"', () => {
        const offenders = liveManifests()
            .filter((p) => p.auth.envVar === 'FAL_KEY' && p.organization !== 'fal.ai')
            .map((p) => `${p.id}: organization is "${p.organization}", must be "fal.ai"`);

        expect(
            offenders,
            'A manifest served through fal.ai (envVar FAL_KEY) must declare organization ' +
                '"fal.ai" — the maker belongs in the display name/description only, never in ' +
                'organization (that field drives which Settings key card a user\'s paste lands in):\n  ' +
                offenders.join('\n  '),
        ).toEqual([]);
    });

    it('no organization maps to more than one envVar (one issuer, one key)', () => {
        const orgToEnvVars = new Map<string, Set<string>>();
        for (const p of liveManifests()) {
            if (!orgToEnvVars.has(p.organization)) orgToEnvVars.set(p.organization, new Set());
            orgToEnvVars.get(p.organization)!.add(p.auth.envVar);
        }

        const offenders: string[] = [];
        for (const [org, envVars] of orgToEnvVars) {
            if (envVars.size > 1) {
                offenders.push(`"${org}" → ${JSON.stringify([...envVars])}`);
            }
        }

        expect(
            offenders,
            'Each organization (Settings key card) must write exactly ONE envVar. These ' +
                'organizations are tangled across multiple keys:\n  ' + offenders.join('\n  '),
        ).toEqual([]);
    });

    it('no envVar other than FAL_KEY appears under organization "fal.ai"', () => {
        const offenders = liveManifests()
            .filter((p) => p.organization === 'fal.ai' && p.auth.envVar !== 'FAL_KEY')
            .map((p) => `${p.id}: organization "fal.ai" but envVar is "${p.auth.envVar}"`);

        expect(offenders, offenders.join('\n  ')).toEqual([]);
    });

    it('no envVar is claimed by more than one organization', () => {
        const envVarToOrgs = new Map<string, Set<string>>();
        for (const p of liveManifests()) {
            if (!envVarToOrgs.has(p.auth.envVar)) envVarToOrgs.set(p.auth.envVar, new Set());
            envVarToOrgs.get(p.auth.envVar)!.add(p.organization);
        }

        const offenders: string[] = [];
        for (const [envVar, orgs] of envVarToOrgs) {
            if (orgs.size > 1) {
                offenders.push(`"${envVar}" → ${JSON.stringify([...orgs])}`);
            }
        }

        expect(
            offenders,
            'Each key (envVar) must be written by exactly ONE Settings card (organization). ' +
                'These keys are claimed by multiple organizations:\n  ' + offenders.join('\n  '),
        ).toEqual([]);
    });
});
