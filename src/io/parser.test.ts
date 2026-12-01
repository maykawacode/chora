// ── Parser migration tests ────────────────────────────────────────────────────
//
// Exercised against the real sessions in Data/, not fixtures: the 4.0 → 5.0
// change moves membership out of the score map, and the only convincing proof
// it does so faithfully is running it over files that were actually authored by
// hand. Fixtures would only ever contain the cases we already thought of.
//
// If Data/ is empty or missing the suite skips rather than fails — it is the
// author's working folder, not a committed fixture set.
//
// Because it is the working folder, it fills up with 5.0 files as soon as the
// app can write them — every save lands one there. So the version each file
// declares decides what is being asserted, rather than every file being treated
// as a 4.0 waiting to be migrated:
//
//   4.0 — memberships must be derived from the score map at the 0.5 threshold
//   5.0 — already migrated; memberships must survive a re-read untouched
//
// Both cases share everything else, including the invariant that matters most
// (no collection ever appears as a key in the score map).

import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { deserializeBundledExample, deserializeSession, serializeSession } from './parser'

const DATA_DIR = resolve(process.cwd(), '../Data')
const BUNDLED_EXAMPLE = resolve(
  process.cwd(),
  'resources/examples/sample-dataset.chora'
)

const sessionFiles = existsSync(DATA_DIR)
  ? readdirSync(DATA_DIR).filter(f => f.endsWith('.mtda'))
  : []

describe('Bundled example', () => {
  it('meets the release-plan content bounds and opens with one Cartesian map showing all elements', () => {
    const state = deserializeSession(readFileSync(BUNDLED_EXAMPLE, 'utf8'))

    expect(state.sessionMeta.name).toBe('Vegetables — Example Comparison')
    expect(state.elements).toHaveLength(20)
    expect(state.dimensions).toHaveLength(6)
    expect(state.collections).toHaveLength(6)
    expect(state.maps.map(map => map.type)).toEqual(['cartesian'])
    expect(state.maps[0]).toMatchObject({ onlySelectedCollections: false })
    for (const element of state.elements) {
      expect(Object.keys(state.scores[element.id] ?? {})).toHaveLength(6)
    }
  })

  it('opens as an unsaved working copy', () => {
    const state = deserializeBundledExample(readFileSync(BUNDLED_EXAMPLE, 'utf8'))

    expect(state.filePath).toBeNull()
    expect(state.isDirty).toBe(true)
  })
})

describe('Weight parsing', () => {
  it('preserves open-ended Element and Dimension weights', () => {
    const state = deserializeSession(JSON.stringify({
      version: '5.0',
      elements: [
        { id: 'light', name: 'Light', weight: 0 },
        { id: 'heavy', name: 'Heavy', weight: 275 }
      ],
      collections: [],
      dimensions: [
        { id: 'minor', label: 'Minor–Major', weight: 0 },
        { id: 'major', label: 'Near–Far', weight: 480 }
      ],
      scores: {}, maps: []
    }))

    expect(state.elements.map(element => element.weight)).toEqual([0, 275])
    expect(state.dimensions.map(dimension => dimension.weight)).toEqual([0, 480])
  })
})

describe('Cartesian collection filtering', () => {
  it('preserves an enabled filter and defaults a missing filter off', () => {
    const parseMap = (onlySelectedCollections?: boolean) => deserializeSession(JSON.stringify({
      version: '5.0', elements: [], collections: [], dimensions: [], scores: {},
      maps: [{ id: 'map', type: 'cartesian', onlySelectedCollections }]
    })).maps[0]

    expect(parseMap(true)).toMatchObject({ onlySelectedCollections: true })
    expect(parseMap()).toMatchObject({ onlySelectedCollections: false })
  })
})

describe('sessionMeta.notes', () => {
  it('preserves a saved value and defaults a missing one to empty', () => {
    const parseNotes = (notes?: string) => deserializeSession(JSON.stringify({
      version: '5.0',
      sessionMeta: { id: 's', name: 'S', definition: '', notes },
      elements: [], collections: [], dimensions: [], scores: {}, maps: []
    })).sessionMeta.notes

    expect(parseNotes('<div>Some notes</div>')).toBe('<div>Some notes</div>')
    expect(parseNotes()).toBe('')
  })

  it('moves a stored Intent into Notes as its first paragraph, escaped', () => {
    const parse = (definition: string, notes: string) => deserializeSession(JSON.stringify({
      version: '5.0',
      sessionMeta: { id: 's', name: 'S', definition, notes },
      elements: [], collections: [], dimensions: [], scores: {}, maps: []
    })).sessionMeta

    expect(parse('Why <roots> & "tubers"\nmatter', '')).toMatchObject({
      definition: '',
      notes: '<div>Why &lt;roots&gt; &amp; &quot;tubers&quot;<br>matter</div>'
    })
    expect(parse('Purpose', '<div>Log</div>').notes).toBe('<div>Purpose</div><div><br></div><div>Log</div>')
    expect(parse('   ', '<div>Log</div>')).toMatchObject({ definition: '', notes: '<div>Log</div>' })
  })
})

