// Live usage of the agent session running in a pane: context use, its size
// and subagents, from the CLI's status line and its own session file
// (src/state/paneUsage.ts). It starts nothing and needs no tokens. Hidden
// while nothing is known.

import { usePaneUsage, usageChipText } from '../state/paneUsage'
import { openUsageCard } from '../state/usageCard'
import { usageHover } from './UsageCard'

export function SessionUsageChip({ paneId }: { paneId: string }) {
  const usage = usePaneUsage(paneId)
  const text = usageChipText(usage)
  if (!usage || !text) return null
  return <button type="button" className="bs-session-usage" data-testid="session-usage" data-usage-provider={usage.provider} aria-label={`${text}. Show usage`}
    {...usageHover(usage.provider, paneId)}
    onClick={event => openUsageCard(usage.provider, event.currentTarget, { paneId, pinned: true })}>{text}</button>
}
