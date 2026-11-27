/* ─── Municipality Store (localStorage) ─── */

export interface MunicipalityProfile {
    city: string;
    state: string;
    department: string;
    audience: string;
    role: string;
    logoUrl?: string;
}

const STORAGE_KEY = 'storytellingTown_municipalityProfile';

export function getMunicipalityProfile(): MunicipalityProfile | null {
    if (typeof window === 'undefined') return null;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        return JSON.parse(raw) as MunicipalityProfile;
    } catch {
        return null;
    }
}

export function saveMunicipalityProfile(profile: MunicipalityProfile): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

export function clearMunicipalityProfile(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(STORAGE_KEY);
}
