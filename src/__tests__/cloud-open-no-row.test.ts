/* Cloud open (2026-11-13, "Cannot coerce the result to a single JSON object" ×many in #app-errors):
   a dev-local test film never asks the cloud at all; a real project with no cloud row yet opens its local copy
   with no error in the bell. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const cached = { id: '', name: 'local', updatedAt: 1 };
const from = vi.fn();
const log = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ from }) }));
vi.mock('@/lib/idb-repository', () => ({ IdbRepository: class { loadProject = async (id: string) => ({ ...cached, id }); } }));
vi.mock('@/stores/error-log-store', () => ({ useErrorLogStore: { getState: () => ({ log }) } }));

const { SupabaseRepository } = await import('@/lib/supabase-repository');

/** A `projects` query that answers like PostgREST's maybeSingle() with no row. */
function noRow() {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq']) q[k] = () => q;
    q.maybeSingle = async () => ({ data: null, error: null });
    q.single = async () => ({ data: null, error: { message: 'Cannot coerce the result to a single JSON object' } });
    return q;
}

beforeEach(() => { from.mockReset(); log.mockReset(); });

describe('cloud open', () => {
    it('a dev-local test film never asks the cloud', async () => {
        const p = await new SupabaseRepository('u1').loadProject('5eed7e57-0000-4000-8000-000000000001');
        expect(p?.name).toBe('local');
        expect(from).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });
    it('a real project with no cloud row yet opens its local copy, no error', async () => {
        from.mockImplementation(noRow);
        const p = await new SupabaseRepository('u1').loadProject('a1b2c3d4-0000-4000-8000-000000000001');
        expect(p?.name).toBe('local');
        expect(from).toHaveBeenCalledWith('projects');
        expect(log).not.toHaveBeenCalled();
    });
});
