// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fr } from '../i18n/fr'
import type { QuizCoverage } from '../utils/coverage'

vi.mock('../i18n', () => ({
  useTranslation: () => ({ t: (key: keyof typeof fr, ...args: unknown[]) => { const value = fr[key] as unknown; return typeof value === 'function' ? (value as (...a: unknown[]) => string)(...args) : value }, language: 'fr' }),
}))
vi.mock('../utils/supabase', () => ({ supabase: {} }))
vi.mock('../utils/coverage', async (importOriginal) => ({ ...(await importOriginal<typeof import('../utils/coverage')>()), fetchQuizCoverage: vi.fn() }))

import { fetchQuizCoverage } from '../utils/coverage'
import { OverviewPage } from './OverviewPage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const row = (title: string, due: number, played: string | null): QuizCoverage => ({
  quiz_id: title, quiz_title: title, question_count: 10, seen_count: played ? 5 : 0, games_played: played ? 1 : 0, last_played_at: played, due_count: due, description: null, language: null,
})
const rows = [row('Ancien', 7, '2026-01-01'), row('Récent', 1, '2026-12-01'), row('Jamais B', 0, null), row('Jamais A', 0, null)]

let container: HTMLDivElement
let root: Root
const props = { activeQuizId: '', onSelectQuiz: vi.fn(), onReviewQuiz: vi.fn(), onViewHistory: vi.fn(), onViewLeaderboard: vi.fn(), onBack: vi.fn() }
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
const mount = async () => { await act(async () => { root.render(createElement(OverviewPage, props)) }); await flush() }
const titles = () => [...container.querySelectorAll('.overview-item-title')].map((item) => item.textContent)
const select = () => container.querySelector('.overview-sort select') as HTMLSelectElement
const toggle = () => container.querySelector('.overview-sort button') as HTMLButtonElement
const choose = async (value: string) => { await act(async () => { select().value = value; select().dispatchEvent(new Event('change', { bubbles: true })) }) }

beforeEach(() => {
  localStorage.clear()
  ;(fetchQuizCoverage as ReturnType<typeof vi.fn>).mockResolvedValue(rows)
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove() })

describe('My quizzes — sorting', () => {
  it('keeps the last played first by default, the untouched quizzes alphabetical', async () => {
    await mount()
    expect(titles()).toEqual(['Récent', 'Ancien', 'Jamais A', 'Jamais B'])
    expect(select().value).toBe('played')
    expect(toggle().textContent).toContain('Plus récents d’abord')
  })

  it('sorts the started quizzes only, and reverses on demand, saying which way', async () => {
    await mount()
    await choose('due')
    expect(titles()).toEqual(['Ancien', 'Récent', 'Jamais A', 'Jamais B'])
    await act(async () => { toggle().click() })
    expect(titles()).toEqual(['Récent', 'Ancien', 'Jamais A', 'Jamais B'])
    expect(toggle().textContent).toContain('Le moins à revoir d’abord')
    expect(toggle().getAttribute('aria-label')).toBe('Inverser l’ordre (actuellement : Le moins à revoir d’abord)')
  })

  it('remembers the choice when the page is shown again', async () => {
    await mount()
    await choose('due')
    await act(async () => root.unmount())
    root = createRoot(container)
    await mount()
    expect(select().value).toBe('due')
    expect(titles().slice(0, 2)).toEqual(['Ancien', 'Récent'])
  })

  it('offers no sort for a single started quiz', async () => {
    ;(fetchQuizCoverage as ReturnType<typeof vi.fn>).mockResolvedValue([rows[0]])
    await mount()
    expect(container.querySelector('.overview-sort')).toBeNull()
  })
})
