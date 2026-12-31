/** Put text on the system clipboard; falls back to the focused element's copy event. */
export function copyText(text: string) {
  if (!text) return
  const fallback = () => { try { document.execCommand('copy') } catch { /* no clipboard in this context */ } }
  if (!navigator.clipboard?.writeText) { fallback(); return }
  navigator.clipboard.writeText(text).catch(fallback)
}
