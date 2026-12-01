import { createContext, useContext } from 'react'
import type { HistoryBridge } from '../../store/historyBindings'

export type MapTileAction = 'close' | 'zoom'

/**
 * Per-tile host contract supplied by BrowserWorkspace for each rendered
 * MapPanel (tile controls, per-tile history ownership, sizing, and drag-move).
 */
export interface MapHost {
  control: (action: MapTileAction) => void
  zoomLabel: string
  /** Per-tile history bridge, so transactions and locks carry this tile as owner. */
  history: HistoryBridge & { setHistoryModalOpen: (open: boolean) => void }
  /** Maximizes the host when it is smaller than the given size; 0 ignores an axis. */
  ensureRoom: (minWidth: number, minHeight: number) => void
  /** Whether this tile is the surface that receives page-wide keys such as Escape. */
  isActive: () => boolean
  /** Pointer down on the title bar; starts moving the tile from here. */
  beginTileMove?: (event: React.PointerEvent) => void
}

export const MapHostContext = createContext<MapHost | null>(null)

export function useMapHost(): MapHost {
  const host = useContext(MapHostContext)
  if (!host) throw new Error('MapPanel must be rendered inside MapHostContext')
  return host
}
