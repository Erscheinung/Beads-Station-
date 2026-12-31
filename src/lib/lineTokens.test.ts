import { describe, expect, it } from 'vitest'
import { findLineTokens } from './terminalLinks'

const kinds = (line: string, prefix?: string) => findLineTokens(line, prefix).map(token => [token.kind, token.text])

describe('findLineTokens', () => {
  it('finds links, paths, commits and addresses in order', () => {
    expect(kinds('see https://example.com/a?b=1. then src/App.tsx:12:4 at 005013e on localhost:1420')).toEqual([
      ['link', 'https://example.com/a?b=1'], ['path', 'src/App.tsx:12:4'], ['commit', '005013e'], ['address', 'localhost:1420'],
    ])
  })
  it('does not take words or plain numbers for commits', () => {
    expect(kinds('defaced 1234567 abcdefa')).toEqual([])
  })
  it('knows ticket ids only by the workspace prefix', () => {
    expect(kinds('Code-h5p.3 is well-known', 'code')).toEqual([['ticket', 'Code-h5p.3']])
    expect(kinds('Code-h5p.3 is well-known')).toEqual([])
  })
})
