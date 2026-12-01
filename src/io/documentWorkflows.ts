import { useAppStore } from '@/store/appStore'
import { history } from '@/store/history'
import { exportSpreadsheet } from './exporter'
import type { ImportResult } from './importer'
import { deserializeBundledExample, deserializeSession, serializeSession } from './parser'
import { downloadText } from './download'
import { pickFile, readHeldFile } from './files'
import {
  chooseSaveTarget, hasHandle, inPlaceSaving, openStudyWithHandle, takeSuggestedSaveName, writeToHandle
} from './fileAccess'

export interface ImportPreviewData {
  fileName: string
  result: ImportResult
}

function showError(message: string, error: unknown): void {
  alert(`${message}:\n${error instanceof Error ? error.message : String(error)}`)
}

/** Opens a study the user picks. */
export async function openDocument(): Promise<boolean> {
  const filePath = inPlaceSaving ? await openStudyWithHandle() : await pickFile('.chora,.mtda')
  if (!filePath) return false
  try {
    const state = deserializeSession(await readHeldFile(filePath))
    history.replaceDocument(() => {
      const store = useAppStore.getState()
      store.loadSession({ ...state, filePath, isDirty: false })
      store.selectElements([])
    })
    return true
  } catch (error) {
    showError('Could not open file', error)
    return false
  }
}

// Bundled example loads when first asked for, keeping it out of startup.
export async function openBundledExample(): Promise<boolean> {
  try {
    const { default: json } = await import('../../resources/examples/sample-dataset.chora?raw')
    const state = deserializeBundledExample(json)
    history.replaceUnsavedDocument(() => {
      const store = useAppStore.getState()
      store.loadSession(state, { openSidebars: true })
      store.selectElements([])
    })
    return true
  } catch (error) {
    showError('Could not open the bundled example', error)
    return false
  }
}

export async function saveDocument(forceDialog: boolean): Promise<boolean> {
  const startingGeneration = history.generation
  let filePath = useAppStore.getState().filePath

  try {
    if (!filePath || forceDialog) {
      filePath = await chooseSaveTarget(takeSuggestedSaveName(choraFileName()))
      if (!filePath || history.generation !== startingGeneration) return false
    }

    if (!hasHandle(filePath)) throw new Error('This browser saves by downloading.')
    const saveToken = history.captureSave()
    await writeToHandle(filePath, saveToken.frame.session)

    if (!history.markSaved(saveToken, filePath)) {
      alert('The session changed before the save completed. Please save again.')
      return false
    }

    if (useAppStore.getState().isDirty) {
      alert('The session changed while it was being saved. Recent changes are still unsaved.')
      return false
    }
    return true
  } catch (error) {
    showError('Could not save file', error)
    return false
  }
}

/** The document's name as a .chora file (legacy .mtda becomes .chora). */
function choraFileName(): string {
  const filePath = useAppStore.getState().filePath
  const name = (filePath?.split('/').pop() || 'Untitled.chora').replace(/\.mtda$/i, '.chora')
  return /\.chora$/i.test(name) ? name : `${name}.chora`
}

/**
 * Browser downloads; each returns the downloaded file's name.
 * - 'save': a snapshot of the document, treated as saved (owner decision
 *   2026-10-15), so the Unsaved badge clears and leaving stops warning. The
 *   browser cannot confirm the write; the status message says it started.
 * - 'copy' (Download a Copy): a snapshot that leaves the save target,
 *   savepoint and Unsaved state untouched.
 * - 'spreadsheet' (Export): the study as tab-separated values.
 */
export function download(kind: 'save' | 'copy' | 'spreadsheet'): string {
  const state = useAppStore.getState()
  if (kind === 'spreadsheet') {
    downloadText('chora-export.tsv', exportSpreadsheet(state), 'text/tab-separated-values')
    return 'chora-export.tsv'
  }
  const fileName = choraFileName()
  if (kind === 'copy') {
    downloadText(fileName, serializeSession(state), 'application/json')
    return fileName
  }
  const saveToken = history.captureSave()
  downloadText(fileName, saveToken.frame.session, 'application/json')
  history.markSaved(saveToken, state.filePath ?? `browser:/download/${fileName}`)
  return fileName
}

export async function chooseSpreadsheetImport(): Promise<ImportPreviewData | null> {
  const filePath = await pickFile('.tsv,.csv,.txt')
  if (!filePath) return null
  try {
    // Spreadsheet import loads on first use, keeping it out of startup.
    const [{ parseSpreadsheet }, text] = await Promise.all([
      import('./importer'),
      readHeldFile(filePath)
    ])
    return {
      fileName: filePath.split('/').pop() ?? filePath,
      result: parseSpreadsheet(text)
    }
  } catch (error) {
    showError('Could not parse file', error)
    return null
  }
}
