// ── App.tsx — Application root ────────────────────────────────────────────────
//
// Top-level component owning document-workflow coordination, menu action
// dispatch, and modal dialog state over the shared Zustand store.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAppStore } from './store/appStore'
import { history } from './store/history'
import { ScoreWindow, type ScorePanesLayout } from './components/ScoreWindow/ScoreWindow'
import { CreateMapDialog } from './components/maps/CreateMap'
import { StarterListPicker } from './components/ScoreWindow/StarterListPicker'
import { ImportPreview } from './components/ImportPreview'
import { PreferencesDialog } from './components/PreferencesDialog'
import { showStatusNotice } from './components/ScoreWindow/statusLine'
import { WelcomeDialog, type StartHandlers } from './components/WelcomeDialog'
import { ConfirmationDisc } from './components/ConfirmationDisc'
import { ModalShell } from './components/ModalShell'
import {
  chooseSpreadsheetImport,
  exportDocument,
  openBundledExample,
  openDocument,
  download,
  saveDocument,
  type ImportPreviewData
} from './lib/documentWorkflows'
import type { MapType } from './lib/types'
import { hostCapabilities } from './lib/host'
import { CHORA_COPYRIGHT, CHORA_LICENSE, CHORA_NAME, CHORA_PRONUNCIATION, CHORA_TAGLINE } from './lib/identity'
import styles from './App.module.css'


function AboutDialog({ version, onClose }: { version: string; onClose: () => void }): React.JSX.Element {
  return (
    <ModalShell
      overlayClassName={styles.aboutOverlay}
      dialogClassName={styles.aboutDialog}
      onClose={onClose}
      labelledBy="about-dialog-title"
    >
      <h1 className={styles.aboutTitle} id="about-dialog-title">
        {CHORA_NAME}
        <span className={styles.aboutSay} aria-label={CHORA_PRONUNCIATION.label}>{CHORA_PRONUNCIATION.text}</span>
      </h1>
      <p className={styles.aboutTagline}>{CHORA_TAGLINE}</p>
      <p className={styles.aboutVersion}>
        Version {version}{hostCapabilities().kind === 'browser' ? ' (web)' : ''}
      </p>
      <p className={styles.aboutCopyright}>
        {CHORA_COPYRIGHT} · <a className={styles.aboutLink} href={CHORA_LICENSE.href} target="_blank" rel="noreferrer">{CHORA_LICENSE.label}</a>
      </p>
    </ModalShell>
  )
}

/**
 * The one dialog in front of the workspace. Start page and import preview are
 * separate layers beneath it so a confirmation can open over each of them.
 */
type Dialog =
  | { kind: 'discard' | 'replace-on-import' | 'starters' | 'settings' | 'about' }
  | { kind: 'create-map'; type: MapType }

type Confirmation = Extract<Dialog['kind'], 'discard' | 'replace-on-import'>

const CONFIRMATIONS: Record<Confirmation, { title: string; detail: ReactNode; actionLabel: string }> = {
  'discard':           { title: 'Discard unsaved changes?', detail: <>Unsaved changes<br />will be lost.</>, actionLabel: 'Discard changes' },
  'replace-on-import': { title: 'Replace current session?', detail: <>Existing data<br />will be replaced.</>, actionLabel: 'Replace session' }
}

const isConfirmation = (dialog: Dialog | null): dialog is { kind: Confirmation } =>
  dialog !== null && dialog.kind in CONFIRMATIONS

interface AppProps {
  /** Host-supplied surface beside the Score Window (the browser's map tiles). */
  workspace?: ReactNode
  /** Host wrapper around the Score Window (the browser's collapsible dock). */
  scoreFrame?: (score: ReactNode) => ReactNode
  /** Host layout showing several Score views side by side (the browser). */
  scorePanes?: ScorePanesLayout
  /** Host a start page in place of the Welcome disc (the browser's), which can also be closed. */
  startPage?: (start: StartHandlers & { onClose: () => void }) => ReactNode
}

