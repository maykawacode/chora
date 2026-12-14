// ── Map geometry ──────────────────────────────────────────────────────────────
//
// Pointer geometry every map type shares. Each type's own hit-testing lives in
// its adapter (cartesian/cartesianAdapter.ts, semantic/semanticAdapter.ts).

import type { CartesianMapConfig } from '@/lib/types'
import type { MapScene } from './mapAdapter'
import { cartesianElements } from './collections'

/** Corners of a lasso, in either order. */
export interface Rect { x1: number; y1: number; x2: number; y2: number }

/** Keeps a rigid drag group inside the 0–1 score range. */
export function clampGroupDelta(starts: number[], delta: number): number {
  let lo = -Infinity
  let hi = Infinity
  for (const start of starts) {
    lo = Math.max(lo, -start)
    hi = Math.min(hi, 1 - start)
  }
  return Math.min(hi, Math.max(lo, delta))
}

/** A grabbed dot moves its selection with it only when it belongs to that selection. */
export function dragGroupIds(draggedId: string, selectedIds: string[]): string[] {
  return selectedIds.includes(draggedId) ? selectedIds : [draggedId]
}

/** Whether (x, y) is within a dot drawn at `radius`; small dots keep an 8px reach. */
export function onDot(x: number, y: number, dotX: number, dotY: number, radius: number): boolean {
  return (x - dotX) ** 2 + (y - dotY) ** 2 <= Math.max(radius, 8) ** 2
}

export function inRect(x: number, y: number, { x1, y1, x2, y2 }: Rect): boolean {
  return x >= Math.min(x1, x2) && x <= Math.max(x1, x2) && y >= Math.min(y1, y2) && y <= Math.max(y1, y2)
}

// Space reserved on each side of the canvas for pole labels. The top is
// narrower: the map's title bar already sits above it, so a full margin would
// leave a gap between the title and the top label.
export const MARGIN = 58
const MARGIN_TOP = 44

/** The plot area inside the pole-label margins; drawing and hit-testing share it. */
export function cartesianPlot(W: number, H: number): { left: number; top: number; right: number; bottom: number } {
  return { left: MARGIN, top: MARGIN_TOP, right: W - MARGIN, bottom: H - MARGIN }
}

/** One plot, projection and visible set for painting, picking and dragging. */
export function cartesianLayout(config: CartesianMapConfig, scene: MapScene, width: number, height: number) {
  const plot = cartesianPlot(width, height)
  const { left, top, right, bottom } = plot
  const xDim = scene.dimensions.find(d => d.id === config.xDimensionId)
  const yDim = scene.dimensions.find(d => d.id === config.yDimensionId)
  const visible = xDim && yDim && right > left && bottom > top
    ? cartesianElements(config, scene.elements, scene.collections) : []
  const project = (x = 0.5, y = 0.5) => ({
    x: left + (config.xFlipped ? 1 - x : x) * (right - left),
    y: top + (1 - (config.yFlipped ? 1 - y : y)) * (bottom - top)
  })
  /** Scores at a canvas point, clamped to the plot. */
  const scoresAt = (px: number, py: number): { x: number; y: number } => {
    const x = (Math.max(left, Math.min(right, px)) - left) / (right - left)
    const y = 1 - (Math.max(top, Math.min(bottom, py)) - top) / (bottom - top)
    return { x: config.xFlipped ? 1 - x : x, y: config.yFlipped ? 1 - y : y }
  }

  return { plot, xDim, yDim, visible, project, scoresAt }
}
