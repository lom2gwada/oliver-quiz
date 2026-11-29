import { describe, expect, it, vi } from 'vitest'
import type { QuizResultRow, StreakResultRow, TimedResultRow } from '../types/history'

vi.mock('./supabase', () => ({ supabase: {} }))

import { activityGames, computeActivityCalendar, computeActivityTotals, computeQuizWeekHeatmap, dayStreaks, formatPlaytime, gamesOfDay, quizLabels, type ActivityGame } from './activity'

/** Un instant à l'heure locale, en ISO : `at(2026, 11, 24, 23, 30)` = le 24 novembre 2026 à 23 h 30, chez le joueur. */
const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).toISOString()
const today = new Date(2026, 10, 24, 15, 0) // mardi 24 novembre 2026

const classic = (id: string, createdAt: string, overrides: Partial<QuizResultRow> = {}): QuizResultRow => ({
  id, created_at: createdAt, quiz_title: 'Quiz A', quiz_id: 'qa', score: 80, earned_points: 80, total_points: 100, elapsed_seconds: 120,
  question_count: 10, correct_count: 8, themes: [], by_theme: { t1: { correct: 8, total: 10 } }, by_type: {}, by_difficulty: {}, unfiltered: true, ...overrides,
})
const streak = (id: string, createdAt: string, overrides: Partial<StreakResultRow> = {}): StreakResultRow => ({
  id, created_at: createdAt, quiz_title: 'Quiz A', quiz_id: 'qa', streak_count: 4, elapsed_seconds: 60, victory: false, themes: [], earned_points: null, total_points: null, unfiltered: true, ...overrides,
})
const timed = (id: string, createdAt: string, overrides: Partial<TimedResultRow> = {}): TimedResultRow => ({
  id, created_at: createdAt, quiz_title: 'Quiz A', quiz_id: 'qa', correct_count: 6, question_count: 9, duration_seconds: 180, elapsed_seconds: 180, themes: [], unfiltered: true, ...overrides,
} as TimedResultRow)

describe('activityGames — what each mode counts', () => {
  it('counts the questions and right answers of a classic game', () => {
    const [game] = activityGames([classic('c', at(2026, 11, 20))], [], [])
    expect(game).toMatchObject({ mode: 'classic', questions: 10, correct: 8, seconds: 120, quizKey: 'qa', day: '2026-11-20', result: { kind: 'score', percent: 80 } })
  })

  it('falls back on the themes of an old classic game with no counts', () => {
    const old = classic('c', at(2026, 11, 20), { question_count: undefined as unknown as number, correct_count: undefined as unknown as number, by_theme: { a: { correct: 3, total: 4 }, b: { correct: 1, total: 6 } } })
    expect(activityGames([old], [], [])[0]).toMatchObject({ questions: 10, correct: 4 })
  })

  it('counts the question that ended a streak, but not after a victory', () => {
    expect(activityGames([], [streak('s', at(2026, 11, 20), { streak_count: 4, victory: false })], [])[0]).toMatchObject({ mode: 'streak', questions: 5, correct: 4, result: { kind: 'streak', count: 4, victory: false } })
    expect(activityGames([], [streak('s', at(2026, 11, 20), { streak_count: 30, victory: true })], [])[0]).toMatchObject({ questions: 30, correct: 30 })
  })

  it('counts the attempted questions of a timed game, and ignores one with none', () => {
    const games = activityGames([], [], [timed('t', at(2026, 11, 20)), timed('empty', at(2026, 11, 21), { question_count: 0, correct_count: 0 })])
    expect(games).toHaveLength(1)
    expect(games[0]).toMatchObject({ mode: 'timed', questions: 9, correct: 6, result: { kind: 'timed', correct: 6, total: 9 } })
  })

  it('merges every mode, most recent first', () => {
    const games = activityGames([classic('c', at(2026, 11, 18))], [streak('s', at(2026, 11, 22))], [timed('t', at(2026, 11, 20))])
    expect(games.map((game) => game.id)).toEqual(['s', 't', 'c'])
  })

  it('keys a game by quiz id, or by its frozen title when it has none', () => {
    const games = activityGames([classic('a', at(2026, 11, 18)), classic('b', at(2026, 11, 17), { quiz_id: null, quiz_title: 'Vieux quiz' })], [], [])
    expect(games.map((game) => game.quizKey)).toEqual(['qa', 'Vieux quiz'])
  })

  it('puts a game on the day it was played where the player is, not on the UTC day', () => {
    // 23 h 30 locales : jamais plus tard que le jour local, quel que soit le décalage avec UTC.
    expect(activityGames([classic('late', at(2026, 11, 20, 23, 30))], [], [])[0].day).toBe('2026-11-20')
    expect(activityGames([classic('early', at(2026, 11, 21, 0, 15))], [], [])[0].day).toBe('2026-11-21')
  })
})

