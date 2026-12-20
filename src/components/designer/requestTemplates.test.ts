import { describe, expect, it } from 'vitest'
import { applyTemplate, lastTemplate, rememberTemplate, templateById } from './requestTemplates'

describe('request templates (0.2.7)', () => {
  it('fills an empty or untouched field and keeps what you typed', () => {
    const bug = templateById('bug')
    const spike = templateById('spike')
    expect(applyTemplate('', bug)).toBe(bug.body)
    // Switching between untouched templates swaps them.
    expect(applyTemplate(bug.body, spike)).toBe(spike.body)
    // Typed text stays, the template goes below.
    expect(applyTemplate('The header jumps', bug)).toBe(`The header jumps\n\n${bug.body}`)
    expect(applyTemplate(bug.body, templateById('blank'))).toBe('')
  })

  it('remembers the last template', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
    expect(lastTemplate(storage).id).toBe('blank')
    rememberTemplate('feature', storage)
    expect(lastTemplate(storage).id).toBe('feature')
    expect(templateById('nope').id).toBe('blank')
  })
})
