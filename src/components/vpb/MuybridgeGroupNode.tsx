'use client';
import { withLightBox } from './card/light-box';

import { memo, useEffect, useState, useCallback } from 'react';
import { NodeProps, Handle, Position } from '@xyflow/react';

export interface GroupNodeData {
    label: string;
    width: number;
    height: number;
    /** Whether the group is collapsed to a chip view */
    collapsed?: boolean;
    /** IDs of nodes contained in this group */
    childNodeIds?: string[];
    /** Saved badge text; the frame shows the live "3 cards" count from childNodeIds instead */
    badgeText?: string;
    /** Thumbnail URL to show in collapsed chip (result card's media) */
    collapsedThumb?: string;
    onLabelChange?: (nodeId: string, label: string) => void;
    onToggleCollapse?: (nodeId: string) => void;
    [key: string]: unknown;
}

const MuybridgeGroupNode = memo(function MuybridgeGroupNode({ id, data }: NodeProps) {
    const d = data as GroupNodeData;
    const [label, setLabel] = useState(d.label || '');
    // Properties (CardPanel) draws this same card: follow the saved value when it changes there.
    useEffect(() => { setLabel(d.label || ''); }, [d.label]);
    const collapsed = d.collapsed ?? false;
    // Plain words, worked out live (older saves stored "3 nodes" in badgeText).
    const n = d.childNodeIds?.length ?? 0;
    const badge = d.childNodeIds ? `${n} ${n === 1 ? 'card' : 'cards'}` : d.badgeText;

    const handleToggle = useCallback(() => {
        d.onToggleCollapse?.(id);
    }, [id, d]);

    /* ─── Collapsed chip view ─── */
    if (collapsed) {
        return (
            <div className="muybridge-group-node muybridge-group-node--collapsed" onClick={handleToggle}>
                {/* Boundary edges reroute to these handles on collapse so cables stay
                    connected to the chip instead of vanishing. */}
                <Handle type="target" position={Position.Top} id="group-target" className="muybridge-group-chip__handle" />
                <Handle type="source" position={Position.Bottom} id="group-source" className="muybridge-group-chip__handle" />

                {/* Thumbnail of the result card */}
                {d.collapsedThumb ? (
                    <div className="muybridge-group-chip__thumb">
                        <img src={d.collapsedThumb} alt="Result" />
                    </div>
                ) : (
                    <div className="muybridge-group-chip__thumb muybridge-group-chip__thumb--empty">
                        <span>⬒</span>
                    </div>
                )}

                {/* Badge + label */}
                <div className="muybridge-group-chip__info">
                    {label && <span className="muybridge-group-chip__label">{label}</span>}
                    <span className="muybridge-group-chip__badge">
                        {badge || '0 cards'}
                    </span>
                </div>

                {/* Expand chevron */}
                <span className="muybridge-group-chip__chevron">›</span>
            </div>
        );
    }

    /* ─── Expanded view (existing behavior, enhanced) ─── */
    return (
        <div
            className="muybridge-group-node"
            style={{ width: d.width || 300, height: d.height || 200 }}
        >
            <div className="muybridge-group-header">
                <input
                    className="muybridge-group-label-input nodrag"
                    value={label}
                    onChange={(e) => {
                        setLabel(e.target.value);
                        d.onLabelChange?.(id, e.target.value);
                    }}
                    placeholder="Name this group"
                />
                {/* Collapse button */}
                {d.childNodeIds && d.childNodeIds.length > 0 && (
                    <button
                        className="muybridge-group-collapse-btn nodrag"
                        onClick={handleToggle}
                        title="Collapse group"
                    >
                        ‹
                    </button>
                )}
            </div>
            {badge && (
                <span className="muybridge-group-badge">{badge}</span>
            )}
            <div className="muybridge-group-resize">⤡</div>
        </div>
    );
});

/** LIGHT BOX (light-size round 2): never a light card — frames stay full at every zoom (`speedNodeTypes(…, ['groupNode'])`). */
export default withLightBox(MuybridgeGroupNode, { never: "a frame stays full at every zoom (speedNodeTypes keepFull 'groupNode')" });
