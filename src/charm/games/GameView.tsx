import { useLayoutEffect, useRef, useState } from 'react'
import type { CatCoat } from '../../state/charmPreferences'
import type { GameName } from './engine'
import { startStage, type Card } from './stage'

export default function GameView({ name, coat, close }: { name: GameName; coat: CatCoat; close: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const [card, setCard] = useState<Card | null>(null)
  useLayoutEffect(() => startStage(root.current!, name, coat, setCard, close), [name, coat, close])
  const run = name === 'Cat Run'
  return <div className="bs-game" ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={name} aria-describedby="game-hint">
    <canvas aria-hidden data-testid="charm-game" />
    <div className="bs-game-hud">
      <strong>{name}</strong>
      <span>Score <b data-score /></span>
      <span>Best <b data-best /></span>
      <span>Lives <b data-lives /></span>
      <span><b data-left /> {run ? 's' : 'left'}</span>
      {!card && <button type="button" onClick={close}>Esc to stop</button>}
    </div>
    <div className="bs-game-hint" id="game-hint">{run
      ? 'Space to jump twice · Hold to climb · Down to drop'
      : 'Click to drop · Click either side to nudge · Or use arrows and Space'}</div>
    {card && <div className="bs-game-card bs-game-pause">
      <span role="status">{card.title}</span>
      {card.detail && <strong>{card.detail}</strong>}
      <div className="bs-game-actions">
        <button type="button" onClick={card.primary}>{card.action}</button>
        {card.resume && <button type="button" onClick={card.resume}>Keep playing</button>}
        <button type="button" onClick={close}>Close (Esc)</button>
      </div>
    </div>}
  </div>
}
