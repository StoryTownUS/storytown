/* ═══════════════════════════════════════════════════════════════
   Project Sync — Cloud persistence for Story Town projects
   
   Handles saving/loading projects to/from Supabase.
   Desktop pushes projects, mobile pulls the list.
   ═══════════════════════════════════════════════════════════════ */

import { getSupabase } from '@/lib/supabase';
import type { SyncedProject, ThoughtCommit } from '@/lib/commit-types';

// ── Projects ──────────────────────────────────────────────────

/** Save or update a project in the cloud */
export async function saveProject(project: {
    id?: string;
    title: string;
    metadata?: Record<string, unknown>;
    wizardState?: Record<string, unknown>;
    bibleData?: Record<string, unknown>;
}): Promise<{ id: string; error: string | null }> {
    const supabase = getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return { id: '', error: 'Not authenticated' };

    const row = {
        user_id: user.id,
        title: project.title,
        metadata: project.metadata || {},
        wizard_state: project.wizardState || null,
        bible_data: project.bibleData || null,
    };

    if (project.id) {
        // Update existing
        const { error } = await supabase
            .from('projects')
            .update(row)
            .eq('id', project.id)
            .eq('user_id', user.id);
        return { id: project.id, error: error?.message ?? null };
    } else {
        // Insert new
        const { data, error } = await supabase
            .from('projects')
            .insert(row)
            .select('id')
            .single();
        return { id: data?.id ?? '', error: error?.message ?? null };
    }
}

/** Load all projects for the current user */
export async function loadProjects(): Promise<{ projects: SyncedProject[]; error: string | null }> {
    const supabase = getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return { projects: [], error: 'Not authenticated' };

    const { data, error } = await supabase
        .from('projects')
        .select('id, title, created_at, updated_at, metadata')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

    if (error) return { projects: [], error: error.message };

    const projects: SyncedProject[] = (data ?? []).map(row => ({
        id: row.id,
        userId: user.id,
        title: row.title,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        metadata: row.metadata,
    }));

    return { projects, error: null };
}

/** Load a single project with full data (for desktop restore) */
export async function loadProjectFull(projectId: string): Promise<{
    project: (SyncedProject & { wizardState?: Record<string, unknown>; bibleData?: Record<string, unknown> }) | null;
    error: string | null;
}> {
    const supabase = getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return { project: null, error: 'Not authenticated' };

    const { data, error } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .eq('user_id', user.id)
        .single();

    if (error || !data) return { project: null, error: error?.message ?? 'Not found' };

    return {
        project: {
            id: data.id,
            userId: user.id,
            title: data.title,
            createdAt: data.created_at,
            updatedAt: data.updated_at,
            metadata: data.metadata,
            wizardState: data.wizard_state,
            bibleData: data.bible_data,
        },
        error: null,
    };
}

// ── Commits ───────────────────────────────────────────────────

/** Push commits to the cloud (idempotent — safe to retry) */
export async function pushCommits(commits: ThoughtCommit[]): Promise<{ error: string | null }> {
    if (commits.length === 0) return { error: null };

    const supabase = getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return { error: 'Not authenticated' };

    const rows = commits.map(c => ({
        id: c.id,
        project_id: c.projectId,
        user_id: user.id,
        created_at: c.createdAt,
        source: c.source,
        type: c.type,
        payload: c.payload,
        conversation_ref: c.conversationRef || null,
    }));

    // upsert with on-conflict ignore — idempotent
    const { error } = await supabase
        .from('commits')
        .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });

    return { error: error?.message ?? null };
}

/** Pull commits for a project (newest first) */
export async function pullCommits(projectId: string, since?: string): Promise<{
    commits: ThoughtCommit[];
    error: string | null;
}> {
    const supabase = getSupabase();
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return { commits: [], error: 'Not authenticated' };

    let query = supabase
        .from('commits')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });

    if (since) {
        query = query.gt('created_at', since);
    }

    const { data, error } = await query;
    if (error) return { commits: [], error: error.message };

    const commits: ThoughtCommit[] = (data ?? []).map(row => ({
        id: row.id,
        createdAt: row.created_at,
        source: row.source as ThoughtCommit['source'],
        projectId: row.project_id,
        userId: row.user_id,
        type: row.type as ThoughtCommit['type'],
        payload: row.payload,
        conversationRef: row.conversation_ref,
        synced: true,
    }));

    return { commits, error: null };
}
