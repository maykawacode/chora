import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppState, CartesianMapConfig } from '@/lib/types'
import * as parser from '@/io/parser'
import { newMapConfig } from '@/maps/mapTypes'
import { ELEMENT_SHAPES } from '@/lib/types'
import { blackTextContrast } from '@/lib/color'
import { DOT_DEFAULT_RADIUS, DOT_MAX_RADIUS, dotRadius } from '@/maps/shape'
import { useAppStore } from './appStore'
import {
  randomCollectionAssignments, randomCollectionColors, randomDimensionWeight, randomElementColors,
  randomElementShapes, randomElementWeights, scoresFromWeights
} from './transforms'
import { DEFAULT_PREFERENCES } from '@/lib/preferences'
import { usePrefsStore } from './prefsStore'
import {
  HistoryController,
  SCORE_HISTORY_OWNER,
  type HistoryAvailability
} from './history'

let controller: HistoryController

function state(): ReturnType<typeof useAppStore.getState> {
  return useAppStore.getState()
}

async function flushHistory(): Promise<void> {
  await Promise.resolve()
}

function cartesianMap(id = 'map-1', title = 'Map'): CartesianMapConfig {
  // Keep the same natural property order used by newly created map configs.
  return {
    id,
    type: 'cartesian',
    onlySelectedCollections: false,
    title,
    xDimensionId: 'dim-x',
    yDimensionId: 'dim-y',
    xFlipped: false,
    yFlipped: false,
    showLabels: true,
    marks: 'circle',
    sizeByWeight: true,
    colorMode: 'element',
    shownCollectionIds: [],
    windowX: 100,
    windowY: 110,
    windowWidth: 600,
    windowHeight: 500
  }
}

function importedState(name: string): AppState {
  return {
    filePath: null,
    isDirty: true,
    sessionMeta: { id: `session-${name}`, name, definition: '', notes: '' },
    elements: [{
      id: `element-${name}`,
      name,
      definition: '',
      weight: 1,
      color: '#9d9d53',
      shape: 'circle',
      collectionIds: []
    }],
    collections: [],
    dimensions: [],
    scores: {},
    maps: [],
    selectedElementId: null,
    selectedDimensionId: null,
    selectedCollectionId: null,
    activeTab: 'elements'
  }
}

beforeEach(() => {
  usePrefsStore.setState({ prefs: { ...DEFAULT_PREFERENCES } })
  state().resetToEmpty()
  useAppStore.setState({
    filePath: null,
    isDirty: false,
    selectedElementId: null,
    selectedDimensionId: null,
    selectedCollectionId: null,
    selectedElementIds: [],
    activeTab: 'elements'
  })
  controller = new HistoryController()
  controller.start()
})

afterEach(() => {
  controller.dispose()
})

