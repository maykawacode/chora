// ── Spreadsheet importer ──────────────────────────────────────────────────────
//
// Parses a TSV file into Chora session data. Supports two formats:
//
// FULL FORMAT (##SECTION markers) — produced by Export Spreadsheet.
// Rows are identified by name and declared qualities by position. Any section may be
// omitted or partially edited; missing fields get safe defaults. Entities
// referenced in score sections but absent from their entity section are
// created automatically with defaults.
//
//   ##SESSION        — Name, Definition, Notes (key/value rows)
//   ##ELEMENTS       — Name, Definition, Color, Weight, Shape, Collections
//   ##COLLECTIONS    — Name, Definition, Color
//   ##DIMENSIONS     — Label, Pole A, Pole B, Definition, Weight
//   ##DIMENSION_SCORES — element × dimension matrix (blank cell = unscored)
//
// LEGACY SECTIONS — files exported before membership became binary named the
// collections section ##TYPES and carried a separate ##TYPE_SCORES matrix of
// 0–1 values. Both are still read: ##TYPES is treated as ##COLLECTIONS, and a
// score at or above MEMBERSHIP_CUTOFF is read as membership.
//
// SIMPLE FORMAT (no ##markers) — backward-compatible with existing files.
// First row is headers (blank, then dimension labels). Optional second column
// named "Definition" holds element definitions. Scores are auto-normalized to
// 0–1 if any value exceeds 1.0.
//
//   [blank]      [Definition]   DimLabel1   DimLabel2   ...
//   ElementName  [def text]     score       score       ...

import type { Element, Dimension, ScoreMap, SessionMeta, Study, Collection } from '@/lib/types'
import { ELEMENT_SHAPES, defaultSessionMeta, newCollection, newDimension, newElement, parsePoles } from '@/lib/types'
import { checkSessionSize, MEMBERSHIP_CUTOFF } from './parser'
import { COLLECTION_SEPARATOR, isFormulaEscaped } from './exporter'
import { openWeight } from '@/lib/numericRange'
import { DEFAULT_COLLECTION_COLOR, DEFAULT_ELEMENT_COLOR, readHexColor } from '@/lib/color'
import { foldIntentIntoNotes } from './sessionIntent'

// Strip surrounding double-quotes and unescape "" → " (standard TSV/CSV quoting).
function stripQuotes(s: string): string {
  if (s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1).replace(/""/g, '"')
  return s
}

/**
 * Removes the apostrophe the exporter adds to a cell a spreadsheet would
 * otherwise evaluate. The exact inverse of escapeFormula in exporter.ts — see
 * the note there for why only some leading apostrophes are removed.
 *
 * Applied to text read from any spreadsheet, not only ones Chora wrote, which
 * is why it is conservative: a hand-typed name beginning with an apostrophe is
 * left alone unless what follows is something that would have been escaped.
 */
function unescapeFormula(s: string): string {
  return isFormulaEscaped(s) ? s.slice(1) : s
}

// Trim whitespace, strip surrounding quotes, then undo formula escaping.
// The reverse of the exporter's order, so a round-trip is lossless.
function tc(raw: string | undefined): string {
  return unescapeFormula(stripQuotes((raw ?? '').trim()))
}

/**
 * Reads a section's rows by column name. The header is matched case-blind;
 * `key` names the column that identifies each row and falls back to the
 * first column. A missing column reads as an empty cell.
 */
function table(rows: string[][], key: string): { key: (row: string[]) => string; get: (row: string[], name: string) => string; rows: string[][] } {
  const header = (rows[0] ?? []).map(h => h.trim().toLowerCase())
  const keyCol = Math.max(0, header.indexOf(key))
  return {
    key: row => tc(row[keyCol]),
    get: (row, name) => header.includes(name) ? tc(row[header.indexOf(name)]) : '',
    rows: rows.slice(1)
  }
}

/** A weight cell: blank means the default of 1. */
function readWeight(cell: string): number {
  return cell === '' ? 1 : openWeight(Number(cell), 1)
}

export interface ImportResult extends Omit<Study, 'maps'> {
  /** Human-readable description of the scale detected, e.g. "1–7 (normalized to 0–1)". */
  scaleNote:   string
  /** Non-fatal warnings about cells that could not be parsed. */
  warnings:    string[]
}

const MAX_IMPORT_ROWS = 100_000

function readScore(cell: string, location: string, warnings: string[]): number | undefined {
  const value = Number(cell)
  if (Number.isFinite(value) && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(cell)) return value
  warnings.push(`${location}: "${cell}" is not a number — skipped.`)
}

function requireUnique(names: string[], kind: string): void {
  const seen = new Set<string>()
  for (const name of names) {
    if (!name) continue
    if (seen.has(name)) throw new Error(`Duplicate ${kind} "${name}". Use distinct names before importing.`)
    seen.add(name)
  }
}

