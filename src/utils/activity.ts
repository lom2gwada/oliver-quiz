import type { QuizResultRow, StatBucket, StreakResultRow, ThemeWeekHeatmap, TimedResultRow } from '../types/history'
import { localDay } from './dateFormat'
import { mergeGames, type HistoryGame } from './historyGames'
import { weekStartKey, weekKeysBetween } from './quizHistory'

/** Une partie de n'importe quel mode, ramenée à ce dont la vue « Activité » a besoin. */
export interface ActivityGame {
  id: string
  mode: HistoryGame['mode']
  createdAt: string
  /** Le quiz, par `quiz_id` quand il existe, sinon par son titre figé (même règle que l'historique d'un quiz). */
  quizKey: string
  quizId: string | null
  quizTitle: string
  /** Questions répondues dans la partie. */
  questions: number
  /** Parmi elles, les bonnes réponses. */
  correct: number
  seconds: number
  /** Le jour de la partie à l'heure locale du joueur, `AAAA-MM-JJ`. */
  day: string
  /** Le résultat propre au mode, pour l'afficher : le score (classique), la série (sans-faute), les bonnes réponses (contre-la-montre). */
  result: { kind: 'score'; percent: number } | { kind: 'streak'; count: number; victory: boolean } | { kind: 'timed'; correct: number; total: number }
}

const sumBuckets = (buckets: Record<string, StatBucket> | null | undefined) =>
  Object.values(buckets ?? {}).reduce((sum, bucket) => ({ correct: sum.correct + bucket.correct, total: sum.total + bucket.total }), { correct: 0, total: 0 })

/** Questions répondues et bonnes réponses d'une partie, selon son mode :
 *  - classique : `question_count` et `correct_count` (à défaut, la somme de ses thèmes) ;
 *  - contre-la-montre : `question_count` et `correct_count` ;
 *  - sans-faute : `streak_count` bonnes réponses, plus la question ratée qui a mis fin à la série — sauf en cas de victoire. */
function toActivityGame(game: HistoryGame): ActivityGame {
  const base = { id: game.id, mode: game.mode, createdAt: game.created_at, day: localDay(new Date(game.created_at)) }
  if (game.mode === 'classic') {
    const { row } = game
    const fallback = sumBuckets(row.by_theme)
    return { ...base, quizKey: row.quiz_id ?? row.quiz_title, quizId: row.quiz_id, quizTitle: row.quiz_title, questions: row.question_count ?? fallback.total, correct: row.correct_count ?? fallback.correct, seconds: row.elapsed_seconds, result: { kind: 'score', percent: row.score } }
  }
  if (game.mode === 'streak') {
    const { row } = game
    return { ...base, quizKey: row.quiz_id ?? row.quiz_title, quizId: row.quiz_id, quizTitle: row.quiz_title, questions: row.streak_count + (row.victory ? 0 : 1), correct: row.streak_count, seconds: row.elapsed_seconds, result: { kind: 'streak', count: row.streak_count, victory: row.victory } }
  }
  const { row } = game
  return { ...base, quizKey: row.quiz_id ?? row.quiz_title, quizId: row.quiz_id, quizTitle: row.quiz_title, questions: row.question_count, correct: row.correct_count, seconds: row.elapsed_seconds, result: { kind: 'timed', correct: row.correct_count, total: row.question_count } }
}

/** Toutes les parties du joueur, tous quiz et tous modes confondus, de la plus récente à la plus ancienne. Une partie contre-la-montre sans
 * aucune question est ignorée, comme dans l'historique d'un quiz. */
export function activityGames(classic: QuizResultRow[], streak: StreakResultRow[], timed: TimedResultRow[]): ActivityGame[] {
  return mergeGames(classic, streak, timed).map(toActivityGame)
}

/** Le nom à afficher de chaque quiz : celui d'aujourd'hui quand le quiz est encore accessible (il a pu être renommé), sinon le titre le plus
 * récent rencontré dans ses parties. `current` : les quiz accessibles, par identifiant. */
export function quizLabels(games: ActivityGame[], current: ReadonlyMap<string, string>): Map<string, string> {
  const labels = new Map<string, string>()
  for (const game of games) {
    if (labels.has(game.quizKey)) continue
    labels.set(game.quizKey, (game.quizId && current.get(game.quizId)) || game.quizTitle)
  }
  return labels
}

const addDays = (day: string, offset: number): string => {
  const [year, month, date] = day.split('-').map(Number)
  return localDay(new Date(year, month - 1, date + offset))
}

/** Jours consécutifs avec au moins une partie : la série en cours et la plus longue. La série en cours reste en vie si le dernier jour joué
 * est hier (on a encore toute la journée pour la prolonger) ; sinon elle est à 0. */
export function dayStreaks(activeDays: ReadonlySet<string>, today: Date): { current: number; best: number } {
  const sorted = Array.from(activeDays).sort()
  let best = 0
  let run = 0
  sorted.forEach((day, index) => {
    run = index > 0 && addDays(sorted[index - 1], 1) === day ? run + 1 : 1
    best = Math.max(best, run)
  })
  const todayKey = localDay(today)
  let cursor = activeDays.has(todayKey) ? todayKey : addDays(todayKey, -1)
  let current = 0
  while (activeDays.has(cursor)) { current += 1; cursor = addDays(cursor, -1) }
  return { current, best }
}