describe('HistoryController', () => {
  it('serializes a study once across an edit, dirty check, selection and save', async () => {
    const serialize = vi.spyOn(parser, 'serializeSession')
    try {
      state().addElement('A')
      await flushHistory()
      state().selectElement(state().elements[0].id)
      controller.markSaved(controller.captureSave(), 'study.chora')
      expect(controller.captureCurrent().filePath).toBe('study.chora')
      expect(serialize).toHaveBeenCalledTimes(1)
      state().addElement('B')
      expect(serialize).toHaveBeenCalledTimes(2)
    } finally {
      serialize.mockRestore()
    }
  })

  it('shares untouched score rows and skips unchanged or invalid scores', () => {
    state().setScore('a', 'x', 1)
    state().setScore('b', 'x', 2)
    const before = state().scores
    state().setScore('a', 'x', 1)
    state().setScore('a', 'y', NaN)
    expect(state().scores).toBe(before)
    state().setScores([
      { elementId: 'a', targetId: 'x', value: 3 },
      { elementId: 'a', targetId: 'y', value: 4 },
      { elementId: 'a', targetId: 'x', value: 5 },
      { elementId: 'c', targetId: 'x', value: 0 }
    ])
    expect(state().scores.a).toEqual({ x: 5, y: 4 })
    expect(state().scores.b).toBe(before.b)
    expect(state().scores.c).toEqual({ x: 0 })
    expect(before.a).toEqual({ x: 1 })
    controller.undo()
    expect(state().scores).toEqual(before)
  })

  it('writes each bulk action once and can undo each independently', () => {
    state().addElement('A')
    state().addElement('B')
    const ids = state().elements.map(e => e.id)
    const group = state().addCollection('Group')
    state().selectElements(ids, ids[0])
    const notify = vi.fn()
    const stop = useAppStore.subscribe(notify)
    try {
      state().addDimensions([{ label: 'A–B' }, { label: 'C–D' }])
      state().updateElements(ids, { weight: 42 }, { [group]: true })
      state().removeElements(ids)
      expect(notify).toHaveBeenCalledTimes(3)
      expect(state().selectedElementIds).toEqual([])
      expect(state().selectedElementId).toBeNull()
      controller.undo()
      expect(state().elements.map(e => e.weight)).toEqual([42, 42])
      expect(state().elements.map(e => e.collectionIds)).toEqual([[group], [group]])
      controller.undo()
      expect(state().elements.map(e => e.weight)).toEqual([1, 1])
      expect(state().dimensions).toHaveLength(2)
      controller.undo()
      expect(state().dimensions).toEqual([])
    } finally {
      stop()
    }
  })

  it('prunes deleted map references and restores them in the same undo step', () => {
    state().addDimension('A')
    state().addDimension('B')
    const [a, b] = state().dimensions.map(d => d.id)
    const c = state().addCollection('Group')
    for (const type of ['semantic', 'cartesian'] as const) {
      const map = newMapConfig(type, { dimensionIds: [a, b], maps: [], marks: 'circle', showLabels: true })
      if (map.type === 'semantic') map.flippedDimensionIds = [a]
      state().addMap({ ...map, shownCollectionIds: [c] })
    }
    const before = state().maps
    state().removeDimension(a)
    expect(state().maps[0]).toMatchObject({ dimensionIds: [b], flippedDimensionIds: [] })
    expect(state().maps[1]).toMatchObject({ xDimensionId: '', yDimensionId: b })
    state().removeCollection(c)
    expect(state().maps.map(map => map.shownCollectionIds)).toEqual([[], []])
    controller.undo()
    expect(state().maps[0].shownCollectionIds).toEqual([c])
    controller.undo()
    expect(state().maps).toEqual(before)
  })

  it('uses the preferred color and shape for new elements', () => {
    usePrefsStore.setState({
      prefs: {
        ...DEFAULT_PREFERENCES,
        defaultElementColor: '#123456',
        defaultElementShape: 'diamond'
      }
    })

    state().addElement('Alpha')

    expect(state().elements[0]).toMatchObject({ color: '#123456', shape: 'diamond' })
  })

  it('captures one atomic mutation and restores it with undo and redo', () => {
    state().addElement('Alpha')

    expect(controller.pastCount).toBe(1)
    expect(controller.canUndo).toBe(true)
    expect(state().elements.map(element => element.name)).toEqual(['Alpha'])

    expect(controller.undo()).toBe(true)
    expect(state().elements).toEqual([])
    expect(controller.canRedo).toBe(true)

    expect(controller.redo()).toBe(true)
    expect(state().elements.map(element => element.name)).toEqual(['Alpha'])
  })

  it('retains only the latest 50 actions', () => {
    for (let i = 0; i < 55; i++) state().addElement(`Element ${i}`)

    expect(controller.pastCount).toBe(50)
    for (let i = 0; i < 50; i++) expect(controller.undo()).toBe(true)

    expect(controller.undo()).toBe(false)
    expect(state().elements.map(element => element.name)).toEqual([
      'Element 0', 'Element 1', 'Element 2', 'Element 3', 'Element 4'
    ])
  })

  it('invalidates redo after a new branch', () => {
    state().addElement('Alpha')
    state().addElement('Beta')
    controller.undo()
    expect(controller.canRedo).toBe(true)

    state().addElement('Gamma')

    expect(controller.canRedo).toBe(false)
    expect(controller.redo()).toBe(false)
    expect(state().elements.map(element => element.name)).toEqual(['Alpha', 'Gamma'])
  })

  it('suppresses semantic no-ops and repairs their dirty flag after notification', async () => {
    controller.replaceDocument(() => state().addElement('Alpha'))
    const id = state().elements[0].id

    state().updateElement(id, { name: 'Alpha' })
    await flushHistory()

    expect(controller.pastCount).toBe(0)
    expect(state().isDirty).toBe(false)
  })

  it('groups many mutations into one transaction without closing a nested same-owner run', () => {
    controller.begin(SCORE_HISTORY_OWNER)
    state().addElement('Alpha')
    controller.run(SCORE_HISTORY_OWNER, () => {
      state().addElement('Beta')
      state().addElement('Gamma')
    })

    expect(controller.activeOwner).toBe(SCORE_HISTORY_OWNER)
    expect(controller.pastCount).toBe(0)
    expect(controller.canUndo).toBe(true)

    controller.end(SCORE_HISTORY_OWNER)
    expect(controller.pastCount).toBe(1)
    controller.undo()
    expect(state().elements).toEqual([])
  })

  it('drops a transaction whose mutations return exactly to its starting frame', () => {
    controller.replaceDocument(() => state().addElement('Alpha'))
    const id = state().elements[0].id

    controller.begin(SCORE_HISTORY_OWNER)
    state().updateElement(id, { definition: 'temporary' })
    state().updateElement(id, { definition: '' })
    controller.end(SCORE_HISTORY_OWNER)

    expect(controller.pastCount).toBe(0)
    expect(state().isDirty).toBe(false)
  })

  it('closes and records a compound transaction even when its callback throws', () => {
    expect(() => controller.run(SCORE_HISTORY_OWNER, () => {
      state().addElement('Partial result')
      throw new Error('failed compound action')
    })).toThrow('failed compound action')

    expect(controller.activeOwner).toBeNull()
    expect(controller.pastCount).toBe(1)
    controller.undo()
    expect(state().elements).toEqual([])
  })

  it('defensively commits a leaked owner and ignores its late end message', () => {
    controller.begin('map:1')
    state().addElement('First map edit')

    controller.begin('map:2')
    state().addElement('Second map edit')
    controller.end('map:1')

    expect(controller.activeOwner).toBe('map:2')
    controller.end('map:2')
    expect(controller.pastCount).toBe(2)
  })

  it('restores the exact random result on redo rather than rerunning the operation', () => {
    controller.replaceDocument(() => {
      state().addElement('Alpha')
      state().addElement('Beta')
    })

    state().transform(randomElementWeights)
    const randomWeights = state().elements.map(element => element.weight)
    controller.undo()
    controller.redo()

    expect(state().elements.map(element => element.weight)).toEqual(randomWeights)
  })

  it('scales the actual Element weight range into Dimension scores', () => {
    controller.replaceDocument(() => {
      state().addElement('Light')
      state().addElement('Middle')
      state().addElement('Heavy')
      state().addDimension('Low–High')
    })
    const [light, middle, heavy] = state().elements
    state().updateElement(light.id, { weight: 0 })
    state().updateElement(middle.id, { weight: 125 })
    state().updateElement(heavy.id, { weight: 250 })

    const dimensionId = state().dimensions[0].id
    state().transform(scoresFromWeights(dimensionId, false))

    expect(state().scores[light.id][dimensionId]).toBe(0)
    expect(state().scores[middle.id][dimensionId]).toBe(0.5)
    expect(state().scores[heavy.id][dimensionId]).toBe(1)
  })

  it('sanitizes Element weights without imposing an upper ceiling', () => {
    controller.replaceDocument(() => state().addElement('Alpha'))
    const id = state().elements[0].id

    state().updateElement(id, { weight: 500 })
    expect(state().elements[0].weight).toBe(500)

    state().updateElement(id, { weight: -10 })
    expect(state().elements[0].weight).toBe(0)
  })

  it('sanitizes Dimension weights without imposing an upper ceiling', () => {
    controller.replaceDocument(() => state().addDimension('Low–High'))
    const id = state().dimensions[0].id

    state().updateDimension(id, { weight: 500 })
    expect(state().dimensions[0].weight).toBe(500)

    state().updateDimension(id, { weight: -10 })
    expect(state().dimensions[0].weight).toBe(0)
  })

  it('randomizes element colors that remain readable under black text', () => {
    controller.replaceDocument(() => {
      state().addElement('Alpha')
      state().addElement('Beta')
    })

    state().transform(randomElementColors)

    for (const element of state().elements) {
      expect(blackTextContrast(element.color)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('randomizes Dimension weights, Collection colors, and Element shapes', () => {
    controller.replaceDocument(() => {
      state().addElement('Alpha')
      state().addElement('Beta')
      state().addDimension('Low–High')
      state().addDimension('Near–Far')
      state().addCollection('A')
      state().addCollection('B')
    })

    for (const { id } of state().dimensions) state().transform(randomDimensionWeight(id))
    state().transform(randomCollectionColors)
    state().transform(randomElementShapes)

    for (const dimension of state().dimensions) {
      expect(Number.isInteger(dimension.weight)).toBe(true)
      expect(dimension.weight).toBeGreaterThanOrEqual(1)
      expect(dimension.weight).toBeLessThanOrEqual(100)
    }
    for (const collection of state().collections) {
      expect(blackTextContrast(collection.color)).toBeGreaterThanOrEqual(4.5)
    }
    for (const element of state().elements) {
      expect(ELEMENT_SHAPES).toContain(element.shape)
    }
  })

  it('randomizes every Element-to-Collection assignment independently', () => {
    controller.replaceDocument(() => {
      state().addElement('Alpha')
      state().addElement('Beta')
      state().addCollection('A')
      state().addCollection('B')
    })
    const [a, b] = state().collections
    const random = vi.spyOn(Math, 'random')
      .mockReturnValueOnce(0.1).mockReturnValueOnce(0.9)
      .mockReturnValueOnce(0.9).mockReturnValueOnce(0.1)

    state().transform(randomCollectionAssignments)

    expect(state().elements.map(element => element.collectionIds)).toEqual([[a.id], [b.id]])
    random.mockRestore()
  })

  it('ignores navigation and prunes only selections invalidated by restoration', () => {
    controller.replaceDocument(() => state().addElement('Alpha'))
    const alphaId = state().elements[0].id

    state().selectElement(alphaId)
    state().selectElements([alphaId])
    state().setActiveTab('scores')
    expect(controller.pastCount).toBe(0)

    state().duplicateElement(alphaId)
    const copyId = state().selectedElementId!
    state().selectElements([alphaId, copyId])

    controller.undo()

    expect(state().activeTab).toBe('scores')
    expect(state().selectedElementId).toBeNull()
    expect(state().selectedElementIds).toEqual([alphaId])
  })

  it('makes New/Open replacements clean and clears both stacks', () => {
    state().addElement('Alpha')
    state().addElement('Beta')
    controller.undo()
    expect(controller.availability).toEqual({ canUndo: true, canRedo: true })

    controller.replaceDocument(() => state().loadSession(importedState('Opened')))

    expect(controller.availability).toEqual({ canUndo: false, canRedo: false })
    expect(state().isDirty).toBe(false)
    expect(state().elements[0].name).toBe('Opened')
  })

  it('starts a bundled example as unsaved without retaining prior history', () => {
    state().addElement('Prior document')

    controller.replaceUnsavedDocument(() => state().loadSession(importedState('Example')))

    expect(controller.availability).toEqual({ canUndo: false, canRedo: false })
    expect(state().filePath).toBeNull()
    expect(state().isDirty).toBe(true)
    expect(state().elements[0].name).toBe('Example')

    state().addElement('Exploration')
    controller.undo()

    expect(state().elements.map(element => element.name)).toEqual(['Example'])
    expect(state().isDirty).toBe(true)
  })

  it('rolls back a partial document replacement when its callback throws', () => {
    controller.replaceDocument(() => state().addElement('Original'))

    expect(() => controller.replaceDocument(() => {
      state().addElement('Partial replacement')
      throw new Error('open failed')
    })).toThrow('open failed')

    expect(state().elements.map(element => element.name)).toEqual(['Original'])
    expect(state().isDirty).toBe(false)
    expect(controller.pastCount).toBe(0)
  })

  it('treats Import as one replacement and restores its prior file identity', () => {
    controller.replaceDocument(() => {
      state().addElement('Original')
      useAppStore.setState({ filePath: '/sessions/original.mtda' })
    })

    controller.replaceUndoable(() => state().loadSession(importedState('Imported')))
    expect(state().filePath).toBeNull()
    expect(state().isDirty).toBe(true)

    controller.undo()
    expect(state().elements[0].name).toBe('Original')
    expect(state().filePath).toBe('/sessions/original.mtda')

    controller.redo()
    expect(state().elements[0].name).toBe('Imported')
    expect(state().filePath).toBeNull()
  })

  it('tracks the exact saved frame across undo, redo, and save-after-undo', async () => {
    state().addElement('Alpha')
    const id = state().elements[0].id
    const firstSave = controller.captureSave()
    expect(controller.markSaved(firstSave, '/sessions/work.mtda')).toBe(true)
    expect(state().isDirty).toBe(false)

    state().updateElement(id, { definition: 'changed' })
    await flushHistory()
    expect(state().isDirty).toBe(true)

    controller.undo()
    expect(state().isDirty).toBe(false)
    controller.redo()
    expect(state().isDirty).toBe(true)

    controller.undo()
    const secondSave = controller.captureSave()
    expect(controller.markSaved(secondSave, '/sessions/saved-after-undo.mtda')).toBe(true)
    expect(controller.canRedo).toBe(true)
    expect(state().isDirty).toBe(false)

    controller.redo()
    expect(state().filePath).toBe('/sessions/saved-after-undo.mtda')
    expect(state().isDirty).toBe(true)
  })

  it('renames without saving, dirtying, or entering history', async () => {
    state().addElement('Alpha')
    const id = state().elements[0].id
    expect(controller.markSaved(controller.captureSave(), 'browser:/1/first.chora')).toBe(true)

    controller.retarget('browser:/2/renamed.chora')
    expect(state().filePath).toBe('browser:/2/renamed.chora')
    expect(state().isDirty).toBe(false)
    expect(controller.pastCount).toBe(1)

    state().updateElement(id, { definition: 'changed' })
    await flushHistory()
    controller.retarget('browser:/3/again.chora')
    expect(state().isDirty).toBe(true)

    // Undo returns the content to the saved frame and keeps the new name.
    controller.undo()
    expect(state().filePath).toBe('browser:/3/again.chora')
    expect(state().isDirty).toBe(false)
    controller.undo()
    expect(state().filePath).toBe('browser:/3/again.chora')
  })

  it('keeps an unsaved document unsaved when it is renamed', () => {
    controller.replaceUnsavedDocument(() => state().addElement('Example'))
    controller.retarget('browser:/1/named.chora')
    expect(state().filePath).toBe('browser:/1/named.chora')
    expect(state().isDirty).toBe(true)
  })

  it('keeps newer edits dirty when an earlier asynchronous save completes', () => {
    state().addElement('Alpha')
    const token = controller.captureSave()

    state().addElement('Beta')
    expect(controller.markSaved(token, '/sessions/work.mtda')).toBe(true)

    expect(state().filePath).toBe('/sessions/work.mtda')
    expect(state().isDirty).toBe(true)
    expect(controller.pastCount).toBe(2)
  })

  it('rebases a transaction begun while Save As is in flight', () => {
    controller.replaceDocument(() => state().addElement('Alpha'))
    const id = state().elements[0].id
    const token = controller.captureSave()

    // Merely focusing a field while the write completes must not create an
    // action whose only difference is the pre-Save-As path.
    controller.begin(SCORE_HISTORY_OWNER)
    expect(controller.markSaved(token, '/sessions/new.mtda')).toBe(true)
    controller.end(SCORE_HISTORY_OWNER)
    expect(controller.pastCount).toBe(0)

    // If the focused field changes before a later write completes, its one real
    // history entry is rebased while active and stays on the new path when undone.
    const secondToken = controller.captureSave()
    controller.begin(SCORE_HISTORY_OWNER)
    state().updateElement(id, { definition: 'edited after save began' })
    expect(controller.markSaved(secondToken, '/sessions/newer.mtda')).toBe(true)
    controller.end(SCORE_HISTORY_OWNER)
    expect(controller.pastCount).toBe(1)

    controller.undo()
    expect(state().filePath).toBe('/sessions/newer.mtda')
    expect(state().elements[0].definition).toBe('')
    expect(state().isDirty).toBe(false)
  })

  it('rejects stale save completion after a document replacement', () => {
    state().addElement('Alpha')
    const token = controller.captureSave()

    controller.replaceDocument(() => state().loadSession(importedState('Opened')))

    expect(controller.markSaved(token, '/sessions/stale.mtda')).toBe(false)
    expect(state().filePath).toBeNull()
    expect(state().isDirty).toBe(false)
  })

  it('rejects stale save completion after an undoable Import replacement', () => {
    state().addElement('Original')
    const token = controller.captureSave()

    controller.replaceUndoable(() => state().loadSession(importedState('Imported')))

    expect(controller.markSaved(token, '/sessions/stale-import.mtda')).toBe(false)
    expect(state().elements[0].name).toBe('Imported')
    expect(state().filePath).toBeNull()
  })

  it('rebases all frame paths after Save As so undo never reverts the path', () => {
    controller.replaceDocument(() => {
      state().addElement('Alpha')
      useAppStore.setState({ filePath: '/sessions/old.mtda' })
    })
    state().addElement('Beta')
    controller.undo()

    const token = controller.captureSave()
    controller.markSaved(token, '/sessions/new.mtda')
    controller.redo()
    expect(state().filePath).toBe('/sessions/new.mtda')
    controller.undo()
    expect(state().filePath).toBe('/sessions/new.mtda')
  })

  it('does not record suspended geometry maintenance', () => {
    controller.replaceDocument(() => state().addMap(cartesianMap()))

    controller.suspend(() => {
      state().updateMapConfig('map-1', {
        windowX: 700,
        windowY: 710,
        windowWidth: 900,
        windowHeight: 800
      })
    })

    expect(controller.pastCount).toBe(0)
    expect(state().maps[0].windowX).toBe(700)
  })

  it('preserves current geometry for a surviving map during restore', () => {
    controller.replaceDocument(() => state().addMap(cartesianMap()))
    state().updateMapConfig('map-1', { title: 'Renamed' })
    controller.suspend(() => state().updateMapConfig('map-1', {
      windowX: 777,
      windowY: 778,
      windowWidth: 901,
      windowHeight: 801
    }))

    controller.undo()

    expect(state().maps[0]).toMatchObject({
      title: 'Map',
      windowX: 777,
      windowY: 778,
      windowWidth: 901,
      windowHeight: 801
    })
  })

  it('restores captured geometry when undo brings back a deleted map', () => {
    controller.replaceDocument(() => state().addMap(cartesianMap()))
    state().removeMap('map-1')

    controller.undo()

    expect(state().maps[0]).toMatchObject({
      id: 'map-1',
      windowX: 100,
      windowY: 110,
      windowWidth: 600,
      windowHeight: 500
    })
  })

  it('keeps a newly created map frame byte-stable through saved undo and redo', () => {
    state().addMap(cartesianMap())
    const saved = controller.captureSave()
    controller.markSaved(saved, '/sessions/map.mtda')

    state().updateMapConfig('map-1', { title: 'Renamed' })
    controller.undo()
    expect(state().isDirty).toBe(false)

    controller.redo()
    expect(state().isDirty).toBe(true)
    controller.undo()
    expect(state().isDirty).toBe(false)
  })

  it('emits availability immediately and while the first transaction is active', () => {
    const seen: HistoryAvailability[] = []
    const listener = vi.fn((value: HistoryAvailability) => seen.push(value))
    const unsubscribe = controller.onAvailability(listener)

    expect(seen).toEqual([{ canUndo: false, canRedo: false }])

    controller.begin(SCORE_HISTORY_OWNER)
    state().addElement('Alpha')
    expect(seen.at(-1)).toEqual({ canUndo: true, canRedo: false })

    controller.end(SCORE_HISTORY_OWNER)
    controller.undo()
    expect(seen.at(-1)).toEqual({ canUndo: false, canRedo: true })

    unsubscribe()
    state().addElement('Beta')
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe('dotRadius', () => {
  it('uses the complete current range while retaining the default size', () => {
    const weighted = cartesianMap()
    const range = { min: 0, max: 250 }
    expect(dotRadius(weighted, 0, range)).toBe(DOT_DEFAULT_RADIUS)
    expect(dotRadius(weighted, 125, range)).toBe(41)
    expect(dotRadius(weighted, 250, range)).toBe(76)
    expect(DOT_MAX_RADIUS.cartesian).toBe(76)

    expect(dotRadius({ ...weighted, sizeByWeight: false }, 250, range))
      .toBe(DOT_DEFAULT_RADIUS)
  })

  it('uses and bounds the preferred base radius', () => {
    const weighted = cartesianMap()
    const range = { min: 0, max: 250 }

    expect(dotRadius(weighted, 0, range, 10)).toBe(10)
    expect(dotRadius(weighted, 125, range, 10)).toBe(43)
    expect(dotRadius({ ...weighted, sizeByWeight: false }, 250, range, 10)).toBe(10)
    expect(dotRadius(weighted, 0, range, 100)).toBe(16)
  })
})
