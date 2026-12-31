import { useMemo } from 'react'
import './Leader.css'
import { useVim } from '../state/vim'
import { leaderLayer, leaderTrail, type LeaderNode } from '../state/leaderTree'

/**
 * The leader menu, along the bottom so it never covers the line you are
 * reading. It fades in after a moment: a chord you already know runs without
 * the sheet appearing. Drawing only; useVimNav owns the keys.
 */
export function WhichKey() {
  const { leaderActive, leaderPath } = useVim()
  const groups = useMemo(() => {
    if (!leaderActive) return []
    const byGroup = new Map<string, LeaderNode[]>()
    for (const node of leaderLayer(leaderPath)) byGroup.set(node.group, [...byGroup.get(node.group) ?? [], node])
    return [...byGroup]
  }, [leaderActive, leaderPath])
  if (!leaderActive) return null
  const trail = leaderTrail(leaderPath)
  // "Mark this pane": any letter will do, so there is nothing to list.
  const anyLetter = leaderPath.length === 1 && leaderPath[0] === 'm'

  return (
    <div className="bs-leader" role="dialog" aria-label="Leader key menu" key={leaderPath.join(' ') || 'root'} data-root={leaderPath.length === 0 || undefined}>
      <div className="bs-leader__head">
        <span><span className="bs-leader__title">Leader</span>{trail.length > 0 && <span className="bs-leader__trail">{trail.map(label => <span key={label}> <i aria-hidden>/</i> <b>{label}</b></span>)}</span>}</span>
        <span className="bs-leader__nav">{leaderPath.length > 0 && <><kbd>Backspace</kbd><span className="bs-leader__nav-label">back</span></>}<kbd>Esc</kbd><span className="bs-leader__nav-label">close</span></span>
      </div>
      {anyLetter
        ? <p className="bs-leader__any">Type any letter to remember this pane. <kbd>'</kbd> then the letter brings you back, from any workspace.</p>
        : <div className="bs-leader__groups">
          {groups.map(([title, nodes]) => <section key={title} aria-label={title}>
            <h3>{title}</h3>
            {nodes.map(node => <div className="bs-leader__row" key={node.key}>
              <kbd>{node.key}</kbd><span className="bs-leader__label">{node.label}</span>{node.children && <span className="bs-leader__arrow codicon codicon-chevron-right" aria-hidden />}
            </div>)}
          </section>)}
        </div>}
    </div>
  )
}
