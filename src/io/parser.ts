// ── Session serialization ─────────────────────────────────────────────────────
//
// Converts AppState to/from JSON for .chora file save/open and undo snapshots.
// FORMAT_VERSION must be bumped any time the saved schema changes in a
// backward-incompatible way. The deserializer always merges missing fields
// with safe defaults so that older files don't crash on load.
//
// Migration table:
//   3.0 → 4.0: element.description → element.definition
//               dimension.description → dimension.definition
//               added sessionMeta, types[]
//   within 4.0: map.showColors (boolean) → map.colorMode (enum) — see
//               readColorMode; old files still load unchanged.
//   within 4.0: map.showDots (boolean) → map.marks (enum) — see readMarkMode;
//               old files still load unchanged.
//   within 4.0: map.showTypes (boolean) + map.typeIds (element filter, empty =
//               all) → map.typeIds alone (blob selection, empty = none) — see
//               readShownCollectionIds. Genuinely reinterprets a saved field.
//   4.0 → 5.0: types[] → collections[], and membership stopped being a score.
//               The 0–1 values under collection IDs in scores[] become
//               element.collectionIds — see liftMemberships. map.threshold is
//               read and dropped; map.typeIds → map.shownCollectionIds;
//               colorMode 'type' → 'collection'.
//   within 5.0: map.shownCollectionIds became a field of every map, not just
//               cartesian ones — a semantic map now colors the members of its
//               selected collections. Additive: a file written before this has
//               no such field on its semantic maps and loads with none
//               selected, which draws exactly as it did.
//   within 5.0: cartesian map.onlySelectedCollections added. Missing defaults
//               to false, preserving the previous all-elements view.
//   within 5.0: sessionMeta.notes added. Missing defaults to ''.

import type { AppState, Study, ColorMode, MarkMode, Element, Collection, Dimension, MapConfig, SessionMeta } from '@/lib/types'
import { ELEMENT_SHAPES, defaultCategories, defaultSessionMeta, parsePoles } from '@/lib/types'
import { openWeight } from '@/lib/numericRange'
import { DEFAULT_COLLECTION_COLOR, DEFAULT_ELEMENT_COLOR, readHexColor } from '@/lib/color'
import { foldIntentIntoNotes } from './sessionIntent'

const FORMAT_VERSION = '5.0'

const SUPPORTED_VERSIONS = ['3.0', '4.0', FORMAT_VERSION]

// Matches importer.ts: far above any real qualitative study so a corrupt or
// hostile file fails immediately with a readable message instead of hanging.
const MAX_SESSION_CHARACTERS = 8_000_000
const MAX_WINDOW_COORD = 10_000
const MIN_WINDOW_EXTENT = 100
const MAX_WINDOW_EXTENT = 10_000

const COLOR_MODES: ColorMode[] = ['none', 'element', 'collection']

/**
 * Reads a map's color mode, tolerating both older spellings.
 *
 * 'type' was this mode's name until collections were named collections, so it
 * maps straight across. Older still are files carrying only a showColors
 * boolean, where true (or a missing key) meant element colors and false meant
 * neutral gray — those two states map onto 'element' and 'none' with nothing
 * lost. An unrecognized value falls through to 'element', matching how every
 * other field here degrades to a safe default rather than throwing.
 */
function readColorMode(m: Record<string, unknown>): ColorMode {
  if (COLOR_MODES.includes(m.colorMode as ColorMode)) return m.colorMode as ColorMode
  if (m.colorMode === 'type') return 'collection'
  return m.showColors === false ? 'none' : 'element'
}

const MARK_MODES: MarkMode[] = ['none', 'circle', 'element']

/**
 * Reads a map's mark mode, tolerating the showDots boolean it replaced.
 *
 * showDots=true drew each element's own shape, so it migrates to 'element'
 * rather than to 'circle' — an old map opens looking exactly as it did, even
 * one whose elements were given squares or triangles. New maps start at
 * 'circle' instead; that default lives in preferences, not here.
 */
