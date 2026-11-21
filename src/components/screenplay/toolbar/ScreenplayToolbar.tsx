/* ═══════════════════════════════════════════════════════════════
   Screenplay Toolbar — Top bar with menus, element selector, zoom, theme

   Layout (Option C):
     LEFT:   ← Title | File ▾ | Narrative ▾ | Script ▾ (writing mode dropdown)
     CENTER: [ ELEMENT TYPE ▾ ] (the hero — most-used control)
     RIGHT:  Condense | Zoom | Navigator | Theme | Settings | ✕

   The element type selector was previously a floating bar between the
   toolbar and the page. Moving it to center toolbar keeps it always
   visible during scroll.
   ═══════════════════════════════════════════════════════════════ */

import { IconlyHoverIcon } from '@/components/icons/IconlyHoverIcon';
import { ICONLY_PICKS } from '@/components/icons/iconly-picks-data';
import React, { useRef } from 'react';
import { WRITE_MODES, resolveWriteMode, type WritingMode } from '@/hooks/screenplay/use-story-projection';
import type { ScreenplayElement } from '@/lib/screenplay-model';
import { ELEMENT_LABELS } from '@/lib/screenplay-model';

import { useWritingStore } from '@/stores/story-store';
import { useI18n } from '@/lib/i18n';

/* ─── Writing Mode i18n keys ─── */
const WRITING_MODE_KEYS: Record<WritingMode, string> = {
    beats:     'spe.beats',
    treatment: 'spe.treatment',
    script:    'spe.script',
    freeform:  'spe.freeform',
};

/* ─── Props ─── */
export interface ScreenplayToolbarProps {
    // Title
    title: string;
    isDirty: boolean;
    onClose: () => void;

    // File menu
    onNewProject: () => void;
    onSaveProject: () => void;
    onLoadProject: () => void;
    onImportFile: (file: File) => void;
    onExportFountain: () => void;
    onExportFdx: () => void;
    onExportPdf: () => void;
    isImportingPdf: boolean;



    // Menu state
    openMenu: 'style' | 'content' | 'file' | 'mode' | null;
    onOpenMenuChange: (menu: 'style' | 'content' | 'file' | 'mode' | null) => void;

    // Writing mode
    writingMode: WritingMode;
    onWritingModeChange: (mode: WritingMode) => void;

    // Freeform mode (visual script) — disables element selector & condense
    isFreeform?: boolean;

    // Element type selector (moved from floating)
    currentElement: ScreenplayElement;
    activeElements: ScreenplayElement[];
    showElementDropdown: boolean;
    onToggleElementDropdown: () => void;
    onChangeElement: (element: ScreenplayElement) => void;
    elementDropdownRef: React.RefObject<HTMLDivElement | null>;

    // Condense
    showCondensePopover: boolean;
    onCondensePopoverChange: (show: boolean) => void;
    isCondensing: boolean;
    condenseDuration: number;
    onCondenseDurationChange: (d: number) => void;
    onCondense: (duration: number) => void;

    // Zoom
    zoom: number;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onZoomReset: () => void;

    // Navigator
    showNavigator: boolean;
    onNavigatorToggle: () => void;

    // Theme
    isLight: boolean;
    onThemeToggle: () => void;
}

