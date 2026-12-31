import './Leader.css'
import { useKeyMode, useKeyNotice } from '../state/keyModes'

/** What the open key mode draws over the panes: letters, matches, or a one-line reminder. */
export function KeyModes() {
  const mode = useKeyMode()
  const notice = useKeyNotice()
  return <>
    {mode?.kind === 'panes' && <div className="bs-keymode" data-testid="pane-hints">
      {mode.hints.map(hint => <div key={hint.paneId} className="bs-keymode__pane" style={{ left: hint.left, top: hint.top, width: hint.width, height: hint.height }}><kbd>{hint.label}</kbd></div>)}
      <p className="bs-keymode__bar">Press a letter to go there. With <kbd>Shift</kbd>, swap places with it.</p>
    </div>}
    {mode?.kind === 'select' && <div className="bs-keymode" data-testid="quick-select">
      {mode.hints.filter(hint => hint.label.startsWith(mode.typed)).map(hint => <div key={hint.label} className="bs-keymode__token" style={{ left: hint.left, top: hint.top, width: hint.width, height: hint.height }}>
        <kbd>{hint.label.slice(mode.typed.length)}</kbd>
      </div>)}
      <p className="bs-keymode__bar">Press a letter to copy. With <kbd>Shift</kbd>, open it.</p>
    </div>}
    {mode?.kind === 'resize' && <p className="bs-keymode__bar bs-keymode__bar--alone" data-testid="resize-mode"><b>Resize</b> <kbd>h</kbd> <kbd>j</kbd> <kbd>k</kbd> <kbd>l</kbd> move the edge, <kbd>=</kbd> makes panes equal, <kbd>Esc</kbd> when done</p>}
    {mode?.kind === 'recipes' && <div className="bs-leader" role="dialog" aria-label="Run a recipe">
      <div className="bs-leader__head"><span>Leader <i aria-hidden>/</i> <b>Recipes</b></span><span className="bs-leader__hint"><kbd>Esc</kbd> close</span></div>
      <div className="bs-leader__groups"><section aria-label="Recipes">{mode.items.map(item => <div className="bs-leader__row" key={item.id}><kbd>{item.label}</kbd><span>{item.name}</span></div>)}</section></div>
    </div>}
    <div className="bs-keymode__notice" role="status" data-shown={notice ? true : undefined}>{notice}</div>
  </>
}