describe('quizLabels', () => {
  const games = activityGames([classic('new', at(2026, 11, 20), { quiz_title: 'Titre récent' }), classic('old', at(2026, 10, 1), { quiz_title: 'Ancien titre' }), classic('gone', at(2026, 9, 1), { quiz_id: null, quiz_title: 'Supprimé' })], [], [])

  it('uses the name the quiz has today when it is still accessible', () => {
    expect(quizLabels(games, new Map([['qa', 'Nom actuel']])).get('qa')).toBe('Nom actuel')
  })

  it('otherwise the most recent title found in its games', () => {
    expect(quizLabels(games, new Map()).get('qa')).toBe('Titre récent')
    expect(quizLabels(games, new Map()).get('Supprimé')).toBe('Supprimé')
  })
})

describe('dayStreaks', () => {
  const set = (...days: string[]) => new Set(days)

  it('counts consecutive days, the current one and the best one', () => {
    const days = set('2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-22', '2026-11-23', '2026-11-24')
    expect(dayStreaks(days, today)).toEqual({ current: 3, best: 4 })
  })

  it('keeps the current streak alive when the last day played is yesterday', () => {
    expect(dayStreaks(set('2026-11-22', '2026-11-23'), today)).toEqual({ current: 2, best: 2 })
  })

  it('has no current streak once a whole day was missed', () => {
    expect(dayStreaks(set('2026-11-21', '2026-11-22'), today)).toEqual({ current: 0, best: 2 })
  })

  it('handles no activity at all', () => {
    expect(dayStreaks(set(), today)).toEqual({ current: 0, best: 0 })
  })

  it('counts a streak across the end of a month and of a year', () => {
    expect(dayStreaks(set('2026-10-30', '2026-10-31', '2026-11-01'), new Date(2026, 10, 1)).best).toBe(3)
    expect(dayStreaks(set('2025-12-31', '2026-01-01'), new Date(2026, 0, 1))).toEqual({ current: 2, best: 2 })
  })

  it('does not count a hole in the middle as a streak', () => {
    expect(dayStreaks(set('2026-11-01', '2026-11-03'), today).best).toBe(1)
  })
})

describe('computeActivityTotals', () => {
  it('adds up games, time, questions, quizzes and days', () => {
    const games = activityGames(
      [classic('c1', at(2026, 11, 24)), classic('c2', at(2026, 11, 24, 18), { quiz_id: 'qb', quiz_title: 'Quiz B' })],
      [streak('s', at(2026, 11, 23))],
      [timed('t', at(2026, 11, 10))],
    )
    expect(computeActivityTotals(games, today)).toEqual({ games: 4, seconds: 120 + 120 + 60 + 180, questions: 10 + 10 + 5 + 9, quizzes: 2, activeDays: 3, currentStreak: 2, bestStreak: 2 })
  })

  it('is all zeros before the first game', () => {
    expect(computeActivityTotals([], today)).toEqual({ games: 0, seconds: 0, questions: 0, quizzes: 0, activeDays: 0, currentStreak: 0, bestStreak: 0 })
  })
})

