// ── Data list pieces ──────────────────────────────────────────────────────────
//
// What the Elements, Dimensions and Collections lists share: their layout,
// arrow keys and Delete on the list, deletion that asks first when the
// preference says so, and the add row under the list. Each view keeps its own
// rows, detail fields and confirmation wording.

import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { useAppStore } from '@/store/appStore'
import type { Element } from '@/lib/types'
import { usePrefsStore } from '@/store/prefsStore'
import { useResizableSplitPane } from './useResizableSplitPane'
import styles from './DataTab.module.css'

/** Stacked list-and-detail layout used by Elements, Dimensions and Collections. */
export function useDataViewLayout(): {
  splitPane: ReturnType<typeof useResizableSplitPane>
  className: string
} {
  return {
    splitPane: useResizableSplitPane('stacked'),
    className: `${styles.tab} ${styles.stacked}`
  }
}

/**
 * Keydown for a list: ↑ ↓ step through `ids` in display order, staying put at
 * either end; Delete or Backspace asks to delete. Arrows require a current item.
 */
export function listKeys({ ids, currentId, onStep, onDelete }: {
  ids: string[]
  currentId: string | null
  onStep: (id: string, shift: boolean) => void
  onDelete: () => void
}): (e: KeyboardEvent) => void {
  return e => {
    if (ids.length === 0) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!currentId) return
      const next = ids.indexOf(currentId) + (e.key === 'ArrowDown' ? 1 : -1)
      if (next < 0 || next >= ids.length) return
      e.preventDefault()
      onStep(ids[next], e.shiftKey)
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      onDelete()
    }
  }
}

/**
 * When a list view opens with nothing selected, selects its first row, so the
 * detail shows something to edit. Only on opening: clearing the selection
 * later leaves it clear.
 */
export function useSelectFirstOnOpen(hasSelection: boolean, firstId: string | undefined, select: (id: string) => void): void {
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    if (!hasSelection && firstId) select(firstId)
  }, [hasSelection, firstId, select])
}

/** Deletion that follows the confirmDeleteData preference: at once, or after the view's confirmation. */
export function useConfirmedDelete(remove: (ids: string[]) => void): {
  /** Ids awaiting confirmation; the view shows its confirmation while there are any. */
  pendingIds: string[]
  request: (ids: string[]) => void
  confirm: () => void
  cancel: () => void
} {
  const confirmFirst = usePrefsStore(s => s.prefs.confirmDeleteData)
  const [pendingIds, setPendingIds] = useState<string[]>([])
  return {
    pendingIds,
    request: ids => {
      if (ids.length === 0) return
      if (confirmFirst) setPendingIds(ids)
      else remove(ids)
    },
    confirm: () => { remove(pendingIds); setPendingIds([]) },
    cancel: () => setPendingIds([])
  }
}

/**
 * The input under a list: Enter adds the trimmed name, then the field clears
 * and keeps focus. With `focusOnOpen` (an empty list) it takes focus when the
 * view opens, so typing starts the first item.
 */
export function AddRow({ placeholder, onAdd, focusOnOpen = false, children }: {
  placeholder: string
  onAdd: (name: string) => void
  focusOnOpen?: boolean
  /** Extra controls beside the input. */
  children?: ReactNode
}): React.JSX.Element {
  const [name, setName] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    if (focusOnOpen) inputRef.current?.focus()
  }, [focusOnOpen])
  return (
    <div className={styles.addRow}>
      <input
        ref={inputRef}
        className={styles.addInput}
        placeholder={placeholder}
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || !name.trim()) return
          onAdd(name.trim())
          setName('')
          inputRef.current?.focus()
        }}
      />
      {children}
    </div>
  )
}

/**
 * Handlers that select a field's whole value when it is entered, so typing
 * replaces it. A click's mouseup would otherwise drop the selection again in
 * some browsers, so the mouseup that ends the entering click is cancelled; a
 * later click inside the field places the caret as usual.
 */
const selectAllOnEntry = {
  'data-commit-on-blur': '',
  onPointerDown: (e: PointerEvent<HTMLInputElement>): void => {
    if (document.activeElement !== e.currentTarget) e.currentTarget.dataset.entering = ''
  },
  onFocus: (e: FocusEvent<HTMLInputElement>): void => e.currentTarget.select(),
  onMouseUp: (e: MouseEvent<HTMLInputElement>): void => {
    if (!('entering' in e.currentTarget.dataset)) return
    delete e.currentTarget.dataset.entering
    e.preventDefault()
  }
}

/**
 * A typed weight as a whole number of at least 1. Anything not a number gives
 * back `current` when it is already such a whole number, otherwise 1.
 */
function wholeWeight(typed: string, current: number): number {
  const value = Number(typed.trim())
  if (typed.trim() !== '' && Number.isFinite(value)) return Math.max(1, Math.round(value))
  return Number.isInteger(current) && current >= 1 ? current : 1
}

/**
 * The weight field of an element or dimension, applied on blur or Enter.
 * Key it on the live weight as well as the item: Randomize and a map's
 * dialogs change a weight without changing selection, and an uncontrolled
 * field keyed on the item alone would show, and write back, the old value.
 *
 * Plain text field with no stepper arrows: the typed value is rounded to a
 * whole number of at least 1, and anything that is not a number restores the
 * current weight if it is a whole number, otherwise 1. Entering selects its
 * value (selectAllOnEntry).
 */
export function WeightInput({ weight, disabled, onCommit }: {
  weight: number
  disabled: boolean
  onCommit: (weight: number) => void
}): React.JSX.Element {
  return (
    <input
      className={styles.weightInput}
      type="text"
      inputMode="numeric"
      aria-label="Weight"
      {...selectAllOnEntry}
      defaultValue={weight}
      disabled={disabled}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={e => {
        const next = wholeWeight(e.target.value, weight)
        e.currentTarget.value = String(next)
        if (next !== weight) onCommit(next)
      }}
    />
  )
}


// Read live state so Assess can pass one stable handler to its memoized rows.
// The Elements list passes its display order when sorted alphabetically.
export function selectElementRow(event: MouseEvent, id: string, order?: Element[]): void {
  const { elements, selectedElementId: anchor, selectedElementIds: group, selectElements } = useAppStore.getState()
  if (event.shiftKey && anchor) {
    const rows = order ?? elements
    const a = rows.findIndex(el => el.id === anchor)
    const b = rows.findIndex(el => el.id === id)
    if (a >= 0 && b >= 0) {
      selectElements(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map(el => el.id))
      return
    }
  }
  if (event.metaKey || event.ctrlKey) {
    const base = group.length > 1 || !anchor ? group : [anchor]
    const next = base.includes(id) ? base.filter(x => x !== id) : [...base, id]
    selectElements(next, next.at(-1) ?? null)
    return
  }
  selectElements([], id)
}

/** Commit on blur. Remount on external edits so a stale field cannot undo them. */
export function DetailInput({ value, allowEmpty = false, onCommit }: {
  value?: string
  allowEmpty?: boolean
  onCommit: (value: string) => void
}): React.JSX.Element {
  return (
    <input
      key={value}
      className={styles.poleInput}
      defaultValue={value ?? ''}
      disabled={value === undefined}
      {...selectAllOnEntry}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={e => {
        const next = e.currentTarget.value.trim()
        e.currentTarget.value = next || (allowEmpty ? '' : value ?? '')
        if ((allowEmpty || next) && next !== value) onCommit(next)
      }}
    />
  )
}