describe('4.0 → 5.0 membership migration', () => {
  if (sessionFiles.length === 0) {
    it.skip('no .mtda files in Data/ to migrate', () => {})
    return
  }

  for (const file of sessionFiles) {
    const rawVersion = (JSON.parse(readFileSync(resolve(DATA_DIR, file), 'utf8')).version ?? '4.0') as string

    // Version is in the describe title so the report says which contract each
    // file was held to. A 4.0-only assertion quietly not running is otherwise
    // indistinguishable from one that ran and passed.
    describe(`${file} (${rawVersion})`, () => {
      const json = readFileSync(resolve(DATA_DIR, file), 'utf8')
      const raw = JSON.parse(json)
      const state = deserializeSession(json)

      const isLegacy = rawVersion !== '5.0'
      const collectionIds = new Set(state.collections.map(c => c.id))

      it('parses', () => {
        expect(state.elements.length).toBeGreaterThanOrEqual(0)
      })

      it('leaves no collection keys behind in the score map', () => {
        for (const row of Object.values(state.scores)) {
          for (const key of Object.keys(row)) {
            expect(collectionIds.has(key)).toBe(false)
          }
        }
      })

      it('assigns only memberships that name a real collection', () => {
        for (const el of state.elements) {
          for (const id of el.collectionIds) {
            expect(collectionIds.has(id)).toBe(true)
          }
        }
      })

      // Both expectations below are recomputed straight off the raw JSON rather
      // than trusting the parser's own bookkeeping, so a bug in the migration
      // cannot also supply the expectation it is checked against.

      it.runIf(isLegacy)('carries over exactly the memberships that scored >= 0.5', () => {
        const rawCollections = (raw.collections ?? raw.types ?? []) as Array<{ id: string }>
        for (const el of state.elements) {
          const row = (raw.scores?.[el.id] ?? {}) as Record<string, number>
          const expected = rawCollections
            .filter(c => (row[c.id] ?? 0) >= 0.5)
            .map(c => c.id)
          expect(el.collectionIds).toEqual(expected)
        }
      })

      // The 5.0 counterpart. Re-reading an already-migrated file must not touch
      // membership at all — running the 0.5 lift a second time would find an
      // empty score map and silently strip every element back to no
      // collections, which is precisely the bug this guards.
      it.runIf(!isLegacy)('leaves an already-migrated file\'s memberships alone', () => {
        const rawElements = (raw.elements ?? []) as Array<{ id: string; collectionIds?: string[] }>
        for (const el of state.elements) {
          const before = rawElements.find(e => e.id === el.id)?.collectionIds ?? []
          expect(el.collectionIds).toEqual(before)
        }
      })

      it('preserves every dimension score', () => {
        for (const dim of state.dimensions) {
          for (const el of state.elements) {
            const before = (raw.scores?.[el.id] ?? {})[dim.id]
            expect(state.scores[el.id]?.[dim.id]).toBe(before)
          }
        }
      })

      it('drops threshold and keeps a blob selection on every cartesian map', () => {
        for (const map of state.maps) {
          if (map.type !== 'cartesian') continue
          expect(map).not.toHaveProperty('threshold')
          expect(Array.isArray(map.shownCollectionIds)).toBe(true)
          expect(typeof map.onlySelectedCollections).toBe('boolean')
        }
      })

      // The collection selection became a field of every map. A semantic map
      // written before that has none, and must load with an empty one rather
      // than undefined — the sidebar and painter both index into it — and
      // specifically empty, since inventing a selection would recolor a map
      // the user never asked to have recolored.
      it('gives every semantic map an empty selection when the file predates it', () => {
        const rawMaps = (raw.maps ?? []) as Array<Record<string, unknown>>
        for (const map of state.maps) {
          if (map.type !== 'semantic') continue
          expect(Array.isArray(map.shownCollectionIds)).toBe(true)
          const before = rawMaps.find(m => m.id === map.id)?.shownCollectionIds
          if (before === undefined) expect(map.shownCollectionIds).toEqual([])
        }
      })

      it('round-trips through 5.0 without drift', () => {
        // The property that makes saving safe: reading a file we just wrote has
        // to be a no-op, or memberships would decay a little on every save.
        const reparsed = deserializeSession(serializeSession(state))
        expect(reparsed.elements).toEqual(state.elements)
        expect(reparsed.collections).toEqual(state.collections)
        expect(reparsed.scores).toEqual(state.scores)
        expect(reparsed.maps).toEqual(state.maps)
      })
    })
  }
})