function readMarkMode(m: Record<string, unknown>): MarkMode {
  if (MARK_MODES.includes(m.marks as MarkMode)) return m.marks as MarkMode
  return m.showDots === false ? 'none' : 'element'
}

/**
 * Reads a cartesian map's collection selection, reinterpreting the older
 * pairing of a showTypes flag with a typeIds element filter.
 *
 * The meaning of an empty list inverted, so this is the one migration here that
 * cannot simply leave a field alone: it used to mean "every type", and now means
 * "no blobs". A map that was showing its overlay with no explicit selection is
 * expanded to the full collection list, which is what it was drawing.
 *
 * Collections created after the file was saved are deliberately not picked up by
 * that expansion — under the new rule a blob is drawn because it was chosen, and
 * nothing chose those.
 *
 * `wasCollectionMap` covers pre-merge type-projection maps, which drew every
 * blob but predate showTypes and so never stored it.
 *
 * Cartesian only, deliberately, even though the field is shared now: the
 * expansion branches turn an absent selection into every collection, which was
 * right for a map whose overlay was on, and would be wrong for a semantic map
 * that has no such history to reconstruct. The semantic branch reads the field
 * plainly instead.
 */
function readShownCollectionIds(
  m: Record<string, unknown>,
  collections: Collection[],
  wasCollectionMap: boolean
): string[] {
  const saved = Array.isArray(m.shownCollectionIds) ? readStringArray(m.shownCollectionIds)
              : Array.isArray(m.typeIds)            ? readStringArray(m.typeIds)
              : []
  const expand = (): string[] => saved.length > 0 ? saved : collections.map(c => c.id)

  if (typeof m.showTypes === 'boolean') return m.showTypes ? expand() : []
  if (wasCollectionMap) return expand()

  // No showTypes to reconcile and not a type-projection map: either already
  // written under the new rule, or old enough to predate blobs entirely — in
  // which case saved is empty and "no blobs" is right either way.
  return saved
}

// The membership score at or above which a legacy element counts as a member.
// Every map shipped with its threshold slider defaulting to this value, so
// converting at the same cutoff brings an old session's blobs back the shape
// they were last seen in.
//
// Exported because the spreadsheet importer faces the same question when it
// reads a legacy ##TYPE_SCORES matrix, and the two must answer it identically —
// the same analysis exported as TSV and saved as .chora has to come back the
// same either way.
export const MEMBERSHIP_CUTOFF = 0.5

/**
 * Moves pre-5.0 membership out of the score map and onto the elements.
 *
 * Through 4.0 a membership was a 0–1 score sharing the score map with dimension
 * scores, and each map decided who counted by comparing it against its own
 * threshold slider. Membership is binary now, so one cutoff replaces every
 * slider, and the collection keys are stripped from the score map as they are
 * lifted — leaving it holding dimension scores and nothing else.
 *
 * Score rows for elements that no longer exist are passed through untouched,
 * matching how this format has always tolerated orphaned keys.
 */
function liftMemberships(
  elements: Element[],
  collections: Collection[],
  scores: Study['scores']
): { elements: Element[]; scores: Study['scores'] } {
  const collectionIds = new Set(collections.map(c => c.id))
  const lifted: Study['scores'] = {}

  const migrated = elements.map(el => {
    const row = scores[el.id]
    if (!row) return el

    const dimensionScores: Record<string, number | undefined> = {}
    for (const [key, value] of Object.entries(row)) {
      if (!collectionIds.has(key)) dimensionScores[key] = value
    }
    lifted[el.id] = dimensionScores

    // Built by walking `collections` rather than the score row so membership
    // order matches the order collections are displayed in everywhere else.
    return {
      ...el,
      collectionIds: collections
        .filter(c => (row[c.id] ?? 0) >= MEMBERSHIP_CUTOFF)
        .map(c => c.id)
    }
  })

  for (const [elementId, row] of Object.entries(scores)) {
    if (!(elementId in lifted)) lifted[elementId] = row
  }

  return { elements: migrated, scores: lifted }
}

