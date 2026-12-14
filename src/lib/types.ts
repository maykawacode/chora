// ── Core data types ───────────────────────────────────────────────────────────
//
// These are the plain data structures persisted in .chora JSON files.
// All IDs are UUIDs (generated at creation, never changed).
// Scores live separately from elements/dimensions so adding/removing either
// doesn't corrupt the other — it just leaves orphaned keys that are ignored.
//
// Canonical schema reference: Output/2026-07-26_dataset-schema_v2.md

export type ElementShape = 'circle' | 'square' | 'triangle' | 'diamond'
import { DEFAULT_COLLECTION_COLOR, DEFAULT_ELEMENT_COLOR } from './color'

export const ELEMENT_SHAPES: ElementShape[] = ['circle', 'square', 'triangle', 'diamond']

export const ELEMENT_SHAPE_SYMBOLS: Record<ElementShape, string> = {
  circle: '●',
  square: '■',
  triangle: '▲',
  diamond: '◆'
}

export interface SessionMeta {
  id: string          // UUID, generated once at session creation, never changed
  name: string        // human name for this analysis
  definition: string  // what this dataset represents / what is being analyzed
  notes: string       // freeform running notes on the work, stored as HTML
}

export interface Element {
  id: string
  name: string
  definition: string     // what this element IS
  weight: number         // non-negative; maps normalize size across the current Element range
  color: string          // hex string, e.g. '#808000' (olive default)
  shape: ElementShape    // plot symbol used on all maps
  collectionIds: string[]  // collections this element belongs to; see below
}

// A Collection is a nominal category. Membership is binary and lives on the
// element, in the same breath as its color and shape: an element is in a
// collection or it is not.
//
// It used to be a 0–1 score in the ScoreMap, which every map then compared
// against its own threshold slider — so the same element could be a member on
// one map and not on another, and no single place in the data could answer
// whether it belonged. Storing the membership itself removes the question.
export interface Collection {
  id:         string
  name:       string
  definition: string  // what defines membership in this category
  color:      string  // hex color, e.g. '#808080'
}

export interface DimensionCategories {
  evaluative: boolean
  potency: boolean
  activity: boolean
  utility: boolean
  socialMeaning: boolean
  aesthetics: boolean
}

export interface Dimension {
  id: string
  label: string        // full display string, e.g. "Hot–Cold"
  poleA: string        // left / bottom end of the axis (score 0.0)
  poleB: string        // right / top end of the axis (score 1.0)
  definition: string   // how scores are calculated; what 0.0 and 1.0 mean for this axis
  weight: number       // non-negative and open-ended; stored for weighting and round-tripping
  categories: DimensionCategories  // used by the Starter Lists picker
}

// scores[elementId][dimensionId] = 0.0–1.0
// A missing key means the element has not been scored on that dimension yet.
//
// Dimension scores only. Collection membership shared this map until format
// 5.0, which meant a key's meaning depended on which list its UUID turned up
// in; membership now lives on Element.collectionIds and this map holds one
// kind of thing again.
export type ScoreMap = Record<string, Record<string, number | undefined>>

// ── Map configuration types ───────────────────────────────────────────────────
//
// Each open map tile corresponds to one MapConfig stored in the session.
// Optional window geometry fields (x/y/width/height) are preserved for
// compatibility with .chora files saved by the archived desktop app.

export type MapType = 'cartesian' | 'semantic'

// What drives element color on a map:
//   'none'       — neutral gray throughout; the map reads as pure structure
//   'element'    — each element's own color attribute
//   'collection' — the color of the collection(s) it belongs to, mixed evenly
//                  when it belongs to more than one
// Replaced the earlier showColors boolean; see readColorMode in parser.ts for
// how files written before this change are migrated.
export type ColorMode = 'none' | 'element' | 'collection'

// What mark, if any, is drawn at each element's position:
//   'none'    — no marks; on a cartesian map only labels remain, and on a
//               semantic map only the polylines
//   'circle'  — every element drawn as a circle, whatever shape it carries
//   'element' — each element's own shape attribute
// Replaced the earlier showDots boolean; see readMarkMode in parser.ts for how
// files written before this change are migrated.
export type MarkMode = 'none' | 'circle' | 'element'

// Settings every map has, all driven from the map's control sidebar.
//
// shownCollectionIds is the collections this map is focused on, and an empty
// list means it is focused on nothing in particular — every element, no
// emphasis. What "focused on" draws as is the map's own business, because the
// two have different room to say it:
//
//   cartesian — draws each selected collection as a translucent blob without
//               overriding element colors. It normally keeps everything
//               plotted, with an optional members-only filter.
//   semantic  — draws only the members and hides the rest. There is no 2D space
//               to enclose a cluster in, so it narrows to the cluster instead.
//               It claims colors too, but only under colorMode 'none', where
//               there is no chosen color to overwrite — see drawSemantic.
//
// Named for what it selects rather than matching Element.collectionIds: one is
// a per-map display choice, the other is the membership itself, and a shared
// name would invite reading a map's selection as data about the elements.
interface BaseMapConfig {
  id: string
  type: MapType
  title: string        // user-editable; also used as the OS window title
  showLabels: boolean
  marks: MarkMode       // what mark is drawn at each element's position
  sizeByWeight: boolean // true = dot radius scales with element weight; false = uniform default size
  colorMode: ColorMode  // what element color is drawn from
  shownCollectionIds: string[] // collections this map is focused on; empty = none
  windowX: number
  windowY: number
  windowWidth: number
  windowHeight: number
}

