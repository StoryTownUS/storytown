/* ═══════════════════════════════════════════════════════════════
   Bin Media — Chokepoint Helper for Media + Bin Index

   Every generated medium MUST route through `putMediaToBin()`.
   This function atomically:
     1. Writes the blob to media-store (IDB + cloud)
     2. Mints a BinAsset entry in the project store

   OVERLAY INVARIANT:
     The physical blob lives in media-store, keyed by `mediaKey`.
     The BinAsset is a metadata overlay that indexes that same key.
     There is ONE blob, TWO views (BinAsset + ShotRow.media.imageVersions).
     This function writes the blob + creates the BinAsset.
     The caller is still responsible for updating ShotRow.media or
     other domain-specific refs (imageVersions, videoVersions, etc.)
     because those writes require domain context this helper doesn't own.

   Usage:
     const binAssetId = await putMediaToBin(blob, {
       mediaKey: 'shot-img:proj:shot:take',
       type: 'shot',
       label: 'SC1: 1A Take B',
       shotRowId: 'sr-abc',
     });
   ═══════════════════════════════════════════════════════════════ */

import { putMedia, getContentHash } from './media-store';
import { fileKindOf } from './bin-file-facts';
import type { BinAsset, BinAssetType } from './schema';
import { xrayStep } from '@/lib/xray/track'; // X-Ray marker (dev-only, xray/reports/job5-tracker-spots.md)

/* ─── Types ─── */

/** Metadata for the new BinAsset entry (blob-independent fields). */
export interface BinAssetMeta {
    /** The media-store key this asset will be filed under */
    mediaKey: string;
    /** Classification */
    type: BinAssetType;
    /** Human-readable label (e.g. "SC1: 1A Take B") */
    label?: string;
    /** FK → BinFolder.id (auto or manual) */
    folderId?: string;
    /** FK → ShotRow.id */
    shotRowId?: string;
    /** FK → BibleEntity.id */
    entityId?: string;
    /** FK → TransitionClip.id */
    transitionClipId?: string;
    /** Derivation lineage */
    lineage?: {
        sourceAssetId?: string;
        modifier?: string;
        /** Full provenance recipe — the gate that licenses an ephemeral card to poof. */
        recipe?: {
            tool: string;
            params: Record<string, unknown>;
            engine: string;
            sourceLabel?: string;
            timestamp: number;
            /** take-reuse: the take a shot-wired Change it card SENT (card-source-take `CardTake`, by id) — Reuse wires it again. */
            sourceTake?: { segmentId: string; key: string };
        };
        /** Human-readable one-liner for the Info panel. */
        recipeLine?: string;
    };
    /** Free-form tags */
    tags?: string[];
}

/* ─── ID Mint ─── */

function binUid(): string {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return `ba-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `ba-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ─── Chokepoint ─── */

/**
 * Store a blob in media-store AND mint a BinAsset index entry.
 *
 * Returns the minted BinAsset.id (useful for lineage tracking).
 *
 * IDEMPOTENT on the BinAsset side: if a BinAsset with the same mediaKey
 * already exists, the blob is still written (overwrite) but no duplicate
 * BinAsset is created — the existing BinAsset.id is returned instead.
 *
 * Non-blocking on the project-store import: uses dynamic import to avoid
 * circular dependency (media-store → bin-media → project-store).
 */
export async function putMediaToBin(
    blob: Blob,
    meta: BinAssetMeta,
): Promise<string> {
    xrayStep('media-vault', 'Media saved to the Bin', { type: meta.type, bytes: blob.size });
    // 1. Write blob to media-store (IDB + cloud background upload).
    // The store keeps ONE copy of each distinct file; this name just points at it.
    await putMedia(meta.mediaKey, blob);
    const contentHash = await getContentHash(meta.mediaKey).catch(() => null);
    // bin-labels (owner 2026-12-08): the file's REAL kind, from its own first bytes (else its MIME) — never the key.
    // A head that can't be read here leaves it unset — fillBinFacts reads it from the vault later (loud there).
    const head = await Promise.resolve().then(() => blob.slice(0, 64).arrayBuffer()).then((b) => new Uint8Array(b), () => new Uint8Array());
    const fileKind = fileKindOf(head, blob.type ?? '') ?? undefined;

    // 2. Mint BinAsset + write to project-store
    try {
        const { useProjectStore } = await import('@/stores/project-store');
        const pStore = useProjectStore.getState();

        // Idempotent: check for existing BinAsset with same mediaKey
        const existing = (pStore.project?.binAssets ?? []).find(
            a => a.mediaKey === meta.mediaKey,
        );
        if (existing) {
            const fix = { ...(contentHash && existing.contentHash !== contentHash ? { contentHash } : {}), ...(fileKind && existing.fileKind !== fileKind ? { fileKind } : {}) };
            if (Object.keys(fix).length) pStore.updateBinAsset(existing.id, fix);
            return existing.id;
        }

        // Same FILE already in the Bin (another name for identical bytes)? One file = one Bin item.
        // Fill in any provenance the existing item lacks, never overwrite what it has.
        if (contentHash) {
            const same = (pStore.project?.binAssets ?? []).find(a => a.contentHash === contentHash);
            if (same) {
                const patch: Record<string, unknown> = {};
                if (!same.lineage?.recipe && meta.lineage?.recipe) patch.lineage = { ...(same.lineage ?? {}), ...meta.lineage };
                if (!same.entityId && meta.entityId) patch.entityId = meta.entityId;
                if (meta.tags?.length) patch.tags = Array.from(new Set([...(same.tags ?? []), ...meta.tags]));
                if (fileKind && !same.fileKind) patch.fileKind = fileKind;
                if (Object.keys(patch).length) pStore.updateBinAsset(same.id, patch);
                return same.id;
            }
        }

        const asset: BinAsset = {
            id: binUid(),
            mediaKey: meta.mediaKey,
            type: meta.type,
            label: meta.label,
            folderId: meta.folderId,
            usedOnTimeline: false,
            shotRowId: meta.shotRowId,
            entityId: meta.entityId,
            transitionClipId: meta.transitionClipId,
            lineage: meta.lineage,
            tags: meta.tags,
            ...(fileKind ? { fileKind } : {}),
            ...(contentHash ? { contentHash } : {}),
            createdAt: Date.now(),
        };

        pStore.addBinAsset(asset);
        console.log(`[bin-media] ✅ putMediaToBin: ${meta.type} → ${meta.mediaKey} (binId=${asset.id})`);
        return asset.id;
    } catch (err) {
        // Non-fatal: blob is safely persisted in media-store even if
        // the BinAsset index write fails. indexExistingMedia() will
        // catch it on next project load as a migration safety net.
        console.warn('[bin-media] putMediaToBin: BinAsset index failed (non-fatal):', err);
        return '';
    }
}
