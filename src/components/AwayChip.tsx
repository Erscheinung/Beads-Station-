// "Away" in the top bar (0.2.9): shown only while a Phone setting is on and the
// Mac is locked or idle, so it is clear why the phone is being alerted.

import { openSettings } from '../state/settings'
import { useAway } from '../state/presence'

export function AwayChip() {
  if (!useAway()) return null
  return (
    <button type="button" className="bs-away-chip" data-testid="topbar-away"
      title="This Mac is locked or idle, so alerts can go to your phone. Open the Phone settings."
      onClick={() => openSettings('Notifications', 'phone')}>
      <span className="codicon codicon-device-mobile" aria-hidden /> Away
    </button>
  )
}
