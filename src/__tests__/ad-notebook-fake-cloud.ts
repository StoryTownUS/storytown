/* A fake cloud for the AD notebooks (ad-notebooks.ts NotebookBackend): rows in memory, the same filters
   as the real Supabase queries. Shared by ad-notebooks.test.ts (M2a) and ad-memory-panel.test.ts (M2b).
   Not a test file (vitest collects *.test.ts only). */
import type { NotebookBackend, NotebookLine } from '@/lib/assistant-director/ad-notebooks';

export interface FakeRow extends Omit<NotebookLine, 'archivedAt'> { userId: string; archivedAt: string | null }
export interface FakeSummary { userId: string; projectId: string; text: string; words: number }

export function fakeCloud(user: string | null = 'u1') {
    const rows: FakeRow[] = [];
    const summaries: FakeSummary[] = [];
    let n = 0;
    const state = {
        user,
        failLoad: null as string | null,
        /** Simulates the missing delete policy (RLS deletes nothing, no error). */
        deleteRefused: false,
    };
    const strip = ({ userId: _u, archivedAt, ...l }: FakeRow): NotebookLine => (archivedAt ? { ...l, archivedAt } : { ...l });
    const b: NotebookBackend = {
        async userId() { return state.user; },
        async live(uid, scope) {
            if (state.failLoad) throw new Error(state.failLoad);
            return rows.filter((r) => r.userId === uid && !r.archivedAt && (
                r.notebook === 'director'
                || (r.notebook === 'personality' && r.personaId === scope.personaId)
                || (r.notebook === 'production' && !!scope.projectId && r.projectId === scope.projectId)
            )).map(strip);
        },
        async lines(uid, q) {
            return rows.filter((r) => r.userId === uid && r.notebook === q.notebook && !!r.archivedAt === q.archived
                && (q.notebook !== 'production' || r.projectId === q.projectId)
                && (q.notebook !== 'personality' || r.personaId === q.personaId)).map(strip);
        },
        async all(uid) { return rows.filter((r) => r.userId === uid).map(strip); },
        async personasWithNotes(uid) {
            return [...new Set(rows.filter((r) => r.userId === uid && r.notebook === 'personality' && !r.archivedAt).map((r) => r.personaId as string))];
        },
        async insert(uid, row) {
            n += 1;
            const line: NotebookLine = { ...row, id: `0000000${n}-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`, createdAt: new Date(2026, 10, 5, 0, n).toISOString() };
            rows.push({ ...line, userId: uid, archivedAt: null });
            return line;
        },
        async archive(uid, id, at) {
            const r = rows.find((x) => x.userId === uid && x.id === id && !x.archivedAt);
            if (!r) return false;
            r.archivedAt = at;
            return true;
        },
        async update(uid, id, patch) {
            const r = rows.find((x) => x.userId === uid && x.id === id && !x.archivedAt);
            if (!r) return null;
            r.text = patch.text;
            r.author = patch.author;
            return strip(r);
        },
        async unarchive(uid, id) {
            const r = rows.find((x) => x.userId === uid && x.id === id && !!x.archivedAt);
            if (!r) return null;
            r.archivedAt = null;
            return strip(r);
        },
        async summaries(uid) {
            return summaries.filter((s) => s.userId === uid).map(({ projectId, text, words }) => ({ projectId, text, words }));
        },
        async deleteAll(uid) {
            // No delete policy (migration 022 not applied): Supabase deletes nothing and says nothing.
            if (state.deleteRefused) return { lines: 0, summaries: 0 };
            const lines = rows.filter((r) => r.userId === uid).length;
            const sums = summaries.filter((s) => s.userId === uid).length;
            for (let i = rows.length - 1; i >= 0; i--) if (rows[i].userId === uid) rows.splice(i, 1);
            for (let i = summaries.length - 1; i >= 0; i--) if (summaries[i].userId === uid) summaries.splice(i, 1);
            return { lines, summaries: sums };
        },
    };
    return { b, rows, summaries, state };
}