/**
 * Serializes only the persistent parts of AppState to a JSON string.
 * Runtime fields (filePath, isDirty, selection, activeTab) are intentionally
 * excluded — they are always reset when a file is opened.
 */
export function serializeSession(state: Study): string {
  return JSON.stringify({
    version: FORMAT_VERSION,
    sessionMeta: state.sessionMeta,
    elements: state.elements,
    collections: state.collections,
    dimensions: state.dimensions,
    scores: state.scores,
    maps: state.maps
  })
}

// History must still capture oversized edits so the user can undo them.
export function checkSessionSize(json: string, action: 'open' | 'save' | 'import'): void {
  if (json.length > MAX_SESSION_CHARACTERS) {
    throw new Error(`This study is too large to ${action}. Reduce it to ${MAX_SESSION_CHARACTERS.toLocaleString()} characters or fewer.`)
  }
}

/**
 * Parses a JSON string back into a fresh AppState.
 * Accepts versions 3.0, 4.0 and 5.0 — see the migration table at the top of
 * this file. Throws if the JSON is malformed or the version is unrecognized.
 * All optional fields are filled with safe defaults to handle old files.
 */
export function deserializeSession(json: string): AppState {
  checkSessionSize(json, 'open')
  const raw: unknown = JSON.parse(json)

  if (!isRecord(raw)) throw new Error('Invalid file format')
  const version = raw.version
  if (typeof version !== 'string' || !SUPPORTED_VERSIONS.includes(version)) {
    throw new Error(`Unsupported file version: ${String(version)}`)
  }

  // ── SessionMeta (new in 4.0) ─────────────────────────────────────────────
  // A stored Intent (definition) moves into Notes; see sessionIntent.ts.
  const rawMeta = isRecord(raw.sessionMeta) ? raw.sessionMeta : null
  const sessionMeta: SessionMeta = rawMeta
    ? foldIntentIntoNotes({
        id:         typeof rawMeta.id         === 'string' && rawMeta.id ? rawMeta.id : crypto.randomUUID(),
        name:       typeof rawMeta.name       === 'string' ? rawMeta.name       : '',
        definition: typeof rawMeta.definition === 'string' ? rawMeta.definition : '',
        notes:      typeof rawMeta.notes      === 'string' ? rawMeta.notes      : ''
      })
    : defaultSessionMeta()

  // ── Collections (added in 4.0 as 'types', renamed in 5.0) ────────────────
  // Read before elements: an element's memberships are validated against this
  // list, whether they were stored on it or lifted out of the score map below.
  const collections: Collection[] = readRecordList(raw.collections ?? raw.types, 'collections').map(c => ({
    id:         requireString(c.id, 'collection.id'),
    name:       typeof c.name       === 'string' ? c.name       : '',
    definition: typeof c.definition === 'string' ? c.definition : '',
    // Not merely "is it a string": see readHexColor. A stored color reaches a
    // CSS background, so a non-hex one is dropped rather than passed through.
    color:      readHexColor(c.color, DEFAULT_COLLECTION_COLOR)
  }))

  const knownCollectionIds = new Set(collections.map(c => c.id))

  // ── Elements ─────────────────────────────────────────────────────────────
  const elements: Element[] = readRecordList(raw.elements, 'elements').map(e => ({
    id:         requireString(e.id, 'element.id'),
    name:       typeof e.name       === 'string' ? e.name       : '',
    // 3.0 files store 'description'; 4.0 files store 'definition'
    definition: typeof e.definition === 'string' ? e.definition
                : typeof e.description === 'string' ? e.description : '',
    weight:     openWeight(e.weight, 1),
    color:      readHexColor(e.color, DEFAULT_ELEMENT_COLOR),
    shape:      ELEMENT_SHAPES.includes(e.shape as Element['shape']) ? e.shape as Element['shape'] : 'circle',
    // Present only in 5.0 files; pre-5.0 elements get theirs from
    // liftMemberships below. IDs naming a collection that no longer exists are
    // dropped rather than carried as invisible cruft — nothing renders them,
    // and removeCollection prunes the same way.
    collectionIds: readStringArray(e.collectionIds).filter(id => knownCollectionIds.has(id))
  }))

  // ── Dimensions ───────────────────────────────────────────────────────────
  const dimensions: Dimension[] = readRecordList(raw.dimensions, 'dimensions').map(d => {
    const label = typeof d.label === 'string' ? d.label : ''
    const poles = parsePoles(label)
    return {
      id:    requireString(d.id, 'dimension.id'),
      label,
      // poleA/poleB may be missing in very old files — re-derive from label
      poleA: typeof d.poleA === 'string' ? d.poleA : poles.poleA,
      poleB: typeof d.poleB === 'string' ? d.poleB : poles.poleB,
      // 3.0 files store 'description'; 4.0 files store 'definition'
      definition: typeof d.definition === 'string' ? d.definition
                  : typeof d.description === 'string' ? d.description : '',
      weight: openWeight(d.weight, 1),
      // categories may be missing in old files — merge only known boolean flags
      categories: readCategories(d.categories)
    }
  })

  // ── Maps ─────────────────────────────────────────────────────────────────
  //
  // 'typeprojection' was a separate map type through Phase 5. It is now a
  // cartesian map with every blob selected — see readTypeIds. Files written by
  // this version only ever contain 'cartesian' and 'semantic'.
  const maps: MapConfig[] = readRecordList(raw.maps, 'maps').map(m => {
    // Settings shared by every map type, all sidebar-driven.
    const base = {
      id:           requireString(m.id, 'map.id'),
      showLabels:   m.showLabels   !== false,
      marks:        readMarkMode(m),
      sizeByWeight: m.sizeByWeight !== false,
      colorMode:    readColorMode(m),
      windowX:      readCoord(m.windowX, 100),
      windowY:      readCoord(m.windowY, 100),
      windowWidth:  readExtent(m.windowWidth, 600),
      windowHeight: readExtent(m.windowHeight, 500)
    }

    if (m.type === 'cartesian' || m.type === 'typeprojection') {
      // A pre-merge type-projection map becomes a cartesian map with the
      // collection overlay already switched on, so it opens looking as it did
      // before. blobStyle is dropped — the merged map always draws freeform
      // blobs — as is threshold, which no longer has anything to threshold.
      const wasCollectionMap = m.type === 'typeprojection'
      return {
        ...base,
        type:         'cartesian' as const,
        onlySelectedCollections: m.onlySelectedCollections === true,
        title:        typeof m.title === 'string' ? m.title : (wasCollectionMap ? 'Collection Map' : 'Map'),
        xDimensionId: typeof m.xDimensionId === 'string' ? m.xDimensionId : '',
        yDimensionId: typeof m.yDimensionId === 'string' ? m.yDimensionId : '',
        xFlipped:     m.xFlipped === true,
        yFlipped:     m.yFlipped === true,
        shownCollectionIds: readShownCollectionIds(m, collections, wasCollectionMap)
      }
    }
    if (m.type === 'semantic') {
      return {
        ...base,
        type:         'semantic' as const,
        title:        typeof m.title === 'string' ? m.title : 'Semantic Map',
        // Semantic maps had no weight sizing before the merge, so default it
        // OFF here rather than inheriting base's on-by-default — otherwise
        // every existing semantic map would open with resized dots.
        sizeByWeight: m.sizeByWeight === true,
        // Read plainly, not through readShownCollectionIds: no semantic map has
        // ever written showTypes or typeIds, so there is no legacy pairing to
        // reinterpret, and running one anyway could only invent a selection a
        // file never had. Files predating the shared field get no selection,
        // which is exactly how they used to draw.
        shownCollectionIds:  readStringArray(m.shownCollectionIds),
        elementIds:          readStringArray(m.elementIds),
        dimensionIds:        readStringArray(m.dimensionIds),
        flippedDimensionIds: readStringArray(m.flippedDimensionIds)
      }
    }
    throw new Error(`Unknown map type: ${String(m.type)}`)
  })

  // Pre-5.0 files carry membership as scores; 5.0 files already have it on the
  // elements, where re-running the lift would find no collection keys to move
  // and hand back empty memberships.
  const rawScores = readScores(raw.scores)
  const migrated = version === FORMAT_VERSION
    ? { elements, scores: rawScores }
    : liftMemberships(elements, collections, rawScores)

  return {
    filePath: null,           // always reset on open — caller sets it from the actual path
    isDirty: false,
    sessionMeta,
    elements: migrated.elements,
    collections,
    dimensions,
    scores: migrated.scores,
    maps,
    selectedElementId: null,
    selectedDimensionId: null,
    selectedCollectionId: null,
    activeTab: 'notes'
  }
}

