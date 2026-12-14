// ── Application state store ───────────────────────────────────────────────────
//
// Single source of truth for all study data: elements, collections,
// dimensions, scores, and map configurations. Score views and map tiles read
// and write through this one Zustand store directly.

import { create } from 'zustand'
import type {
  AppState, Element, Collection, Dimension, DimensionCategories, SessionMeta,
  MapConfig, CartesianMapConfig, SemanticMapConfig, Tab
} from '@/lib/types'
import { paletteColor } from '@/lib/color'
import { defaultSessionMeta, newCollection, newDimension, newElement } from '@/lib/types'
import { usePrefsStore } from './prefsStore'
import { openWeight } from '@/lib/numericRange'
import type { Transform } from './transforms'

// ── Store interface ───────────────────────────────────────────────────────────

/** One score write: element × dimension → value. */
export interface ScoreEntry {
  elementId: string
  targetId:  string
  value:     number
}

interface AppStore extends AppState {
  // Session metadata
  updateSessionMeta: (changes: Partial<SessionMeta>) => void

  // Elements
  addElement:       (name: string, color?: string) => void
  duplicateElement: (id: string) => void
  updateElement:    (id: string, changes: Partial<Element>) => void
  updateElements: (ids: string[], fields: Partial<Element>, membership?: Record<string, boolean>) => void
  removeElements: (ids: string[]) => void

  // Collections
  addCollection:    (name: string) => string
  updateCollection: (id: string, changes: Partial<Collection>) => void
  removeCollection: (id: string) => void

  // Membership — binary, and an attribute of the element like its color or shape
  setElementsCollection:   (elementIds: string[], collectionId: string, member: boolean) => void

  // Dimensions
  addDimension:    (label: string) => void
  addDimensions:   (items: { label: string; categories?: DimensionCategories }[]) => void
  updateDimension: (id: string, changes: Partial<Dimension>) => void
  removeDimension: (id: string) => void

  // Scores (dimension scores; membership is not a score — see above)
  setScore:   (elementId: string, targetId: string, value: number) => void
  setScores:  (entries: ScoreEntry[]) => void

  // Maps
  addMap:          (config: MapConfig) => void
  updateMapConfig: (id: string, changes: Partial<CartesianMapConfig> | Partial<SemanticMapConfig>) => void
  removeMap:       (id: string) => void

  /** Applies a whole-study conversion (store/transforms.ts) as one update. */
  transform: (fn: Transform) => void

  // Score Window navigation
  selectElement:    (id: string | null) => void
  selectDimension:  (id: string | null) => void
  selectCollection: (id: string | null) => void
  setActiveTab:     (tab: Tab) => void

  // Multi-select (not persisted; shared between lists and map tiles)
  selectedElementIds:     string[]
  selectElements:          (ids: string[], anchor?: string | null) => void
  toggleElementSelection:  (id: string) => void
  clearElementSelection:   () => void

  // Session lifecycle
  loadSession:  (state: AppState, options?: { openSidebars?: boolean }) => void
  resetToEmpty: () => void
  /** Counts studies loaded or started (open, import, New); not part of the study. */
  studyLoads: number
  /** Maps loaded with their sidebar open (bundled example); transient, not persisted. */
  initialSidebarMapIds: string[]
}

function safeWeightChanges<T extends { weight: number }>(changes: Partial<T>): Partial<T> {
  return changes.weight === undefined
    ? changes
    : { ...changes, weight: openWeight(changes.weight) }
}

// ── Initial empty state ───────────────────────────────────────────────────────

const emptyState: AppState = {
  filePath: null,
  isDirty: false,
  sessionMeta: defaultSessionMeta(),
  elements: [],
  collections: [],
  dimensions: [],
  scores: {},
  maps: [],
  selectedElementId: null,
  selectedDimensionId: null,
  selectedCollectionId: null,
  activeTab: 'notes'
}

// ── Store implementation ──────────────────────────────────────────────────────