export function App({ workspace, scoreFrame, scorePanes, startPage }: AppProps = {}): React.JSX.Element {
  const [appVersion] = useState(() => window.api.getAppVersion())
  const filePath      = useAppStore(s => s.filePath)
  const isDirty       = useAppStore(s => s.isDirty)
  const loadSession   = useAppStore(s => s.loadSession)
  const resetToEmpty  = useAppStore(s => s.resetToEmpty)
  const selectElement  = useAppStore(s => s.selectElement)
  const selectElements = useAppStore(s => s.selectElements)
  const hasDocumentContent = useAppStore(s =>
    s.elements.length > 0 || s.collections.length > 0 || s.dimensions.length > 0 || s.maps.length > 0
  )

  // ── Modal visibility state ────────────────────────────────────────────────────

  const [showWelcome,   setShowWelcome]   = useState(true)
  const [dialog,        setDialog]        = useState<Dialog | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreviewData | null>(null)
  const closeDialog = (): void => setDialog(null)

  // A second Save must never race an older write. Callers share the one
  // in-flight result; after it settles, a later request can capture a fresh
  // frame if changes remain.
  const saveInFlight = useRef<Promise<boolean> | null>(null)

  // New/Open await the user's decision without falling back to a native dialog.
  const discardConfirmationResolver = useRef<((confirmed: boolean) => void) | null>(null)

  useEffect(() => () => {
    discardConfirmationResolver.current?.(false)
    discardConfirmationResolver.current = null
  }, [])

  // Clear single-element highlight when the window loses focus.
  useEffect(() => {
    const handleBlur = (): void => { selectElement(null) }
    window.addEventListener('blur', handleBlur)
    return () => { window.removeEventListener('blur', handleBlur) }
  }, [selectElement])

  // ── Title bar ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    const name = filePath ? filePath.split('/').pop() ?? filePath : 'Untitled'
    // The browser tab shows the name as the page banner does, without the
    // .chora/.mtda extension; the desktop window title keeps it.
    document.title = hostCapabilities().kind === 'browser'
      ? name.replace(/\.(chora|mtda)$/i, '') || 'Untitled'
      : name
  }, [filePath])

  // ── Menu action dispatcher ────────────────────────────────────────────────────

  useEffect(() => {
    return window.api.onMenuAction(async (action) => {
      switch (action) {
        case 'undo':               history.undo();               break
        case 'redo':               history.redo();               break
        case 'new':                await handleNew();             break
        case 'open':               await handleOpen();            break
        case 'open-example':
          if (await handleOpenExample()) setShowWelcome(false)
          break
        case 'save':               await handleSave(false);       break
        case 'save-as':            await handleSave(true);        break
        case 'download-copy':      notifyDownload('copy'); break
        case 'import-spreadsheet': await handleImport();          break
        case 'export-spreadsheet': await handleExport();          break
        case 'create-cartesian':   setDialog({ kind: 'create-map', type: 'cartesian' }); break
        case 'create-semantic':    setDialog({ kind: 'create-map', type: 'semantic' });  break
        case 'preferences':        setDialog({ kind: 'settings' }); break
        case 'about':              setDialog({ kind: 'about' });    break
        case 'start-page':         setShowWelcome(true);          break
      }
    })
  }, [filePath, isDirty])   // eslint-disable-line react-hooks/exhaustive-deps

  // ── File handlers ─────────────────────────────────────────────────────────────

  function notifyDownload(kind: Parameters<typeof download>[0]): void {
    showStatusNotice(`Download started: ${download(kind)}`)
  }

  /** Whether unsaved changes may go: none, or the user agreed to discard them. */
  async function mayReplaceDocument(): Promise<boolean> {
    return !isDirty || await confirmDiscard()
  }

  async function handleNew(): Promise<void> {
    if (!await mayReplaceDocument()) return
    history.replaceDocument(() => resetToEmpty())
  }

  async function handleOpen(): Promise<boolean> {
    return await mayReplaceDocument() && openDocument()
  }

  async function handleOpenExample(): Promise<boolean> {
    return await mayReplaceDocument() && openBundledExample()
  }

  async function handleSave(forceDialog: boolean): Promise<boolean> {
    // The browser saves by downloading; the download counts as the save.
    const host = hostCapabilities()
    if (host.documentSave === 'download') {
      // The first download of an untitled study asks for its name.
      if (host.nameUntitledDocument && !await host.nameUntitledDocument()) return false
      notifyDownload('save')
      return true
    }
    const pending = saveInFlight.current
    if (pending) return pending

    const operation = saveDocument(forceDialog)
    saveInFlight.current = operation
    try {
      return await operation
    } finally {
      if (saveInFlight.current === operation) saveInFlight.current = null
    }
  }

  async function handleImport(): Promise<void> {
    const preview = await chooseSpreadsheetImport()
    if (preview) setImportPreview(preview)
  }

  async function handleExport(): Promise<void> {
    if (hostCapabilities().exportByDownload) {
      notifyDownload('spreadsheet')
      return
    }
    await exportDocument()
  }

  async function confirmDiscard(): Promise<boolean> {
    discardConfirmationResolver.current?.(false)
    setDialog({ kind: 'discard' })
    return new Promise(resolve => {
      discardConfirmationResolver.current = resolve
    })
  }

  function resolveDiscardConfirmation(confirmed: boolean): void {
    setDialog(null)
    const resolve = discardConfirmationResolver.current
    discardConfirmationResolver.current = null
    resolve?.(confirmed)
  }

  function applyImportPreview(): void {
    if (!importPreview) return
    const { sessionMeta, elements, collections, dimensions, scores } = importPreview.result
    history.replaceUndoable(() => {
      loadSession({
        filePath: null, isDirty: true,
        sessionMeta, elements, collections, dimensions, scores, maps: [],
        // Selection defaults to none — consistent with the rest of the app.
        // Previously auto-selected the first element/dimension, which
        // contradicted the "selection is driven by map dot clicks" model.
        selectedElementId:   null,
        selectedDimensionId: null,
        selectedCollectionId: null,
        activeTab: 'elements'
      })
      selectElements([])
    })
    setDialog(null)
    setImportPreview(null)
  }

  /** What a confirmation disc's arrow and dismissal do. */
  function confirmationAnswers(kind: Confirmation): { onAction: () => void; onCancel: () => void } {
    switch (kind) {
      case 'discard':           return { onAction: () => resolveDiscardConfirmation(true), onCancel: () => resolveDiscardConfirmation(false) }
      case 'replace-on-import': return { onAction: applyImportPreview, onCancel: closeDialog }
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className={styles.root}>
      {(scoreFrame ?? (score => score))(
        <ScoreWindow onOpenStarterPicker={() => setDialog({ kind: 'starters' })} panes={scorePanes} />
      )}
      {workspace}

      {importPreview && (
        <ImportPreview
          fileName={importPreview.fileName}
          result={importPreview.result}
          onCancel={() => setImportPreview(null)}
          onConfirm={() => {
            if (hasDocumentContent) setDialog({ kind: 'replace-on-import' })
            else applyImportPreview()
          }}
        />
      )}

      {dialog?.kind === 'starters'    && <StarterListPicker onClose={closeDialog} />}
      {dialog?.kind === 'create-map'  && <CreateMapDialog type={dialog.type} onClose={closeDialog} />}
      {dialog?.kind === 'settings'    && <PreferencesDialog onClose={closeDialog} />}
      {dialog?.kind === 'about'       && <AboutDialog version={appVersion} onClose={closeDialog} />}

      {isConfirmation(dialog) && (
        <ConfirmationDisc fixed {...CONFIRMATIONS[dialog.kind]} {...confirmationAnswers(dialog.kind)} />
      )}

      {showWelcome && (() => {
        const start: StartHandlers = {
          onExample: async () => {
            const loaded = await handleOpenExample()
            if (loaded) setShowWelcome(false)
          },
          onNew: async () => {
            await handleNew()
            setShowWelcome(false)
          },
          onOpen: async () => {
            const loaded = await handleOpen()
            if (loaded) setShowWelcome(false)
          }
        }
        return startPage
          ? startPage({ ...start, onClose: () => setShowWelcome(false) })
          : <WelcomeDialog {...start} />
      })()}
    </div>
  )
}
