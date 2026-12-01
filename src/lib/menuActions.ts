export type MenuAction =
  | 'new' | 'open' | 'open-example' | 'save' | 'save-as'
  | 'download-copy'
  | 'import-spreadsheet' | 'export-spreadsheet'
  | 'create-cartesian' | 'create-semantic'
  | 'about' | 'start-page'

type MenuListener = (action: MenuAction) => void
const listeners = new Set<MenuListener>()

export function dispatchMenuAction(action: MenuAction): void {
  for (const cb of listeners) cb(action)
}

export function onMenuAction(cb: MenuListener): () => void {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
