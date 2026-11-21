/* LENGTH LOCK holder (owner 2026-11-13). The rule (video-cell `lockedLength`) is registered here by the module that
   knows the engines; the segment store reads it. Lives OUTSIDE the 'use client' store so a server route that loads
   video-cell (route-perf-transfer) can register it without the "called a client function from the server" 500
   (S3-24). Lock: src/__tests__/server-no-client-import.test.ts. */
import type { Segment } from '@/lib/segments';

export type LengthRule = (seg: Segment, all: readonly Segment[]) => { seconds: number; words: string; maker?: string } | null;
let rule: LengthRule | null = null;
export function setShotLengthRule(r: LengthRule): void { rule = r; }
export function shotLengthRule(): LengthRule | null { return rule; }
