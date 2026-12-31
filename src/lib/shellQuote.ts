/** Shells on Windows are PowerShell, which also ends a quoted word at these four curly quotes. */
export const isWindows = (): boolean => typeof navigator !== 'undefined' && /^Win/.test(navigator.platform ?? '')

/** Quote a word only when the shell would otherwise split or expand it. */
export function shellQuote(word: string, windows = isWindows()): string {
  if (/^[\w@%+=:,./-]+$/.test(word)) return word
  return windows ? `'${word.replace(/['\u2018-\u201b]/g, '$&$&')}'` : `'${word.replace(/'/g, `'\\''`)}'`
}

/**
 * A first message for an agent, as one word on a command line that is typed
 * into a live shell. Its text can come from a file or a ticket someone else
 * wrote, so nothing in it may act: control characters are keys (Ctrl+U,
 * Enter), and shells disagree on how to escape a quote, so quotes become a
 * plain apostrophe letter that none of them reads as one. On Windows the
 * agent may be a .cmd file, which reads a few more characters as syntax.
 */
export function promptWord(text: string, windows = isWindows()): string {
  const typed = text.replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(windows ? /[\u0000-\u001f\u007f-\u009f\u2028\u2029"&|<>^%]+/g : /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/['\u2018-\u201b]/g, '\u02bc').replace(/ {2,}/g, ' ')
    .trim().replace(/^[-\s]+/, '').replace(/[\\\s]+$/, '')
  return `'${typed}'`
}
