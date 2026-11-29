import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from '../i18n'
import { activityGames, computeActivityCalendar, computeActivityTotals, computeQuizWeekHeatmap, formatPlaytime, gamesOfDay, quizLabels } from '../utils/activity'
import type { QuizCoverage } from '../utils/coverage'
import { formatNumber } from '../utils/format'
import { fetchQuizHistory, fetchStreakHistory, fetchTimedHistory } from '../utils/quizHistory'
import { ActivityCalendar, dayLabel } from './ActivityCalendar'
import { ActivityGameList } from './ActivityGameList'
import { ThemeHeatmap } from './ThemeHeatmap'
import type { QuizResultRow, StreakResultRow, TimedResultRow } from '../types/history'

export interface ActivityHistory { classic: QuizResultRow[]; streak: StreakResultRow[]; timed: TimedResultRow[] }

interface ActivityTabProps {
  /** Les quiz accessibles au joueur (déjà chargés par « Mes quiz ») : leur nom d'aujourd'hui, et ceux dont on peut ouvrir l'historique. */
  coverage: QuizCoverage[]
  onViewHistory: (quizId: string) => void
}

/** Combien de parties récentes montrer sous le calendrier. */
const RECENT_GAMES = 10

/** La vision globale de l'activité du joueur sur tous ses quiz, dans le temps : chiffres clés, calendrier d'activité, réussite par quiz et par
 * semaine, parties récentes. Tout se calcule à partir de l'historique des parties (`quiz_results`, `streak_results`, `timed_results`). */
export function ActivityTab({ coverage, onViewHistory }: ActivityTabProps) {
  const { t, language } = useTranslation()
  const [history, setHistory] = useState<ActivityHistory | null>(null)
  const [error, setError] = useState(false)

  const load = () => {
    setError(false)
    Promise.all([fetchQuizHistory(), fetchStreakHistory(), fetchTimedHistory()])
      .then(([classic, streak, timed]) => setHistory({ classic, streak, timed }))
      .catch(() => setError(true))
  }
  useEffect(load, [])

  if (error) return <p className="alert" role="alert">{t('activity.errorLoad')} <button type="button" className="secondary alert-retry" onClick={load}>{t('start.retry')}</button></p>
  if (!history) return <p>{t('common.loading')}</p>
  return <ActivityView history={history} coverage={coverage} onViewHistory={onViewHistory} />
}

/** L'affichage de la vision globale, à partir de l'historique déjà chargé. */
export function ActivityView({ history, coverage, onViewHistory, today }: { history: ActivityHistory; coverage: QuizCoverage[]; onViewHistory: (quizId: string) => void; today?: Date }) {
  const { t, language } = useTranslation()
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  // « Aujourd'hui » est figé à l'affichage : un nouveau `Date` à chaque rendu referait tous les calculs et remettrait le calendrier à droite.
  const [now] = useState(() => today ?? new Date())
  const view = useMemo(() => {
    const games = activityGames(history.classic, history.streak, history.timed)
    const current = new Map(coverage.map((row) => [row.quiz_id, row.quiz_title]))
    const labels = quizLabels(games, current)
    return {
      games,
      labels,
      totals: computeActivityTotals(games, now),
      calendar: computeActivityCalendar(games, now),
      heatmap: computeQuizWeekHeatmap(games, (key) => labels.get(key) ?? key),
    }
  }, [history, coverage, now])
  const openable = useMemo(() => new Set(coverage.map((row) => row.quiz_id)), [coverage])

  if (view.games.length === 0) return <p>{t('activity.empty')}</p>

  const { totals } = view
  const days = (count: number) => t('activity.days', count)
  const tiles: { label: string; value: string }[] = [
    { label: t('activity.games'), value: formatNumber(totals.games, language) },
    { label: t('activity.playtime'), value: formatPlaytime(totals.seconds) },
    { label: t('activity.questions'), value: formatNumber(totals.questions, language) },
    { label: t('activity.quizzes'), value: formatNumber(totals.quizzes, language) },
    { label: t('activity.activeDays'), value: formatNumber(totals.activeDays, language) },
    { label: t('activity.currentStreak'), value: days(totals.currentStreak) },
    { label: t('activity.bestStreak'), value: days(totals.bestStreak) },
  ]
  const dayGames = selectedDay ? gamesOfDay(view.games, selectedDay) : []

  return <>
    <div className="records-grid">
      {tiles.map((tile) => <div className="record-tile" key={tile.label}><span className="record-value">{tile.value}</span><span className="record-label">{tile.label}</span></div>)}
    </div>
    <ActivityCalendar calendar={view.calendar} selectedDay={selectedDay} onSelect={setSelectedDay} />
    {selectedDay && <div className="activity-day" role="region" aria-label={t('activity.dayTitle', dayLabel(selectedDay, language))}>
      <h3 className="stats-group-title">{t('activity.dayTitle', dayLabel(selectedDay, language))}</h3>
      {dayGames.length === 0 ? <p className="mode-hint">{t('activity.dayEmpty')}</p> : <ActivityGameList games={dayGames} labels={view.labels} openable={openable} onViewHistory={onViewHistory} />}
    </div>}
    {view.heatmap.themes.length > 0 && <ThemeHeatmap
      heatmap={view.heatmap}
      title={t('activity.quizHeatmapTitle')}
      rowLabel={t('activity.quizColumn')}
      note={view.heatmap.truncated ? t('activity.quizHeatmapNote', view.heatmap.themes.length) : undefined}
    />}
    <h3 className="stats-group-title">{t('activity.recentTitle')}</h3>
    <ActivityGameList games={view.games.slice(0, RECENT_GAMES)} labels={view.labels} openable={openable} onViewHistory={onViewHistory} />
  </>
}
