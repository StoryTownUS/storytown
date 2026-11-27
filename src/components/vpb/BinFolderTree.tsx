/* ═══════════════════════════════════════════════════════════════
   BinFolderTree — Recursive tree renderer for Bin folders.

   Renders a flat-list-style tree (indented by depth) with:
     - Expand/collapse chevrons for nodes with children
     - Inline rename (double-click label → input → Enter/Esc)
     - Context menu (right-click or ⋯ button): Create sub-bin, Rename, Delete
     - Asset count badge per folder

   Phase 3 of SPEC_BIN_MEDIA_POOL.
   Phase 6: Drag-drop — folder rows accept asset drops (application/x-bin-asset).
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback, useRef, useEffect } from 'react';
import type { FolderTreeNode } from '@/lib/bin-store';
import { announceMenuOpen, onOtherMenuOpen } from '@/lib/menu-bus';

/* ─── Context Menu State ─── */
interface ContextMenuState {
    folderId: string;
    x: number;
    y: number;
}

export interface BinFolderTreeProps {
    nodes: FolderTreeNode[];
    selectedId: string | null;
    expandedIds: Set<string>;
    assetCounts: Map<string, number>;   // folderId → count
    totalAssetCount: number;
    onSelect: (id: string | null) => void;
    onToggleExpand: (id: string) => void;
    onCreateFolder: (parentId?: string) => void;
    onRenameFolder: (id: string, newLabel: string) => void;
    onDeleteFolder: (id: string) => void;
    /** Phase 6: Called when an asset is dropped onto a folder row */
    onDropAsset?: (assetId: string, folderId: string | undefined) => void;
}

export default function BinFolderTree({
    nodes,
    selectedId,
    expandedIds,
    assetCounts,
    totalAssetCount,
    onSelect,
    onToggleExpand,
    onCreateFolder,
    onRenameFolder,
    onDeleteFolder,
    onDropAsset,
}: BinFolderTreeProps) {
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    const [dragOverId, setDragOverId] = useState<string | null>(null); // Phase 6: track which row is drag-hovered
    const treeRef = useRef<HTMLDivElement>(null);

    /* Close context menu on click outside, Escape, blur, and other menus opening */
    useEffect(() => {
        if (!contextMenu) return;
        const close = () => setContextMenu(null);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.stopPropagation(); close(); }
        };
        document.addEventListener('click', close);
        window.addEventListener('keydown', onKey, true);
        announceMenuOpen('bin-folder');
        const unsub = onOtherMenuOpen('bin-folder', close);
        return () => {
            document.removeEventListener('click', close);
            window.removeEventListener('keydown', onKey, true);
            unsub();
        };
    }, [contextMenu]);

    const handleContextMenu = useCallback((folderId: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({ folderId, x: e.clientX, y: e.clientY });
    }, []);

    const handleMenuAction = useCallback((action: 'create-sub' | 'rename' | 'delete') => {
        if (!contextMenu) return;
        const { folderId } = contextMenu;
        setContextMenu(null);
        switch (action) {
            case 'create-sub':
                onCreateFolder(folderId);
                break;
            case 'rename':
                setRenamingId(folderId);
                break;
            case 'delete':
                onDeleteFolder(folderId);
                break;
        }
    }, [contextMenu, onCreateFolder, onDeleteFolder]);

    const handleRenameComplete = useCallback((id: string, newLabel: string) => {
        const trimmed = newLabel.trim();
        if (trimmed) onRenameFolder(id, trimmed);
        setRenamingId(null);
    }, [onRenameFolder]);

    /* ── Phase 6: Drag-over / drop helpers for folder rows ── */
    const handleFolderDragOver = useCallback((e: React.DragEvent, folderId: string | null) => {
        if (!e.dataTransfer.types.includes('application/x-bin-asset')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragOverId(folderId); // null = "All Assets" row
    }, []);

    const handleFolderDragLeave = useCallback(() => {
        setDragOverId(null);
    }, []);

    const handleFolderDrop = useCallback((e: React.DragEvent, folderId: string | undefined) => {
        e.preventDefault();
        setDragOverId(null);
        const raw = e.dataTransfer.getData('application/x-bin-asset');
        if (!raw) return;
        try {
            const { assetId } = JSON.parse(raw);
            if (assetId) onDropAsset?.(assetId, folderId);
        } catch { /* malformed payload — ignore */ }
    }, [onDropAsset]);

    return (
        <div className="bin-folder-tree" ref={treeRef}>
            {/* All Assets (root) — also a drop target (move to unfiled) */}
            <button
                className={`bin-folder-row ${selectedId === null ? 'bin-folder-row--selected' : ''}${dragOverId === '__root__' ? ' bin-folder-row--drag-over' : ''}`}
                onClick={() => onSelect(null)}
                onDragOver={(e) => { handleFolderDragOver(e, '__root__' as any); setDragOverId('__root__'); }}
                onDragLeave={handleFolderDragLeave}
                onDrop={(e) => handleFolderDrop(e, undefined)}
            >
                <svg className="bin-folder-row__icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
                </svg>
                <span className="bin-folder-row__label">All Assets</span>
                <span className="bin-folder-row__count">{totalAssetCount}</span>
            </button>

            {/* Folder nodes */}
            {nodes.map(node => (
                <FolderNode
                    key={node.folder.id}
                    node={node}
                    depth={0}
                    selectedId={selectedId}
                    expandedIds={expandedIds}
                    assetCounts={assetCounts}
                    renamingId={renamingId}
                    dragOverId={dragOverId}
                    onSelect={onSelect}
                    onToggleExpand={onToggleExpand}
                    onContextMenu={handleContextMenu}
                    onRenameComplete={handleRenameComplete}
                    onRenameCancel={() => setRenamingId(null)}
                    onDragOver={handleFolderDragOver}
                    onDragLeave={handleFolderDragLeave}
                    onDrop={handleFolderDrop}
                />
            ))}

            {/* "+" New folder button */}
            <button
                className="bin-folder-row bin-folder-row--add"
                onClick={() => onCreateFolder(undefined)}
                title="New folder"
            >
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                <span className="bin-folder-row__label">New Bin</span>
            </button>

            {/* Context Menu */}
            {contextMenu && (
                <div
                    className="bin-folder-context-menu"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button onClick={() => handleMenuAction('create-sub')}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        New Sub-bin
                    </button>
                    <button onClick={() => handleMenuAction('rename')}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        </svg>
                        Rename
                    </button>
                    <div className="bin-folder-context-menu__divider" />
                    <button className="bin-folder-context-menu__danger" onClick={() => handleMenuAction('delete')}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                            <line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" />
                        </svg>
                        Delete Bin
                    </button>
                </div>
            )}
        </div>
    );
}

