import { memo, useLayoutEffect, useRef } from 'react'
import { shortPath, stepFailed, type DigestStep, type FileChange, type FilePatch } from '../../state/headlessSummary'

export function openFile(path: string, cwd: string | null) {
  void import('../../lib/openInEditor').then(m => m.openInEditor({ path }, { cwd })).catch(() => { /* no editor available */ })
}

function editState(step: DigestStep, alive: boolean) {
  if (!step.result) return alive ? 'in progress' : 'no result'
  return stepFailed(step) ? 'failed' : 'applied'
}

function Delta({ patches }: { patches: FilePatch[] }) {
  if (!patches.length || patches.some(p => !p.lines.length || p.shortened)) return null
  const added = patches.reduce((total, p) => total + p.added, 0)
  const removed = patches.reduce((total, p) => total + p.removed, 0)
  if (!added && !removed) return null
  return <span className="bs-hw-delta"><span>+{added}</span> <span>−{removed}</span></span>
}

interface Props { files: FileChange[]; alive: boolean; cwd: string | null }

export function FileList({ files, alive, cwd, onSelect }: Props & { onSelect: (path: string) => void }) {
  if (!files.length) return null
  return (
    <section className="bs-hw-files">
      <h3>Changed files</h3>
      {files.map(({ path, edits }) => {
        const applied = edits.filter(({ step }) => editState(step, alive) === 'applied')
        const failed = edits.some(({ step }) => stepFailed(step))
        const pending = edits.find(({ step }) => !step.result)
        return (
          <button key={path} type="button" className="bs-hw-filechip"
            title={path ? `Show changes to ${path}. Cmd+click to open in your editor` : 'Show changes'}
            onClick={e => path && (e.metaKey || e.ctrlKey) ? openFile(path, cwd) : onSelect(path)}>
            <span className="codicon codicon-diff" aria-hidden />
            <code>{path ? shortPath(path, Infinity, cwd) : 'Unknown file'}</code>
            <span className="bs-hw-meta">
              {failed && <span className="bs-hw-error">failed</span>}
              {pending && <span><span>{pending.step.event.label || 'Edit'}</span> {alive ? 'in progress' : 'without result'}</span>}
              {edits.some(e => e.patch.shortened) && <span>patch shortened</span>}
              <Delta patches={applied.map(e => e.patch)} />
            </span>
            <span className="codicon codicon-chevron-right" aria-hidden />
          </button>
        )
      })}
    </section>
  )
}

const Diff = memo(function Diff({ patch }: { patch: FilePatch }) {
  const numbered = patch.lines.some(line => line.before != null || line.after != null)
  if (!patch.lines.length) return <p>No patch reported.</p>
  return (
    <pre className="bs-hw-diff" data-testid="headless-diff" tabIndex={0} aria-label={`Patch for ${patch.path || 'unknown file'}`}>
      <code>{patch.lines.map((line, i) => (
        <span key={i} className={`bs-hw-line bs-hw-line--${line.kind}`}>
          {numbered && <><span className="bs-hw-num">{line.before}</span><span className="bs-hw-num">{line.after}</span></>}
          <span className="bs-hw-sign">{line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}</span>
          <span>{line.text}</span>
        </span>
      ))}</code>
    </pre>
  )
})

export function Changes({ files, alive, cwd, selected }: Props & { selected: string | null }) {
  const target = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    target.current?.focus({ preventScroll: true })
    target.current?.scrollIntoView?.({ block: 'start' })
  }, [selected])
  if (!files.length) return <p>No file edits reported.</p>
  return (
    <div className="bs-hw-changes">
      {files.map(({ path, edits }) => (
        <section key={path} ref={path === selected ? target : null} tabIndex={-1}>
          <h3><code>{path ? shortPath(path, Infinity, cwd) : 'Unknown file'}</code></h3>
          {edits.map(({ step, patch }, i) => (
            <div key={`${step.key}-${i}`}>
              <div className="bs-hw-meta">
                <span>{step.event.label || 'Edit'}</span>
                <span className={stepFailed(step) ? 'bs-hw-error' : ''}>{editState(step, alive)}</span>
                {patch.shortened && <span>patch shortened</span>}
                <Delta patches={[patch]} />
              </div>
              <Diff patch={patch} />
              {stepFailed(step) && step.result?.text && <pre className="bs-hw-output">{step.result.text}</pre>}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

export function Failures({ failures }: { failures: DigestStep[] }) {
  if (!failures.length) return null
  return (
    <section className="bs-hw-failures">
      <h3>{failures.length} failed {failures.length === 1 ? 'step' : 'steps'}</h3>
      {failures.map(({ event, info, result, key }) => (
        <div key={key}>
          <strong>{event.label || 'Tool'}</strong> <code>{info.target}</code>
          {result?.exitCode != null && <span className="bs-hw-error"> · exit {result.exitCode}</span>}
          {result?.text && <pre className="bs-hw-output">{result.text.trimEnd().split('\n').slice(-6).join('\n')}</pre>}
        </div>
      ))}
    </section>
  )
}
