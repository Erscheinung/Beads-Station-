// Settings → Notifications → Phone (0.2.9). Two opt-in switches and the few
// options they share. Every row's title is also listed in settingsChanged.ts.

import { useEffect, useRef, useState } from 'react'
import { PHONE_IDLE_MINUTES, PHONE_REMINDER_DELAYS, clampIdleMinutes, setNotificationPreferences, useNotificationPreferences } from '../state/notificationPreferences'
import { sendTestReminder, setPhoneReminders, useReminderNotice } from '../state/phoneReminders'
import { isMacPlatform } from '../state/presence'
import { REMOTE_CONTROL_MESSAGE, checkRemoteControl, commandWord, useRemoteControl } from '../state/remoteControl'
import { agentLaunchCommand, useSessionPreferences } from '../state/sessionPreferences'
import { consumeSettingsAnchor } from '../state/settings'

const delayLabel = (seconds: number) => seconds < 60 ? `${seconds} seconds` : seconds === 60 ? '1 minute' : `${seconds / 60} minutes`

export function PhoneSettings({ showRow }: { showRow: (text: string) => boolean }) {
  const preferences = useNotificationPreferences()
  const notice = useReminderNotice()
  const [asking, setAsking] = useState(false)
  const mac = isMacPlatform()
  const heading = useRef<HTMLHeadingElement>(null)
  // The Away chip opens Settings here. The dialog is shown after this effect, so wait a frame.
  useEffect(() => {
    if (consumeSettingsAnchor('phone')) requestAnimationFrame(() => heading.current?.scrollIntoView({ block: 'start' }))
  }, [])

  const rows = {
    claude: showRow('Claude on my phone Remote Control iphone push approve permission'),
    reminders: mac && showRow('Apple Reminders alerts experimental phone iphone icloud codex gemini long commands test'),
    delay: mac && showRow('Wait before a reminder phone delay minutes'),
    idle: mac && showRow('Count me as away after phone idle lock presence minutes'),
  }
  if (!Object.values(rows).some(Boolean)) return null
  const anyOn = preferences.phoneClaude || preferences.phoneReminders

  return <>
    <h4 ref={heading} data-testid="phone-settings">Phone</h4>
    {rows.claude && <>
      <label className="bs-settings__row"><span>Claude on my phone (Remote Control)<small>Claude sessions you start or resume here can be followed and approved in the Claude app. Claude sends the alerts; Beads Station runs no server and approves nothing. Sessions already running, and <code>claude</code> you type yourself, are not changed.</small></span>
        <input aria-label="Claude on my phone" type="checkbox" checked={preferences.phoneClaude} onChange={event => setNotificationPreferences({ phoneClaude: event.target.checked })} /></label>
      {preferences.phoneClaude && <ClaudeSetup mac={mac} />}
    </>}
    {rows.reminders && <>
      <label className="bs-settings__row"><span>Apple Reminders alerts (Experimental)<small>For Codex, Gemini and long commands{preferences.phoneClaude ? '' : ', and Claude while the switch above is off'}. While you are away, a waiting pane adds a reminder to a “Beads Station” list, and iCloud alerts your iPhone. It names the workspace and who is waiting, never the command or its output. Completing it approves nothing. macOS asks for permission when you turn this on.{preferences.enabled ? '' : ' Needs Pane notifications, above.'}</small></span>
        <input aria-label="Apple Reminders alerts" type="checkbox" disabled={asking || (!preferences.enabled && !preferences.phoneReminders)} checked={preferences.phoneReminders}
          onChange={event => { setAsking(true); void setPhoneReminders(event.target.checked).finally(() => setAsking(false)) }} /></label>
      {asking && <p className="bs-settings__note">Waiting for Reminders. macOS may be asking you for permission.</p>}
      {notice && <p className="bs-settings__note" role="status" data-tone={notice.tone}>{notice.text}</p>}
      {preferences.phoneReminders && <div className="bs-settings__phone-help">
        <p>Your iPhone needs Reminders turned on in iCloud, with the same Apple Account. iCloud can be slow: an alert may take a minute or more, and the Mac has to stay awake.</p>
        <button type="button" onClick={() => void sendTestReminder()}>Send a test alert</button>
      </div>}
    </>}
    {rows.delay && <label className="bs-settings__row"><span>Wait before a reminder<small>How long a pane waits for you before it gets one.</small></span>
      <select aria-label="Wait before a reminder" disabled={!preferences.phoneReminders} value={preferences.phoneReminderDelaySeconds} onChange={event => setNotificationPreferences({ phoneReminderDelaySeconds: Number(event.target.value) })}>
        {PHONE_REMINDER_DELAYS.map(seconds => <option key={seconds} value={seconds}>{delayLabel(seconds)}</option>)}
      </select></label>}
    {rows.idle && <label className="bs-settings__row"><span>Count me as away after<small>Minutes without a key or mouse movement. Locking the screen counts at once. While you are here, Claude's permission and question alerts stay off your phone.</small></span>
      <input aria-label="Minutes before I count as away" type="number" min={PHONE_IDLE_MINUTES.min} max={PHONE_IDLE_MINUTES.max} disabled={!anyOn} value={preferences.phoneIdleMinutes}
        onChange={event => { if (event.target.value) setNotificationPreferences({ phoneIdleMinutes: clampIdleMinutes(Number(event.target.value)) }) }} /></label>}
  </>
}

/** Shown under the switch: is this Claude Code able to, and what is left to do on the phone. */
function ClaudeSetup({ mac }: { mac: boolean }) {
  const remote = useRemoteControl()
  useSessionPreferences()
  // The command was changed under Sessions since the last check.
  const status = remote.command === commandWord(agentLaunchCommand('claude')) ? remote.status : 'unchecked'
  return <div className="bs-settings__phone-help">
    <p role="status" data-testid="remote-control-status" data-status={status}>{REMOTE_CONTROL_MESSAGE[status]}{remote.version && status !== 'unchecked' ? ` (Claude Code ${remote.version})` : ''}{' '}
      <button type="button" disabled={status === 'checking'} onClick={() => void checkRemoteControl()}>Check again</button></p>
    <ol>
      <li>Install the Claude app on your phone and sign in with the same account as Claude Code.</li>
      <li>Start Claude here. The first time, accept its Remote Control question.</li>
      <li>In Claude, open <code>/config</code> and turn on <strong>Push when actions required</strong>.</li>
    </ol>
    <p>{mac ? 'Alerts stay quiet while you are at this Mac. That works in panes opened after you turned this on.' : 'Staying quiet while you are at the computer works on macOS only for now, so your phone gets every alert.'}</p>
  </div>
}
