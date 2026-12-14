import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const downloads: { name: string; text: string; type: string }[] = []
vi.mock('./download', () => ({
  downloadText: (name: string, text: string, type: string) => { downloads.push({ name, text, type }) }
}))

import { useAppStore } from '@/store/appStore'
import { history } from '@/store/history'
import { deserializeSession, serializeSession } from './parser'
import { download, newDocument, openDocument, saveDocument, applyImport, chooseSpreadsheetImport } from './documentWorkflows'

vi.mock('./fileAccess', async importOriginal => ({
  ...await importOriginal<typeof import('./fileAccess')>(), inPlaceSaving: true
}))
vi.mock('./files', async importOriginal => ({
  ...await importOriginal<typeof import('./files')>(), pickFile: vi.fn()
}))
import { pickFile } from './files'

afterEach(() => vi.unstubAllGlobals())

describe('browser download workflows', () => {
  beforeEach(() => {
    downloads.length = 0
    history.start()
    useAppStore.getState().resetToEmpty()
  })

  it('downloads an unsaved study as Untitled.chora and marks it saved', () => {
    useAppStore.setState({ isDirty: true })
    expect(download('save')).toBe('Untitled.chora')
    expect(downloads[0]).toMatchObject({ name: 'Untitled.chora', type: 'application/json' })
    expect(JSON.parse(downloads[0].text)).toBeTypeOf('object')
    expect(useAppStore.getState().isDirty).toBe(false)
    expect(useAppStore.getState().filePath).toBe('browser:/download/Untitled.chora')
  })

  it('keeps an opened file name and its path, renaming legacy .mtda to .chora', () => {
    useAppStore.setState({ filePath: 'browser:/3/study.mtda', isDirty: true })
    expect(download('save')).toBe('study.chora')
    expect(useAppStore.getState().filePath).toBe('browser:/3/study.mtda')
    expect(useAppStore.getState().isDirty).toBe(false)
  })

  it('Download a Copy leaves the save target and Unsaved state alone', () => {
    useAppStore.setState({ filePath: 'browser:/5/study.chora', isDirty: true })
    expect(download('copy')).toBe('study.chora')
    expect(downloads[0].type).toBe('application/json')
    expect(useAppStore.getState().filePath).toBe('browser:/5/study.chora')
    expect(useAppStore.getState().isDirty).toBe(true)
  })

  it('exports the spreadsheet as TSV without touching saved state', () => {
    useAppStore.setState({ isDirty: true })
    expect(download('spreadsheet')).toBe('chora-export.tsv')
    expect(downloads[0].type).toBe('text/tab-separated-values')
    expect(useAppStore.getState().isDirty).toBe(true)
  })
})

describe('document changes during file operations', () => {
  const state = useAppStore.getState
  const alert = vi.fn()
  const write = vi.fn()
  const handle = {
    name: 'study.chora',
    createWritable: async () => ({ write, close: async () => {} })
  }
  beforeEach(() => {
    vi.clearAllMocks()
    history.start()
    newDocument()
    vi.stubGlobal('alert', alert)
    vi.stubGlobal('showSaveFilePicker', vi.fn(async () => handle))
  })

  it('retains the save target across failed opens, cancelled Save As and an undone import', async () => {
    state().addElement('saved')
    expect(await saveDocument(false)).toBe(true)
    vi.stubGlobal('showOpenFilePicker', async () => [{
      getFile: async () => new File(['bad'], 'invalid.chora')
    }])
    for (let i = 0; i < 5; i++) expect(await openDocument()).toBe(false)
    vi.stubGlobal('showSaveFilePicker', vi.fn().mockRejectedValue(new DOMException('cancel', 'AbortError')))
    expect(await saveDocument(true)).toBe(false)
    applyImport({ ...state(), elements: [], warnings: [], scaleNote: '' })
    history.undo()
    expect(await saveDocument(false)).toBe(true)
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('keeps newer edits and replacements when a read finishes late', async () => {
    const json = serializeSession(state())
    vi.stubGlobal('showOpenFilePicker', async () => [{
      getFile: async () => new File([json], 'old.chora')
    }])
    const first = openDocument()
    state().addElement('newer')
    expect(await first).toBe(false)
    expect(state().elements[0].name).toBe('newer')
    const second = openDocument()
    newDocument()
    expect(await second).toBe(false)
    expect(state().filePath).toBeNull()
  })

  it('handles picker failures without replacing the study', async () => {
    vi.stubGlobal('showOpenFilePicker', vi.fn().mockRejectedValue(new DOMException('blocked', 'SecurityError')))
    expect(await openDocument()).toBe(false)
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/blocked/))
  })

  it('never writes or marks an oversized study saved', async () => {
    state().updateSessionMeta({ notes: 'x'.repeat(8_000_000) })
    expect(await saveDocument(false)).toBe(false)
    expect(write).not.toHaveBeenCalled()
    for (const kind of ['copy', 'save'] as const) expect(() => download(kind)).toThrow(/too large/)
    expect(state().isDirty).toBe(true)
    expect(history.undo()).toBe(true)
    expect(state().sessionMeta.notes).toBe('')
  })

  it('checks the native size of CSV imports before replacing any work', async () => {
    const row = 'row' + ',0.5'.repeat(100)
    const header = 'Name,' + Array.from({ length: 100 }, (_, i) => 'Q' + i).join(',')
    const csv = (count: number) => new File([
      [header, ...Array.from({ length: count }, (_, i) => i + row)].join('\n')
    ], 'large.csv')
    vi.mocked(pickFile).mockResolvedValueOnce(csv(1500)).mockResolvedValueOnce(csv(2000))
    const preview = await chooseSpreadsheetImport()
    applyImport(preview!.result)
    expect(await saveDocument(false)).toBe(true)
    expect(deserializeSession(write.mock.calls[0][0]).elements).toHaveLength(1500)
    expect(await chooseSpreadsheetImport()).toBeNull()
    expect(state().elements).toHaveLength(1500)
    expect(alert).toHaveBeenCalledWith(expect.stringMatching(/too large to import/))
  })
})
