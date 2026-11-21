'use client';

/* ═══════════════════════════════════════════════════════════════
   LAB MODEL NODE — Run node for the React Flow canvas
   ═══════════════════════════════════════════════════════════════ */

import { memo, useCallback, useState } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import type { LabModel } from '@/lib/lab/labModels';
import type { NodeStatus } from '@/lib/lab/workflowEngine';

import { StSelect } from '@/components/ui/select';
export interface LabModelNodeData {
  [key: string]: unknown;
  model: LabModel;
  values: Record<string, any>;
  status: NodeStatus;
  result?: any;
  error?: string;
  elapsed?: number;
  onValueChange?: (nodeId: string, key: string, value: any) => void;
}

type LabModelNodeType = Node<LabModelNodeData, 'labModel'>;

function LabModelNodeInner({ id, data, selected }: NodeProps<LabModelNodeType>) {
  const { model, values, status, result, error, elapsed, onValueChange } = data;
  const [collapsed, setCollapsed] = useState(false);

  const handleChange = useCallback((key: string, value: any) => {
    onValueChange?.(id, key, value);
  }, [id, onValueChange]);

  const statusColors: Record<NodeStatus, string> = {
    idle: '#475569',
    resolving: '#60a5fa',
    queued: '#f59e0b',
    running: '#8b5cf6',
    done: '#10b981',
    error: '#ef4444',
  };

  const statusLabels: Record<NodeStatus, string> = {
    idle: 'Ready',
    resolving: 'Resolving...',
    queued: 'Queued...',
    running: 'Running...',
    done: elapsed ? `Done (${(elapsed / 1000).toFixed(1)}s)` : 'Done',
    error: 'Error',
  };

  // Check if a value is a $reference
  const isRef = (v: any) => typeof v === 'string' && v.startsWith('$');

  return (
    <div style={{
      background: '#111827',
      border: `1px solid ${selected ? '#7c3aed' : status === 'error' ? '#ef4444' : '#1e293b'}`,
      borderRadius: '10px',
      minWidth: '240px',
      maxWidth: '320px',
      fontFamily: "'DM Sans', system-ui, sans-serif",
      boxShadow: selected ? '0 0 0 2px rgba(124,58,237,0.3)' : '0 2px 12px rgba(0,0,0,0.3)',
      overflow: 'hidden',
    }}>
      {/* ── Header ── */}
      <div
        onClick={() => setCollapsed(!collapsed)}
        style={{
          padding: '8px 12px',
          background: `linear-gradient(135deg, ${statusColors[status]}15, transparent)`,
          borderBottom: '1px solid #1e293b',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <div style={{
            width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0,
            background: statusColors[status],
          }} />
          <div style={{ minWidth: 0 }}>
            <div style={{
              fontSize: '12px', fontWeight: 700, color: '#e2e8f0',
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>{model.name}</div>
            <div style={{ fontSize: '9px', color: '#64748b' }}>{model.category} · {model.costTier}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <div style={{
            fontSize: '9px', fontWeight: 700, padding: '2px 6px',
            background: `${statusColors[status]}20`,
            color: statusColors[status],
            borderRadius: '4px', letterSpacing: '0.04em',
          }}>{statusLabels[status]}</div>
          <span style={{ fontSize: '10px', color: '#64748b', transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>v</span>
        </div>
      </div>

      {/* ── Input Handles (left) — all ports get connectable handles ── */}
      {model.inputs.map((port, i) => (
        <Handle
          key={`in-${port.name}`}
          type="target"
          position={Position.Left}
          id={port.name}
          style={{
            top: `${30 + i * 18}px`,
            width: '10px', height: '10px',
            background: isRef(values[port.name]) ? '#8b5cf6' : '#475569',
            border: '2px solid #1e293b',
          }}
          title={port.label}
        />
      ))}

      {/* ── Body ── */}
      {!collapsed && (
        <div style={{ padding: '8px 12px' }}>
          {model.inputs.map(port => {
            const val = values[port.name];
            const connected = isRef(val);

            // Connected ports show as wired
            if (connected) {
              return (
                <div key={port.name} style={{ marginBottom: '6px' }}>
                  <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '2px' }}>{port.label}</div>
                  <div style={{
                    fontSize: '10px', fontFamily: "'JetBrains Mono', monospace",
                    color: '#8b5cf6', background: '#7c3aed10', padding: '4px 6px',
                    borderRadius: '4px', border: '1px solid #7c3aed20',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  }}>{String(val)}</div>
                </div>
              );
            }
            // Image upload fields (image_url, image_urls)
            if (port.type === 'image_url' || port.type === 'image_urls') {
              return (
                <div key={port.name} style={{ marginBottom: '6px' }}>
                  <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '3px' }}>
                    {port.label} {port.required && <span style={{ color: '#ef4444' }}>*</span>}
                  </div>
                  {val ? (
                    <div style={{ position: 'relative' }}>
                      <img
                        src={typeof val === 'string' ? val : Array.isArray(val) ? val[0] : ''}
                        alt=""
                        style={{ width: '100%', borderRadius: '6px', maxHeight: '100px', objectFit: 'cover' }}
                      />
                      <button
                        onClick={() => handleChange(port.name, '')}
                        style={{
                          position: 'absolute', top: '4px', right: '4px',
                          width: '18px', height: '18px', borderRadius: '50%',
                          background: '#000000aa', color: '#fff', border: 'none',
                          fontSize: '10px', cursor: 'pointer', display: 'flex',
                          alignItems: 'center', justifyContent: 'center',
                        }}
                      >
                        <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  ) : (
                    <div
                      onDragOver={e => { e.preventDefault(); e.stopPropagation(); (e.currentTarget as HTMLDivElement).style.borderColor = '#7c3aed'; }}
                      onDragLeave={e => { (e.currentTarget as HTMLDivElement).style.borderColor = '#334155'; }}
                      onDrop={e => {
                        e.preventDefault();
                        e.stopPropagation();
                        (e.currentTarget as HTMLDivElement).style.borderColor = '#334155';
                        const file = e.dataTransfer.files[0];
                        if (!file || !file.type.startsWith('image/')) return;
                        const reader = new FileReader();
                        reader.onload = (ev) => {
                          const result = ev.target?.result as string;
                          handleChange(port.name, port.type === 'image_urls' ? [result] : result);
                        };
                        reader.readAsDataURL(file);
                      }}
                      onClick={() => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = 'image/*';
                        input.onchange = (e) => {
                          const file = (e.target as HTMLInputElement).files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (ev) => {
                            const result = ev.target?.result as string;
                            handleChange(port.name, port.type === 'image_urls' ? [result] : result);
                          };
                          reader.readAsDataURL(file);
                        };
                        input.click();
                      }}
                      style={{
                        border: '1px dashed #334155', borderRadius: '6px', padding: '14px 8px',
                        textAlign: 'center', color: '#64748b', cursor: 'pointer', fontSize: '10px',
                        transition: 'border-color 0.15s, background 0.15s',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px',
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="1.5" strokeLinecap="round">
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <polyline points="21 15 16 10 5 21" />
                      </svg>
                      <span>Drop image or click to upload</span>
                    </div>
                  )}
                </div>
              );
            }

            // Editable fields
            if (port.type === 'string' && port.options) {
              return (
                <div key={port.name} style={{ marginBottom: '6px' }}>
                  <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '2px' }}>{port.label}</div>
                  <StSelect style={{ width: '100%' }}
                    value={val || port.defaultValue || ''}
                    onChange={e => handleChange(port.name, e.target.value)}
                  >
                    {port.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </StSelect>
                </div>
              );
            }

            if (port.type === 'string') {
              const isLong = port.name.includes('prompt') || port.name.includes('system');
              return (
                <div key={port.name} style={{ marginBottom: '6px' }}>
                  <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '2px' }}>
                    {port.label} {port.required && <span style={{ color: '#ef4444' }}>*</span>}
                  </div>
                  {isLong ? (
                    <textarea
                      value={val || ''}
                      onChange={e => handleChange(port.name, e.target.value)}
                      placeholder={port.label}
                      rows={2}
                      style={{
                        width: '100%', padding: '4px 6px', background: '#0a0e1a',
                        border: '1px solid #334155', borderRadius: '4px', color: '#e2e8f0',
                        fontSize: '11px', resize: 'vertical', fontFamily: 'inherit',
                      }}
                    />
                  ) : (
                    <input
                      type="text"
                      value={val || ''}
                      onChange={e => handleChange(port.name, e.target.value)}
                      placeholder={port.label}
                      style={{
                        width: '100%', padding: '4px 6px', background: '#0a0e1a',
                        border: '1px solid #334155', borderRadius: '4px', color: '#e2e8f0',
                        fontSize: '11px',
                      }}
                    />
                  )}
                </div>
              );
            }

            if (port.type === 'number') {
              return (
                <div key={port.name} style={{ marginBottom: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#64748b', marginBottom: '2px' }}>
                    <span style={{ fontWeight: 600 }}>{port.label}</span>
                    <span style={{ color: '#a78bfa', fontFamily: "'JetBrains Mono', monospace" }}>{val ?? port.defaultValue}</span>
                  </div>
                  <input
                    type="range"
                    min={port.min ?? 0}
                    max={port.max ?? 10}
                    value={val ?? port.defaultValue ?? 1}
                    onChange={e => handleChange(port.name, parseFloat(e.target.value))}
                    style={{ width: '100%', accentColor: '#7c3aed' }}
                  />
                </div>
              );
            }

            if (port.type === 'boolean') {
              return (
                <div key={port.name} style={{ marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="checkbox"
                    checked={val ?? port.defaultValue ?? false}
                    onChange={e => handleChange(port.name, e.target.checked)}
                    style={{ accentColor: '#7c3aed' }}
                  />
                  <span style={{ fontSize: '10px', fontWeight: 600, color: '#94a3b8' }}>{port.label}</span>
                </div>
              );
            }

            return null;
          })}

          {/* Result preview */}
          {status === 'done' && result && (
            <div style={{
              marginTop: '6px', padding: '6px',
              background: '#10b98110', border: '1px solid #10b98130',
              borderRadius: '6px',
            }}>
              {/* Image preview */}
              {(result.images?.[0]?.url || result.image?.url) && (
                <img
                  src={result.images?.[0]?.url || result.image?.url}
                  alt="output"
                  style={{ width: '100%', borderRadius: '4px', maxHeight: '140px', objectFit: 'cover' }}
                />
              )}
              {/* Video preview */}
              {result.video?.url && (
                <video
                  src={result.video.url}
                  controls
                  style={{ width: '100%', borderRadius: '4px', maxHeight: '140px' }}
                />
              )}
              {/* Audio preview */}
              {result.audio?.url && (
                <audio src={result.audio.url} controls style={{ width: '100%', marginTop: '4px' }} />
              )}
              {/* Text preview */}
              {typeof result.output === 'string' && (
                <div style={{
                  fontSize: '10px', color: '#94a3b8', maxHeight: '80px',
                  overflow: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.4,
                }}>{result.output.slice(0, 300)}{result.output.length > 300 ? '...' : ''}</div>
              )}
            </div>
          )}

          {/* Error */}
          {status === 'error' && error && (
            <div style={{
              marginTop: '6px', padding: '6px', fontSize: '10px',
              color: '#ef4444', background: '#ef444410', borderRadius: '4px',
              border: '1px solid #ef444420',
            }}>{error.slice(0, 150)}</div>
          )}
        </div>
      )}

      {/* ── Output Handles (right) ── */}
      {model.outputs.map((port, i) => (
        <Handle
          key={`out-${port.name}`}
          type="source"
          position={Position.Right}
          id={port.name}
          style={{
            top: `${30 + i * 18}px`,
            width: '10px', height: '10px',
            background: status === 'done' ? '#10b981' : '#475569',
            border: '2px solid #1e293b',
          }}
          title={port.label}
        />
      ))}
    </div>
  );
}

export const LabModelNode = memo(LabModelNodeInner);
