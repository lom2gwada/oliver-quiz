import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from '../i18n'
import type { ActivityCalendar as Calendar } from '../utils/activity'

const LEVELS = [0, 1, 2, 3, 4] as const

const parseDay = (key: string): Date => {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** Le jour en toutes lettres, dans la langue de l'interface : « mardi 24 novembre 2026 ». */
export const dayLabel = (key: string, language: 'fr' | 'en'): string =>
  parseDay(key).toLocaleDateString(language === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

interface ActivityCalendarProps {
  calendar: Calendar
  /** Le jour dont on affiche les parties (`AAAA-MM-JJ`), le cas échéant. */
  selectedDay: string | null
  onSelect: (day: string | null) => void
}

/** Le calendrier d'activité : une case par jour, une colonne par semaine (lundi en haut), plus foncée selon le nombre de questions répondues.
 * Accessible : chaque case est un bouton qui dit son jour, ses questions et ses parties (la couleur n'est jamais seule à porter l'information) ;
 * un seul arrêt de tabulation, et les flèches parcourent les jours (haut et bas : la veille et le lendemain, gauche et droite : la semaine d'avant
 * et d'après). Choisir un jour le sélectionne, le choisir encore le désélectionne. */
export function ActivityCalendar({ calendar, selectedDay, onSelect }: ActivityCalendarProps) {
  const { t, language } = useTranslation()
  const locale = language === 'en' ? 'en-GB' : 'fr-FR'
  const cells = useMemo(() => calendar.days.flat(), [calendar])
  const lastPlayable = useMemo(() => cells.reduce((last, cell, index) => (cell.future ? last : index), 0), [cells])
  const [focused, setFocused] = useState(lastPlayable)
  const buttons = useRef<Record<number, HTMLButtonElement | null>>({})
  const scroller = useRef<HTMLDivElement>(null)

  // Les semaines récentes sont à droite : sur un écran étroit, le cadre s'ouvre sur elles.
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth }, [calendar])

  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' ? -7 : event.key === 'ArrowRight' ? 7 : 0
    if (step === 0) return
    event.preventDefault()
    const next = Math.min(Math.max(index + step, 0), lastPlayable)
    setFocused(next)
    buttons.current[next]?.focus()
  }

  const monthOf = (monday: string) => parseDay(monday).getMonth()
  const monthLabel = (monday: string) => parseDay(monday).toLocaleDateString(locale, { month: 'short' })
  const weekdayLabel = (offset: number) => new Date(2026, 10, 23 + offset).toLocaleDateString(locale, { weekday: 'short' })

  return <figure className="activity-calendar">
    <figcaption>
      <h3 className="stats-group-title">{t('activity.calendarTitle')}</h3>
      <p className="mode-hint">{t('activity.calendarHint')}</p>
    </figcaption>
    <div className="activity-calendar-scroll" ref={scroller}>
      <div className="activity-calendar-body">
        <div className="activity-weekdays" aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6].map((offset) => <span key={offset}>{offset === 0 || offset === 2 || offset === 4 ? weekdayLabel(offset) : ''}</span>)}</div>
        <div>
          <div className="activity-months" aria-hidden="true">
            {calendar.weeks.map((monday, index) => <span key={monday}>{index === 0 || monthOf(monday) !== monthOf(calendar.weeks[index - 1]) ? monthLabel(monday) : ''}</span>)}
          </div>
          <div className="activity-grid" role="group" aria-label={t('activity.calendarTitle')}>
            {cells.map((cell, index) => {
              if (cell.future) return <span key={cell.key} className="activity-cell activity-cell-future" aria-hidden="true" />
              const label = cell.games > 0 ? t('activity.cellLabel', dayLabel(cell.key, language), cell.questions, cell.games) : t('activity.cellNone', dayLabel(cell.key, language))
              return <button
                key={cell.key}
                ref={(element) => { buttons.current[index] = element }}
                type="button"
                className={`activity-cell level-${cell.level}${selectedDay === cell.key ? ' is-selected' : ''}`}
                aria-label={label}
                title={label}
                aria-pressed={selectedDay === cell.key}
                tabIndex={index === focused ? 0 : -1}
                onFocus={() => setFocused(index)}
                onKeyDown={(event) => move(event, index)}
                onClick={() => onSelect(selectedDay === cell.key ? null : cell.key)}
              />
            })}
          </div>
        </div>
      </div>
    </div>
    <div className="activity-legend" aria-hidden="true">
      <span>{t('activity.legendLess')}</span>
      {LEVELS.map((level) => <span key={level} className={`activity-cell level-${level}`} />)}
      <span>{t('activity.legendMore')}</span>
    </div>
  </figure>
}
