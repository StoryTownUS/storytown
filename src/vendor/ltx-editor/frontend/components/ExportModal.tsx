import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { X, Download, FolderOpen, Film, Package, Loader2, Check, AlertCircle } from 'lucide-react'
import { Button } from './ui/button'
import { DEFAULT_SUBTITLE_STYLE } from '../types/project-model'
import type { Track, TimelineClip } from '../types/project-model'
import {
  selectActiveTimeline,
  selectAssets,
  selectClipPathFromAssets,
  selectClips,
  selectShowExportModal,
  selectSubtitles,
  selectTracks,
} from '../views/editor/editor-selectors'
import { useEditorActions, useEditorStore } from '../views/editor/editor-store'
// Muybridge 6b: web export (no Electron). The desktop branch below is UNCHANGED — these only
// run when `isElectronShim()` says there is no real Electron preload bridge.
import { isElectronShim } from '@/components/vpb/ltx/electron-runtime-shim'
import { toWebExportInput, type WebExportEditorModel } from '@/components/vpb/ltx/web-export-input'
import { renderTimelineWeb, WebExportAbortedError, type WebExportCodec } from '@/components/vpb/ltx/web-export'
// MUYB-EXPORT-PRORES: ProRes 4444 master export. Pure estimate/split/arg logic lives in
// prores-export.ts (unit tested); the ffmpeg.wasm orchestration lives in prores-render.ts.
import { renderTimelineProRes } from '@/components/vpb/ltx/prores-render'
import {
  PRORES_HONEST_NOTE,
  DEFAULT_PRORES_MEMORY_BUDGET_BYTES,
  DEFAULT_PRORES_PROFILE,
  PRORES_PROFILES,
  estimateProResBytes,
  formatBytesHuman,
  type ProResRange,
  type ProResSection,
} from '@/components/vpb/ltx/prores-export'
import { selectActiveTimelineInPoint, selectActiveTimelineOutPoint } from '../views/editor/editor-selectors'
import { saveExport, digitalSourceForFilmKeys } from '@/lib/authorship/app/export-door'
import { appToast } from '@/hooks/use-app-toast'
import { useProjectStore } from '@/stores/project-store'
import { useTimelineXmlExport } from '../views/editor/useTimelineXmlExport'
// AD-DOOR-3: the AD presses THIS window's own Export buttons with THIS window's own choices (media-export-door.ts).
import { registerExportRunner, setExportStatus as postExportStatus } from '@/components/vpb/ltx/muybridge-handle'
import type { ExportPick } from '@/components/vpb/ltx/media-export-door'

import { StSelect } from '@/components/ui/select';
interface ExportModalProps {
  projectName: string
}

type ExportStatus = 'idle' | 'exporting' | 'done' | 'error'
type ExportCodec = 'h264' | 'prores' | 'vp9'

interface ExportSettings {
  codec: ExportCodec
  width: number
  height: number
  fps: number
  quality: number // CRF for h264, profile for prores, bitrate(Mbps) for vp9
}

const CODEC_INFO: Record<ExportCodec, { label: string; ext: string; description: string; filterName: string }> = {
  h264: { label: 'H.264 / MP4', ext: 'mp4', description: 'Most compatible format', filterName: 'MP4 Video' },
  prores: { label: 'ProRes / MOV', ext: 'mov', description: 'Professional editing format', filterName: 'QuickTime Movie' },
  vp9: { label: 'VP9 / WebM', ext: 'webm', description: 'Web-optimized format', filterName: 'WebM Video' },
}

const RESOLUTIONS = [
  { label: '4K (3840 x 2160)', width: 3840, height: 2160 },
  { label: '1080p (1920 x 1080)', width: 1920, height: 1080 },
  { label: '720p (1280 x 720)', width: 1280, height: 720 },
]

const FRAME_RATES = [24, 25, 30, 60]