export const useAppStore = create<AppStore>((set, get) => ({
  ...emptyState,
  selectedElementIds: [],

  // ── Session metadata ─────────────────────────────────────────────────────

  updateSessionMeta: (changes) => set((s) => ({
    sessionMeta: { ...s.sessionMeta, ...changes },
    isDirty: true
  })),

  // ── Elements ────────────────────────────────────────────────────────────────

  addElement: (name, color) => set((s) => {
    const prefs = usePrefsStore.getState().prefs
    const el = newElement(name, { color: color ?? prefs.defaultElementColor, shape: prefs.defaultElementShape })
    return { elements: [...s.elements, el], isDirty: true }
  }),

  // Creates a copy of the element immediately after the original in the list.
  // The copy gets a new UUID, a " copy" name suffix, and all scores from the
  // original so it starts positioned identically on every map. Its memberships
  // ride along in the spread, so it also starts inside the same blobs.
  duplicateElement: (id) => set((s) => {
    const idx = s.elements.findIndex(e => e.id === id)
    if (idx < 0) return s
    const original = s.elements[idx]
    const copy: Element = { ...original, id: crypto.randomUUID(), name: `${original.name} copy` }
    // Insert the copy right after the original rather than appending to the end
    const elements = [
      ...s.elements.slice(0, idx + 1),
      copy,
      ...s.elements.slice(idx + 1)
    ]
    return {
      elements,
      scores: { ...s.scores, [copy.id]: { ...s.scores[id] } },
      selectedElementIds: [],
      selectedElementId: copy.id,   // select the new copy so the user can rename it immediately
      isDirty: true
    }
  }),

  updateElement: (id, changes) => get().updateElements([id], changes),

  // Resolve membership against each current element in the same store write.
  updateElements: (ids, fields, membership = {}) => set(s => {
    const targets = new Set(ids)
    const patch = safeWeightChanges(fields)
    const toggles = Object.entries(membership).filter(([id]) => s.collections.some(c => c.id === id))
    if (!targets.size || (!toggles.length && !Object.keys(patch).length)) return s
    const elements = s.elements.map(el => {
      if (!targets.has(el.id)) return el
      const next = { ...el, ...patch }
      if (toggles.length) {
        const members = new Set(next.collectionIds)
        for (const [id, member] of toggles) {
          if (member) members.add(id)
          else members.delete(id)
        }
        next.collectionIds = [...members]
      }
      return next
    })
    return { elements, isDirty: true }
  }),

  removeElements: ids => set(s => {
    if (!ids.length) return s
    const removed = new Set(ids)
    const scores = { ...s.scores }
    for (const id of removed) delete scores[id]
    return {
      elements: s.elements.filter(e => !removed.has(e.id)),
      scores,
      selectedElementId: s.selectedElementId && removed.has(s.selectedElementId) ? null : s.selectedElementId,
      selectedElementIds: s.selectedElementIds.filter(id => !removed.has(id)),
      isDirty: true
    }
  }),

  // ── Collections ──────────────────────────────────────────────────────────────

  // New collections take the next palette color rather than a shared default
  // gray. A gray default made every collection identical, so coloring a map by
  // collection looked broken and — worse — dragged multi-collection mixes
  // toward gray.
  addCollection: (name) => {
    const collection = newCollection(name)
    set((s) => ({
      collections: [...s.collections, { ...collection, color: paletteColor(s.collections.length) }],
      isDirty: true
    }))
    return collection.id
  },

  updateCollection: (id, changes) => set((s) => ({
    collections: s.collections.map(c => c.id === id ? { ...c, ...changes } : c),
    isDirty: true
  })),

  // Removes the collection and drops it from every element that belonged to it,
  // so no element is left pointing at a collection that no longer exists.
  removeCollection: (id) => set((s) => ({
    collections: s.collections.filter(c => c.id !== id),
    elements: s.elements.map(el => el.collectionIds.includes(id)
      ? { ...el, collectionIds: el.collectionIds.filter(cid => cid !== id) }
      : el),
    maps: s.maps.map(map => map.shownCollectionIds.includes(id)
      ? { ...map, shownCollectionIds: map.shownCollectionIds.filter(cid => cid !== id) }
      : map),
    selectedCollectionId: s.selectedCollectionId === id ? null : s.selectedCollectionId,
    isDirty: true
  })),

  // ── Membership ───────────────────────────────────────────────────────────────
  //
  // Membership is an element attribute (like color or shape) rather than a score.

  // Drives every listed element to the same membership state, rather than
  // flipping each independently — a mixed selection resolves to one answer.
  setElementsCollection: (ids, collectionId, member) =>
    get().updateElements(ids, {}, { [collectionId]: member }),

  // ── Dimensions ──────────────────────────────────────────────────────────────

  addDimension: label => get().addDimensions([{ label }]),

  addDimensions: items => set(s => {
    if (!items.length) return s
    const added = items.map(({ label, categories }) => newDimension(label, categories ? { categories } : {}))
    return { dimensions: [...s.dimensions, ...added], isDirty: true }
  }),

  updateDimension: (id, changes) => set(s => ({
    dimensions: s.dimensions.map(d => {
      if (d.id !== id) return d
      const next = { ...d, ...safeWeightChanges(changes) }
      if (next.poleA !== d.poleA || next.poleB !== d.poleB) next.label = `${next.poleA}–${next.poleB}`
      return next
    }),
    isDirty: true
  })),

  removeDimension: (id) => set((s) => {
    const remaining = s.dimensions.filter(d => d.id !== id)
    // Prune this dimension's scores from every element to keep the score map clean
    const scores: typeof s.scores = {}
    for (const [elId, dimScores] of Object.entries(s.scores)) {
      const { [id]: _removed, ...rest } = dimScores
      scores[elId] = rest
    }
    return {
      dimensions: remaining,
      // Keep Cartesian tiles available for choosing a replacement axis.
      maps: s.maps.map(map => {
        if (map.type === 'cartesian') {
          if (map.xDimensionId !== id && map.yDimensionId !== id) return map
          return {
            ...map,
            xDimensionId: map.xDimensionId === id ? '' : map.xDimensionId,
            yDimensionId: map.yDimensionId === id ? '' : map.yDimensionId
          }
        }
        if (!map.dimensionIds.includes(id) && !map.flippedDimensionIds.includes(id)) return map
        return {
          ...map,
          dimensionIds: map.dimensionIds.filter(d => d !== id),
          flippedDimensionIds: map.flippedDimensionIds.filter(d => d !== id)
        }
      }),
      scores,
      selectedDimensionId: s.selectedDimensionId === id ? null : s.selectedDimensionId,
      isDirty: true
    }
  }),

  // ── Scores ──────────────────────────────────────────────────────────────────

  setScore: (elementId, targetId, value) => set((s) => ({
    scores: {
      ...s.scores,
      [elementId]: { ...s.scores[elementId], [targetId]: value }
    },
    isDirty: true
  })),

  // Applies many score changes as one update. Dragging a multi-selection writes
  // two scores per selected element on every mouse-move; done one at a time that
  // is a store update — and so a re-render and a full state broadcast — per
  // element per frame. Callers pass at least one entry.
  setScores: (entries) => set((s) => {
    const scores = { ...s.scores }
    for (const { elementId, targetId, value } of entries) {
      scores[elementId] = { ...scores[elementId], [targetId]: value }
    }
    return { scores, isDirty: true }
  }),

  // ── Maps ────────────────────────────────────────────────────────────────────

  addMap: (config) => set((s) => ({
    maps: [...s.maps, config],
    isDirty: true
  })),

  updateMapConfig: (id, changes) => set((s) => ({
    maps: s.maps.map(m => m.id === id ? { ...m, ...changes } as MapConfig : m),
    isDirty: true
  })),

  removeMap: (id) => set((s) => ({
    maps: s.maps.filter(m => m.id !== id),
    isDirty: true
  })),

  // Conversions batch-modify several slices at once, so they apply here as one
  // update; an empty result changes nothing and leaves the study clean.
  transform: (fn) => set((s) => {
    const changes = fn(s)
    return Object.keys(changes).length === 0 ? s : { ...changes, isDirty: true }
  }),

  // ── Navigation ───────────────────────────────────────────────────────────────

  selectElement:    (id) => set({ selectedElementId: id }),
  selectDimension:  (id) => set({ selectedDimensionId: id }),
  selectCollection: (id) => set({ selectedCollectionId: id }),
  setActiveTab:     (tab) => set({ activeTab: tab }),

  selectElements:         (ids, anchor = get().selectedElementId) => set({ selectedElementIds: ids, selectedElementId: anchor }),
  toggleElementSelection: (id) => set((s) => ({
    selectedElementIds: s.selectedElementIds.includes(id)
      ? s.selectedElementIds.filter(x => x !== id)
      : [...s.selectedElementIds, id]
  })),
  clearElementSelection:  () => set({ selectedElementIds: [] }),

  // ── Session lifecycle ────────────────────────────────────────────────────────

  // Replaces the entire store state (used by file open and spreadsheet import).
  loadSession: (state, options) => set(s => ({
    ...state,
    selectedElementIds: [],
    studyLoads: s.studyLoads + 1,
    initialSidebarMapIds: options?.openSidebars ? state.maps.map(m => m.id) : []
  })),

  // Resets to an empty session (File → New)
  resetToEmpty: () => set(s => ({
    ...emptyState,
    sessionMeta: defaultSessionMeta(),
    selectedElementIds: [],
    studyLoads: s.studyLoads + 1,
    initialSidebarMapIds: []
  })),
  studyLoads: 0,
  initialSidebarMapIds: []
}))