describe('computeActivityCalendar', () => {
  const calendar = (games: ActivityGame[], weeks = 26) => computeActivityCalendar(games, today, weeks)

  it('shows the 26 last weeks, the last one being this week, with Monday first', () => {
    const result = calendar([])
    expect(result.weeks).toHaveLength(26)
    expect(result.weeks[25]).toBe('2026-11-23')
    expect(result.weeks[0]).toBe('2026-06-01')
    expect(result.days).toHaveLength(26)
    expect(result.days.every((week) => week.length === 7)).toBe(true)
    expect(result.days[25].map((day) => day.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'])
  })

  it('marks the days still to come in this week', () => {
    const lastWeek = calendar([]).days[25]
    expect(lastWeek.map((day) => day.future)).toEqual([false, false, true, true, true, true, true])
  })

  it('adds up the questions and games of a day', () => {
    const games = activityGames([classic('a', at(2026, 11, 24, 9)), classic('b', at(2026, 11, 24, 20), { question_count: 20, correct_count: 10 })], [], [])
    const day = calendar(games).days[25][1]
    expect(day).toMatchObject({ key: '2026-11-24', questions: 30, games: 2, future: false })
  })

  it('shades a day relative to the best day of the period, and never leaves a played day at level 0', () => {
    const games = activityGames([
      classic('big', at(2026, 11, 24), { question_count: 100 }),
      classic('half', at(2026, 11, 23), { question_count: 50 }),
      classic('tiny', at(2026, 11, 22), { question_count: 1 }),
    ], [], [])
    const week = calendar(games).days[25]
    expect(week[1].level).toBe(4)
    expect(week[0].level).toBe(2)
    const previous = calendar(games).days[24]
    expect(previous[6].level).toBe(1)
    expect(week[2].level).toBe(0)
  })

  it('ignores games older than the period', () => {
    const games = activityGames([classic('old', at(2025, 1, 5))], [], [])
    expect(calendar(games).days.flat().every((day) => day.questions === 0 && day.level === 0)).toBe(true)
  })

  it('works across a year boundary', () => {
    const result = computeActivityCalendar([], new Date(2026, 0, 6), 3)
    expect(result.weeks).toEqual(['2025-12-22', '2025-12-29', '2026-01-05'])
  })

  it('puts a late-evening game on its local day', () => {
    const games = activityGames([classic('late', at(2026, 11, 24, 23, 45))], [], [])
    expect(calendar(games).days[25][1].games).toBe(1)
  })
})

describe('gamesOfDay', () => {
  it('lists the games of one day, most recent first', () => {
    const games = activityGames([classic('a', at(2026, 11, 24, 9)), classic('b', at(2026, 11, 24, 20)), classic('c', at(2026, 11, 23))], [], [])
    expect(gamesOfDay(games, '2026-11-24').map((game) => game.id)).toEqual(['b', 'a'])
    expect(gamesOfDay(games, '2026-11-01')).toEqual([])
  })
})

describe('computeQuizWeekHeatmap', () => {
  const labelOf = (key: string) => (key === 'qa' ? 'Quiz A' : key === 'qb' ? 'Quiz B' : key)

  it('crosses the quizzes with the weeks, null where a quiz was not played', () => {
    const games = activityGames([
      classic('a1', at(2026, 11, 3), { question_count: 10, correct_count: 5 }),
      classic('a2', at(2026, 11, 4), { question_count: 10, correct_count: 9 }),
      classic('b1', at(2026, 11, 24), { quiz_id: 'qb', quiz_title: 'Quiz B', question_count: 4, correct_count: 4 }),
    ], [], [])
    const heatmap = computeQuizWeekHeatmap(games, labelOf)
    expect(heatmap.weeks).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'])
    expect(heatmap.themes.map((row) => row.label)).toEqual(['Quiz A', 'Quiz B'])
    expect(heatmap.themes[0].cells).toEqual([{ correct: 14, total: 20 }, null, null, null])
    expect(heatmap.themes[1].cells).toEqual([null, null, null, { correct: 4, total: 4 }])
    expect(heatmap.truncated).toBe(false)
  })

  it('counts every mode: a streak and a timed game weigh in with their own questions', () => {
    const games = activityGames([], [streak('s', at(2026, 11, 24), { streak_count: 3 })], [timed('t', at(2026, 11, 24), { correct_count: 5, question_count: 10 })])
    expect(computeQuizWeekHeatmap(games, labelOf).themes[0].cells).toEqual([{ correct: 8, total: 14 }])
  })

  it('keeps the 12 last weeks, empty weeks included, and says nothing for no game', () => {
    const games = activityGames([classic('old', at(2026, 1, 5)), classic('new', at(2026, 11, 24))], [], [])
    const heatmap = computeQuizWeekHeatmap(games, labelOf)
    expect(heatmap.weeks).toHaveLength(12)
    expect(heatmap.weeks[11]).toBe('2026-11-23')
    expect(heatmap.themes[0].cells.filter(Boolean)).toHaveLength(1)
    expect(computeQuizWeekHeatmap([], labelOf)).toEqual({ weeks: [], themes: [], truncated: false })
  })

  it('keeps the most played quizzes and says when it truncated', () => {
    const rows = Array.from({ length: 4 }, (_, index) => classic(`g${index}`, at(2026, 11, 24), { quiz_id: `q${index}`, quiz_title: `Q${index}`, question_count: 10 * (index + 1), correct_count: 1 }))
    const heatmap = computeQuizWeekHeatmap(activityGames(rows, [], []), labelOf, 12, 2)
    expect(heatmap.themes.map((row) => row.label)).toEqual(['q3', 'q2'])
    expect(heatmap.truncated).toBe(true)
  })
})

describe('formatPlaytime', () => {
  it('reads minutes under an hour, then hours and minutes', () => {
    expect(formatPlaytime(0)).toBe('0 min')
    expect(formatPlaytime(45 * 60)).toBe('45 min')
    expect(formatPlaytime(3600)).toBe('1 h 00')
    expect(formatPlaytime(12 * 3600 + 32 * 60 + 40)).toBe('12 h 33')
    expect(formatPlaytime(752 * 60 + 36)).toBe('12 h 33')
  })

  it('does not go negative', () => {
    expect(formatPlaytime(-5)).toBe('0 min')
  })
})
