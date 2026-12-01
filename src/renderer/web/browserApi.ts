import type { ChoraApi, MenuAction, Preferences } from '../../shared/contracts'
import { mergePreferences } from '../../shared/contracts'
import { pickFile, readHeldFile } from './files'
import {
  chooseSaveTarget, hasHandle, inPlaceSaving, openStudyWithHandle, takeSuggestedSaveName, writeToHandle
} from './fileAccess'
import { choraFileName } from '@renderer/lib/documentWorkflows'

const PREFS_KEY = 'chora:preferences'

// Bundled files load when first asked for, keeping them out of startup.
const BUNDLED: Record<string, () => Promise<{ default: string }>> = {
  'sample-dataset.chora': () => import('../../../resources/examples/sample-dataset.chora?raw')
}

// The strip's commands (StripCommands.tsx) and shortcuts dispatch menu actions.
type MenuListener = (action: MenuAction) => void
const menuListeners = new Set<MenuListener>()

export function dispatchMenuAction(action: MenuAction): void {
  for (const cb of menuListeners) cb(action)
}

function listen<T>(set: Set<T>, cb: T): () => void {
  set.add(cb)
  return () => { set.delete(cb) }
}

// Desktop-only behaviour stays off whatever was stored.
const BROWSER_OVERRIDES: Partial<Preferences> = {
  reopenLastFile: false,
  lastFilePath: null,
  rememberWindowPositions: false,
  checkForUpdatesOnLaunch: false
}

function readStoredPreferences(): Preferences {
  let stored = {}
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) stored = JSON.parse(raw)
  } catch { /* unreadable or blocked storage: defaults */ }
  return { ...mergePreferences(stored), ...BROWSER_OVERRIDES }
}

async function bundled(fileName: string): Promise<string> {
  const load = BUNDLED[fileName]
  if (!load) throw new Error(`No bundled file named ${fileName}`)
  return (await load()).default
}

export const browserApi: ChoraApi = {
  openFile:           () => inPlaceSaving ? openStudyWithHandle() : pickFile('.chora,.mtda'),
  showSaveDialog:     () => inPlaceSaving
    ? chooseSaveTarget(takeSuggestedSaveName(choraFileName()))
    : Promise.resolve(null),
  openCsvFile:        () => pickFile('.tsv,.csv,.txt'),
  showCsvSaveDialog:  () => Promise.resolve(null),
  readFile:           readHeldFile,
  writeFile:          (path, text) => hasHandle(path)
    ? writeToHandle(path, text)
    : Promise.reject(new Error('This browser saves by downloading.')),
  readBundledExample: bundled,

  getAppVersion:   () => __CHORA_VERSION__,
  onMenuAction:    (cb) => listen(menuListeners, cb),

  loadPreferences: () => Promise.resolve(readStoredPreferences()),
  savePreferences: (prefs) => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* storage unavailable */ }
  }
}