/**
 * Opens packaged example data as a disposable working document. The bundled
 * resource is never adopted as a user file, and any edit should immediately
 * follow the normal unsaved-session path.
 */
export function deserializeBundledExample(json: string): AppState {
  return {
    ...deserializeSession(json),
    filePath: null,
    isDirty: true
  }
}

// ── Private helpers ───────────────────────────────────────────────────────────

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
}

function readRecordList(val: unknown, field: string): Record<string, unknown>[] {
  if (val === undefined) return []
  if (!Array.isArray(val)) throw new Error(`Invalid file format: ${field} must be a list`)
  for (const item of val) {
    if (!isRecord(item)) throw new Error(`Invalid file format: ${field} contains an invalid entry`)
  }
  return val as Record<string, unknown>[]
}

function readStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.filter((v): v is string => typeof v === 'string') : []
}

function readCategories(raw: unknown): Dimension['categories'] {
  const categories = defaultCategories()
  if (!isRecord(raw)) return categories
  for (const key of Object.keys(categories) as (keyof Dimension['categories'])[]) {
    if (typeof raw[key] === 'boolean') categories[key] = raw[key]
  }
  return categories
}

function readCoord(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback
  return Math.max(-MAX_WINDOW_COORD, Math.min(MAX_WINDOW_COORD, val))
}