export function parseSpreadsheet(text: string): ImportResult {
  checkSessionSize(text, 'import')
  return text.trimStart().startsWith('##')
    ? parseFullSpreadsheet(text.trimStart())
    : parseSimpleSpreadsheet(text)
}

/** Splits into lines, refusing a file with an implausible number of them. */
function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/)
  if (lines.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `This file has too many rows to import (${lines.length}). ` +
      `The limit is ${MAX_IMPORT_ROWS}.`
    )
  }
  return lines
}

// ── Full format parser ────────────────────────────────────────────────────────

function parseFullSpreadsheet(text: string): ImportResult {
  const sections  = splitSections(text)
  const warnings: string[] = []

  // ── Session ────────────────────────────────────────────────────────────────
  // Format: header row (Name | <definition label>) then one data row.
  const sessionRows = sections['SESSION'] ?? []
  const sessionMeta: SessionMeta = { id: crypto.randomUUID(), name: '', definition: '', notes: '' }
  if (sessionRows.length >= 2) {
    const hdr  = sessionRows[0].map(h => h.trim().toLowerCase())
    const data = sessionRows[1]
    const nameCol  = Math.max(0, hdr.indexOf('name'))
    // Older spreadsheets used several headings for the purpose.
    const defCol   = hdr.findIndex((h, i) => i !== nameCol && h !== '' && h !== 'notes')
    // named explicitly, unlike defCol's positional fallback, so adding this
    // column can't be mistaken for the definition column above
    const notesCol = hdr.indexOf('notes')
    sessionMeta.name       = tc(data[nameCol])
    sessionMeta.definition = defCol   >= 0 ? tc(data[defCol])   : ''
    sessionMeta.notes      = notesCol >= 0 ? tc(data[notesCol]) : ''
  }
  // An imported Intent moves into Notes, as when a study file opens.
  Object.assign(sessionMeta, foldIntentIntoNotes(sessionMeta))

  // ── Collections ────────────────────────────────────────────────────────────
  // Parsed before elements so an element's Collections cell can be resolved
  // against the declared set. ##TYPES is the pre-binary name for this section.
  const collectionsByName = new Map<string, Collection>()

  const collectionTable = table(sections['COLLECTIONS'] ?? sections['TYPES'] ?? [], 'name')
  requireUnique(collectionTable.rows.map(collectionTable.key), 'collection')
  for (const row of collectionTable.rows) {
    const name = collectionTable.key(row)
    if (!name) continue
    collectionsByName.set(name, newCollection(name, {
      definition: collectionTable.get(row, 'definition'),
      color:      readHexColor(collectionTable.get(row, 'color'), DEFAULT_COLLECTION_COLOR)
    }))
  }

  // A collection named anywhere in the file. Created on demand so a spreadsheet
  // can introduce one just by typing it in an element's Collections cell,
  // without also having to add a ##COLLECTIONS row for it.
  function ensureCollection(name: string): Collection {
    const existing = collectionsByName.get(name)
    if (existing) return existing
    const created = newCollection(name)
    collectionsByName.set(name, created)
    return created
  }

  // ── Elements ───────────────────────────────────────────────────────────────
  const elementsByName = new Map<string, Element>()

  const elementTable = table(sections['ELEMENTS'] ?? [], 'name')
  requireUnique(elementTable.rows.map(elementTable.key), 'element')
  for (const row of elementTable.rows) {
    const name = elementTable.key(row)
    if (!name) continue
    const shape = elementTable.get(row, 'shape') as Element['shape']
    elementsByName.set(name, newElement(name, {
      definition: elementTable.get(row, 'definition'),
      color:      readHexColor(elementTable.get(row, 'color'), DEFAULT_ELEMENT_COLOR),
      weight:     readWeight(elementTable.get(row, 'weight')),
      shape:      ELEMENT_SHAPES.includes(shape) ? shape : 'circle',
      collectionIds: elementTable.get(row, 'collections')
        .split(COLLECTION_SEPARATOR)
        // The first name was already unescaped by table.get.
        .map((n, i) => i === 0 ? n.trim() : unescapeFormula(n.trim()))
        .filter(n => n !== '')
        .map(n => ensureCollection(n).id)
    }))
  }

  // ── Qualities ──────────────────────────────────────────────────────────────
  // ##DIMENSIONS is the earlier name for this section; both remain accepted.
  const dimensionsByName = new Map<string, Dimension>()

  const dimensionTable = table(sections['QUALITIES'] ?? sections['DIMENSIONS'] ?? [], 'label')
  requireUnique(dimensionTable.rows.map(dimensionTable.key), 'quality')
  for (const row of dimensionTable.rows) {
    const label = dimensionTable.key(row)
    if (!label) continue
    const derived = parsePoles(label)
    dimensionsByName.set(label, newDimension(label, {
      poleA:      dimensionTable.get(row, 'pole a') || derived.poleA,
      poleB:      dimensionTable.get(row, 'pole b') || derived.poleB,
      definition: dimensionTable.get(row, 'definition'),
      weight:     readWeight(dimensionTable.get(row, 'weight'))
    }))
  }

  const scores: ScoreMap = {}

  function ensureElement(name: string): Element {
    if (!elementsByName.has(name)) elementsByName.set(name, newElement(name))
    return elementsByName.get(name)!
  }

  /**
   * Reads an element × column matrix of numbers: `columns` resolves each
   * column to its target (or null to skip it), and `apply` receives each
   * numeric cell. Rows name their element in the first cell; a blank cell is
   * skipped and a non-number is reported under `section`.
   */
  function readMatrix<T>(
    rows: string[][],
    section: string,
    columns: (headers: string[]) => (T | null)[],
    apply: (element: Element, target: T, value: number) => void,
    onRow: (element: Element) => void = () => {}
  ): void {
    if (rows.length < 2) return
    // Unescaped like any other text: without a declaring section these
    // headers name what they hold rather than merely labelling the columns.
    const headers = rows[0].slice(1).map(tc)
    requireUnique(rows.slice(1).map(row => tc(row[0])), 'score row')
    const targets = columns(headers)
    const named = targets.filter(t => t !== null)
    if (new Set(named).size !== named.length) throw new Error(`Duplicate columns in ${section}.`)
    for (const row of rows.slice(1)) {
      const elName = tc(row[0])
      if (!elName) continue
      const el = ensureElement(elName)
      onRow(el)
      for (let j = 0; j < row.length - 1; j++) {
        const cell = row[j + 1].trim()
        if (!cell) continue
        const target = targets[j]
        if (!target) throw new Error(`${section}: no matching header for column ${j + 2}.`)
        const value = readScore(cell, `${section}: "${elName}" × "${headers[j]}"`, warnings)
        if (value !== undefined) apply(el, target, value)
      }
    }
  }

  // ── Legacy membership matrix ───────────────────────────────────────────────
  // Files exported before membership became binary carry a ##TYPE_SCORES matrix
  // of 0–1 values instead of a Collections column. A cell at or above
  // MEMBERSHIP_CUTOFF is read as membership and everything below it is dropped,
  // the same conversion applied to pre-5.0 .mtda files.
  //
  // Skipped entirely when the elements already declared their collections, so a
  // hand-edited file that carries both is not overruled by the older section.
  const declaredMembership = [...elementsByName.values()].some(el => el.collectionIds.length > 0)
  if (!declaredMembership) {
    // With a ##TYPES section present, columns are matched to it by position
    // and the headers are read as labels only; without one, the header names
    // the collection.
    const declared = [...collectionsByName.values()]
    const usePositional = sections['TYPES'] !== undefined || sections['COLLECTIONS'] !== undefined
    readMatrix<Collection>(sections['TYPE_SCORES'] ?? [], 'Collection membership',
      headers => headers.map((header, i) => !header ? null : usePositional ? declared[i] ?? null : ensureCollection(header)),
      (el, collection, v) => {
        if (v >= MEMBERSHIP_CUTOFF && !el.collectionIds.includes(collection.id)) el.collectionIds.push(collection.id)
      })
  }

  // ── Quality scores ─────────────────────────────────────────────────────────
  // When ##QUALITIES (or legacy ##DIMENSIONS) was present, columns are matched
  // by position (N→N). Column headers are treated as human-readable labels
  // only, so the user can use short names in the score matrix without breaking
  // the import. When absent, fall back to name-based find-or-create.
  const dimList = [...dimensionsByName.values()]
  const dimPositional = sections['QUALITIES'] !== undefined || sections['DIMENSIONS'] !== undefined
  readMatrix<Dimension>(sections['QUALITY_SCORES'] ?? sections['DIMENSION_SCORES'] ?? [], 'Quality scores',
    headers => headers.map((header, i) => {
      if (!header) return null
      if (dimPositional) {
        const dim = dimList[i]
        if (dim && header !== dim.label) warnings.push(`Column "${header}" maps to "${dim.label}" by position.`)
        return dim ?? null
      }
      if (!dimensionsByName.has(header)) dimensionsByName.set(header, newDimension(header))
      return dimensionsByName.get(header)!
    }),
    (el, dim, v) => {
      if (v < 0 || v > 1) warnings.push(`${el.name} × ${dim.label}: ${v} limited to the 0–1 range.`)
      scores[el.id][dim.id] = Math.max(0, Math.min(1, v))
    },
    el => { scores[el.id] = scores[el.id] ?? {} })

  if (!elementsByName.size && !dimensionsByName.size && !collectionsByName.size &&
      !sessionMeta.name && !sessionMeta.notes) {
    throw new Error('No study data found. Check the section headings and tab separators.')
  }
  return {
    sessionMeta,
    elements:   [...elementsByName.values()],
    collections: [...collectionsByName.values()],
    dimensions: [...dimensionsByName.values()],
    scores,
    scaleNote:  '0–1 (used as-is)',
    warnings
  }
}

