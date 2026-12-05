'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import dynamic from 'next/dynamic';
import LabChat from '@/components/lab/LabChat';
import AppHeader from '@/components/AppHeader';
import SettingsPanel from '@/components/SettingsPanel';
import { useAuth } from '@/lib/auth';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useErrorLogStore } from '@/stores/error-log-store';
import type { LabCanvasRef, CanvasSnapshot } from '@/components/lab/LabCanvas';
import type { CanvasCommand } from '@/lib/lab/canvasCommands';
import { saveWorkflowRecord } from '@/lib/lab/workflowMemory';
import MoodBoard, { MoodBoardReferenceStrip } from '@/components/lab/MoodBoard';
import { isAdminEmail } from '@/lib/admin-accounts';
import { PageWaiting } from '@/components/ui/page-loader';

/* ═══════════════════════════════════════════════════════════════
   MODEL LAB V2 — Node-Based Creative Workspace
   ═══════════════════════════════════════════════════════════════
   Visual pipeline builder powered by React Flow.
   Chain AI models, execute complex multi-step workflows.
   ═══════════════════════════════════════════════════════════════ */

// Lazy-load the canvas (React Flow needs window)
const LabCanvas = dynamic(() => import('@/components/lab/LabCanvas'), {
  ssr: false,
  loading: () => (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: '#0a0e1a', color: '#64748b', fontFamily: "'DM Sans', system-ui, sans-serif",
    }}>
      <div style={{ position: 'relative', width: 320 }}>
        <PageWaiting label="Lab Canvas" />
      </div>
    </div>
  ),
});

// ── Lab Access Control: the app's admin list (src/lib/admin-accounts.ts) ──

// ── Auth Gate (wrapper) ──
export default function ModelLabPage() {
  const { user, loading: authLoading } = useAuth();
  const isAllowed = isAdminEmail(user?.email);

  if (authLoading) {
    return (
      <div style={{
        height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: '#0a0e1a', color: '#64748b', fontFamily: "'DM Sans', system-ui, sans-serif",
      }}>
        <div style={{ position: 'relative', width: 320 }}><PageWaiting label="Lab" /></div>
      </div>
    );
  }

  if (!isAllowed) {
    return (
      <div style={{
        height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        background: '#0a0e1a', color: '#e2e8f0', fontFamily: "'DM Sans', system-ui, sans-serif",
        gap: '12px',
      }}>
        <div style={{ fontSize: '32px' }}>🔒</div>
        <div style={{ fontSize: '16px', fontWeight: 700 }}>Lab Access Required</div>
        <div style={{ fontSize: '12px', color: '#64748b', textAlign: 'center', maxWidth: '300px' }}>
          The Model Lab is restricted to authorized team members.
          {user ? ` Signed in as ${user.email}` : ' Please sign in first.'}
        </div>
        <a href="/" style={{
          marginTop: '8px', padding: '8px 20px',
          background: '#1e293b', color: '#94a3b8', border: '1px solid #334155',
          borderRadius: '8px', fontSize: '12px', fontWeight: 600, textDecoration: 'none',
        }}>Back to Story Planner</a>
      </div>
    );
  }

  return <LabInner />;
}

