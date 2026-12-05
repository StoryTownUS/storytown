'use client';

import React, { useState, useEffect } from 'react';
import { SavedProject, deleteProject } from '@/lib/projectStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { HistorySkeleton } from './ui/Shimmer';
import EmptyState from './ui/EmptyState';

interface DiskProject {
    name: string;
    savedAt: string;
    currentStep: number;
    shotCount: number;
    imagesGenerated: number;
    videosGenerated: number;
    thumbnailUrl: string | null;
}

interface HistoryPanelProps {
    projects: SavedProject[];
    onLoadProject: (project: SavedProject) => void;
    onRefresh: () => void;
    onLoadDiskProject?: (folderName: string) => void;
}

const PLATFORM_LABELS: Record<string, string> = {
    vertical: 'Vertical',
    landscape: 'Landscape',
};

function formatTimeAgo(timestamp: number): string {
    const diff = Date.now() - timestamp;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(timestamp).toLocaleDateString();
}

function formatDate(iso: string): string {
    const d = new Date(iso);
    const diff = Date.now() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString();
}

const STEP_LABELS = ['Anchor', 'Constraints', 'Creative', 'Concepts', 'Story', 'Storyboard'];

export default function HistoryPanel({ projects, onLoadProject, onRefresh, onLoadDiskProject }: HistoryPanelProps) {
    const [diskProjects, setDiskProjects] = useState<DiskProject[]>([]);
    const [loadingDisk, setLoadingDisk] = useState(true); // the read starts at mount: no "empty" flash before it

    const handleDelete = (e: React.MouseEvent, id: string) => {
        e.stopPropagation();
        deleteProject(id);
        onRefresh();
    };

    // Fetch disk projects on mount
    useEffect(() => {
        setLoadingDisk(true);
        (async () => {
            try {
                const headers = await getAuthHeaders();
                const res = await fetch('/api/project/list', { headers });
                const data = await res.json();
                setDiskProjects(data.projects || []);
            } catch (err) {
                console.warn('[HistoryPanel] Failed to load saved projects:', err);
                // Don't toast here — this is expected on Vercel (no server FS)
            } finally {
                setLoadingDisk(false);
            }
        })();
    }, []);

    return (
        <div className="history-list">
            {/* ── Disk-Saved Projects ── */}
            {(diskProjects.length > 0 || loadingDisk) && (
                <>
                    <div className="history-header">
                        <h3>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                            </svg>
                            Saved Projects
                        </h3>
                        <span className="history-count">{diskProjects.length} on disk</span>
                    </div>

                    {loadingDisk && (
                        <HistorySkeleton />
                    )}

                    {diskProjects.map((dp) => {
                        const folderName = dp.name
                            .replace(/[^a-zA-Z0-9\s\-_]/g, '')
                            .replace(/\s+/g, '-')
                            .toLowerCase()
                            .slice(0, 80) || 'untitled';

                        return (
                            <button
                                key={dp.savedAt}
                                className="history-card history-card--disk"
                                onClick={() => onLoadDiskProject?.(folderName)}
                            >
                                <div className="history-card-top">
                                    {dp.thumbnailUrl && (
                                        <img
                                            src={dp.thumbnailUrl}
                                            alt=""
                                            className="history-thumbnail"
                                        />
                                    )}
                                    <span className="history-name">
                                        <span className="history-draft-badge" style={{ background: 'var(--accent-green, #22c55e)' }}>💾</span>
                                        {dp.name}
                                    </span>
                                    <span className="history-time">{formatDate(dp.savedAt)}</span>
                                </div>
                                <div className="history-card-meta">
                                    <span className="history-badge">{STEP_LABELS[dp.currentStep] || `Step ${dp.currentStep}`}</span>
                                    {dp.imagesGenerated > 0 && (
                                        <span className="history-badge">🖼 {dp.imagesGenerated} images</span>
                                    )}
                                    {dp.videosGenerated > 0 && (
                                        <span className="history-badge">🎬 {dp.videosGenerated} videos</span>
                                    )}
                                    <span className="history-badge">{dp.shotCount} shots</span>
                                </div>
                            </button>
                        );
                    })}
                </>
            )}

            {/* ── Local Storage Projects (Quick History) ── */}
            {projects.length > 0 && (
                <>
                    <div className="history-header" style={{ marginTop: diskProjects.length > 0 ? 16 : 0 }}>
                        <h3>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="1 4 1 10 7 10" />
                                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                <polyline points="12 7 12 12 16 14" />
                            </svg>
                            Quick History
                        </h3>
                        <span className="history-count">{projects.length} cached</span>
                    </div>

                    {projects.map((project) => (
                        <button
                            key={project.id}
                            className="history-card"
                            onClick={() => onLoadProject(project)}
                        >
                            <div className="history-card-top">
                                <span className="history-name">
                                    {project.isDraft && <span className="history-draft-badge">DRAFT</span>}
                                    {project.name}
                                </span>
                                <span className="history-time">{formatTimeAgo(project.timestamp)}</span>
                            </div>
                            <div className="history-card-meta">
                                <span className="history-badge">{PLATFORM_LABELS[(project.form.production?.platform || project.form.constraints?.platform) ?? ''] || (project.form.production?.platform || project.form.constraints?.platform || 'unknown')}</span>
                                {project.output ? (
                                    <span className="history-badge">{project.output.concepts.length} concepts</span>
                                ) : (
                                    <span className="history-badge" style={{ color: 'var(--accent-amber)' }}>Not generated</span>
                                )}
                                <button
                                    className="history-delete"
                                    onClick={(e) => handleDelete(e, project.id)}
                                    title="Delete project"
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="3 6 5 6 21 6" />
                                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                </button>
                            </div>
                        </button>
                    ))}
                </>
            )}

            {/* ── Empty State ── */}
            {projects.length === 0 && diskProjects.length === 0 && !loadingDisk && (
                <EmptyState
                    variant="history"
                    title="Project History"
                    description="Your saved projects will appear here."
                    hint={<><kbd>⌘</kbd> + <kbd>S</kbd> to save project</>}
                />
            )}
        </div>
    );
}
