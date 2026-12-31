import './charm.css'
import { useCharmPreferences, charmEnabled } from '../state/charmPreferences'
import { CatLayer } from './CatLayer'
import { IdleLayer } from './IdleLayer'

export default function CharmLayer() {
  const prefs = useCharmPreferences()
  return <>
    {charmEnabled('cat', prefs) && <CatLayer coat={prefs.coat} />}
    {charmEnabled('idle', prefs) && <IdleLayer minutes={prefs.idleMinutes} choice={prefs.scene} area={prefs.idleArea} />}
  </>
}