function readExtent(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return fallback
  return Math.max(MIN_WINDOW_EXTENT, Math.min(MAX_WINDOW_EXTENT, val))
}

/**
 * Reads the score map, keeping only finite numbers.
 *
 * Every other field in this file is type-checked; this one used to be cast and
 * trusted, which let a hand-edited or malformed document put strings and objects
 * into the store. The symptom was misleading: drawing quietly produced NaN
 * coordinates, and the failure surfaced later at export, where `.toFixed()`
 * throws on a non-number — so a bad *import* looked like a broken *export*.
 *
 * Out-of-range numbers are kept as they are. Clamping them here would silently
 * rewrite a real analysis, and unlike a string a number at least means something.
 *
 * '__proto__' is skipped on both levels. JSON.parse makes it an ordinary own
 * property rather than a prototype write, but the assignments below would turn
 * it back into one, and nothing legitimate is named that.
 */
function readScores(raw: unknown): Study['scores'] {
  if (!isRecord(raw)) return {}

  const scores: Study['scores'] = {}
  for (const [elementId, row] of Object.entries(raw)) {
    if (elementId === '__proto__' || !isRecord(row)) continue

    const dimensionScores: Record<string, number | undefined> = {}
    for (const [dimensionId, value] of Object.entries(row)) {
      if (dimensionId === '__proto__') continue
      if (typeof value === 'number' && Number.isFinite(value)) {
        dimensionScores[dimensionId] = value
      }
    }
    scores[elementId] = dimensionScores
  }
  return scores
}

/** Throws a descriptive error if a required string field is missing or empty. */
function requireString(val: unknown, field: string): string {
  if (typeof val !== 'string' || !val) throw new Error(`Missing required field: ${field}`)
  return val
}
