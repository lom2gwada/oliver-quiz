import { useTranslation } from '../i18n'
import type { ActivityGame } from '../utils/activity'
import { dateTime } from '../utils/dateFormat'
import { formatPercent } from '../utils/format'

interface ActivityGameListProps {
  games: ActivityGame[]
  /** Le nom à afficher de chaque quiz (`quizLabels`). */
  labels: ReadonlyMap<string, string>
  /** Les quiz dont le joueur peut encore ouvrir l'historique, par identifiant. */
  openable: ReadonlySet<string>
  onViewHistory: (quizId: string) => void
}

/** Des parties, tous quiz et tous modes confondus : le mode, le quiz, le résultat propre au mode, la date, et un lien vers l'historique du quiz
 * quand le joueur y a encore accès. */
export function ActivityGameList({ games, labels, openable, onViewHistory }: ActivityGameListProps) {
  const { t, language } = useTranslation()
  const mode = (game: ActivityGame) => t(game.mode === 'classic' ? 'common.modeClassic' : game.mode === 'streak' ? 'common.modeStreak' : 'common.modeTimed')
  const result = (game: ActivityGame) => {
    const { result: value } = game
    if (value.kind === 'score') return formatPercent(value.percent, language)
    if (value.kind === 'streak') return `${value.victory ? '🏆' : '🔥'} ${value.count}`
    return `✅ ${value.correct} / ${value.total}`
  }
  return <ul className="activity-games">
    {games.map((game) => {
      const title = labels.get(game.quizKey) ?? game.quizTitle
      return <li key={`${game.mode}-${game.id}`} className="activity-game">
        <span className="activity-game-mode">{mode(game)}</span>
        <span className="activity-game-title">{title}</span>
        <span className="activity-game-result">{result(game)}</span>
        <time className="activity-game-date" dateTime={game.createdAt}>{dateTime(game.createdAt, language)}</time>
        {game.quizId && openable.has(game.quizId) && <button type="button" className="secondary activity-game-link" aria-label={t('activity.openHistoryLabel', title)} onClick={() => onViewHistory(game.quizId as string)}>{t('activity.openHistory')}</button>}
      </li>
    })}
  </ul>
}