/** Un temps de jeu cumulé, lisible à l'échelle de plusieurs heures : « 45 min », « 12 h 32 » (et non « 752:36 », qu'on lirait comme des minutes et des secondes). */
export function formatPlaytime(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60)
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

export interface ActivityTotals {
  games: number
  seconds: number
  questions: number
  quizzes: number
  activeDays: number
  currentStreak: number
  bestStreak: number
}

export function computeActivityTotals(games: ActivityGame[], today: Date): ActivityTotals {
  const days = new Set(games.map((game) => game.day))
  const { current, best } = dayStreaks(days, today)
  return {
    games: games.length,
    seconds: games.reduce((sum, game) => sum + game.seconds, 0),
    questions: games.reduce((sum, game) => sum + game.questions, 0),
    quizzes: new Set(games.map((game) => game.quizKey)).size,
    activeDays: days.size,
    currentStreak: current,
    bestStreak: best,
  }
}

export interface CalendarDay {
  /** `AAAA-MM-JJ`. */
  key: string
  questions: number
  games: number
  /** 0 = rien joué ; 1 à 4 = de plus en plus de questions, relativement au meilleur jour de la période. */
  level: 0 | 1 | 2 | 3 | 4
  /** Un jour qui n'est pas encore arrivé (la fin de la semaine en cours). */
  future: boolean
}

export interface ActivityCalendar {
  /** Les lundis des semaines affichées, de la plus ancienne à la plus récente (la dernière contient aujourd'hui). */
  weeks: string[]
  /** `days[semaine][jour]`, le jour 0 étant le lundi. */
  days: CalendarDay[][]
}

/** Le calendrier des `weeks` dernières semaines (lundi en tête de chaque colonne), la dernière étant celle d'aujourd'hui. L'intensité d'un jour
 * est relative au meilleur jour de la période : 4 niveaux, un jour joué n'est jamais au niveau 0. */
export function computeActivityCalendar(games: ActivityGame[], today: Date, weeks = 26): ActivityCalendar {
  const lastMonday = weekStartKey(today)
  const firstMonday = addDays(lastMonday, -7 * (weeks - 1))
  const weekKeys = Array.from({ length: weeks }, (_, index) => addDays(firstMonday, 7 * index))
  const perDay = new Map<string, { questions: number; games: number }>()
  for (const game of games) {
    const entry = perDay.get(game.day) ?? { questions: 0, games: 0 }
    entry.questions += game.questions
    entry.games += 1
    perDay.set(game.day, entry)
  }
  const todayKey = localDay(today)
  const columns = weekKeys.map((monday) => Array.from({ length: 7 }, (_, offset) => {
    const key = addDays(monday, offset)
    return { key, ...(perDay.get(key) ?? { questions: 0, games: 0 }), future: key > todayKey }
  }))
  const max = Math.max(0, ...columns.flat().map((day) => day.questions))
  const level = (questions: number): CalendarDay['level'] => (questions <= 0 || max <= 0 ? 0 : (Math.min(4, Math.max(1, Math.ceil((4 * questions) / max))) as CalendarDay['level']))
  return { weeks: weekKeys, days: columns.map((column) => column.map((day) => ({ ...day, level: level(day.questions) }))) }
}

/** Les parties d'un jour (`AAAA-MM-JJ`), de la plus récente à la plus ancienne. */
export const gamesOfDay = (games: ActivityGame[], day: string): ActivityGame[] => games.filter((game) => game.day === day)

/** Croise les quiz (lignes) et les semaines (colonnes) : pour chaque case, les bonnes réponses sur les questions répondues cette semaine-là,
 * `null` si le quiz n'a pas été joué. Même forme et mêmes règles que la heat map des thèmes d'un quiz (`computeThemeWeekHeatmap`) : de la première
 * à la dernière semaine jouée, limitée aux `maxWeeks` dernières, et aux `maxQuizzes` quiz les plus joués. */
export function computeQuizWeekHeatmap(games: ActivityGame[], labelOf: (quizKey: string) => string, maxWeeks = 12, maxQuizzes = 15): ThemeWeekHeatmap {
  const playedWeeks = Array.from(new Set(games.map((game) => weekStartKey(new Date(game.createdAt))))).sort()
  const weekKeys = playedWeeks.length ? weekKeysBetween(playedWeeks[0], playedWeeks[playedWeeks.length - 1]).slice(-maxWeeks) : []
  const byQuiz = new Map<string, Map<string, StatBucket>>()
  for (const game of games) {
    const week = weekStartKey(new Date(game.createdAt))
    if (!weekKeys.includes(week)) continue
    const weeks = byQuiz.get(game.quizKey) ?? new Map<string, StatBucket>()
    const cell = weeks.get(week) ?? { correct: 0, total: 0 }
    cell.correct += game.correct
    cell.total += game.questions
    weeks.set(week, cell)
    byQuiz.set(game.quizKey, weeks)
  }
  const totalOf = (weeks: Map<string, StatBucket>) => Array.from(weeks.values()).reduce((sum, cell) => sum + cell.total, 0)
  const all = Array.from(byQuiz.entries()).sort(([, a], [, b]) => totalOf(b) - totalOf(a))
  return {
    weeks: weekKeys,
    themes: all.slice(0, maxQuizzes).map(([key, weeks]) => ({ label: labelOf(key), cells: weekKeys.map((week) => weeks.get(week) ?? null) })),
    truncated: all.length > maxQuizzes,
  }
}
