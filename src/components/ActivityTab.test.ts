// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fr } from '../i18n/fr'
import type { QuizResultRow, StreakResultRow, TimedResultRow } from '../types/history'
import type { QuizCoverage } from '../utils/coverage'

vi.mock('../i18n', () => ({
  useTranslation: () => ({ t: (key: keyof typeof fr, ...args: unknown[]) => { const value = fr[key] as unknown; return typeof value === 'function' ? (value as (...a: unknown[]) => string)(...args) : value }, language: 'fr' }),
}))
vi.mock('../utils/supabase', () => ({ supabase: {} }))
vi.mock('../utils/quizHistory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/quizHistory')>()),
  fetchQuizHistory: vi.fn(), fetchStreakHistory: vi.fn(), fetchTimedHistory: vi.fn(),
}))
vi.mock('../utils/coverage', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/coverage')>()), fetchQuizCoverage: vi.fn() }))

import * as history from '../utils/quizHistory'
import { fetchQuizCoverage } from '../utils/coverage'
import { ActivityTab, ActivityView } from './ActivityTab'
import { OverviewPage } from './OverviewPage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>
const fetchClassic = mocked(history.fetchQuizHistory)
const fetchStreak = mocked(history.fetchStreakHistory)
const fetchTimed = mocked(history.fetchTimedHistory)
const fetchCoverage = mocked(fetchQuizCoverage)

/** Mardi 24 novembre 2026 : la semaine en cours va du 23 au 29, ses trois derniers jours ne sont pas encore arrivés. */
const today = new Date(2026, 10, 24, 15, 0)
const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour, 0).toISOString()

const classic = (id: string, createdAt: string, overrides: Partial<QuizResultRow> = {}): QuizResultRow => ({
  id, created_at: createdAt, quiz_title: 'Culture générale', quiz_id: 'qa', score: 80, earned_points: 80, total_points: 100, elapsed_seconds: 600,
  question_count: 10, correct_count: 8, themes: [], by_theme: { t: { correct: 8, total: 10 } }, by_type: {}, by_difficulty: {}, unfiltered: true, ...overrides,
})
const streak = (id: string, createdAt: string): StreakResultRow => ({ id, created_at: createdAt, quiz_title: 'Spring', quiz_id: 'qb', streak_count: 4, elapsed_seconds: 60, victory: false, themes: [], earned_points: null, total_points: null, unfiltered: true })
const timed = (id: string, createdAt: string): TimedResultRow => ({ id, created_at: createdAt, quiz_title: 'Spring', quiz_id: 'qb', correct_count: 6, question_count: 9, duration_seconds: 180, elapsed_seconds: 180, themes: [] } as unknown as TimedResultRow)
const coverageRow = (id: string, title: string): QuizCoverage => ({ quiz_id: id, quiz_title: title, question_count: 50, seen_count: 10, games_played: 3, last_played_at: null, due_count: 0, description: null, language: null })

const data = {
  classic: [classic('c1', at(11, 24)), classic('c2', at(11, 23), { quiz_title: 'Ancien nom', score: 50, correct_count: 5 })],
  streak: [streak('s1', at(11, 23, 9))],
  timed: [timed('t1', at(11, 10))],
}

let container: HTMLDivElement
let root: Root
const onViewHistory = vi.fn()

beforeEach(() => {
  for (const mock of [fetchClassic, fetchStreak, fetchTimed, fetchCoverage, onViewHistory]) mock.mockReset()
  fetchClassic.mockResolvedValue(data.classic); fetchStreak.mockResolvedValue(data.streak); fetchTimed.mockResolvedValue(data.timed); fetchCoverage.mockResolvedValue([])
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove() })

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
const mount = async (element: ReturnType<typeof createElement>) => { await act(async () => { root.render(element) }); await flush() }
const click = async (element: Element | null | undefined) => { expect(element, 'element to click').toBeTruthy(); await act(async () => { (element as HTMLElement).click() }); await flush() }
const cells = () => [...container.querySelectorAll('button.activity-cell')] as HTMLButtonElement[]
const cell = (day: string) => cells().find((candidate) => candidate.getAttribute('aria-label')?.includes(day))!
const key = async (element: Element, name: string) => { await act(async () => { element.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })) }) }
const coverage = [coverageRow('qa', 'Culture générale (nouveau nom)'), coverageRow('qb', 'Spring')]
const view = (props: Partial<Parameters<typeof ActivityView>[0]> = {}) => createElement(ActivityView, { history: data, coverage, onViewHistory, today, ...props })

