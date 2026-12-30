import type { QuizCoverage } from './coverage'

/** Les critères de tri des quiz commencés de « Mes quiz ». */
export const COVERAGE_SORTS = ['played', 'due', 'progress', 'title', 'size'] as const
export type CoverageSort = (typeof COVERAGE_SORTS)[number]

/** `reversed` inverse le sens naturel du critère : plus récent, plus à revoir, plus découvert, de A à Z, plus gros d'abord. */
export interface CoverageOrder { by: CoverageSort; reversed: boolean }

export const DEFAULT_ORDER: CoverageOrder = { by: 'played', reversed: false }

const progress = (row: QuizCoverage) => (row.question_count > 0 ? Math.min(row.seen_count, row.question_count) / row.question_count : 0)
const byTitle = (a: QuizCoverage, b: QuizCoverage) => a.quiz_title.localeCompare(b.quiz_title)
const byPlayed = (a: QuizCoverage, b: QuizCoverage) => (b.last_played_at ?? '').localeCompare(a.last_played_at ?? '')

/** Chaque critère dans son sens naturel. */
const COMPARE: Record<CoverageSort, (a: QuizCoverage, b: QuizCoverage) => number> = {
  played: byPlayed,
  due: (a, b) => b.due_count - a.due_count,
  progress: (a, b) => progress(b) - progress(a),
  title: byTitle,
  size: (a, b) => b.question_count - a.question_count,
}

/** Les quiz triés (sans modifier la liste reçue). À égalité, le plus récemment joué puis le titre, quel que soit le sens choisi. */
export function sortCoverage(rows: readonly QuizCoverage[], order: CoverageOrder): QuizCoverage[] {
  const direction = order.reversed ? -1 : 1
  return [...rows].sort((a, b) => direction * COMPARE[order.by](a, b) || byPlayed(a, b) || byTitle(a, b))
}

const STORAGE_KEY = 'oliver-quiz:overview-order'

/** Le tri choisi sur cet appareil ; le tri par défaut si rien n'est gardé, si la valeur est inconnue ou si le stockage est indisponible. */
export function loadOrder(): CoverageOrder {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<CoverageOrder> | null
    if (stored && COVERAGE_SORTS.includes(stored.by as CoverageSort)) return { by: stored.by as CoverageSort, reversed: stored.reversed === true }
  } catch { /* stockage indisponible ou valeur illisible */ }
  return DEFAULT_ORDER
}

export function saveOrder(order: CoverageOrder): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(order)) } catch { /* stockage indisponible : le tri vaut pour la visite en cours */ }
}