/** The Quality slider per codec (min/max/default) — the sliders below AND the AD's exportTimeline read this. */
const QUALITY_RANGE: Record<ExportCodec, { min: number; max: number; default: number } | null> = {
  h264: { min: 15, max: 28, default: 18 },
  prores: null, // ProRes picks a profile instead (PRORES_PROFILES)
  vp9: { min: 2, max: 20, default: 8 },
}

const PRORES_RANGES: Array<{ id: ProResRange; label: string }> = [
  { id: 'whole', label: 'Whole cut' },
  { id: 'section', label: 'Selected section' },
  { id: 'perShot', label: 'Each shot' },
]

const LETTERBOX_RATIO_MAP: Record<string, number> = {
  '2.35:1': 2.35,
  '2.39:1': 2.39,
  '2.76:1': 2.76,
  '1.85:1': 1.85,
  '4:3': 4 / 3,
}

export function ExportModal({ projectName }: ExportModalProps) {
  const { closeExportModal } = useEditorActions()
  const isOpen = useEditorStore(selectShowExportModal)
  const timeline = useEditorStore(selectActiveTimeline)
  const assets = useEditorStore(selectAssets)
  const clips = useEditorStore(selectClips)
  const tracks = useEditorStore(selectTracks)
  const subtitles = useEditorStore(selectSubtitles)
  const isWeb = isElectronShim()
  const webAbortRef = useRef<AbortController | null>(null)
  const inPoint = useEditorStore(selectActiveTimelineInPoint)
  const outPoint = useEditorStore(selectActiveTimelineOutPoint)

  const exportClips = useMemo(() => (
    clips
      .filter(clip => clip.type === 'video' || clip.type === 'image' || clip.type === 'audio')
      .filter(clip => tracks[clip.trackIndex]?.enabled !== false)
      .map(clip => ({
        path: selectClipPathFromAssets(assets, clip),
        type: clip.type,
        startTime: clip.startTime,
        duration: clip.duration,
        trimStart: clip.trimStart,
        speed: clip.speed || 1,
        reversed: clip.reversed || false,
        flipH: clip.flipH || false,
        flipV: clip.flipV || false,
        opacity: clip.opacity ?? 100,
        trackIndex: clip.trackIndex,
        muted: clip.muted || false,
        volume: clip.volume ?? 1,
      }))
  ), [assets, clips, tracks])

  const subtitleData = useMemo(() => (
    subtitles.map(subtitle => {
      const track = tracks[subtitle.trackIndex]
      return {
        text: subtitle.text,
        startTime: subtitle.startTime,
        endTime: subtitle.endTime,
        style: {
          ...DEFAULT_SUBTITLE_STYLE,
          ...(track?.subtitleStyle || {}),
          ...(subtitle.style || {}),
        },
      }
    })
  ), [subtitles, tracks])

  const letterbox = useMemo(() => {
    const adjustmentClips = clips.filter(
      clip =>
        clip.type === 'adjustment'
        && clip.letterbox?.enabled
        && tracks[clip.trackIndex]?.enabled !== false,
    )
    if (adjustmentClips.length === 0) return null
    const best = adjustmentClips.reduce((currentBest, candidate) => (
      candidate.duration > currentBest.duration ? candidate : currentBest
    ))
    const config = best.letterbox!
    return {
      ratio: config.aspectRatio === 'custom'
        ? (config.customRatio || 2.35)
        : (LETTERBOX_RATIO_MAP[config.aspectRatio] || 2.35),
      color: config.color || '#000000',
      opacity: (config.opacity ?? 100) / 100,
    }
  }, [clips, tracks])

  const [exportStatus, setExportStatus] = useState<ExportStatus>('idle')
  const [exportType, setExportType] = useState<'package' | 'video' | null>(null)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportPath, setExportPath] = useState<string | null>(null)
  const [exportFrameInfo, setExportFrameInfo] = useState('')
  const abortRef = useRef(false)

  // Export settings
  const [settings, setSettings] = useState<ExportSettings>({
    codec: 'h264',
    width: 1920,
    height: 1080,
    fps: 24,
    quality: 18, // CRF 18 for h264
  })
  const [burnSubtitles, setBurnSubtitles] = useState(true)
  const [proresRange, setProresRange] = useState<ProResRange>('whole')
  // Review fix (owner rule: quality options visible everywhere; never lose a tool) —
  // the ProRes profile is its OWN state, not settings.quality (that field stays the
  // CRF/Mbps number for h264/vp9).
  const [proresProfile, setProresProfile] = useState<number>(DEFAULT_PRORES_PROFILE)

  // MUYB-EXPORT-PRORES: shots = the main video track's clips, in timeline order — one
  // ProRes file per shot when the owner picks "Each shot as its own file".
  const shotSections = useMemo<ProResSection[]>(() => (
    clips
      .filter(c => c.type === 'video' && tracks[c.trackIndex]?.enabled !== false)
      .slice()
      .sort((a, b) => a.startTime - b.startTime)
      .map(c => ({ id: c.id, startSec: c.startTime, endSec: c.startTime + c.duration, label: c.importedName || c.id }))
  ), [clips, tracks])

  const sectionRange = useMemo<ProResSection[] | null>(() => (
    inPoint != null && outPoint != null && outPoint > inPoint
      ? [{ id: 'section', startSec: Math.min(inPoint, outPoint), endSec: Math.max(inPoint, outPoint), label: 'section' }]
      : null
  ), [inPoint, outPoint])

  const totalDuration = useMemo(() => clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0), [clips])
  const proresEstimateBytes = useMemo(() => estimateProResBytes(totalDuration, settings.width, settings.height, proresProfile), [totalDuration, settings.width, settings.height, proresProfile])

  const closeModal = useCallback(() => {
    closeExportModal()
  }, [closeExportModal])

  const hasSubtitles = subtitleData.length > 0

  useEffect(() => {
    if (!isOpen) return
    setExportStatus('idle')
    setExportType(null)
    setExportProgress(0)
    setExportError(null)
    setExportPath(null)
    setExportFrameInfo('')
    abortRef.current = false
  }, [isOpen])

  // Update quality default when codec changes
  const handleCodecChange = useCallback((codec: ExportCodec) => {
    let quality = 18
    if (codec === 'prores') quality = 3 // HQ profile
    if (codec === 'vp9') quality = 8 // 8 Mbps
    setSettings(prev => ({ ...prev, codec, quality }))
  }, [])

  // H-RUN-52: the Package button = File → Export FCP7 XML… = the AD's exportTimeline package — ONE function
  // (edit-package.ts): a zip with Premiere XML + FCPXML + every media file, at this window's frame rate + size.
  const { handleExportTimelineXml: exportPackageNow } = useTimelineXmlExport()
  const handleExportPackage = useCallback(async () => {
    if (!timeline) return
    setExportType('package')
    setExportStatus('exporting')
    setExportProgress(0)
    setExportError(null)
    try {
      const r = await exportPackageNow({ fps: settings.fps, width: settings.width, height: settings.height })
      setExportProgress(100)
      setExportPath(r.fileName)
      setExportFrameInfo(`${r.mediaCount} media files + Premiere XML + FCPXML at ${r.fps} fps — unzip, then open the .xml in Premiere or DaVinci`)
      setExportStatus('done')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setExportError(message)
      setExportStatus('error')
      appToast.error('Package export failed', message, 'Export')
    }
  }, [timeline, exportPackageNow, settings.fps, settings.width, settings.height])

  const handleExportVideo = useCallback(async () => {
    if (!timeline || clips.length === 0) return
    setExportType('video')
    setExportStatus('exporting')
    setExportProgress(0)
    setExportError(null)
    setExportFrameInfo('Preparing...')
    abortRef.current = false

    const codecInfo = CODEC_INFO[settings.codec]

    if (isWeb) {
      if (settings.codec === 'prores') {
        const controller = new AbortController()
        webAbortRef.current = controller
        try {
          setExportFrameInfo('Preparing...')
          const projectId = useProjectStore.getState().project?.id ?? ''
          const model: WebExportEditorModel = {
            projectId,
            clips,
            tracks,
            assets,
            subtitles: burnSubtitles ? subtitleData : [],
            letterbox,
          }
          const input = toWebExportInput(model, {
            codec: 'h264', // placeholder; renderTimelineProRes forces its own VP9 intermediate codec
            width: settings.width,
            height: settings.height,
            fps: settings.fps,
            quality: settings.quality,
          })

          const manualSections = proresRange === 'section' ? sectionRange : proresRange === 'perShot' ? shotSections : undefined
          if (proresRange === 'section' && !manualSections) {
            throw new Error('ProRes export: set an in/out range on the timeline before exporting a section.')
          }
          if (proresRange === 'perShot' && (!manualSections || manualSections.length === 0)) {
            throw new Error('ProRes export: no shots on the timeline to export.')
          }

          const { files, note } = await renderTimelineProRes(input, proresRange, manualSections ?? undefined, {
            baseName: `${projectName}_${timeline.name}`,
            memoryBudgetBytes: DEFAULT_PRORES_MEMORY_BUDGET_BYTES,
            profile: proresProfile,
            signal: controller.signal,
            onProgress: (progress, label) => {
              setExportProgress(Math.round(progress * 100))
              setExportFrameInfo(label)
            },
          })

          const mediaKeys = input.clips.map(c => c.mediaKey ?? null)
          const digitalSource = digitalSourceForFilmKeys(mediaKeys)
          const savedNames: string[] = []
          for (const file of files) {
            const { fileName } = await saveExport(file.blob, file.fileName, { digitalSource })
            savedNames.push(fileName)
          }

          setExportProgress(100)
          setExportPath(savedNames.join(', '))
          setExportFrameInfo(files.length > 1 ? `${files.length} ProRes files saved — ${note}` : 'Export complete')
          setExportStatus('done')
        } catch (err) {
          if (err instanceof WebExportAbortedError || abortRef.current) {
            setExportStatus('idle')
            return
          }
          const message = err instanceof Error ? err.message : String(err)
          setExportError(message)
          setExportStatus('error')
          appToast.error('ProRes export failed', message, 'Export')
        } finally {
          webAbortRef.current = null
        }
        return
      }

      const controller = new AbortController()
      webAbortRef.current = controller
      try {
        setExportFrameInfo('Preparing...')
        const projectId = useProjectStore.getState().project?.id ?? ''
        const model: WebExportEditorModel = {
          projectId,
          clips,
          tracks,
          assets,
          subtitles: burnSubtitles ? subtitleData : [],
          letterbox,
        }
        const input = toWebExportInput(model, {
          codec: settings.codec as WebExportCodec,
          width: settings.width,
          height: settings.height,
          fps: settings.fps,
          quality: settings.quality, // same number the desktop path reads — CRF/profile/Mbps, untouched
        })

        const blob = await renderTimelineWeb(input, {
          signal: controller.signal,
          onProgress: (progress, label) => {
            setExportProgress(Math.round(progress * 100))
            setExportFrameInfo(label)
          },
        })

        const mediaKeys = input.clips.map(c => c.mediaKey ?? null)
        const digitalSource = digitalSourceForFilmKeys(mediaKeys)
        const { fileName } = await saveExport(blob, `${projectName}_${timeline.name}.${codecInfo.ext}`, { digitalSource })

        setExportProgress(100)
        setExportPath(fileName)
        setExportFrameInfo('Export complete')
        setExportStatus('done')
      } catch (err) {
        if (err instanceof WebExportAbortedError || abortRef.current) {
          setExportStatus('idle')
          return
        }
        const message = err instanceof Error ? err.message : String(err)
        setExportError(message)
        setExportStatus('error')
        appToast.error('Export failed', message, 'Export')
      } finally {
        webAbortRef.current = null
      }
      return
    }

    try {
      const filePath = await window.electronAPI?.showSaveDialog({
        title: `Export ${codecInfo.label}`,
        defaultPath: `${projectName}_${timeline.name}.${codecInfo.ext}`,
        filters: [
          { name: codecInfo.filterName, extensions: [codecInfo.ext] },
          { name: 'All Files', extensions: ['*'] },
        ],
      })

      if (!filePath) {
        setExportStatus('idle')
        return
      }

      // Build clip data for ffmpeg native export (video/image + audio clips)
      setExportFrameInfo('Starting ffmpeg...')

      const result = await window.electronAPI?.exportNative({
        clips: exportClips,
        outputPath: filePath,
        codec: settings.codec,
        width: settings.width,
        height: settings.height,
        fps: settings.fps,
        quality: settings.quality,
        letterbox: letterbox || undefined,
        subtitles: burnSubtitles && subtitleData.length > 0 ? subtitleData : undefined,
      })

      if (result && !result.success) {
        throw new Error(result.error)
      }

      setExportProgress(100)
      setExportPath(filePath)
      setExportFrameInfo('Export complete')
      setExportStatus('done')
    } catch (err) {
      setExportError(String(err))
      setExportStatus('error')
    }
  }, [burnSubtitles, exportClips, letterbox, projectName, settings, subtitleData, timeline, isWeb, clips, tracks, assets, proresRange, sectionRange, shotSections, proresProfile])

  const handleCancel = useCallback(async () => {
    abortRef.current = true
    if (isWeb) {
      webAbortRef.current?.abort()
    } else {
      window.electronAPI?.exportCancel({ sessionId: 'current' }).catch(() => {})
    }
    setExportStatus('idle')
  }, [isWeb])

  // ── AD-DOOR-3: the AD's door into THIS window. `start` sets the same pickers the director clicks, then
  // presses the same Export button once the new choices have rendered (the effect below) — never a copy of
  // the export. Every status change is posted so the AD can report progress and the saved file honestly.
  const [adPress, setAdPress] = useState<{ kind: 'video' | 'package'; n: number } | null>(null)
  const runnerFacts = useRef({ hasSubtitles, hasSection: !!sectionRange, clipCount: clips.length })
  runnerFacts.current = { hasSubtitles, hasSection: !!sectionRange, clipCount: clips.length }
  useEffect(() => {
    registerExportRunner({
      choices: () => ({
        codecs: (Object.keys(CODEC_INFO) as ExportCodec[]).map(id => ({ id, label: CODEC_INFO[id].label, ext: CODEC_INFO[id].ext })),
        resolutions: RESOLUTIONS.map(r => ({ ...r })),
        frameRates: [...FRAME_RATES],
        quality: { ...QUALITY_RANGE },
        proresProfiles: PRORES_PROFILES.map(p => ({ profile: p.profile, name: p.name })),
        proresRanges: PRORES_RANGES.map(r => ({ ...r })),
        ...runnerFacts.current,
      }),
      start: (pick: ExportPick) => {
        if (pick.kind === 'video') {
          const codec = (pick.codec ?? 'h264') as ExportCodec
          setSettings(prev => ({
            codec,
            width: pick.width ?? prev.width,
            height: pick.height ?? prev.height,
            fps: pick.fps ?? prev.fps,
            quality: pick.quality ?? (codec === 'prores' ? 3 : QUALITY_RANGE[codec]!.default),
          }))
          if (pick.proresProfile !== undefined) setProresProfile(pick.proresProfile)
          if (pick.proresRange !== undefined) setProresRange(pick.proresRange as ProResRange)
          if (pick.burnSubtitles !== undefined) setBurnSubtitles(pick.burnSubtitles)
        }
        setAdPress(p => ({ kind: pick.kind, n: (p?.n ?? 0) + 1 }))
      },
    })
    return () => registerExportRunner(null)
  }, [])
  useEffect(() => {
    if (!adPress) return
    setAdPress(null)
    void (adPress.kind === 'video' ? handleExportVideo() : handleExportPackage())
  }, [adPress, handleExportVideo, handleExportPackage])
  useEffect(() => {
    postExportStatus({ status: exportStatus, kind: exportType, progress: exportProgress, step: exportFrameInfo, error: exportError, savedAs: exportPath, at: Date.now() })
  }, [exportStatus, exportType, exportProgress, exportFrameInfo, exportError, exportPath])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={closeModal}>
      <div 
        className="bg-zinc-900 rounded-2xl border border-zinc-700/50 shadow-2xl w-full max-w-lg relative overflow-hidden max-h-[calc(100vh-2rem)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <h2 className="text-lg font-bold text-white">Export</h2>
          <button
            onClick={closeModal}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {/* Exporting state */}
          {exportStatus === 'exporting' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 text-blue-400 animate-spin" />
                <span className="text-sm text-zinc-300">
                  {exportType === 'package' ? 'Gathering the media + editing files...' : 'Rendering video...'}
                </span>
              </div>
              <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden">
                <div 
                  className="h-full bg-blue-500 rounded-full transition-all duration-300"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
              <div className="flex items-center justify-between">
                <p className="text-xs text-zinc-500">{exportProgress}% complete</p>
                {exportFrameInfo && <p className="text-xs text-zinc-500">{exportFrameInfo}</p>}
              </div>
              {exportType === 'video' && (
                <Button
                  variant="outline"
                  size="sm"
                  className="border-zinc-700 text-zinc-400"
                  onClick={handleCancel}
                >
                  Cancel
                </Button>
              )}
            </div>
          )}

          {/* Done state */}
          {exportStatus === 'done' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center">
                  <Check className="h-5 w-5 text-green-400" />
                </div>
                <div>
                  <p className="text-sm text-white font-medium">Export complete</p>
                  <p className="text-xs text-zinc-500 truncate max-w-[340px]">{exportPath}</p>
                  {exportFrameInfo && <p className="text-xs text-zinc-500">{exportFrameInfo}</p>}
                </div>
              </div>
              <div className="flex gap-2">
                {!isWeb && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-zinc-700 text-zinc-300"
                    onClick={() => {
                      if (exportPath) {
                        window.electronAPI?.openParentFolderOfFile({ filePath: exportPath })
                      }
                    }}
                  >
                    <FolderOpen className="h-4 w-4 mr-2" />
                    Show in Folder
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="border-zinc-700 text-zinc-300"
                  onClick={() => {
                    setExportStatus('idle')
                    setExportType(null)
                  }}
                >
                  Export Another
                </Button>
              </div>
            </div>
          )}

          {/* Error state */}
          {exportStatus === 'error' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-red-500/20 flex items-center justify-center">
                  <AlertCircle className="h-5 w-5 text-red-400" />
                </div>
                <div>
                  <p className="text-sm text-white font-medium">Export failed</p>
                  <p className="text-xs text-red-400 max-w-[340px] break-words">{exportError}</p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="border-zinc-700 text-zinc-300"
                onClick={() => {
                  setExportStatus('idle')
                  setExportType(null)
                }}
              >
                Try Again
              </Button>
            </div>
          )}

          {/* Idle state — settings */}
          {exportStatus === 'idle' && (
            <div className="space-y-5">
              {/* Package export (compact) */}
              <button
                onClick={handleExportPackage}
                className="w-full flex items-center gap-3 p-3 rounded-xl border border-zinc-700/50 bg-zinc-800/50 hover:bg-zinc-800 hover:border-zinc-600 transition-all group"
              >
                <div className="w-10 h-10 rounded-lg bg-zinc-700/50 flex items-center justify-center flex-shrink-0">
                  <Package className="h-5 w-5 text-zinc-300" />
                </div>
                <div className="flex-1 text-left">
                  <p className="text-sm font-semibold text-white">Package (zip: XML + media)</p>
                  <p className="text-[10px] text-zinc-500">Premiere XML + FCPXML + every clip, with real file names</p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <div className="w-6 h-6 rounded bg-zinc-700 flex items-center justify-center" title="DaVinci Resolve">
                    <span className="text-[8px] font-bold text-orange-400">DR</span>
                  </div>
                  <div className="w-6 h-6 rounded bg-zinc-700 flex items-center justify-center" title="Premiere Pro">
                    <span className="text-[8px] font-bold text-blue-400">Pr</span>
                  </div>
                  <Download className="h-4 w-4 text-zinc-500 group-hover:text-zinc-300 transition-colors ml-1" />
                </div>
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3">
                <div className="flex-1 h-px bg-zinc-800" />
                <span className="text-[10px] text-zinc-600 uppercase tracking-wider font-semibold">Video Export</span>
                <div className="flex-1 h-px bg-zinc-800" />
              </div>

              {/* Format selector */}
              <div>
                <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-2 block">Format</label>
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(CODEC_INFO) as ExportCodec[]).map(codec => {
                    const disabled = false
                    return (
                      <button
                        key={codec}
                        disabled={disabled}
                        onClick={() => !disabled && handleCodecChange(codec)}
                        title={disabled ? 'ProRes — desktop app only' : undefined}
                        className={`p-2.5 rounded-lg border text-center transition-all ${
                          disabled
                            ? 'border-zinc-800 bg-zinc-900 text-zinc-600 cursor-not-allowed opacity-60'
                            : settings.codec === codec
                              ? 'border-blue-500 bg-blue-500/10 text-white'
                              : 'border-zinc-700 bg-zinc-800/50 text-zinc-400 hover:border-zinc-600 hover:text-zinc-300'
                        }`}
                      >
                        <p className="text-xs font-semibold">{CODEC_INFO[codec].label.split(' / ')[0]}</p>
                        <p className="text-[9px] text-zinc-500 mt-0.5">{`.${CODEC_INFO[codec].ext}`}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Resolution & Frame rate row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1.5 block">Resolution</label>
                  <div className="relative">
                    <StSelect
                      value={`${settings.width}x${settings.height}`}
                      onChange={(e) => {
                        const [w, h] = e.target.value.split('x').map(Number)
                        setSettings(prev => ({ ...prev, width: w, height: h }))
                      }}
                      className="w-full"
                    >
                      {RESOLUTIONS.map(r => (
                        <option key={`${r.width}x${r.height}`} value={`${r.width}x${r.height}`}>
                          {r.label}
                        </option>
                      ))}
                    </StSelect>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1.5 block">Frame Rate</label>
                  <div className="relative">
                    <StSelect
                      value={settings.fps}
                      onChange={(e) => setSettings(prev => ({ ...prev, fps: parseInt(e.target.value) }))}
                      className="w-full"
                    >
                      {FRAME_RATES.map(fps => (
                        <option key={fps} value={fps}>{fps} fps</option>
                      ))}
                    </StSelect>
                  </div>
                </div>
              </div>

              {/* Quality */}
              <div>
                <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1.5 block">Quality</label>
                {settings.codec === 'h264' && (
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={QUALITY_RANGE.h264!.min}
                      max={QUALITY_RANGE.h264!.max}
                      step={1}
                      value={settings.quality}
                      onChange={(e) => setSettings(prev => ({ ...prev, quality: parseInt(e.target.value) }))}
                      className="flex-1 h-1.5 accent-blue-500 cursor-pointer"
                      // Note: lower CRF = higher quality (inverted display)
                    />
                    <span className="text-xs text-zinc-400 w-16 text-right">
                      {settings.quality <= 18 ? 'High' : settings.quality <= 23 ? 'Medium' : 'Low'}
                      <span className="text-zinc-600 ml-1">({settings.quality})</span>
                    </span>
                  </div>
                )}
                {settings.codec === 'prores' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      {PRORES_PROFILES.map(p => (
                        <button
                          key={p.profile}
                          onClick={() => setProresProfile(p.profile)}
                          className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
                            proresProfile === p.profile
                              ? 'bg-blue-500/20 border border-blue-500 text-blue-300'
                              : 'bg-zinc-800 border border-zinc-700 text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-zinc-500">
                      {proresProfile >= 4 ? 'yuva444p10le (carries alpha)' : 'yuv422p10le'}
                    </p>
                  </div>
                )}
                {settings.codec === 'vp9' && (
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={QUALITY_RANGE.vp9!.min}
                      max={QUALITY_RANGE.vp9!.max}
                      step={1}
                      value={settings.quality}
                      onChange={(e) => setSettings(prev => ({ ...prev, quality: parseInt(e.target.value) }))}
                      className="flex-1 h-1.5 accent-blue-500 cursor-pointer"
                    />
                    <span className="text-xs text-zinc-400 w-20 text-right">
                      {settings.quality} Mbps
                    </span>
                  </div>
                )}
              </div>

              {/* ProRes-only: Range + size estimate + honest note */}
              {settings.codec === 'prores' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1.5 block">Range</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {PRORES_RANGES.map(({ id, label }) => ({ value: id, label })).map(opt => (
                        <button
                          key={opt.value}
                          onClick={() => setProresRange(opt.value)}
                          className={`py-1.5 px-2 rounded-md text-xs font-medium transition-all ${
                            proresRange === opt.value
                              ? 'bg-blue-500/20 border border-blue-500 text-blue-300'
                              : 'bg-zinc-800 border border-zinc-700 text-zinc-400 hover:border-zinc-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {proresRange === 'section' && !sectionRange && (
                      <p className="text-[10px] text-amber-400 mt-1.5">Set an in/out range on the timeline first.</p>
                    )}
                    {proresRange === 'perShot' && shotSections.length === 0 && (
                      <p className="text-[10px] text-amber-400 mt-1.5">No shots on the timeline to export.</p>
                    )}
                  </div>
                  <p className="text-[10px] text-zinc-500">
                    Estimated size: <span className="text-zinc-300">{formatBytesHuman(proresEstimateBytes)}</span>
                    {' '}(ProRes 4444 runs ≈ 1–2.5 GB/min at 1080p; over-budget exports split by section automatically).
                  </p>
                  <p className="text-[10px] text-zinc-500 italic">{PRORES_HONEST_NOTE}</p>
                </div>
              )}
              {hasSubtitles && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-px bg-zinc-800" />
                    <span className="text-[10px] text-zinc-600 uppercase tracking-wider font-semibold">Options</span>
                    <div className="flex-1 h-px bg-zinc-800" />
                  </div>
                  <label className="flex items-center gap-2.5 cursor-pointer group">
                    <input
                      type="checkbox"
                      checked={burnSubtitles}
                      onChange={(e) => setBurnSubtitles(e.target.checked)}
                      className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 accent-blue-500 cursor-pointer"
                    />
                    <span className="text-xs text-zinc-300 group-hover:text-white transition-colors">Burn-in subtitles</span>
                  </label>
                </div>
              )}

              {/* Export button */}
              <button
                onClick={handleExportVideo}
                disabled={clips.length === 0}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <Film className="h-4 w-4" />
                Export Video
              </button>

              {clips.length === 0 && (
                <p className="text-xs text-zinc-500 text-center">Add clips to the timeline to export.</p>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
