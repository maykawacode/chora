// ── Preferences store ─────────────────────────────────────────────────────────
//
// Thin Zustand store that holds the current user preferences. Preferences are
// loaded from localStorage before React mounts (web/main.tsx) and saved back
// immediately whenever the user edits Settings (web/SettingsPopup.tsx).

import { create } from 'zustand'
import type { Preferences } from '../lib/preferences'
import { DEFAULT_PREFERENCES } from '../lib/preferences'

interface PrefsStore {
  prefs: Preferences
  setPrefs: (prefs: Preferences) => void
}

export const usePrefsStore = create<PrefsStore>((set) => ({
  prefs: DEFAULT_PREFERENCES,
  setPrefs: (prefs) => set({ prefs })
}))
