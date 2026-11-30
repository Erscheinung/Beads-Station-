import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { entryLabel, groupEntries, type ConfigEntry } from './AgentConfigExplorer'

const entry = (root: 'global' | 'project', rel: string, group: string): ConfigEntry => ({ root, rel, group, display: rel, path: rel })

describe('groupEntries', () => {
  it('puts your own settings first, then the workspace, each in a fixed section order', () => {
    const sections = groupEntries([
      entry('project', 'CLAUDE.md', 'Instructions'),
      entry('global', '.claude/skills/a/SKILL.md', 'Skills'),
      entry('global', '.claude/settings.json', 'Settings'),
      entry('global', '.claude/odd', 'Something new'),
    ])
    expect(sections.map(section => section.root)).toEqual(['global', 'project'])
    expect(sections[0].groups.map(group => group.group)).toEqual(['Settings', 'Skills', 'Something new'])
  })
  it('leaves out a root with nothing in it', () => {
    expect(groupEntries([entry('global', '.codex/config.toml', 'Settings')]).map(section => section.root)).toEqual(['global'])
  })
})

describe('entryLabel', () => {
  it('names a skill by its folder and other files by their name', () => {
    expect(entryLabel(entry('global', '.claude/skills/deploy/SKILL.md', 'Skills'))).toBe('deploy')
    expect(entryLabel(entry('global', '.claude/agents/reviewer.md', 'Agents'))).toBe('reviewer.md')
  })
})
