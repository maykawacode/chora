import { readHexColor } from './color'
import type { ElementShape, MarkMode } from './types'

const PREFS_KEY = 'chora:preferences'

export interface Preferences {
  defaultMarks: MarkMode
  defaultShowLabels: boolean
  defaultElementColor: string
  defaultElementShape: ElementShape
  confirmDeleteData: boolean
  elementLabelSize: number
  dimensionLabelSize: number
  dotDefaultSize: number
  dimColorLow: string
  dimColorHigh: string
}

export const DEFAULT_PREFERENCES: Preferences = {
  defaultMarks: 'circle',
  defaultShowLabels: true,
  defaultElementColor: '#9d9d53',
  defaultElementShape: 'circle',
  confirmDeleteData: true,
  elementLabelSize: 13,
  dimensionLabelSize: 13,
  dotDefaultSize: 7,
  dimColorLow: '#b04040',
  dimColorHigh: '#508050'
}

type StoredPreferences = Partial<Preferences> & {
  /** Preference name used before deletion confirmation became global. */
  confirmDeleteElement?: boolean
}

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

const finite = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? value as T : fallback

const MARK_MODES: readonly MarkMode[] = ['none', 'circle', 'element']
const SHAPES: readonly ElementShape[] = ['circle', 'square', 'triangle', 'diamond']

/**
 * Builds a complete Preferences from whatever was stored in localStorage.
 * Every field is checked against its own type and unknown keys (such as
 * legacy desktop preferences) are ignored.
 */
export function mergePreferences(raw: StoredPreferences = {}): Preferences {
  const stored = (raw ?? {}) as Record<string, unknown>
  const d = DEFAULT_PREFERENCES

  return {
    defaultMarks:        oneOf(stored.defaultMarks, MARK_MODES, d.defaultMarks),
    defaultShowLabels:   bool(stored.defaultShowLabels, d.defaultShowLabels),
    defaultElementColor: readHexColor(stored.defaultElementColor, d.defaultElementColor),
    defaultElementShape: oneOf(stored.defaultElementShape, SHAPES, d.defaultElementShape),
    confirmDeleteData: bool(
      stored.confirmDeleteData,
      bool(stored.confirmDeleteElement, d.confirmDeleteData)
    ),
    elementLabelSize:   finite(stored.elementLabelSize, d.elementLabelSize),
    dimensionLabelSize: finite(stored.dimensionLabelSize, d.dimensionLabelSize),
    dotDefaultSize:     finite(stored.dotDefaultSize, d.dotDefaultSize),
    dimColorLow:        readHexColor(stored.dimColorLow, d.dimColorLow),
    dimColorHigh:       readHexColor(stored.dimColorHigh, d.dimColorHigh)
  }
}

export function loadPreferences(): Preferences {
  let stored = {}
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) stored = JSON.parse(raw)
  } catch { /* unreadable or blocked storage: defaults */ }
  return mergePreferences(stored)
}

export function savePreferences(prefs: Preferences): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* storage unavailable */ }
}
