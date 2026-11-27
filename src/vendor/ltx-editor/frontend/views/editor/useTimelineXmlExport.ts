import { useCallback } from 'react'
import { selectActiveTimeline, selectAssets, selectClips } from './editor-selectors'
import { useEditorStore } from './editor-store'
import { useProjectStore } from '@/stores/project-store'
import { exportEditPackage, type EditPackageResult } from '@/components/vpb/ltx/edit-package'

/** H-RUN-52: File → Export FCP7 XML… now makes THE Premiere / DaVinci package (edit-package.ts) — the SAME
 *  function as the Export window's Package button and the AD's exportTimeline: a zip with Premiere XML + FCPXML +
 *  every media file (real names, ./media/… paths, frames at the project rate). Errors throw (the caller says so). */
export function useTimelineXmlExport() {
  const activeTimeline = useEditorStore(selectActiveTimeline)
  const clips = useEditorStore(selectClips)
  const assets = useEditorStore(selectAssets)

  const handleExportTimelineXml = useCallback(async (opts?: { fps?: number; width?: number; height?: number }): Promise<EditPackageResult> => {
    const timeline = activeTimeline
    if (!timeline) throw new Error('There is no timeline open to export.')
    const project = useProjectStore.getState().project
    return exportEditPackage({
      projectId: project?.id ?? '',
      projectName: project?.name ?? 'StoryTown',
      timelineName: timeline.name,
      clips,
      tracks: timeline.tracks,
      assets,
      ...opts,
    })
  }, [activeTimeline, assets, clips])

  return {
    handleExportTimelineXml,
  }
}