// ── Inner Component (all hooks run unconditionally here) ──
function LabInner() {
  const [statusMsg, setStatusMsg] = useState('Ready');
  const [canvasSnapshot, setCanvasSnapshot] = useState<CanvasSnapshot | null>(null);
  const canvasRef = useRef<LabCanvasRef>(null);
  const showSettings = usePipelineUIStore(s => s.showSettings);
  const setShowSettings = usePipelineUIStore(s => s.setShowSettings);
  const [showMoodBoard, setShowMoodBoard] = useState(false);

  // Error log feed — select stable ref, slice when passing to chat
  const errorEntries = useErrorLogStore(s => s.entries);
  const logError = useErrorLogStore(s => s.log);

  // ── Console Error Interceptor ──
  // Captures console.error and unhandled rejections so the Lab Agent can see them.
  useEffect(() => {
    const originalConsoleError = console.error;
    console.error = (...args: any[]) => {
      originalConsoleError.apply(console, args);
      const msg = args.map(a => typeof a === 'string' ? a : String(a)).join(' ');
      // Skip React internal noise (double-render warnings, etc.)
      if (msg.includes('Warning:') && msg.includes('React')) return;
      logError(msg.slice(0, 300), undefined, 'Console');
    };

    const handleUnhandledRejection = (e: PromiseRejectionEvent) => {
      const msg = e.reason instanceof Error ? e.reason.message : String(e.reason);
      logError(msg.slice(0, 300), e.reason?.stack?.slice(0, 500), 'Unhandled');
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      console.error = originalConsoleError;
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, [logError]);

  const handleStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
  }, []);

  // Execute AI commands on the canvas
  const executeCommands = useCallback((commands: CanvasCommand[], intent?: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    for (const cmd of commands) {
      switch (cmd.action) {
        case 'addModel':
          if (cmd.modelId && cmd.nodeId) {
            canvas.addModelById(cmd.modelId, cmd.nodeId, cmd.position);
          }
          break;
        case 'addInput':
          canvas.addInputNode();
          break;
        case 'addOutput':
          canvas.addOutputNode();
          break;
        case 'connect':
          if (cmd.source && cmd.target) {
            canvas.connectNodes(cmd.source, cmd.target, cmd.sourceHandle, cmd.targetHandle);
          }
          break;
        case 'setParam':
          if (cmd.nodeId && cmd.key !== undefined) {
            canvas.setNodeParam(cmd.nodeId, cmd.key, cmd.value);
          }
          break;
        case 'replaceNode':
          if (cmd.oldNodeId && cmd.newModelId) {
            canvas.replaceNode(cmd.oldNodeId, cmd.newModelId);
          }
          break;
        case 'clear':
          canvas.clearCanvas();
          break;
        case 'run':
          canvas.executeWorkflow();
          break;
      }
    }

    // Save to workflow memory
    saveWorkflowRecord({
      id: `wf-${Date.now()}`,
      timestamp: Date.now(),
      intent: intent || undefined,
      commands,
      source: 'ai',
      status: 'applied',
    });
  }, []);

  return (
    <div style={{
      height: '100vh', display: 'flex', flexDirection: 'column',
      background: '#0a0e1a', color: '#e2e8f0',
      fontFamily: "'DM Sans', system-ui, sans-serif",
    }}>
      {/* ── Unified Header (lab mode) ── */}
      <AppHeader
        mode="lab"
        statusMsg={statusMsg}
      />

      {/* ── Canvas + Chat ── */}
      <div style={{ flex: 1, overflow: 'hidden', position: 'relative' }}>
        {/* Reference strip (shows saved mood board thumbs) */}
        <MoodBoardReferenceStrip />

        <LabCanvas
          ref={canvasRef}
          onStatusUpdate={handleStatus}
          onCanvasSnapshot={setCanvasSnapshot}
        />
        <LabChat
          canvasSnapshot={canvasSnapshot}
          errorEntries={errorEntries.slice(0, 10)}
          onExecuteCommands={executeCommands}
        />

        {/* Visual DNA trigger button — floating above canvas */}
        <button
          onClick={() => setShowMoodBoard(true)}
          title="Create the visual DNA of your show or movie"
          style={{
            position: 'absolute', top: '12px', right: '12px', zIndex: 50,
            display: 'flex', alignItems: 'center', gap: '6px',
            padding: '8px 14px', borderRadius: '10px',
            background: 'linear-gradient(135deg, rgba(124,58,237,0.2), rgba(59,130,246,0.15))',
            border: '1px solid #7c3aed44',
            color: '#c4b5fd', fontSize: '11px', fontWeight: 700,
            cursor: 'pointer', backdropFilter: 'blur(8px)',
            fontFamily: "'DM Sans', system-ui, sans-serif",
            transition: 'all 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'linear-gradient(135deg, rgba(124,58,237,0.35), rgba(59,130,246,0.25))';
            e.currentTarget.style.borderColor = '#7c3aed88';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'linear-gradient(135deg, rgba(124,58,237,0.2), rgba(59,130,246,0.15))';
            e.currentTarget.style.borderColor = '#7c3aed44';
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 15c6.667-6 13.333 0 20-6" />
            <path d="M9 22c1.798-1.998 2.518-3.995 2.807-5.993" />
            <path d="M15 2c-1.798 1.998-2.518 3.995-2.807 5.993" />
          </svg>
          Mood Board
        </button>
      </div>

      {/* ── Mood Board Overlay ── */}
      <MoodBoard
        isOpen={showMoodBoard}
        onClose={() => setShowMoodBoard(false)}
        onConfirm={(images) => {
          // Feed images into the Lab Agent as a training request
          setShowMoodBoard(false);
          setStatusMsg(`${images.length} reference images loaded — ready for Visual DNA training`);
          // The images are saved to localStorage by MoodBoard itself.
          // TODO: Auto-send to chat agent as a message with images attached
        }}
      />

      {/* ── Settings / Control Center ── */}
      {showSettings && (
        <SettingsPanel
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
