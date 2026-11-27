'use client';

/* ═══════════════════════════════════════════════════════════════
   LAB INPUT NODE — Workflow entry point
   ═══════════════════════════════════════════════════════════════ */

import React, { memo, useCallback } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import type { WorkflowSchema } from '@/lib/lab/workflowEngine';

export interface LabInputNodeData {
  [key: string]: unknown;
  schema?: WorkflowSchema;
  values: Record<string, any>;
  onValueChange?: (nodeId: string, key: string, value: any) => void;
}

type LabInputNodeType = Node<LabInputNodeData, 'labInput'>;

function LabInputNodeInner({ id, data, selected }: NodeProps<LabInputNodeType>) {
  const { schema, values, onValueChange } = data;

  const handleChange = useCallback((key: string, value: any) => {
    onValueChange?.(id, key, value);
  }, [id, onValueChange]);

  const handleImageDrop = useCallback((key: string, e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (ev) => handleChange(key, ev.target?.result as string);
    reader.readAsDataURL(file);
  }, [handleChange]);

  const inputs = schema?.input || {};
  const entries = Object.entries(inputs);

  return (
    <div style={{
      background: '#111827',
      border: `1px solid ${selected ? '#3b82f6' : '#1e293b'}`,
      borderRadius: '10px',
      minWidth: '240px',
      maxWidth: '300px',
      fontFamily: "'DM Sans', system-ui, sans-serif",
      boxShadow: selected ? '0 0 0 2px rgba(59,130,246,0.3)' : '0 2px 12px rgba(0,0,0,0.3)',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '8px 12px',
        background: 'linear-gradient(135deg, #3b82f615, transparent)',
        borderBottom: '1px solid #1e293b',
        display: 'flex', alignItems: 'center', gap: '8px',
      }}>
        <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#3b82f6' }} />
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#e2e8f0' }}>Input</div>
        <div style={{
          fontSize: '9px', fontWeight: 700, padding: '2px 6px',
          background: '#3b82f620', color: '#60a5fa',
          borderRadius: '4px',
        }}>START</div>
      </div>

      {/* Fields */}
      <div style={{ padding: '10px 12px' }}>
        {entries.length === 0 && (
          <div style={{ fontSize: '11px', color: '#64748b', fontStyle: 'italic' }}>
            No input schema defined. Add input fields.
          </div>
        )}
        {entries.map(([key, field]) => {
          const val = values[key] || '';
          const label = typeof field === 'object' ? (field as any).label || key : key;

          // Image upload field
          if (key.includes('image') && !key.includes('size')) {
            return (
              <div key={key} style={{ marginBottom: '8px' }}>
                <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '3px' }}>{label}</div>
                {val ? (
                  <div style={{ position: 'relative' }}>
                    <img src={val} alt="" style={{ width: '100%', borderRadius: '6px', maxHeight: '100px', objectFit: 'cover' }} />
                    <button
                      onClick={() => handleChange(key, '')}
                      style={{
                        position: 'absolute', top: '4px', right: '4px',
                        width: '18px', height: '18px', borderRadius: '50%',
                        background: '#000000aa', color: '#fff', border: 'none',
                        fontSize: '10px', cursor: 'pointer',
                      }}
                    >x</button>
                  </div>
                ) : (
                  <div
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => handleImageDrop(key, e)}
                    onClick={() => {
                      const input = document.createElement('input');
                      input.type = 'file';
                      input.accept = 'image/*';
                      input.onchange = (e) => {
                        const file = (e.target as HTMLInputElement).files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = (ev) => handleChange(key, ev.target?.result as string);
                        reader.readAsDataURL(file);
                      };
                      input.click();
                    }}
                    style={{
                      border: '1px dashed #334155', borderRadius: '6px', padding: '12px',
                      textAlign: 'center', color: '#64748b', cursor: 'pointer', fontSize: '10px',
                    }}
                  >
                    Drop image or click to upload
                  </div>
                )}
              </div>
            );
          }

          // Text field
          return (
            <div key={key} style={{ marginBottom: '8px' }}>
              <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '3px' }}>{label}</div>
              {key.includes('prompt') || key === 'scene' || key === 'text' ? (
                <textarea
                  value={val}
                  onChange={e => handleChange(key, e.target.value)}
                  placeholder={typeof field === 'object' ? ((field as any).examples?.[0] || label) : label}
                  rows={2}
                  style={{
                    width: '100%', padding: '5px 7px', background: '#0a0e1a',
                    border: '1px solid #334155', borderRadius: '4px', color: '#e2e8f0',
                    fontSize: '11px', resize: 'vertical', fontFamily: 'inherit',
                  }}
                />
              ) : (
                <input
                  type="text"
                  value={val}
                  onChange={e => handleChange(key, e.target.value)}
                  placeholder={typeof field === 'object' ? ((field as any).examples?.[0] || label) : label}
                  style={{
                    width: '100%', padding: '5px 7px', background: '#0a0e1a',
                    border: '1px solid #334155', borderRadius: '4px', color: '#e2e8f0',
                    fontSize: '11px',
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Output handles — one per input field */}
      {entries.map(([key], i) => (
        <Handle
          key={`out-${key}`}
          type="source"
          position={Position.Right}
          id={key}
          style={{
            top: `${60 + i * 50}px`,
            width: '10px', height: '10px',
            background: values[key] ? '#3b82f6' : '#475569',
            border: '2px solid #1e293b',
          }}
          title={key}
        />
      ))}
    </div>
  );
}

export const LabInputNode = memo(LabInputNodeInner);
