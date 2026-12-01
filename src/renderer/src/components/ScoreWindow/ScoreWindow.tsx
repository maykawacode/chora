// ── ScoreWindow ───────────────────────────────────────────────────────────────
//
// Renders the open Score views side by side via the `panes` layout, each under
// its own PaneTitle. Dialog callbacks bubble up to App.tsx, which owns modal
// state. The internal `scores` key remains unchanged even though its
// user-facing label is Assess.

import { Suspense, lazy, type ComponentType, type ReactNode } from 'react'
import { useAppStore } from '../../store/appStore'
import { ElementsTab } from './ElementsTab'
import { DimensionsTab } from './DimensionsTab'
import { AssessTab } from './AssessTab'
import { CollectionsTab } from './CollectionsTab'
import { ConversionsTab } from './ConversionsTab'
import { TAB_NAMES, type Tab } from '../../lib/types'
import { sortToggleTitle, useElementSort } from './elementSort'
import styles from './ScoreWindow.module.css'

// Notes loads its rich-text editor (Trix) on first show, keeping it out of startup.
const NotesTab = lazy(() => import('./NotesTab').then(m => ({ default: m.NotesTab })))

/** Host layout for several views at once; `renderTab` draws one view under its title. */
export type ScorePanesLayout = ComponentType<{ renderTab: (tab: Tab) => ReactNode }>

interface Props {
  onOpenStarterPicker: () => void
  panes: ScorePanesLayout
}

function TabBody({ tab, onOpenStarterPicker }: { tab: Tab; onOpenStarterPicker: () => void }): React.JSX.Element {
  switch (tab) {
    case 'notes':       return <Suspense fallback={null}><NotesTab /></Suspense>
    case 'elements':    return <ElementsTab />
    case 'collections': return <CollectionsTab />
    case 'dimensions':  return <DimensionsTab onOpenStarterPicker={onOpenStarterPicker} />
    case 'scores':      return <AssessTab />
    case 'conversions': return <ConversionsTab />
  }
}

/** A view's name, with its list count and (for Elements) sort toggle. */
function PaneTitle({ tab }: { tab: Tab }): React.JSX.Element {
  const count = useAppStore(s =>
    tab === 'elements' ? s.elements.length
      : tab === 'dimensions' ? s.dimensions.length
        : tab === 'collections' ? s.collections.length
          : undefined)
  const sortAlpha = useElementSort(s => s.alpha)
  const toggleSort = useElementSort(s => s.toggle)
  return (
    <h2 className={styles.paneTitle}>
      <span>{TAB_NAMES[tab]}{count === undefined ? '' : ` (${count})`}</span>
      {tab === 'elements' && (
        <button type="button" className={styles.paneSort} onClick={toggleSort} title={sortToggleTitle(sortAlpha)}>
          {sortAlpha ? 'A–Z' : '⇅'}
        </button>
      )}
    </h2>
  )
}

export function ScoreWindow({ onOpenStarterPicker, panes: Panes }: Props): React.JSX.Element {
  return (
    <div className={styles.window}>
      <Panes renderTab={tab => (
        <>
          <PaneTitle tab={tab} />
          <div className={styles.tabContent}>
            <TabBody tab={tab} onOpenStarterPicker={onOpenStarterPicker} />
          </div>
        </>
      )} />
    </div>
  )
}