// A cartesian map plots every element in a 2D dimension space, and draws a
// translucent blob around the members of each collection in the shared
// shownCollectionIds — the map formerly known as the Type Projection map, now
// folded in as an overlay rather than a separate map type.
//
// An empty selection means no blobs. The separate onlySelectedCollections flag
// can narrow dots to the union of selected collections without changing what
// the selection itself means. See readShownCollectionIds in parser.ts for how
// files written under the older selection rules are migrated.
export interface CartesianMapConfig extends BaseMapConfig {
  type: 'cartesian'
  onlySelectedCollections: boolean // true = draw only members of selected collections
  xDimensionId: string
  yDimensionId: string
  xFlipped: boolean            // reverses poleA/poleB direction on that axis
  yFlipped: boolean
}

// A semantic map has no 2D space to project a cluster into, so it draws no
// blobs; its shownCollectionIds filters instead, narrowing the map to the
// members of the selected collections. See semanticElements in maps/collections,
// which resolves that and is what MapPanel hit-tests too.
export interface SemanticMapConfig extends BaseMapConfig {
  type: 'semantic'
  // Not read: every element is drawn. Kept in the format so older files load
  // unchanged; new maps write an empty list, which older versions read as
  // "every element" too.
  elementIds: string[]
  dimensionIds: string[]         // ordered list of axes to display
  flippedDimensionIds: string[]  // subset of dimensionIds whose poles are reversed
}

export type MapConfig = CartesianMapConfig | SemanticMapConfig

// ── Score views ───────────────────────────────────────────────────────────────

/** The Score views in tab and strip order. `scores` is shown as Assess. */
export const TABS = ['notes', 'elements', 'dimensions', 'collections', 'scores', 'conversions'] as const
export type Tab = typeof TABS[number]

export const TAB_NAMES: Record<Tab, string> = {
  notes:       'Notes',
  elements:    'Elements',
  dimensions:  'Qualities',
  collections: 'Collections',
  scores:      'Assess',
  conversions: 'Conversions'
}

// ── Application state ─────────────────────────────────────────────────────────
//
// The study is the complete persistent payload shared by files and history.
export interface Study {
  sessionMeta: SessionMeta
  elements: Element[]
  collections: Collection[]
  dimensions: Dimension[]
  scores: ScoreMap
  maps: MapConfig[]
}

export interface AppState extends Study {
  filePath: string | null
  isDirty: boolean
  selectedElementId: string | null
  selectedDimensionId: string | null
  selectedCollectionId: string | null
  activeTab: Tab
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns a DimensionCategories with all flags set to false. */
export function defaultCategories(): DimensionCategories {
  return {
    evaluative: false,
    potency: false,
    activity: false,
    utility: false,
    socialMeaning: false,
    aesthetics: false
  }
}

// New items start from these defaults; `fields` overrides any of them.

export function newElement(name: string, fields: Partial<Element> = {}): Element {
  return {
    id: crypto.randomUUID(), name, definition: '', weight: 1,
    color: DEFAULT_ELEMENT_COLOR, shape: 'circle', collectionIds: [], ...fields
  }
}

export function newDimension(label: string, fields: Partial<Dimension> = {}): Dimension {
  return {
    id: crypto.randomUUID(), label, ...parsePoles(label), definition: '', weight: 1,
    categories: defaultCategories(), ...fields
  }
}

export function newCollection(name: string, fields: Partial<Collection> = {}): Collection {
  return { id: crypto.randomUUID(), name, definition: '', color: DEFAULT_COLLECTION_COLOR, ...fields }
}

/** Returns a SessionMeta with a fresh UUID and empty strings. */
export function defaultSessionMeta(): SessionMeta {
  return { id: crypto.randomUUID(), name: '', definition: '', notes: '' }
}

/**
 * Splits a dimension label into its two poles.
 * Recognizes the en-dash "–" separator first, then falls back to hyphen "-".
 * If neither separator is found, poleA equals the full label and poleB is empty.
 */
export function parsePoles(label: string): { poleA: string; poleB: string } {
  const sep = label.includes('–') ? '–' : label.includes('-') ? '-' : null
  if (!sep) return { poleA: label, poleB: '' }
  const idx = label.indexOf(sep)
  return {
    poleA: label.slice(0, idx).trim(),
    poleB: label.slice(idx + sep.length).trim()
  }
}

/**
 * Returns a single character representing the scoring status of an element.
 *
 * '●' — all dimensions scored
 * '◇' — the currently selected dimension is scored (but not all)
 * '–' — not fully scored and the active dimension is unscored or absent
 */
export function scoreStatus(
  element: Element,
  dimensions: Dimension[],
  scores: ScoreMap,
  activeDimensionId: string | null
): '–' | '◇' | '●' {
  if (dimensions.length === 0) return '–'
  const elScores = scores[element.id] ?? {}
  if (dimensions.every(d => elScores[d.id] !== undefined)) return '●'
  if (activeDimensionId && elScores[activeDimensionId] !== undefined) return '◇'
  return '–'
}

/** Count each element once per collection, including in legacy studies. */
export function collectionCounts(elements: Element[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const el of elements) {
    for (const id of new Set(el.collectionIds)) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}
