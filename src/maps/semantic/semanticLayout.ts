// ── Semantic map layout ───────────────────────────────────────────────────────
//
// Where a semantic map's axes sit at a given canvas size. Drawing, hit-testing
// and dragging all read this one layout, so a click always lands on what was
// drawn. The side margins are sized from the measured pole labels: short labels
// keep the familiar 96px margin, longer ones widen it up to a share of the map,
// and anything longer still is shortened with an ellipsis so it stays on the map.

import type { Dimension, SemanticMapConfig } from '@/lib/types'
import { labelFont } from '../shape'

/** Narrowest side margin; labels that fit in it leave the axes where they always were. */
const MIN_MARGIN_H = 96
/** Widest side margin, as a share of the map's width (never below the minimum). */
const MAX_MARGIN_SHARE = 0.3

// Vertical margin — space reserved above the first and below the last axis.
// Top margin is sized to fit 45° element labels above the topmost axis dots.
export const SEM_MARGIN_V = 85

/** Gap between an axis end and its pole label. */
export const LABEL_GAP = 6
/** Space kept between any label and the map's edge. */
export const EDGE_PAD = 8

export interface SemanticAxis {
  configIndex: number
  dimension: Dimension
  y: number
  flipped: boolean
  /** Pole labels as drawn: swapped when flipped, shortened to fit their margin. */
  leftLabel: string
  rightLabel: string
}

export interface SemanticLayout {
  axisLeft: number
  axisRight: number
  axes: SemanticAxis[]
}

export type MeasureText = (text: string, font: string) => number

let scratch: CanvasRenderingContext2D | null = null
const measured = new Map<string, number>()
const fittedCache = new Map<string, string>()

function measureRaw(text: string, font: string): number {
  scratch ??= document.createElement('canvas').getContext('2d')!
  scratch.font = font
  return scratch.measureText(text).width
}

/** Text width in a font, measured once per pair (labels are re-measured every frame otherwise). */
const measureText: MeasureText = (text, font) => {
  const key = `${font}\n${text}`
  let width = measured.get(key)
  if (width === undefined) {
    width = measureRaw(text, font)
    if (measured.size > 5000) measured.clear()
    measured.set(key, width)
  }
  return width
}

/** `text`, shortened with an ellipsis if needed to fit within `maxWidth`. */
export function fitText(text: string, maxWidth: number, font: string, measure: MeasureText = measureText): string {
  const useCache = measure === measureText
  const cacheKey = useCache ? `${font}\n${Math.floor(maxWidth)}\n${text}` : ''
  if (useCache) {
    const cached = fittedCache.get(cacheKey)
    if (cached !== undefined) return cached
  }

  let result: string
  if (measure(text, font) <= maxWidth) {
    result = text
  } else if (text.length <= 1) {
    result = text + '…'
  } else {
    // Binary search for the longest prefix + '…' that fits, keeping at least one
    // character. Intermediate probes bypass `measured` so hundreds of truncated
    // labels never thrash the width cache mid-frame.
    const probe = useCache ? measureRaw : measure
    let lo = 1
    let hi = text.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (probe(text.slice(0, mid) + '…', font) <= maxWidth) lo = mid
      else hi = mid - 1
    }
    result = text.slice(0, lo) + '…'
  }

  if (useCache) {
    if (fittedCache.size > 5000) fittedCache.clear()
    fittedCache.set(cacheKey, result)
  }
  return result
}

/** Axis heights: evenly spread between the margins; a single axis is centered. */
export function axisYs(height: number, count: number): number[] {
  if (count === 0) return []
  if (count === 1) return [height / 2]
  return Array.from({ length: count }, (_, i) => SEM_MARGIN_V + i * (height - 2 * SEM_MARGIN_V) / (count - 1))
}

export function semanticLayout(
  width: number,
  height: number,
  config: SemanticMapConfig,
  dimensions: Dimension[],
  labelSize: number,
  measure: MeasureText = measureText
): SemanticLayout {
  const byId = new Map(dimensions.map(d => [d.id, d]))
  const flipped = new Set(config.flippedDimensionIds)
  // An older file may still name deleted qualities. Keep the source slots.
  const dims = config.dimensionIds.flatMap((id, configIndex) => {
    const dimension = byId.get(id)
    return dimension ? [{ dimension, configIndex }] : []
  })
  const poles = dims.map(({ dimension: d }) => flipped.has(d.id) ? [d.poleB, d.poleA] : [d.poleA, d.poleB])

  const font = labelFont(labelSize)
  const maxMargin = Math.max(MIN_MARGIN_H, width * MAX_MARGIN_SHARE)
  const marginFor = (labels: string[]): number => {
    const widest = Math.max(0, ...labels.map(l => measure(l, font)))
    return Math.min(maxMargin, Math.max(MIN_MARGIN_H, widest + LABEL_GAP + EDGE_PAD))
  }
  const left = marginFor(poles.map(p => p[0]))
  const right = marginFor(poles.map(p => p[1]))
  const ys = axisYs(height, dims.length)

  return {
    axisLeft: left,
    axisRight: width - right,
    axes: dims.map(({ dimension, configIndex }, i) => ({
      configIndex,
      dimension,
      y: ys[i],
      flipped: flipped.has(dimension.id),
      leftLabel: fitText(poles[i][0], left - LABEL_GAP - EDGE_PAD, font, measure),
      rightLabel: fitText(poles[i][1], right - LABEL_GAP - EDGE_PAD, font, measure)
    }))
  }
}

/** Canvas x of a raw score on an axis. */
export function axisX(layout: SemanticLayout, axis: SemanticAxis, raw: number): number {
  const score = axis.flipped ? 1 - raw : raw
  return layout.axisLeft + score * (layout.axisRight - layout.axisLeft)
}

/** Raw score at canvas x on an axis, clamped to the axis ends. */
export function scoreAtX(layout: SemanticLayout, axis: SemanticAxis, x: number): number {
  const { axisLeft, axisRight } = layout
  const score = (Math.max(axisLeft, Math.min(axisRight, x)) - axisLeft) / (axisRight - axisLeft)
  return axis.flipped ? 1 - score : score
}