// ── Simple format parser ──────────────────────────────────────────────────────
//
// Legacy layout — element rows × dimension columns, optional Definition column.
// Scores are auto-normalized if any value exceeds 1.0.

// A quoted field may contain the separator, a line break or a doubled quote.
function simpleRows(text: string): string[][] {
  const lines = splitLines(text)
  const separator = lines.find(line => line.includes('\t') || line.includes(','))?.includes('\t') ? '\t' : ','
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (quoted && ch === '"') {
        if (line[i + 1] === '"') { field += '"'; i++ }
        else quoted = false
      } else if (!quoted && ch === separator) {
        row.push(field.trim())
        field = ''
      } else if (ch === '"' && !field) quoted = true
      else field += ch
    }
    if (quoted) { field += '\n'; continue }
    row.push(field.trim())
    rows.push(row)
    row = []
    field = ''
  }
  if (quoted) throw new Error('Unclosed quoted field in spreadsheet.')
  return rows
}

function parseSimpleSpreadsheet(text: string): ImportResult {
  const rows = simpleRows(text)
  const headerIdx = rows.findIndex(row => row.slice(1).some(Boolean))
  if (headerIdx < 0) throw new Error('No header row found. The first row should contain quality names.')
  const header = rows[headerIdx]
  const start = header[1].toLowerCase() === 'definition' ? 2 : 1
  requireUnique(header.slice(start), 'quality')
  // Preserve the original column numbers, including gaps between qualities.
  const columns = header.map((label, i) => i >= start && label ? newDimension(label) : null)
  const dimensions = columns.filter(d => d !== null)
  if (!dimensions.length) throw new Error('No quality names found in the header row.')

  const warnings: string[] = []
  const elements: Element[] = []
  const scores: ScoreMap = {}
  let min = Infinity
  let max = -Infinity
  const body = rows.slice(headerIdx + 1)
  requireUnique(body.map(row => row[0]), 'element')
  for (const row of body) {
    const name = row[0]
    if (!name) continue
    const el = newElement(name, { definition: start === 2 ? row[1] ?? '' : '' })
    elements.push(el)
    const values: Record<string, number> = {}
    scores[el.id] = values
    for (let i = start; i < row.length; i++) {
      const cell = row[i]
      if (!cell || cell === '-' || cell.toLowerCase() === 'na') continue
      const dim = columns[i]
      if (!dim) {
        warnings.push(`"${name}": column ${i + 1} has no quality name — skipped.`)
        continue
      }
      const value = readScore(cell, `"${name}" × "${dim.label}"`, warnings)
      if (value === undefined) continue
      values[dim.id] = value
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  }
  if (!elements.length) throw new Error('No elements found. Rows after the header should start with an element name.')

  let scaleNote = '0–1 (used as-is)'
  if (min < 0 || max > 1) {
    const range = max - min
    if (!Number.isFinite(range)) throw new Error('The score range is too large to normalize.')
    scaleNote = `${min}–${max} (normalized to 0–1)`
    for (const row of Object.values(scores)) {
      for (const [id, value] of Object.entries(row)) {
        if (value !== undefined) row[id] = range === 0 ? 0.5 : (value - min) / range
      }
    }
  }
  return { sessionMeta: defaultSessionMeta(), elements, collections: [], dimensions, scores, scaleNote, warnings }
}

// ── Section splitter ──────────────────────────────────────────────────────────
//
// Splits a ##SECTION-formatted document into a map of section name → rows.
// Blank lines between sections are skipped. Content before the first ## is ignored.

function splitSections(text: string): Record<string, string[][]> {
  const result: Record<string, string[][]> = Object.create(null)
  let currentName: string | null = null
  let currentRows: string[][] = []

  for (const line of splitLines(text)) {
    if (line.startsWith('##') && !line.trimEnd().includes('\t')) {
      if (currentName !== null) result[currentName] = currentRows
      currentName = line.slice(2).trim()
      if (Object.hasOwn(result, currentName)) throw new Error(`Duplicate section: ${currentName}.`)
      currentRows = []
    } else if (currentName !== null && line.trim() !== '') {
      currentRows.push(line.split('\t'))
    }
  }

  if (currentName !== null) result[currentName] = currentRows
  return result
}
