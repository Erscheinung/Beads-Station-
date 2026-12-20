import { afterEach, describe, expect, it } from 'vitest'
import { peekPlatform, stepIndex } from './mediaPeekLogic'

afterEach(() => { delete (window as { __bsPlatform?: string }).__bsPlatform })

describe('Peek helpers', () => {
  it('steps through siblings with wrap-around', () => {
    expect(stepIndex(0, 3, 1)).toBe(1)
    expect(stepIndex(2, 3, 1)).toBe(0)
    expect(stepIndex(0, 3, -1)).toBe(2)
    expect(stepIndex(0, 1, 1)).toBeNull()
    expect(stepIndex(-1, 4, 1)).toBeNull()
  })

  it('treats the browser harness as macOS unless a test says otherwise', () => {
    expect(peekPlatform()).toBe('mac')
    ;(window as { __bsPlatform?: string }).__bsPlatform = 'linux'
    expect(peekPlatform()).toBe('linux')
  })
})
