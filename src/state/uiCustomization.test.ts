import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_UI_CUSTOMIZATION, UI_CUSTOMIZATION_KEY, getUiCustomization, resetUiCustomization, setUiCustomization } from './uiCustomization'

describe('ui customization', () => {
  beforeEach(() => {
    localStorage.clear()
    resetUiCustomization()
  })

  it('clamps scale, validates density, persists and updates document presentation', () => {
    setUiCustomization({ interfaceScale: 999, density: 'compact' })

    expect(getUiCustomization()).toEqual({ interfaceScale: 120, density: 'compact', designerLook: 'standard' })
    expect(JSON.parse(localStorage.getItem(UI_CUSTOMIZATION_KEY)!)).toEqual({ interfaceScale: 120, density: 'compact', designerLook: 'standard' })
    expect(document.documentElement.dataset.bsDensity).toBe('compact')
    expect(document.documentElement.style.getPropertyValue('--bs-interface-scale')).toBe('1.2')
  })

  it('keeps the current value for invalid updates and restores defaults', () => {
    setUiCustomization({ interfaceScale: 85, density: 'compact' })
    setUiCustomization({ interfaceScale: Number.NaN, density: 'wide' as never })
    expect(getUiCustomization()).toEqual({ interfaceScale: 85, density: 'compact', designerLook: 'standard' })

    resetUiCustomization()
    expect(getUiCustomization()).toEqual(DEFAULT_UI_CUSTOMIZATION)
    expect(document.documentElement.dataset.bsDensity).toBe('comfortable')
    expect(document.documentElement.dataset.bsLook).toBe('standard')
    expect(document.documentElement.style.getPropertyValue('--bs-interface-scale')).toBe('1')
  })
})

describe('stepInterfaceScale (whole-window zoom)', () => {
  it('steps by one notch, stays in range and resets to 100%', async () => {
    const { stepInterfaceScale, getUiCustomization, setUiCustomization, UI_SCALE_MAX, UI_SCALE_STEP } = await import('./uiCustomization')
    setUiCustomization({ interfaceScale: 100 })
    stepInterfaceScale(1)
    expect(getUiCustomization().interfaceScale).toBe(100 + UI_SCALE_STEP)
    for (let i = 0; i < 20; i++) stepInterfaceScale(1)
    expect(getUiCustomization().interfaceScale).toBe(UI_SCALE_MAX)
    stepInterfaceScale(null)
    expect(getUiCustomization().interfaceScale).toBe(100)
  })
})
