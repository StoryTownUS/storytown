import { useCallback, useRef } from 'react'
import type { Asset } from '../../types/project-model'
import { addGenericAssetToProject, addVisualAssetToProject } from '../../lib/asset-copy'
import { pathToFileUrl } from '../../lib/file-url'
import { useEditorActions, useEditorGetState } from './editor-store'
import { selectActiveTimeline } from './editor-selectors'
// Story Town (edit-first, 2026-10-16): on the web, imported footage stays on the user's drive —
// linked (File System Access handle), never uploaded. See src/lib/local-footage.ts.
import { localLinksSupported, pickLocalFiles, makeThumbnail, mediaSize, saveThumbnail } from '@/lib/local-footage'
import { rememberAssetLocal } from '@/components/vpb/ltx/ltx-persist'
import { toast as sonner } from 'sonner'

interface UseEditorMediaImportParams {
  currentProjectId: string | null
}

const isElectron = () => typeof window !== 'undefined' && typeof window.electronAPI?.getPathForFile === 'function'
  && !!(window.electronAPI as unknown as { addVisualAssetToProject?: unknown }).addVisualAssetToProject
  && (window as unknown as { __ltxRealElectron?: boolean }).__ltxRealElectron === true

export function useEditorMediaImport(params: UseEditorMediaImportParams) {
  const { currentProjectId } = params
  const { addAssetToEditor, insertAssetsToTimeline } = useEditorActions()
  const getState = useEditorGetState()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const getMediaDuration = useCallback((url: string, isAudio = false): Promise<number> => {
    return new Promise((resolve) => {
      const media = document.createElement(isAudio ? 'audio' : 'video')
      media.src = url
      media.onloadedmetadata = () => resolve(media.duration)
      media.onerror = () => resolve(5)
    })
  }, [])

  /** Story Town: in Muybridge the Bin panel is hidden, so imports land ON the timeline, at the end —
   *  pictures/video on V1, sound on the first audio track (each after what's already there). */
  const placeOnTimeline = useCallback((assets: Asset[]) => {
    const visuals = assets.filter(a => a.type !== 'audio')
    const sounds = assets.filter(a => a.type === 'audio')
    if (visuals.length) insertAssetsToTimeline({ assets: visuals, trackIndex: 0 })
    if (sounds.length) {
      const tl = selectActiveTimeline(getState())
      const audioIdx = tl ? tl.tracks.findIndex(t => t.kind === 'audio' && !t.locked) : -1
      const trackIndex = audioIdx >= 0 ? audioIdx : 0
      const end = tl ? tl.clips.filter(c => c.trackIndex === trackIndex).reduce((m, c) => Math.max(m, c.startTime + c.duration), 0) : 0
      insertAssetsToTimeline({ assets: sounds, trackIndex, startTime: end })
    }
  }, [insertAssetsToTimeline, getState])

  /** Web: link each picked file (no upload), make a small preview, add it to the Bin. */
  const importLinked = useCallback(async () => {
    if (!currentProjectId) return
    const toast = (msg: string, kind: 'success' | 'error') => (kind === 'error' ? sonner.error(msg) : sonner.success(msg))
    let picked: Awaited<ReturnType<typeof pickLocalFiles>>
    try {
      picked = await pickLocalFiles()
    } catch (err) {
      toast(`Couldn't open your files: ${err instanceof Error ? err.message : String(err)}`, 'error')
      return
    }
    const imported: Asset[] = []
    for (const { id, file } of picked) {
      const isVideo = file.type.startsWith('video/')
      const isAudio = file.type.startsWith('audio/')
      const isImage = file.type.startsWith('image/')
      if (!isVideo && !isAudio && !isImage) { toast(`${file.name}: not a picture, sound or video — skipped.`, 'error'); continue }
      const [{ width, height, duration }, thumb] = await Promise.all([
        mediaSize(file),
        isAudio ? Promise.resolve(null) : makeThumbnail(file),
      ])
      const thumbKey = await saveThumbnail(currentProjectId, id, thumb)
      const thumbUrl = thumb ? URL.createObjectURL(thumb) : undefined
      const assetId = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
      rememberAssetLocal(assetId, id, thumbKey)
      const asset: Asset = {
        id: assetId,
        type: isVideo ? 'video' : isAudio ? 'audio' : 'image',
        // playable now; the saver stores it as local:<id> (never this blob: URL)
        path: URL.createObjectURL(file),
        bigThumbnailPath: thumbUrl,
        smallThumbnailPath: thumbUrl,
        width,
        height,
        prompt: `Imported: ${file.name}`,
        resolution: width && height ? `${width}x${height}` : 'imported',
        duration: isImage ? 5 : (duration ?? 5),
        createdAt: Date.now(),
      }
      addAssetToEditor(asset)
      imported.push(asset)
    }
    placeOnTimeline(imported)
    const added = imported.length
    if (added) toast(`${added} file${added === 1 ? '' : 's'} linked from your computer — nothing was uploaded.`, 'success')
  }, [addAssetToEditor, currentProjectId, placeOnTimeline])

  const handleImportFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || !currentProjectId) return

    const imported: Asset[] = []
    for (const file of Array.from(files)) {
      const isVideo = file.type.startsWith('video/')
      const isAudio = file.type.startsWith('audio/')
      const isImage = file.type.startsWith('image/')
      if (!isVideo && !isAudio && !isImage) continue

      const electronFilePath = isElectron() ? window.electronAPI?.getPathForFile(file) : undefined
      let persistentPath = electronFilePath || URL.createObjectURL(file)
      let bigThumbnailPath: string | undefined
      let smallThumbnailPath: string | undefined
      let width: number | undefined
      let height: number | undefined

      let duration = 5
      if (isVideo || isAudio) {
        const mediaUrl = electronFilePath ? pathToFileUrl(electronFilePath) : persistentPath
        duration = await getMediaDuration(mediaUrl, isAudio)
      }

      if (electronFilePath) {
        if (isVideo || isImage) {
          const copied = await addVisualAssetToProject(electronFilePath, currentProjectId, isVideo ? 'video' : 'image')
          if (!copied) continue
          persistentPath = copied.path
          bigThumbnailPath = copied.bigThumbnailPath
          smallThumbnailPath = copied.smallThumbnailPath
          width = copied.width
          height = copied.height
        } else if (isAudio) {
          const copied = await addGenericAssetToProject(electronFilePath, currentProjectId)
          if (copied?.path) persistentPath = copied.path
        }
      } else if (!isAudio) {
        // Web without file links (Safari / Firefox): at least show a preview.
        const thumb = await makeThumbnail(file)
        if (thumb) { bigThumbnailPath = smallThumbnailPath = URL.createObjectURL(thumb) }
      }

      const asset: Asset = {
        id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
        type: isVideo ? 'video' : isAudio ? 'audio' : 'image',
        path: persistentPath,
        bigThumbnailPath,
        smallThumbnailPath,
        width,
        height,
        prompt: `Imported: ${file.name}`,
        resolution: 'imported',
        duration,
        createdAt: Date.now(),
      }
      addAssetToEditor(asset)
      imported.push(asset)
    }
    if (!isElectron()) placeOnTimeline(imported)

    if (!electronFileSupport() && !localLinksSupported()) {
      // Loud, not silent: this browser can't keep a link to the file.
      sonner.error("This browser can't keep a link to files on your computer, so these clips last until you reload. Use Chrome, Edge or Chromium to keep them.")
    }

    e.target.value = ''
    if (fileInputRef.current && fileInputRef.current !== e.target) {
      fileInputRef.current.value = ''
    }
  }, [addAssetToEditor, currentProjectId, getMediaDuration, placeOnTimeline])

  /** What "Import Media…" does: linked import where the browser supports it, the old input otherwise. */
  const openImport = useCallback(() => {
    if (!isElectron() && localLinksSupported()) { void importLinked(); return }
    fileInputRef.current?.click()
  }, [importLinked])

  return {
    fileInputRef,
    handleImportFile,
    openImport,
  }
}

function electronFileSupport(): boolean { return isElectron() }