/* ─── Recursive Folder Node ─── */

interface FolderNodeProps {
    node: FolderTreeNode;
    depth: number;
    selectedId: string | null;
    expandedIds: Set<string>;
    assetCounts: Map<string, number>;
    renamingId: string | null;
    dragOverId: string | null;
    onSelect: (id: string | null) => void;
    onToggleExpand: (id: string) => void;
    onContextMenu: (folderId: string, e: React.MouseEvent) => void;
    onRenameComplete: (id: string, newLabel: string) => void;
    onRenameCancel: () => void;
    onDragOver: (e: React.DragEvent, folderId: string | null) => void;
    onDragLeave: () => void;
    onDrop: (e: React.DragEvent, folderId: string | undefined) => void;
}

function FolderNode({
    node,
    depth,
    selectedId,
    expandedIds,
    assetCounts,
    renamingId,
    dragOverId,
    onSelect,
    onToggleExpand,
    onContextMenu,
    onRenameComplete,
    onRenameCancel,
    onDragOver,
    onDragLeave,
    onDrop,
}: FolderNodeProps) {
    const { folder, children } = node;
    const isExpanded = expandedIds.has(folder.id);
    const isSelected = selectedId === folder.id;
    const isRenaming = renamingId === folder.id;
    const hasChildren = children.length > 0;
    const count = assetCounts.get(folder.id) ?? 0;
    const isDragOver = dragOverId === folder.id;

    const inputRef = useRef<HTMLInputElement>(null);
    const [renameValue, setRenameValue] = useState(folder.label);

    // Focus input when entering rename mode
    useEffect(() => {
        if (isRenaming && inputRef.current) {
            setRenameValue(folder.label);
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isRenaming, folder.label]);

    const handleChevronClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onToggleExpand(folder.id);
    }, [folder.id, onToggleExpand]);

    const handleRenameKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            onRenameComplete(folder.id, renameValue);
        } else if (e.key === 'Escape') {
            onRenameCancel();
        }
    }, [folder.id, renameValue, onRenameComplete, onRenameCancel]);

    return (
        <>
            <div
                role="button"
                tabIndex={0}
                className={`bin-folder-row ${isSelected ? 'bin-folder-row--selected' : ''} ${isDragOver ? 'bin-folder-row--drag-over' : ''}`}
                style={{ paddingLeft: `${12 + depth * 16}px` }}
                onClick={() => onSelect(folder.id)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(folder.id); } }}
                onContextMenu={(e) => onContextMenu(folder.id, e)}
                onDragOver={(e) => onDragOver(e, folder.id)}
                onDragLeave={onDragLeave}
                onDrop={(e) => onDrop(e, folder.id)}
                title={folder.label}
            >
                {/* Chevron */}
                {hasChildren ? (
                    <svg
                        className={`bin-folder-row__chevron ${isExpanded ? 'bin-folder-row__chevron--expanded' : ''}`}
                        width="8"
                        height="8"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        onClick={handleChevronClick}
                    >
                        <polyline points="9 18 15 12 9 6" />
                    </svg>
                ) : (
                    <span className="bin-folder-row__chevron-spacer" />
                )}

                {/* Folder icon */}
                <svg className="bin-folder-row__icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                </svg>

                {/* Label or rename input */}
                {isRenaming ? (
                    <input
                        ref={inputRef}
                        className="bin-folder-row__rename-input"
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={handleRenameKeyDown}
                        onBlur={() => onRenameComplete(folder.id, renameValue)}
                        onClick={(e) => e.stopPropagation()}
                    />
                ) : (
                    <span className="bin-folder-row__label">{folder.label}</span>
                )}

                {/* Count */}
                {count > 0 && !isRenaming && (
                    <span className="bin-folder-row__count">{count}</span>
                )}

                {/* Actions trigger (⋯) */}
                {!isRenaming && (
                    <button
                        className="bin-folder-row__actions"
                        onClick={(e) => {
                            e.stopPropagation();
                            onContextMenu(folder.id, e);
                        }}
                        title="Folder actions"
                    >
                        ⋯
                    </button>
                )}
            </div>

            {/* Children (expanded only) */}
            {isExpanded && children.map(child => (
                <FolderNode
                    key={child.folder.id}
                    node={child}
                    depth={depth + 1}
                    selectedId={selectedId}
                    expandedIds={expandedIds}
                    assetCounts={assetCounts}
                    renamingId={renamingId}
                    dragOverId={dragOverId}
                    onSelect={onSelect}
                    onToggleExpand={onToggleExpand}
                    onContextMenu={onContextMenu}
                    onRenameComplete={onRenameComplete}
                    onRenameCancel={onRenameCancel}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                />
            ))}
        </>
    );
}