export default function ScreenplayToolbar(props: ScreenplayToolbarProps) {
    const {
        isDirty,
        onImportFile,
        openMenu, onOpenMenuChange,
        writingMode: savedWritingMode, onWritingModeChange,
        isFreeform = false,
        currentElement, activeElements, showElementDropdown, onToggleElementDropdown, onChangeElement, elementDropdownRef,
        showCondensePopover, onCondensePopoverChange, isCondensing,
        condenseDuration, onCondenseDurationChange, onCondense,
    } = props;
    // A saved 'beats' / 'treatment' shows as Script (they moved into the side panel's Story tab).
    const writingMode = resolveWriteMode(savedWritingMode);

    const modeMenuRef = useRef<HTMLDivElement>(null);
    const importInputRef = useRef<HTMLInputElement>(null); // still used by hidden file input
    useWritingStore((s) => s.commitFlash); // kept subscribed: re-renders on change (value itself unused)
    const { t } = useI18n();

    return (
        <div className="spe-toolbar spe-toolbar--visible">
            <div className="spe-toolbar-left">
                {/* Back button and File menu removed — handled globally by AppHeader */}

                {/* ─── Writing Mode dropdown (was center tabs) ─── */}
                <div className="spe-menu-item" ref={modeMenuRef}>
                    <button
                        className={`spe-menu-trigger ${openMenu === 'mode' ? 'spe-menu-trigger--open' : ''}`}
                        onClick={() => onOpenMenuChange(openMenu === 'mode' ? null : 'mode')}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                        </svg>
                        {t(WRITING_MODE_KEYS[writingMode])}
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 9 12 15 18 9" /></svg>
                    </button>
                    {openMenu === 'mode' && (
                        <div className="spe-menu-panel">
                            {WRITE_MODES.map((mode) => (
                                <button
                                    key={mode}
                                    className={`spe-menu-option ${mode === writingMode ? 'spe-menu-option--active' : ''}`}
                                    onClick={() => {
                                        onWritingModeChange(mode);
                                        onOpenMenuChange(null);
                                    }}
                                >
                                    <span className="spe-menu-option-label">{t(WRITING_MODE_KEYS[mode])}</span>
                                    {mode === writingMode && <span className="spe-menu-check">✓</span>}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {isDirty && <span className="spe-unsaved-dot" title="Unsaved changes" />}
            </div>

            {/* ─── CENTER: Element Type Selector (the hero) ─── */}
            <div className="spe-toolbar-center">
                {writingMode === 'script' && (
                    <div className={`spe-toolbar-element-selector ${isFreeform ? 'spe-toolbar-element-selector--disabled' : ''}`} ref={elementDropdownRef}>
                        <button
                            className="spe-element-selector-btn spe-element-selector-btn--toolbar"
                            onClick={isFreeform ? undefined : onToggleElementDropdown}
                            disabled={isFreeform}
                            title={isFreeform ? 'Element selector is not available in Visual Script mode' : undefined}
                        >
                            {isFreeform ? 'VISUAL SCRIPT' : ELEMENT_LABELS[currentElement]}
                            {!isFreeform && (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                            )}
                        </button>
                        {!isFreeform && showElementDropdown && (
                            <div className="spe-element-dropdown spe-element-dropdown--toolbar">
                                {activeElements.map((el) => (
                                    <button
                                        key={el}
                                        className={`spe-element-option ${el === currentElement ? 'spe-element-option--active' : ''}`}
                                        onClick={() => onChangeElement(el)}
                                    >
                                        {ELEMENT_LABELS[el]}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Condense (Script mode only) */}
                {writingMode === 'script' && !isFreeform && (
                <div style={{ position: 'relative' }}>
                    <button
                        className={`spe-toolbar-btn ${showCondensePopover ? 'spe-toolbar-btn--active' : ''}`}
                        onClick={() => onCondensePopoverChange(!showCondensePopover)}
                        disabled={isCondensing}
                        title="Condense"
                    >
                        <IconlyHoverIcon gif={ICONLY_PICKS.condense.gif} png={ICONLY_PICKS.condense.png} size={15} />
                    </button>
                    {showCondensePopover && (
                        <div className="spe-condense-popover">
                            <div className="spe-condense-popover-header">Condense to length</div>
                            <div className="spe-condense-popover-duration">
                                <span className="spe-condense-popover-time">
                                    {condenseDuration >= 60
                                        ? `${Math.floor(condenseDuration / 60)}:${String(condenseDuration % 60).padStart(2, '0')}`
                                        : `${condenseDuration}s`}
                                </span>
                                <input
                                    type="range"
                                    min={10}
                                    max={300}
                                    step={5}
                                    value={condenseDuration}
                                    onChange={(e) => onCondenseDurationChange(Number(e.target.value))}
                                    className="spe-condense-slider"
                                />
                            </div>
                            <div className="spe-condense-popover-presets">
                                {([30, 60, 90, 120, 180] as const).map((d) => (
                                    <button
                                        key={d}
                                        className={`spe-condense-preset ${condenseDuration === d ? 'spe-condense-preset--active' : ''}`}
                                        onClick={() => onCondenseDurationChange(d)}
                                    >
                                        {d >= 60 ? `${d / 60}m` : `${d}s`}
                                    </button>
                                ))}
                            </div>
                            <button
                                className="spe-condense-confirm"
                                onClick={() => onCondense(condenseDuration)}
                            >
                                Condense to {condenseDuration >= 60
                                    ? `${Math.floor(condenseDuration / 60)}:${String(condenseDuration % 60).padStart(2, '0')}`
                                    : `${condenseDuration}s`}
                            </button>
                        </div>
                    )}
                </div>
                )}
            </div>

            <div className="spe-toolbar-right">
                {/* v1.11: zoom moved to the bottom bar; the side-panel toggle sits at the end of
                    the header icon row (ScreenplayEditor → <HeaderRight>). */}

                {/* AD-UNIFY: X-close removed. The room is now a first-class section
                    inside the app shell (like Visualize/Muybridge), not a modal
                    "Writer's Room" you exit — closing used to route to the old
                    carousel (?tab=story), which we're retiring. Switch sections via
                    the shared header instead. */}

                {/* Hidden file input for import */}
                <input
                    ref={importInputRef}
                    type="file"
                    accept=".fdx,.fountain,.txt,.pdf"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onImportFile(file);
                        e.target.value = '';
                    }}
                />
            </div>
        </div>
    );
}
