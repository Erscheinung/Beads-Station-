import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useBdLiveContext } from '../../../lib/BdLiveProvider'
import type { ArtifactRevision } from '../artifacts'
import { fileChanges, type FileChange } from '../sessionChanges'
import { listTranscripts, type TranscriptSummary } from '../transcripts'

interface DeskData {
  summaries: TranscriptSummary[]
  changes: FileChange[]
  now: number
  historyError: boolean
  previewError: boolean
}

export function useDeskData(path: string, hasGit: boolean) {
  const [data, setData] = useState<DeskData | null>(null)
  const [branch, setBranch] = useState('')
  const invalidate = useRef(() => {})
  useBdLiveContext(path, () => invalidate.current())

  useEffect(() => {
    let active = true
    let reading = false
    let dirty = true
    let lastRead = 0
    let checkedBranch = false

    const read = async () => {
      if (!active || reading || document.hidden || !dirty) return
      reading = true
      dirty = false
      lastRead = Date.now()
      if (hasGit && !checkedBranch) {
        checkedBranch = true
        void invoke<string>('bd_git_branch', { repoPath: path }).then(value => {
          if (active && value && value !== '(no-git)' && value !== '(unknown)') setBranch(value)
        }).catch(() => {})
      }
      const [history, preview] = await Promise.allSettled([
        listTranscripts(path),
        invoke<ArtifactRevision | null>('artifact_preview', { workspacePath: path }),
      ])
      if (!active) return
      reading = false
      if (dirty || document.hidden) { dirty = true; void read(); return }
      const revision = preview.status === 'fulfilled' ? preview.value : null
      // Outside git the native capture walks the folder and marks every file added.
      const workingTree = hasGit || revision?.sourceRevision || revision?.diff
      setData({
        summaries: history.status === 'fulfilled'
          ? history.value.filter(item => !item.parentId).sort((a, b) => b.modifiedMs - a.modifiedMs) : [],
        changes: revision && workingTree ? fileChanges(revision) : [],
        now: Date.now(),
        historyError: history.status === 'rejected',
        previewError: hasGit && preview.status === 'rejected',
      })
    }
    invalidate.current = () => { dirty = true; void read() }
    const onFocus = () => {
      if (document.hidden) return
      if (Date.now() - lastRead > 30_000) dirty = true
      void read()
    }
    // Let a StrictMode rehearsal unmount before starting native reads.
    queueMicrotask(read)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [path, hasGit])

  return { data, branch }
}