describe('ActivityView — the figures', () => {
  it('adds up every mode of every quiz', async () => {
    await mount(view())
    const tiles = Object.fromEntries([...container.querySelectorAll('.record-tile')].map((tile) => [tile.querySelector('.record-label')?.textContent, tile.querySelector('.record-value')?.textContent]))
    expect(tiles).toEqual({
      'Parties jouées': '4',
      'Temps de jeu': '24 min',
      'Questions répondues': '34',
      'Quiz commencés': '2',
      'Jours actifs': '3',
      'Série en cours': '2 jours',
      'Record de série': '2 jours',
    })
  })
})

describe('ActivityView — the calendar', () => {
  it('offers a button per day up to today, and nothing for the days still to come', async () => {
    await mount(view())
    expect(cells()).toHaveLength(26 * 7 - 5)
    expect(container.querySelectorAll('.activity-cell-future')).toHaveLength(5)
  })

  it('says each day in words: what was played, or that nothing was', async () => {
    await mount(view())
    expect(cell('mardi 24 novembre 2026').getAttribute('aria-label')).toBe('mardi 24 novembre 2026 : 10 questions répondues en 1 partie')
    expect(cell('lundi 23 novembre 2026').getAttribute('aria-label')).toBe('lundi 23 novembre 2026 : 15 questions répondues en 2 parties')
    expect(cell('dimanche 22 novembre 2026').getAttribute('aria-label')).toBe('dimanche 22 novembre 2026 : aucune partie')
  })

  it('shades the days by how much was answered, and the colour is never the only information', async () => {
    await mount(view())
    expect(cell('lundi 23 novembre 2026').className).toContain('level-4')
    expect(cell('mardi 24 novembre 2026').className).toContain('level-3')
    expect(cell('dimanche 22 novembre 2026').className).toContain('level-0')
    expect(cell('mardi 24 novembre 2026').getAttribute('title')).toBe(cell('mardi 24 novembre 2026').getAttribute('aria-label'))
  })

  it('lists the games of a chosen day, with the name each quiz has today', async () => {
    await mount(view())
    await click(cell('lundi 23 novembre 2026'))
    const panel = container.querySelector('.activity-day')!
    expect(panel.querySelector('h3')?.textContent).toBe('Parties du lundi 23 novembre 2026')
    const rows = [...panel.querySelectorAll('.activity-game')].map((row) => row.textContent)
    expect(rows).toHaveLength(2)
    expect(rows.join('|')).toContain('Culture générale (nouveau nom)')
    expect(rows.join('|')).not.toContain('Ancien nom')
    expect(rows.join('|')).toContain('Spring')
    expect(cell('lundi 23 novembre 2026').getAttribute('aria-pressed')).toBe('true')
  })

  it('says so when the chosen day has no game, and unselects on a second click', async () => {
    await mount(view())
    await click(cell('dimanche 22 novembre 2026'))
    expect(container.querySelector('.activity-day')!.textContent).toContain('Aucune partie ce jour-là.')
    await click(cell('dimanche 22 novembre 2026'))
    expect(container.querySelector('.activity-day')).toBeNull()
  })

  it('has a single tab stop, and the arrows walk through the days', async () => {
    await mount(view())
    expect(cells().filter((candidate) => candidate.tabIndex === 0)).toHaveLength(1)
    const start = cell('mardi 24 novembre 2026')
    expect(start.tabIndex).toBe(0)
    start.focus()
    await key(start, 'ArrowUp')
    expect(document.activeElement).toBe(cell('lundi 23 novembre 2026'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(cell('mardi 24 novembre 2026'))
    await key(document.activeElement!, 'ArrowLeft')
    expect(document.activeElement).toBe(cell('mardi 17 novembre 2026'))
    await key(document.activeElement!, 'ArrowRight')
    expect(document.activeElement).toBe(cell('mardi 24 novembre 2026'))
    expect(cells().filter((candidate) => candidate.tabIndex === 0)).toHaveLength(1)
  })

  it('does not walk onto the days still to come', async () => {
    await mount(view())
    const last = cell('mardi 24 novembre 2026')
    last.focus()
    await key(last, 'ArrowDown')
    await key(last, 'ArrowRight')
    expect(document.activeElement).toBe(last)
  })
})

describe('ActivityView — the quizzes', () => {
  it('crosses the quizzes with the weeks in a heat map, by their current name', async () => {
    await mount(view())
    const heatmap = container.querySelector('.theme-heatmap')!
    expect(heatmap.querySelector('h3')?.textContent).toBe('Réussite par quiz et par semaine')
    expect([...heatmap.querySelectorAll('tbody th')].map((row) => row.textContent)).toEqual(['Culture générale (nouveau nom)', 'Spring'])
    expect(heatmap.querySelector('thead .sr-only')?.textContent).toBe('Quiz')
  })

  it('lists the recent games and opens the history of a quiz the player can still reach', async () => {
    await mount(view())
    const recent = container.querySelector('ul.activity-games:last-of-type')!
    expect(recent.querySelectorAll('.activity-game')).toHaveLength(4)
    const link = [...recent.querySelectorAll('button')].find((button) => button.getAttribute('aria-label')?.includes('Culture générale (nouveau nom)'))!
    await click(link)
    expect(onViewHistory).toHaveBeenCalledWith('qa')
  })

  it('offers no link for a quiz the player can no longer open', async () => {
    const gone = classic('gone', at(11, 22), { quiz_id: null, quiz_title: 'Quiz supprimé' })
    await mount(view({ history: { ...data, classic: [...data.classic, gone] } }))
    const row = [...container.querySelectorAll('ul.activity-games:last-of-type .activity-game')].find((candidate) => candidate.textContent?.includes('Quiz supprimé'))!
    expect(row).toBeDefined()
    expect(row.querySelector('.activity-game-link')).toBeNull()
    expect([...container.querySelectorAll('ul.activity-games:last-of-type .activity-game-link')].length).toBe(4)
  })

  it('shows only the ten most recent games', async () => {
    const many = Array.from({ length: 14 }, (_, index) => classic(`g${index}`, at(11, 20 - Math.floor(index / 3), 8 + index)))
    await mount(view({ history: { classic: many, streak: [], timed: [] } }))
    expect(container.querySelector('ul.activity-games:last-of-type')!.querySelectorAll('.activity-game')).toHaveLength(10)
  })

  it('tells a player with no game that the activity will show up', async () => {
    await mount(view({ history: { classic: [], streak: [], timed: [] } }))
    expect(container.textContent).toContain("Aucune partie jouée pour l'instant")
    expect(container.querySelector('.activity-calendar')).toBeNull()
  })
})

describe('ActivityTab — loading', () => {
  it('reads the three histories once, then shows the activity', async () => {
    await mount(createElement(ActivityTab, { coverage, onViewHistory }))
    expect(fetchClassic).toHaveBeenCalledTimes(1)
    expect(fetchStreak).toHaveBeenCalledTimes(1)
    expect(fetchTimed).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.activity-calendar')).not.toBeNull()
  })

  it('says it is loading', async () => {
    fetchClassic.mockReturnValue(new Promise(() => {}))
    await mount(createElement(ActivityTab, { coverage, onViewHistory }))
    expect(container.textContent).toContain('Chargement')
  })

  it('says when the history cannot be read, and tries again on request', async () => {
    fetchStreak.mockRejectedValueOnce(new Error('boom'))
    await mount(createElement(ActivityTab, { coverage, onViewHistory }))
    expect(container.querySelector('[role=alert]')?.textContent).toContain('Impossible de charger votre activité.')
    await click([...container.querySelectorAll('button')].find((button) => button.textContent === 'Réessayer'))
    expect(container.querySelector('[role=alert]')).toBeNull()
    expect(container.querySelector('.activity-calendar')).not.toBeNull()
    expect(fetchClassic).toHaveBeenCalledTimes(2)
  })
})

describe('My quizzes — the Activity tab', () => {
  const props = { activeQuizId: '', onSelectQuiz: vi.fn(), onReviewQuiz: vi.fn(), onViewHistory, onViewLeaderboard: vi.fn(), onBack: vi.fn() }
  const tab = (label: string) => [...container.querySelectorAll('[role=tab]')].find((candidate) => candidate.textContent === label)

  beforeEach(() => { fetchCoverage.mockResolvedValue(coverage.map((row) => ({ ...row, seen_count: 5 }))) })

  it('has the two tabs, on My quizzes to begin with, and reads no history yet', async () => {
    await mount(createElement(OverviewPage, props))
    expect([...container.querySelectorAll('[role=tab]')].map((candidate) => candidate.textContent)).toEqual(['Mes quiz', 'Activité'])
    expect(tab('Mes quiz')!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('.overview-list')).not.toBeNull()
    expect(container.querySelector('.activity-calendar')).toBeNull()
    expect(fetchClassic).not.toHaveBeenCalled()
  })

  it('shows the activity on a click, and does not read the history again when coming back to the tab', async () => {
    await mount(createElement(OverviewPage, props))
    await click(tab('Activité'))
    expect(tab('Activité')!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('.activity-calendar')).not.toBeNull()
    expect(container.querySelector('.overview-list')).toBeNull()
    await click(tab('Mes quiz'))
    expect(container.querySelector('.overview-list')).not.toBeNull()
    expect(container.querySelector('.activity-calendar')!.closest('[hidden]')).not.toBeNull()
    await click(tab('Activité'))
    expect(container.querySelector('.activity-calendar')!.closest('[hidden]')).toBeNull()
    expect(fetchClassic).toHaveBeenCalledTimes(1)
  })

  it('opens the history of a quiz from the activity', async () => {
    await mount(createElement(OverviewPage, props))
    await click(tab('Activité'))
    await click([...container.querySelectorAll('.activity-game-link')][0])
    expect(onViewHistory).toHaveBeenCalledTimes(1)
  })

  it('tells the caller which tab was chosen, so it can keep it', async () => {
    const onTabChange = vi.fn()
    await mount(createElement(OverviewPage, { ...props, onTabChange }))
    await click(tab('Activité'))
    expect(onTabChange).toHaveBeenLastCalledWith('activity')
    await click(tab('Mes quiz'))
    expect(onTabChange).toHaveBeenLastCalledWith('quizzes')
  })

  it('follows the tab the caller keeps, and opens straight on the activity when coming back to it', async () => {
    await mount(createElement(OverviewPage, { ...props, tab: 'activity', onTabChange: vi.fn() }))
    expect(tab('Activité')!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('.activity-calendar')).not.toBeNull()
    expect(container.querySelector('.overview-list')).toBeNull()
    expect(fetchClassic).toHaveBeenCalledTimes(1)
  })

  it('stays on the tab the caller says, even after a click, until it says otherwise', async () => {
    await mount(createElement(OverviewPage, { ...props, tab: 'quizzes', onTabChange: vi.fn() }))
    await click(tab('Activité'))
    expect(tab('Mes quiz')!.getAttribute('aria-selected')).toBe('true')
    await mount(createElement(OverviewPage, { ...props, tab: 'activity', onTabChange: vi.fn() }))
    expect(tab('Activité')!.getAttribute('aria-selected')).toBe('true')
  })

  it('keeps the search of My quizzes when going back and forth', async () => {
    await mount(createElement(OverviewPage, props))
    const input = container.querySelector('input[type=search]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Spring')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(tab('Activité'))
    await click(tab('Mes quiz'))
    expect((container.querySelector('input[type=search]') as HTMLInputElement).value).toBe('Spring')
  })
})
