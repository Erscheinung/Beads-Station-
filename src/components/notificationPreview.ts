// The last lines of a pane worth reading in the inbox: agent CLIs end their
// screen with a prompt box and hints, which say nothing about the question.
const CHROME = /shift\+tab|for shortcuts|esc to|ctrl\+|auto-accept|bypass permissions|^\s*(ctx|context)\b|tokens?\s*$/i

export function screenPreview(text: string, lines = 3): string[] {
  const kept: string[] = []
  const all = text.split('\n')
  for (let i = all.length - 1; i >= 0 && kept.length < lines; i--) {
    const line = all[i].replace(/[\u2500-\u259f]/g, ' ').replace(/\s+/g, ' ').trim()
    // Fewer than three letters or digits: a rule, an empty box or a bare prompt.
    if ((line.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3 || CHROME.test(line)) continue
    kept.unshift(line)
  }
  return kept
}
