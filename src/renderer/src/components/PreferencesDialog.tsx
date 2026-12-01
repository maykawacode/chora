// ── Settings sections ─────────────────────────────────────────────────────────
//
// Preference controls rendered inside SettingsPopup. Each change applies
// immediately through the `update` callback.

import { DEFAULT_PREFERENCES, type Preferences } from '../lib/preferences'
import { ELEMENT_SHAPES } from '../lib/types'
import styles from './PreferencesDialog.module.css'

/**
 * Defaults for every choice shown in Settings. Non-UI fields kept in the same
 * record are preserved.
 */
export function withDefaults(current: Preferences): Preferences {
  return {
    ...DEFAULT_PREFERENCES,
    lastFilePath: current.lastFilePath,
    dismissedNoticeId: current.dismissedNoticeId,
    mainWindowX: current.mainWindowX,
    mainWindowY: current.mainWindowY,
    mainWindowWidth: current.mainWindowWidth,
    mainWindowHeight: current.mainWindowHeight
  }
}

// ── Settings table ────────────────────────────────────────────────────────────
//
// Every choice Settings offers, by section. A new setting is one row here.

type KeysOf<V> = { [K in keyof Preferences]: Preferences[K] extends V ? K : never }[keyof Preferences]

type Setting =
  | { kind: 'check'; key: KeysOf<boolean>; label: string }
  | { kind: 'color'; key: KeysOf<string>; label: string }
  | { kind: 'size'; key: KeysOf<number>; label: string; min: number; max: number }
  | { kind: 'select'; key: 'defaultMarks' | 'defaultElementShape'; label: string; options: [value: string, label: string][] }

interface SettingsSection {
  id: string
  title: string
  settings: Setting[]
}

const SETTINGS: SettingsSection[] = [
  {
    id: 'new-maps', title: 'New Maps',
    settings: [
      { kind: 'select', key: 'defaultMarks', label: 'Marks',
        options: [['none', 'none'], ['circle', 'circles'], ['element', 'by element']] },
      { kind: 'check', key: 'defaultShowLabels', label: 'Show labels by default' }
    ]
  },
  {
    id: 'elements', title: 'Elements',
    settings: [
      { kind: 'color', key: 'defaultElementColor', label: 'Default color' },
      { kind: 'select', key: 'defaultElementShape', label: 'Default shape',
        options: ELEMENT_SHAPES.map(shape => [shape, shape]) }
    ]
  },
  {
    id: 'data', title: 'Data',
    settings: [
      { kind: 'check', key: 'confirmDeleteData', label: 'Confirm before deleting any data (elements, dimensions, collections)' }
    ]
  },
  {
    id: 'labels', title: 'Map Labels & Marks',
    settings: [
      { kind: 'size', key: 'elementLabelSize', label: 'Element labels', min: 8, max: 24 },
      { kind: 'size', key: 'dimensionLabelSize', label: 'Dimension labels', min: 8, max: 24 },
      { kind: 'size', key: 'dotDefaultSize', label: 'Default mark radius', min: 3, max: 16 }
    ]
  },
  {
    id: 'dimension-color', title: 'Dimension-to-color Gradient',
    settings: [
      { kind: 'color', key: 'dimColorLow', label: 'Low end' },
      { kind: 'color', key: 'dimColorHigh', label: 'High end' }
    ]
  }
]

/** The Settings sections, rendered inside SettingsPopup (changes apply at once). */
export function SettingsSections({ values, update }: {
  values: Preferences
  update: (change: (prefs: Preferences) => Preferences) => void
}): React.JSX.Element {
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]): void =>
    update(d => ({ ...d, [key]: value }))

  function row(setting: Setting): React.JSX.Element {
    switch (setting.kind) {
      case 'check':
        return (
          <label key={setting.key} className={styles.row}>
            <input type="checkbox" checked={values[setting.key]}
              onChange={() => update(d => ({ ...d, [setting.key]: !d[setting.key] }))} />
            <span>{setting.label}</span>
          </label>
        )
      case 'color':
        return (
          <label key={setting.key} className={styles.row}>
            <span>{setting.label}</span>
            <input type="color" className={styles.colorInput} value={values[setting.key]}
              onChange={e => set(setting.key, e.target.value)} />
          </label>
        )
      case 'size': {
        const { key, min, max } = setting
        return (
          <label key={key} className={styles.row}>
            <span>{setting.label}</span>
            <span className={styles.sizeControl}>
              <input type="number" className={styles.sizeInput} min={min} max={max} step={1} value={values[key]}
                onChange={e => set(key, Math.max(min, Math.min(max, +e.target.value || DEFAULT_PREFERENCES[key])))} />
              <span className={styles.sizeUnit}>px</span>
            </span>
          </label>
        )
      }
      case 'select':
        return (
          <label key={setting.key} className={styles.row}>
            <span>{setting.label}</span>
            <select className={styles.selectInput} value={values[setting.key]}
              onChange={e => update(d => ({ ...d, [setting.key]: e.target.value }))}>
              {setting.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        )
    }
  }

  return (
    <div className={styles.settingsGrid}>
      {SETTINGS.map(section => (
        <section key={section.id} className={styles.section} aria-labelledby={`preferences-${section.id}`}>
          <h3 className={styles.sectionTitle} id={`preferences-${section.id}`}>{section.title}</h3>
          {section.settings.map(row)}
        </section>
      ))}
    </div>
  )
}
