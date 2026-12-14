import { useAppStore } from '@/store/appStore'
import { history, persistentSlicesChanged } from '@/store/history'
import { exportSpreadsheet } from './exporter'
import type { ImportResult } from './importer'
import { checkSessionSize, deserializeBundledExample, deserializeSession, serializeSession } from './parser'
import { downloadText } from './download'
import { pickFile, pseudoPath } from './files'
import {
  chooseSaveTarget, inPlaceSaving, openStudyWithHandle, writeToHandle, type WritableHandle
} from './fileAccess'

export interface ImportPreviewData {
  fileName: string
  result: ImportResult
}

function showError(message: string, error: unknown): void {
  alert(`${message}:\n${error instanceof Error ? error.message : String(error)}`)
}

// An undoable import can restore the preceding file. Keep its handle until
// the next successful Open, New or Save As, never just because a picker ran.
let target: { path: string; handle: WritableHandle } | null = null
let reading = 0
let writing = false

function beginRead(): () => boolean {
  const request = ++reading
  const before = useAppStore.getState()
  const generation = history.generation
  return () => {
    const now = useAppStore.getState()
    if (request !== reading || generation !== history.generation) return false
    if (now.filePath === before.filePath && !persistentSlicesChanged(now, before)) return true
    alert('The study changed while reading the file. Your changes were kept. Please try again.')
    return false
  }
}

export function newDocument(): void {
  history.replaceDocument(() => useAppStore.getState().resetToEmpty())
  target = null
}

export async function openDocument(): Promise<boolean> {
  const current = beginRead()
  try {
    const handle = inPlaceSaving ? await openStudyWithHandle() : null
    const file = inPlaceSaving ? await handle?.getFile() : await pickFile('.chora,.mtda')
    if (!file) return false
    const state = deserializeSession(await file.text())
    if (!current()) return false
    const filePath = pseudoPath(file.name)
    history.replaceDocument(() => useAppStore.getState().loadSession({ ...state, filePath }))
    target = handle ? { path: filePath, handle } : null
    return true
  } catch (error) {
    showError('Could not open file', error)
    return false
  }
}

export async function openBundledExample(): Promise<boolean> {
  const current = beginRead()
  try {
    const { default: json } = await import('../../resources/examples/sample-dataset.chora?raw')
    const state = deserializeBundledExample(json)
    if (!current()) return false
    history.replaceUnsavedDocument(() => useAppStore.getState().loadSession(state, { openSidebars: true }))
    target = null
    return true
  } catch (error) {
    showError('Could not open the bundled example', error)
    return false
  }
}

export async function saveDocument(forceDialog: boolean, suggestedName?: string): Promise<boolean> {
  if (writing) {
    alert('A save is already in progress. Please try again when it finishes.')
    return false
  }
  writing = true
  reading++
  try {
    const token = history.captureSave()
    checkSessionSize(token.frame.session, 'save')
    let next = target
    if (forceDialog || !next || next.path !== token.frame.filePath) {
      const handle = await chooseSaveTarget(suggestedName ?? choraFileName())
      if (!handle || history.generation !== token.generation) return false
      next = { path: pseudoPath(handle.name), handle }
    }
    await writeToHandle(next.handle, token.frame.session)

    if (!history.markSaved(token, next.path)) {
      alert('The session changed before the save completed. Please save again.')
      return false
    }
    target = next

    if (useAppStore.getState().isDirty) {
      alert('The session changed while it was being saved. Recent changes are still unsaved.')
      return false
    }
    return true
  } catch (error) {
    showError('Could not save file', error)
    return false
  } finally {
    writing = false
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
    const json = serializeSession(state)
    checkSessionSize(json, 'save')
    downloadText(fileName, json, 'application/json')
    return fileName
  }
  const saveToken = history.captureSave()
  checkSessionSize(saveToken.frame.session, 'save')
  downloadText(fileName, saveToken.frame.session, 'application/json')
  history.markSaved(saveToken, state.filePath ?? `browser:/download/${fileName}`)
  return fileName
}

function importedStudy({ sessionMeta, elements, collections, dimensions, scores }: ImportResult) {
  return { sessionMeta, elements, collections, dimensions, scores, maps: [] }
}

export async function chooseSpreadsheetImport(): Promise<ImportPreviewData | null> {
  const current = beginRead()
  try {
    const file = await pickFile('.tsv,.csv,.txt')
    if (!file) return null
    const [{ parseSpreadsheet }, text] = await Promise.all([import('./importer'), file.text()])
    if (!current()) return null
    const result = parseSpreadsheet(text)
    checkSessionSize(serializeSession(importedStudy(result)), 'import')
    return { fileName: file.name, result }
  } catch (error) {
    showError('Could not import file', error)
    return null
  }
}

export function applyImport(result: ImportResult): void {
  history.replaceUndoable(() => useAppStore.getState().loadSession({
    ...importedStudy(result), filePath: null, isDirty: true,
    selectedElementId: null, selectedDimensionId: null, selectedCollectionId: null,
    activeTab: 'elements'
  }))
}
