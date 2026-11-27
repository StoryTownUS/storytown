import { useState, useEffect, useCallback, useRef } from 'react';

export interface DailyMaster {
    day: number;
    name: string;
    nationality: string;
    born: number;
    died: number;
    title: string;
    year: string;
    medium: string;
    imageUrl: string;
    technicalInsight: string;
    dailyLesson: string;
    story: string;
}

// Month files: masters-01.json … masters-12.json
const monthImports: Record<number, () => Promise<{ default: DailyMaster[] }>> = {
    0: () => import('@/data/masters-01.json'),
    1: () => import('@/data/masters-02.json'),
    2: () => import('@/data/masters-03.json'),
    3: () => import('@/data/masters-04.json'),
    4: () => import('@/data/masters-05.json'),
    5: () => import('@/data/masters-06.json'),
    6: () => import('@/data/masters-07.json'),
    7: () => import('@/data/masters-08.json'),
    8: () => import('@/data/masters-09.json'),
    9: () => import('@/data/masters-10.json'),
    10: () => import('@/data/masters-11.json'),
    11: () => import('@/data/masters-12.json'),
};

const FALLBACK: DailyMaster = {
    day: 1, name: 'Louis Daguerre', nationality: 'French', born: 1787, died: 1851,
    title: 'Boulevard du Temple', year: '1838', medium: 'Daguerreotype',
    imageUrl: 'https://images.unsplash.com/photo-1452587925148-ce544e77e70d?w=1200&h=800&fit=crop&auto=format&q=80',
    technicalInsight: 'Pioneered the daguerreotype process — the first practical photographic method.',
    dailyLesson: 'Constraints become features: long exposure created the first lessons in foreground isolation.',
    story: 'The first photograph to include a human figure — only a man having his boots polished stood still long enough to register.',
};

/**
 * Loads the current month's masters data.
 * Returns a random master from the month pool, plus a shuffle function
 * so that each tab change / navigation reveals a new master (reward loop).
 */
export function useDailyMaster(): {
    today: DailyMaster;
    carousel: [DailyMaster, DailyMaster, DailyMaster];
    loading: boolean;
    shuffle: () => void;
} {
    const [masters, setMasters] = useState<DailyMaster[]>([FALLBACK]);
    const [loading, setLoading] = useState(true);
    const [idx, setIdx] = useState(0);

    // Keep a ref to masters + idx so shuffle always uses latest values
    const mastersRef = useRef(masters);
    const idxRef = useRef(idx);
    mastersRef.current = masters;
    idxRef.current = idx;

    useEffect(() => {
        const month = new Date().getMonth(); // 0-11
        const loader = monthImports[month];
        if (loader) {
            loader()
                .then((mod) => {
                    // Next.js JSON imports: mod.default is the array
                    const raw = mod.default || mod;
                    const arr = Array.isArray(raw) ? raw : [FALLBACK];
                    if (arr.length === 0) { setLoading(false); return; }
                    setMasters(arr);
                    // Start with a random index
                    setIdx(Math.floor(Math.random() * arr.length));
                    setLoading(false);
                })
                .catch(() => {
                    setMasters([FALLBACK]);
                    setLoading(false);
                });
        } else {
            setLoading(false);
        }
    }, []);

    /** Call this to pick a new random master — use as a "reward" on tab/step changes */
    const shuffle = useCallback(() => {
        const m = mastersRef.current;
        const currentIdx = idxRef.current;
        if (m.length <= 1) return;
        let next: number;
        do {
            next = Math.floor(Math.random() * m.length);
        } while (next === currentIdx && m.length > 1);
        setIdx(next);
    }, []); // stable reference — never re-created

    const today = masters[idx] || FALLBACK;
    const carousel: [DailyMaster, DailyMaster, DailyMaster] = [
        masters[idx % masters.length] || FALLBACK,
        masters[(idx + 1) % masters.length] || FALLBACK,
        masters[(idx + 2) % masters.length] || FALLBACK,
    ];

    return { today, carousel, loading, shuffle };
}
