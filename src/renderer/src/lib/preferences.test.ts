import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFERENCES, mergePreferences } from './preferences'

describe('preferences', () => {
  it('fills newly added preference fields from defaults', () => {
    expect(mergePreferences({ elementLabelSize: 14 })).toEqual({
      ...DEFAULT_PREFERENCES,
      elementLabelSize: 14
    })
  })

  it('migrates the element deletion preference to the global data setting', () => {
    const merged = mergePreferences({ confirmDeleteElement: false })

    expect(merged.confirmDeleteData).toBe(false)
    expect(merged).not.toHaveProperty('confirmDeleteElement')
    expect(mergePreferences({
      confirmDeleteData: true,
      confirmDeleteElement: false
    }).confirmDeleteData).toBe(true)
  })

  it('ignores legacy desktop preference fields already in storage', () => {
    const merged = mergePreferences({
      rememberWindowPositions: true,
      reopenLastFile: true,
      lastFilePath: '/tmp/session.chora',
      checkForUpdatesOnLaunch: true,
      dismissedNoticeId: '2026-10-25-beta8',
      mainWindowX: 12,
      mainWindowY: 34,
      mainWindowWidth: 600,
      mainWindowHeight: 800,
      elementLabelSize: 18
    } as never)

    expect(merged).toEqual({
      ...DEFAULT_PREFERENCES,
      elementLabelSize: 18
    })
  })

  it('falls back to the default for every mistyped field', () => {
    const badTypes = {
      defaultShowLabels: 1,
      confirmDeleteData: 'yes',
      elementLabelSize: '14',
      dimensionLabelSize: NaN,
      dotDefaultSize: Infinity
    }
    expect(mergePreferences(badTypes as never)).toEqual(DEFAULT_PREFERENCES)
  })

  it('refuses a preference color that is not hex', () => {
    const merged = mergePreferences({
      defaultElementColor: 'url(https://attacker.example/b.png)',
      dimColorLow: 'red',
      dimColorHigh: '#abc'
    } as never)

    expect(merged.defaultElementColor).toBe(DEFAULT_PREFERENCES.defaultElementColor)
    expect(merged.dimColorLow).toBe(DEFAULT_PREFERENCES.dimColorLow)
    expect(merged.dimColorHigh).toBe(DEFAULT_PREFERENCES.dimColorHigh)
  })

  it('refuses an unknown mark mode or element shape', () => {
    const merged = mergePreferences({
      defaultMarks: 'sparkles',
      defaultElementShape: 'hexagon'
    } as never)

    expect(merged.defaultMarks).toBe(DEFAULT_PREFERENCES.defaultMarks)
    expect(merged.defaultElementShape).toBe(DEFAULT_PREFERENCES.defaultElementShape)
  })

  it('keeps every well-formed value untouched', () => {
    const good = {
      ...DEFAULT_PREFERENCES,
      defaultMarks: 'element' as const,
      defaultElementShape: 'diamond' as const,
      defaultElementColor: '#123456',
      elementLabelSize: 18
    }
    expect(mergePreferences(good)).toEqual(good)
  })

  it('ignores a prototype-polluting key', () => {
    const merged = mergePreferences(JSON.parse('{"__proto__":{"polluted":true}}'))
    expect(merged).toEqual(DEFAULT_PREFERENCES)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})
