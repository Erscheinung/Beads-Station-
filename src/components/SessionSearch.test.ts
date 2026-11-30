import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { highlightParts } from './SessionSearch'

describe('highlightParts', () => {
  it('marks every query word, case-insensitively, and keeps the rest', () => {
    const parts = highlightParts('The Stash broke project.godot', 'stash project.godot')
    expect(parts.filter(p => p.mark).map(p => p.text)).toEqual(['Stash', 'project.godot'])
    expect(parts.map(p => p.text).join('')).toBe('The Stash broke project.godot')
  })
  it('treats regex characters in the query as text', () => {
    expect(highlightParts('a (b) c', '(b)').filter(p => p.mark).map(p => p.text)).toEqual(['(b)'])
    expect(highlightParts('plain', '')).toEqual([{ text: 'plain', mark: false }])
  })
})
