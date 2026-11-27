/* ═══════════════════════════════════════════════════════════════
   WORKFLOW MEMORY — Lightweight persistence for Lab workflows
   ═══════════════════════════════════════════════════════════════
   Saves intent + commands + approval status to localStorage.
   Phase 1: collection only. Phase 2: ranking + learning loop.
   ═══════════════════════════════════════════════════════════════ */

import type { CanvasIntent, CanvasCommand } from './canvasCommands';
import { scopedKey } from '@/lib/user-storage';

export interface WorkflowRecord {
    id: string;
    timestamp: number;
    intent?: CanvasIntent;
    commands: CanvasCommand[];
    source: 'ai' | 'user';
    status: 'applied' | 'rejected' | 'edited';
}

const STORAGE_KEY = 'storytown_lab_workflows';
const MAX_RECORDS = 50;

export function saveWorkflowRecord(record: WorkflowRecord): void {
    try {
        const existing = getWorkflowRecords();
        const updated = [record, ...existing].slice(0, MAX_RECORDS);
        localStorage.setItem(scopedKey(STORAGE_KEY), JSON.stringify(updated));
    } catch {
        // localStorage full or unavailable — silent
    }
}

export function getWorkflowRecords(): WorkflowRecord[] {
    try {
        const raw = localStorage.getItem(scopedKey(STORAGE_KEY));
        if (!raw) return [];
        return JSON.parse(raw) as WorkflowRecord[];
    } catch {
        return [];
    }
}

export function clearWorkflowRecords(): void {
    localStorage.removeItem(scopedKey(STORAGE_KEY));
}
