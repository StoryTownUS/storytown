'use client';

/* KeyLines — Settings → Access → Keys (Job 48).
   One line per provider: name + plain capabilities | Working / Added / Not added | Change / Get key.
   Added keys first; the rest behind "Show all". Paste a key → it SAVES and CHECKS itself.

   BYOK law: this file does NOT decide what is stored or how. Saving goes through the
   caller's `onSaveKey` (SettingsPanel → the same `saveProviderConfig` key bag as before).
   The only new record is the CHECK result (`settings-ui.ts` recordKeyCheck: ok + last 4). */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { OrgGroup } from '@/components/settings/OrgCard';
import { validateKey } from '@/lib/studio-bridge/validation';
import {
    plainCapabilities, keyStatus, sortAddedFirst, loadKeyChecks, recordKeyCheck, type KeyChecks,
} from '@/lib/settings-ui';

/** How many lines show before "Show all" when few keys are added. */
const MIN_LINES = 4;

export interface KeyLinesProps {
    groups: OrgGroup[];
    /** The saved key for a group (undefined = none). */
    keyFor: (group: OrgGroup) => string | undefined;
    /** The config field a group's key lives in (check results are remembered per field). */
    fieldFor: (group: OrgGroup) => string | undefined;
    /** Save (or remove with undefined). Returns false when it could NOT be saved (the caller already said why, loudly). */
    onSaveKey: (group: OrgGroup, key: string | undefined) => boolean;
    /** KEY-OR1: one-click OAuth connect, OpenRouter line only. Omitted = no button (older callers). */
    onConnectOpenRouter?: () => void;
    /** Told after every check (Cloud GPU panel: Rent stays grayed until its key is Working). */
    onChecked?: (field: string, key: string, ok: boolean) => void;
}

export default function KeyLines({ groups, keyFor, fieldFor, onSaveKey, onConnectOpenRouter, onChecked }: KeyLinesProps) {
    const [checks, setChecks] = useState<KeyChecks>(() => loadKeyChecks());
    const [checking, setChecking] = useState<Record<string, boolean>>({});
    const [editing, setEditing] = useState<string | null>(null);
    const [draft, setDraft] = useState('');
    const [showAll, setShowAll] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    const live = useMemo(() => groups.filter(g => !g.comingSoon), [groups]);
    const soon = useMemo(() => groups.filter(g => g.comingSoon), [groups]);
    const sorted = useMemo(() => sortAddedFirst(live, g => !!keyFor(g)), [live, keyFor]);
    const addedCount = sorted.filter(g => !!keyFor(g)).length;
    const shownCount = Math.max(addedCount + (addedCount < live.length ? 1 : 0), Math.min(MIN_LINES, live.length));
    const visible = showAll ? sorted : sorted.slice(0, shownCount);
    const hidden = live.length - visible.length + (showAll ? 0 : soon.length);

    const runCheck = useCallback(async (group: OrgGroup, key: string) => {
        const field = fieldFor(group);
        if (!field) return;
        const manifest = group.manifests.find(m => !m.comingSoon) ?? group.manifests[0];
        setChecking(c => ({ ...c, [field]: true }));
        let ok = false; let reason: string | undefined;
        try {
            const r = group.check ? await group.check(key) : await validateKey(manifest, key);
            ok = r.ok; reason = r.ok ? undefined : (r.reason || 'the provider said no');
        } catch (err) {
            ok = false; reason = err instanceof Error ? err.message : String(err);
        }
        if (!ok) console.warn(`[Settings] ${group.organization} key check failed:`, reason);
        setChecks(prev => recordKeyCheck(prev, field, key, ok, reason));
        setChecking(c => ({ ...c, [field]: false }));
        onChecked?.(field, key, ok);
    }, [fieldFor, onChecked]);

    const saveAndCheck = useCallback((group: OrgGroup, raw: string) => {
        const key = raw.trim();
        if (!key) return;
        if (!onSaveKey(group, key)) return; // caller was loud
        setEditing(null);
        setDraft('');
        void runCheck(group, key);
    }, [onSaveKey, runCheck]);

    const openEdit = (group: OrgGroup) => {
        setEditing(group.organization);
        setDraft('');
        setTimeout(() => inputRef.current?.focus(), 0);
    };

    const line = (group: OrgGroup) => {
        const key = keyFor(group);
        const field = fieldFor(group);
        const caps = group.blurb ? [group.blurb] : plainCapabilities(group.manifests.flatMap(m => m.capabilities));
        const st = keyStatus(key, field ? checks[field] : undefined, !!(field && checking[field]));
        const isEditing = editing === group.organization;
        return (
            <div className="stw-kr" key={group.organization} data-testid={`key-line-${group.organization}`}>
                <span className="p">{group.organization}<small>{caps.join(' · ')}</small></span>
                <span className={`s ${st.kind}`} title={st.text}>{st.kind === 'working' || st.kind === 'added' || st.kind === 'unchecked' ? '● ' : ''}{st.text}</span>
                <span style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    {key && (st.kind === 'added' || st.kind === 'failed' || st.kind === 'unchecked') && (
                        <button type="button" className="stw-link" onClick={() => void runCheck(group, key)}>Check</button>
                    )}
                    {key ? (
                        <button type="button" className="stw-link" onClick={() => (isEditing ? setEditing(null) : openEdit(group))}>
                            {isEditing ? 'Close' : 'Change'}
                        </button>
                    ) : (
                        <>
                            <button type="button" className="stw-link" onClick={() => (isEditing ? setEditing(null) : openEdit(group))}>
                                {isEditing ? 'Close' : 'Add'}
                            </button>
                            {group.organization === 'OpenRouter' && onConnectOpenRouter && (
                                <button type="button" className="stw-link" onClick={onConnectOpenRouter}>Connect OpenRouter</button>
                            )}
                            {group.signupUrl && <a href={group.signupUrl} target="_blank" rel="noopener noreferrer">Get key ↗</a>}
                        </>
                    )}
                </span>
                {isEditing && (
                    <div className="stw-kr-edit stw-fld">
                        <input
                            ref={inputRef}
                            type="password"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder={`Paste your ${group.organization} key`}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onPaste={(e) => {
                                const text = e.clipboardData.getData('text');
                                if (text.trim()) { e.preventDefault(); saveAndCheck(group, text); }
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') saveAndCheck(group, draft);
                                if (e.key === 'Escape') { e.stopPropagation(); setEditing(null); }
                            }}
                        />
                        <button type="button" className="stw-btn g" disabled={!draft.trim()} onClick={() => saveAndCheck(group, draft)}>Save</button>
                        {key && (
                            <button type="button" className="stw-btn" onClick={() => { if (onSaveKey(group, undefined)) setEditing(null); }}>Remove</button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div data-testid="key-lines">
            {visible.map(line)}
            {showAll && soon.map(g => (
                <div className="stw-kr soon" key={g.organization}>
                    <span className="p">{g.organization}<small>{plainCapabilities(g.manifests.flatMap(m => m.capabilities)).join(' · ')}</small></span>
                    <span className="s none">Coming soon</span>
                    <span />
                </div>
            ))}
            {(hidden > 0 || showAll) && (
                <div className="stw-kr">
                    <span className="p" style={{ color: 'var(--stw-tx3)' }}>{showAll ? '' : `+ ${hidden} more`}</span>
                    <span />
                    <button type="button" className="stw-link" onClick={() => setShowAll(v => !v)}>{showAll ? 'Show fewer' : 'Show all'}</button>
                </div>
            )}
        </div>
    );
}