// ── Colors from an untrusted document ─────────────────────────────────────────
//
// A stored color is written into a CSS `background`, and CSS backgrounds accept
// `url(...)`. A shared session file is therefore a place someone could hide a
// request to a remote server that fires the moment a swatch is painted — the
// recipient's address and the fact they opened the file, leaked by a color.
//
// The parser answers that by admitting only '#rrggbb'. These cases pin that
// down at the boundary, on both the collection and the element, because the two
// were validated inconsistently before.

describe('Colors are constrained to hex at the file boundary', () => {
  const sessionWith = (color: string): string => JSON.stringify({
    version: '5.0',
    elements: [{ id: 'e1', name: 'One', color }],
    collections: [{ id: 'c1', name: 'Group', color }],
    dimensions: [],
    scores: {},
    maps: []
  })

  const hostile = [
    'url(https://attacker.example/beacon.png)',
    'red; background: url(https://attacker.example/b.png)',
    // Closes the linear-gradient() CollectionChoiceRow builds and adds a layer.
    'red 0 50%, transparent 50% 100%), url(https://attacker.example/b.png',
    'image-set(url(https://attacker.example/b.png))'
  ]

  for (const color of hostile) {
    it(`refuses ${color.slice(0, 34)}…`, () => {
      const state = deserializeSession(sessionWith(color))
      expect(state.elements[0].color).toBe('#9d9d53')
      expect(state.collections[0].color).toBe('#808080')
    })
  }

  it('refuses colors that are valid CSS but not hex', () => {
    for (const color of ['red', 'rgb(1,2,3)', '#abc', '#12345g', 'transparent']) {
      const state = deserializeSession(sessionWith(color))
      expect(state.elements[0].color).toBe('#9d9d53')
      expect(state.collections[0].color).toBe('#808080')
    }
  })

  it('refuses a color that is not a string at all', () => {
    const state = deserializeSession(JSON.stringify({
      version: '5.0',
      elements: [{ id: 'e1', name: 'One', color: { toString: 'url(x)' } }],
      collections: [{ id: 'c1', name: 'Group', color: 42 }],
      dimensions: [], scores: {}, maps: []
    }))
    expect(state.elements[0].color).toBe('#9d9d53')
    expect(state.collections[0].color).toBe('#808080')
  })

  it('keeps real hex colors exactly, in either case', () => {
    const state = deserializeSession(JSON.stringify({
      version: '5.0',
      elements: [{ id: 'e1', name: 'One', color: '#AbCdEf' }],
      collections: [{ id: 'c1', name: 'Group', color: '#4080c0' }],
      dimensions: [], scores: {}, maps: []
    }))
    expect(state.elements[0].color).toBe('#AbCdEf')
    expect(state.collections[0].color).toBe('#4080c0')
  })
})

// ── Scores from an untrusted document ─────────────────────────────────────────
//
// Every other field here is type-checked; the score map used to be cast and
// trusted. The consequence was a confusing one: a bad value drew as a NaN
// coordinate and then threw at export, where `.toFixed()` meets a string — so a
// malformed *import* presented as a broken *export*.

