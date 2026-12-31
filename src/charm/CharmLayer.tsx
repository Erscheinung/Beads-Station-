import { lazy, Suspense, useCallback, useState } from 'react'
import './charm.css'
import { useCharmPreferences, charmEnabled } from '../state/charmPreferences'
import { CatLayer } from './CatLayer'
import { IdleLayer } from './IdleLayer'
import { GameChooser } from './CatMenu'
import type { CharmRequest } from './CharmHost'
import type { GameName } from './games/engine'

const GameView = lazy(() => import('./games/GameView'))

export default function CharmLayer({ request, dismiss }: { request: CharmRequest | null; dismiss: () => void }) {
  const prefs = useCharmPreferences()
  const [game, setGame] = useState<GameName | null>(null)
  const close = useCallback(() => { setGame(null); dismiss() }, [dismiss])
  const play = setGame
  const scene = request?.kind === 'scene' ? request : undefined
  return <>
    {charmEnabled('cat', prefs) && <CatLayer coat={prefs.coat} hidden={!!game} play={play} />}
    {!game && request?.kind !== 'games' && (scene || charmEnabled('idle', prefs)) &&
      <IdleLayer key={scene ? 'manual' : 'auto'} minutes={prefs.idleMinutes} choice={prefs.scene} area={prefs.idleArea}
        request={scene} dismiss={scene ? dismiss : undefined} />}
    {!game && request?.kind === 'games' && <GameChooser play={play} close={dismiss} />}
    {game && <Suspense fallback={<GameChooser loading play={play} close={close} />}>
      <GameView name={game} coat={prefs.coat} close={close} />
    </Suspense>}
  </>
}
