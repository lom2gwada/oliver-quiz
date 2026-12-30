// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

import type { QuizCoverage } from './coverage'
import { DEFAULT_ORDER, loadOrder, saveOrder, sortCoverage, type CoverageSort } from './coverageSort'

const row = (title: string, due: number, seen: number, total: number, played: string): QuizCoverage => ({
  quiz_id: title, quiz_title: title, question_count: total, seen_count: seen, games_played: 1, last_played_at: played, due_count: due, description: null, language: null,
})
// Bêta : le plus récent, le moins à revoir ; Alpha : le plus gros, le plus à revoir ; Gamma : le plus avancé, le plus ancien.
const rows = [row('Gamma', 5, 45, 50, '2026-10-01'), row('Alpha', 90, 100, 1000, '2026-11-01'), row('Bêta', 0, 30, 100, '2026-12-01')]
const titles = (by: CoverageSort, reversed = false) => sortCoverage(rows, { by, reversed }).map((item) => item.quiz_title)

describe('sortCoverage', () => {
  it.each([
    ['played', ['Bêta', 'Alpha', 'Gamma']],
    ['due', ['Alpha', 'Gamma', 'Bêta']],
    ['progress', ['Gamma', 'Bêta', 'Alpha']],
    ['title', ['Alpha', 'Bêta', 'Gamma']],
    ['size', ['Alpha', 'Bêta', 'Gamma']],
  ] as [CoverageSort, string[]][])('sorts by %s in its natural order, and backwards when reversed', (by, expected) => {
    expect(titles(by)).toEqual(expected)
    expect(titles(by, true)).toEqual([...expected].reverse())
  })

  it('breaks a tie by last played then title, in both directions', () => {
    const tied = [row('B', 3, 1, 10, '2026-01-01'), row('A', 3, 1, 10, '2026-01-01'), row('C', 3, 1, 10, '2026-02-01')]
    expect(sortCoverage(tied, { by: 'due', reversed: false }).map((item) => item.quiz_title)).toEqual(['C', 'A', 'B'])
    expect(sortCoverage(tied, { by: 'due', reversed: true }).map((item) => item.quiz_title)).toEqual(['C', 'A', 'B'])
  })

  it('does not change the list it is given, and copes with an empty quiz', () => {
    const before = rows.map((item) => item.quiz_title)
    sortCoverage(rows, { by: 'title', reversed: false })
    expect(rows.map((item) => item.quiz_title)).toEqual(before)
    expect(sortCoverage([row('Vide', 0, 0, 0, '2026-01-01')], { by: 'progress', reversed: false })).toHaveLength(1)
  })
})

describe('the order kept on the device', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks() })

  it('is the default until one is chosen', () => {
    expect(loadOrder()).toEqual(DEFAULT_ORDER)
  })

  it('is found again after being saved', () => {
    saveOrder({ by: 'due', reversed: true })
    expect(loadOrder()).toEqual({ by: 'due', reversed: true })
  })

  it('falls back on the default for an unknown or unreadable value', () => {
    localStorage.setItem('oliver-quiz:overview-order', '{"by":"nope"}')
    expect(loadOrder()).toEqual(DEFAULT_ORDER)
    localStorage.setItem('oliver-quiz:overview-order', '{')
    expect(loadOrder()).toEqual(DEFAULT_ORDER)
  })

  it('copes with a storage that refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    expect(loadOrder()).toEqual(DEFAULT_ORDER)
    expect(() => saveOrder({ by: 'title', reversed: false })).not.toThrow()
  })
})