describe('Scores are constrained to finite numbers', () => {
  const withScores = (scores: unknown): string => JSON.stringify({
    version: '5.0',
    elements: [{ id: 'e1', name: 'One', color: '#123456' }],
    collections: [],
    dimensions: [{ id: 'd1', label: 'A–B' }],
    scores,
    maps: []
  })

  it('drops values that are not numbers', () => {
    const state = deserializeSession(withScores({
      e1: { d1: '0.5', d2: null, d3: { valueOf: 1 }, d4: [0.5], d5: true }
    }))
    expect(state.scores.e1).toEqual({})
  })

  it('drops NaN and infinities', () => {
    // JSON has no literal for these, so they arrive as the strings a
    // hand-editor or a sloppy generator would leave behind.
    const state = deserializeSession(withScores({ e1: { d1: 'NaN', d2: 'Infinity' } }))
    expect(state.scores.e1).toEqual({})
  })

  it('keeps genuine numbers, including ones outside 0–1', () => {
    // Not clamped: a number at least means something, and rewriting it would
    // silently alter a real analysis.
    const state = deserializeSession(withScores({ e1: { d1: 0.25, d2: 0, d3: 1, d4: 1.5 } }))
    expect(state.scores.e1).toEqual({ d1: 0.25, d2: 0, d3: 1, d4: 1.5 })
  })

  it('survives a score map that is not an object', () => {
    for (const bad of ['nope', 42, null, true]) {
      expect(deserializeSession(withScores(bad)).scores).toEqual({})
    }
  })

  it('survives a score row that is not an object', () => {
    const state = deserializeSession(withScores({ e1: 'not a row', e2: 7 }))
    expect(state.scores).toEqual({})
  })

  it('does not let a score key reach the prototype', () => {
    const state = deserializeSession(withScores(
      JSON.parse('{"__proto__":{"d1":0.5},"e1":{"__proto__":{"x":1},"d1":0.5}}')
    ))
    expect(state.scores.e1).toEqual({ d1: 0.5 })
    expect(Object.getPrototypeOf(state.scores)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).d1).toBeUndefined()
  })
})

describe('Session size, structure, and geometry guardrails', () => {
  it('refuses a session file beyond the 8 MB character limit', () => {
    expect(() => deserializeSession('x'.repeat(8_000_001))).toThrow(/too large to open/)
  })

  it('refuses top-level arrays and non-list or non-object section entries', () => {
    expect(() => deserializeSession('[]')).toThrow(/Invalid file format/)
    for (const field of ['elements', 'collections', 'dimensions', 'maps'] as const) {
      expect(() => deserializeSession(JSON.stringify({ version: '5.0', [field]: {} })))
        .toThrow(/must be a list/)
      expect(() => deserializeSession(JSON.stringify({ version: '5.0', [field]: [null] })))
        .toThrow(/invalid entry/)
    }
  })

  it('sanitizes malformed sessionMeta, categories, and map ID arrays', () => {
    const state = deserializeSession(JSON.stringify({
      version: '5.0',
      sessionMeta: { id: 123, name: 456, definition: null, notes: ['bad'] },
      elements: [],
      collections: [],
      dimensions: [{ id: 'd1', label: 'A–B', categories: { evaluative: true, potency: 'yes', extra: true } }],
      scores: [],
      maps: [{
        id: 'm1',
        type: 'semantic',
        shownCollectionIds: ['c1', 42, null],
        elementIds: ['e1', {}],
        dimensionIds: ['d1', false],
        flippedDimensionIds: [99, 'd1']
      }]
    }))

    expect(typeof state.sessionMeta.id).toBe('string')
    expect(state.sessionMeta.id.length).toBeGreaterThan(0)
    expect(state.sessionMeta).toMatchObject({ name: '', definition: '', notes: '' })
    expect(state.dimensions[0].categories.evaluative).toBe(true)
    expect(state.dimensions[0].categories.potency).toBe(false)
    expect(state.dimensions[0].categories).not.toHaveProperty('extra')
    expect(state.scores).toEqual({})
    expect(state.maps[0]).toMatchObject({
      shownCollectionIds: ['c1'],
      elementIds: ['e1'],
      dimensionIds: ['d1'],
      flippedDimensionIds: ['d1']
    })
  })

  it('bounds saved window geometry and falls back on non-positive or non-numeric values', () => {
    const state = deserializeSession(JSON.stringify({
      version: '5.0',
      elements: [], collections: [], dimensions: [], scores: {},
      maps: [
        { id: 'm1', type: 'cartesian', windowX: -999_999, windowY: 999_999, windowWidth: -50, windowHeight: 50_000 },
        { id: 'm2', type: 'cartesian', windowX: 'bad', windowY: null, windowWidth: 0, windowHeight: 20 }
      ]
    }))

    expect(state.maps[0]).toMatchObject({ windowX: -10_000, windowY: 10_000, windowWidth: 600, windowHeight: 10_000 })
    expect(state.maps[1]).toMatchObject({ windowX: 100, windowY: 100, windowWidth: 600, windowHeight: 100 })
  })
})
