'use client';
/* REFERENCE PICTURES (owner 2026-11-13 follow-up): the "Make its picture" link + the no-picture hold line, drawn the
   same on every door (Make box, canvas Bible card, Edit card, shot card, image editor). The click = lib/make-its-picture
   (ONE door, by id); the line = lib/bible-mentions refsWithoutPictureLine (ONE rule). Never sends anything. */
import React from 'react';
import { Button } from '@/components/ui/button';
import { appToast } from '@/hooks/use-app-toast';
import { useProjectStore } from '@/stores/project-store';
import { refsWithoutPicture, refsWithoutPictureLine } from '@/lib/bible-mentions';
import { makeItsPicture } from '@/lib/make-its-picture';
import type { BibleEntity } from '@/lib/schema';

const NONE: BibleEntity[] = [];

export function MakeItsPicture({ entityId, label = 'Make its picture', className }: { entityId: string; label?: string; className?: string }) {
    return (
        <Button type="button" variant="link" size="text" className={`nodrag text-xs ${className ?? ''}`} data-make-picture={entityId}
            onClick={(e) => {
                e.stopPropagation();
                try { makeItsPicture(entityId); } catch (x) { appToast.error('Make its picture', x instanceof Error ? x.message : String(x), 'Story Bible'); }
            }}>{label}</Button>
    );
}

/** The red hold line for picked / wired references with no picture + a "Make its picture" link each. null = none. */
export function NoPictureHold({ ids, className, testId = 'no-picture-hold' }: { ids: readonly string[]; className?: string; testId?: string }) {
    const entities = useProjectStore((s) => s.project?.bibleEntities ?? NONE);
    const line = refsWithoutPictureLine(ids, entities);
    if (!line) return null;
    const none = refsWithoutPicture(ids, entities);
    return (
        <span className={className} role="alert" data-testid={testId}>
            <span data-testid={`${testId}-line`}>{line}</span>
            {none.map((e) => <MakeItsPicture key={e.id} entityId={e.id} label={none.length === 1 ? 'Make its picture' : `Make ${e.name}'s picture`} className="ml-1.5" />)}
        </span>
    );
}
