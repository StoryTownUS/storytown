'use client';

/* ═══════════════════════════════════════════════════════════════
   LAB OUTPUT NODE — Display node for workflow results
   ═══════════════════════════════════════════════════════════════ */

import { memo, useState, useCallback } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import { saveVisualDna, type VisualDnaState } from '@/components/VisualDnaIndicator';

export interface LabOutputNodeData {
  [key: string]: unknown;
  fields?: Record<string, any>;
  result?: any;
  status: 'idle' | 'done';
}

type LabOutputNodeType = Node<LabOutputNodeData, 'labOutput'>;

function LabOutputNodeInner({ data, selected }: NodeProps<LabOutputNodeType>) {
  const { result, status, fields } = data;
  const [savedDna, setSavedDna] = useState(false);

  // Try to extract media from resolved result
  const videoUrl = result?.video?.url || result?.video;
  const imageUrl = result?.images?.[0]?.url || result?.image?.url || result?.image;
  const audioUrl = result?.audio?.url || result?.audio;
  const meshUrl = result?.model_mesh?.url || result?.model_mesh;
  const text = typeof result === 'string' ? result :
    typeof result?.output === 'string' ? result.output : null;

  // Detect LoRA training result
  const loraFile = result?.diffusers_lora_file;
  const loraUrl = typeof loraFile === 'object' ? loraFile?.url : typeof loraFile === 'string' ? loraFile : null;
  const triggerWord = result?.trigger_word || result?.config_file?.trigger_word || 'mystyle';

  // Detect test inference images (for preview)
  const previewImages: string[] = [];
  if (result?.images && Array.isArray(result.images)) {
    for (const img of result.images.slice(0, 4)) {
      if (typeof img === 'string') previewImages.push(img);
      else if (img?.url) previewImages.push(img.url);
    }
  }

  const handleSaveDna = useCallback(() => {
    if (!loraUrl) return;
    const dna: VisualDnaState = {
      loraUrl,
      triggerWord,
      loraStrength: 0.8,
      trainedAt: new Date().toISOString(),
      referenceCount: 0,
      previewImages,
      enabled: true,
    };
    saveVisualDna(dna);
    setSavedDna(true);
  }, [loraUrl, triggerWord, previewImages]);

  return (
    <div style={{
      background: '#111827',
      border: `1px solid ${selected ? '#10b981' : '#1e293b'}`,
      borderRadius: '10px',
      minWidth: '240px',
      maxWidth: '320px',
      fontFamily: "'DM Sans', system-ui, sans-serif",
      boxShadow: selected ? '0 0 0 2px rgba(16,185,129,0.3)' : '0 2px 12px rgba(0,0,0,0.3)',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        padding: '8px 12px',
        background: status === 'done'
          ? 'linear-gradient(135deg, #10b98115, transparent)'
          : 'transparent',
        borderBottom: '1px solid #1e293b',
        display: 'flex', alignItems: 'center', gap: '8px',
      }}>
        <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: status === 'done' ? '#10b981' : '#475569' }} />
        <div style={{ fontSize: '12px', fontWeight: 700, color: '#e2e8f0' }}>Output</div>
        <div style={{
          fontSize: '9px', fontWeight: 700, padding: '2px 6px',
          background: status === 'done' ? '#10b98120' : '#47556920',
          color: status === 'done' ? '#10b981' : '#475569',
          borderRadius: '4px',
        }}>{status === 'done' ? 'COMPLETE' : 'WAITING'}</div>
      </div>

      {/* Input handle */}
      <Handle
        type="target"
        position={Position.Left}
        id="input"
        style={{
          top: '24px',
          width: '10px', height: '10px',
          background: status === 'done' ? '#10b981' : '#475569',
          border: '2px solid #1e293b',
        }}
      />

      {/* Body */}
      <div style={{ padding: '10px 12px' }}>
        {status === 'idle' && !result && (
          <div style={{
            padding: '20px', textAlign: 'center', color: '#475569',
            fontSize: '11px', fontStyle: 'italic',
          }}>
            Awaiting pipeline completion...
          </div>
        )}

        {/* Video */}
        {videoUrl && typeof videoUrl === 'string' && (
          <div style={{ marginBottom: '8px' }}>
            <video
              src={videoUrl}
              controls
              style={{ width: '100%', borderRadius: '6px', maxHeight: '200px' }}
            />
            <a href={videoUrl} download target="_blank" rel="noopener" style={{
              display: 'block', marginTop: '4px', fontSize: '10px',
              color: '#60a5fa', textDecoration: 'none',
            }}>Download video</a>
          </div>
        )}

        {/* Image */}
        {imageUrl && typeof imageUrl === 'string' && !videoUrl && (
          <div style={{ marginBottom: '8px' }}>
            <img
              src={imageUrl}
              alt="output"
              style={{ width: '100%', borderRadius: '6px', maxHeight: '200px', objectFit: 'cover' }}
            />
            <a href={imageUrl} download target="_blank" rel="noopener" style={{
              display: 'block', marginTop: '4px', fontSize: '10px',
              color: '#60a5fa', textDecoration: 'none',
            }}>Download image</a>
          </div>
        )}

        {/* Audio */}
        {audioUrl && typeof audioUrl === 'string' && (
          <div style={{ marginBottom: '8px' }}>
            <audio src={audioUrl} controls style={{ width: '100%' }} />
          </div>
        )}

        {/* 3D Mesh */}
        {meshUrl && (
          <div style={{ marginBottom: '8px', textAlign: 'center' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', marginBottom: '4px' }}>3D Mesh</div>
            <a href={typeof meshUrl === 'string' ? meshUrl : meshUrl.url} download target="_blank" rel="noopener" style={{
              fontSize: '11px', color: '#60a5fa', textDecoration: 'none',
            }}>Download 3D mesh</a>
          </div>
        )}

        {/* Text */}
        {text && !videoUrl && !imageUrl && (
          <div style={{
            background: '#0a0e1a', borderRadius: '6px', padding: '8px',
            fontSize: '11px', color: '#94a3b8', maxHeight: '150px',
            overflow: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.4,
            border: '1px solid #1e293b',
          }}>{text}</div>
        )}

        {/* Fields indicator */}
        {fields && Object.keys(fields).length > 0 && status === 'idle' && (
          <div style={{ fontSize: '10px', color: '#64748b' }}>
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>Mapped fields:</div>
            {Object.entries(fields).map(([key, val]) => (
              <div key={key} style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '9px', color: '#8b5cf6', marginBottom: '2px',
              }}>{key}: {String(val).slice(0, 50)}</div>
            ))}
          </div>
        )}

        {/* ═══ VISUAL DNA: Save to Project ═══ */}
        {loraUrl && status === 'done' && (
          <div style={{
            marginTop: '10px', padding: '10px',
            background: savedDna
              ? 'linear-gradient(135deg, rgba(16,185,129,0.1), rgba(16,185,129,0.05))'
              : 'linear-gradient(135deg, rgba(124,58,237,0.1), rgba(59,130,246,0.05))',
            border: `1px solid ${savedDna ? '#10b98133' : '#7c3aed33'}`,
            borderRadius: '8px',
          }}>
            <div style={{
              fontSize: '10px', fontWeight: 700,
              color: savedDna ? '#10b981' : '#c4b5fd',
              marginBottom: '6px',
              display: 'flex', alignItems: 'center', gap: '4px',
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 15c6.667-6 13.333 0 20-6" />
                <path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993" />
                <path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993" />
              </svg>
              {savedDna ? 'Visual DNA Saved ✓' : 'Visual DNA Ready'}
            </div>
            <div style={{ fontSize: '10px', color: '#94a3b8', marginBottom: '8px' }}>
              Trigger: <strong style={{ color: '#e2e8f0' }}>{triggerWord}</strong>
            </div>
            {!savedDna ? (
              <button
                onClick={handleSaveDna}
                style={{
                  width: '100%', padding: '8px',
                  background: 'linear-gradient(135deg, #7c3aed, #3b82f6)',
                  color: 'white', border: 'none', borderRadius: '6px',
                  fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Save Style to Project
              </button>
            ) : (
              <div style={{
                fontSize: '10px', color: '#10b981', textAlign: 'center',
                fontStyle: 'italic',
              }}>
                All generations will now use this style
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const LabOutputNode = memo(LabOutputNodeInner);
