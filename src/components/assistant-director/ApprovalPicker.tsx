"use client";
/**
 * Approval mode picker — sits beside the model picker at the bottom of the AD chat (owner 2026-10-30).
 * Same pill + dropdown grammar as BrainPicker (reuses its brain-picker styles). Per project.
 * The rule itself lives in code: lib/assistant-director/ad-approval-mode.ts → ad-executor.
 */
import { useEffect, useRef, useState } from 'react';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useProjectStore } from '@/stores/project-store';
import { APPROVAL_MODES, DEFAULT_APPROVAL_MODE, type ADApprovalMode } from '@/lib/assistant-director/ad-approval-mode';

export default function ApprovalPicker() {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const projectId = useProjectStore((s) => (s.project?.id ? String(s.project.id) : null));
    const mode: ADApprovalMode = useADSettingsStore((s) => (projectId && s.approvalByProject?.[projectId]) || DEFAULT_APPROVAL_MODE);
    const setMode = useADSettingsStore((s) => s.setApprovalMode);

    useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    const current = APPROVAL_MODES.find((m) => m.id === mode)!;
    return (
        <div ref={ref} className="brain-picker brain-picker--compact">
            <button className="brain-picker__trigger" type="button" onClick={() => setOpen(!open)}
                title="Approval mode: when the AD asks before acting" disabled={!projectId}>
                <span className="brain-picker__label">{current.label}</span>
                <svg className="brain-picker__chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {open && projectId && (
                <div className="brain-picker__dropdown">
                    <span className="brain-picker__group-label">Approval mode</span>
                    {APPROVAL_MODES.map((m) => (
                        <button key={m.id} type="button"
                            className={`brain-picker__option ${m.id === mode ? 'brain-picker__option--active' : ''}`}
                            onClick={() => { setMode(projectId, m.id); setOpen(false); }}>
                            <span className="brain-picker__option-label">{m.label}</span>
                            <span className="brain-picker__option-hint">{m.hint}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
