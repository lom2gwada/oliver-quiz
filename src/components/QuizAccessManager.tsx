import { useEffect, useState, type FormEvent } from 'react'
import type { HostedQuizSummary, QuizVisibility } from '../types/hostedQuiz'
import { useTranslation } from '../i18n'
import { fetchAccessGrants, fetchAllProfiles, grantAccess, revokeAccess, setQuizVisibility, type ProfileSummary } from '../utils/hostedQuizzes'
import { addQuizAccessEmail, classifyQuizAdminError, fetchQuizAccessEmails, fetchQuizAccessUsers, QUIZ_ADMIN_ERROR_KEYS, removeQuizAccessEmail, type QuizAccessEmail, type QuizAccessUser } from '../utils/quizAdmins'
import { QuizUserSearch } from './QuizUserSearch'

interface QuizAccessManagerProps {
  quiz: HostedQuizSummary
  onVisibilityChange: (visibility: QuizVisibility) => void
  /** L'administrateur global voit tous les comptes et les coche ; un administrateur de quiz les retrouve par pseudo (il ne lit pas `profiles`). */
  isGlobalAdmin: boolean
  /** Seuls les propriétaires (et l'administrateur global) changent qui voit le quiz. */
  isOwner: boolean
}

const LEVELS: { id: QuizVisibility; label: 'admin.visibilityPublic' | 'admin.visibilityProtected' | 'admin.visibilityPrivate'; hint: 'admin.visibilityPublicHint' | 'admin.visibilityProtectedHint' | 'admin.visibilityPrivateHint' }[] = [
  { id: 'public', label: 'admin.visibilityPublic', hint: 'admin.visibilityPublicHint' },
  { id: 'protected', label: 'admin.visibilityProtected', hint: 'admin.visibilityProtectedHint' },
  { id: 'private', label: 'admin.visibilityPrivate', hint: 'admin.visibilityPrivateHint' },
]

/** Qui voit ce quiz hébergé (public, protégé, privé : 055), réservé aux propriétaires, et pour un quiz protégé qui y a accès : des comptes,
 * et des adresses e-mail. Le changement de niveau est affiché tout de suite et annulé si la base le refuse. */
export function QuizAccessManager({ quiz, onVisibilityChange, isGlobalAdmin, isOwner }: QuizAccessManagerProps) {
  const { t } = useTranslation()
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [grantedIds, setGrantedIds] = useState<string[]>([])
  const [levelError, setLevelError] = useState('')

  useEffect(() => { if (isGlobalAdmin) fetchAllProfiles().then(setProfiles).catch(() => {}) }, [isGlobalAdmin])
  useEffect(() => { if (isGlobalAdmin) fetchAccessGrants(quiz.id).then(setGrantedIds).catch(() => {}) }, [quiz.id, isGlobalAdmin])

  const toggle = async (userId: string) => {
    const hasAccess = grantedIds.includes(userId)
    setGrantedIds((previous) => hasAccess ? previous.filter((id) => id !== userId) : [...previous, userId])
    try {
      if (hasAccess) await revokeAccess(quiz.id, userId)
      else await grantAccess(quiz.id, userId)
    } catch {
      fetchAccessGrants(quiz.id).then(setGrantedIds).catch(() => {})
    }
  }

  const choose = async (next: QuizVisibility) => {
    const previous = quiz.visibility
    if (next === previous) return
    setLevelError('')
    onVisibilityChange(next)
    try {
      await setQuizVisibility(quiz.id, next)
    } catch {
      onVisibilityChange(previous)
      setLevelError(t('admin.errorTogglePublic'))
    }
  }

  return <div className="quiz-access-list">
    <fieldset className="quiz-visibility" disabled={!isOwner}>
      <legend>{t('admin.visibilityLabel')}</legend>
      {LEVELS.map((level) => <label key={level.id} className="theme-checkbox">
        <input type="radio" name={`visibility-${quiz.id}`} value={level.id} checked={quiz.visibility === level.id} onChange={() => choose(level.id)} />
        <span><strong>{t(level.label)}</strong> — {t(level.hint)}</span>
      </label>)}
    </fieldset>
    {!isOwner && <p className="mode-hint">{t('admin.publicOwnerOnly')}</p>}
    {levelError && <p className="alert" role="alert">{levelError}</p>}
    {quiz.visibility === 'private' && <p className="mode-hint">{t('admin.privateQuizNote')}</p>}
    {quiz.visibility === 'protected' && <>
      {isGlobalAdmin ? <div className="quiz-access-item">
        <div className="quiz-access-users">
          {profiles.map((profile) => <label key={profile.id} className="theme-checkbox">
            <input type="checkbox" checked={grantedIds.includes(profile.id)} onChange={() => toggle(profile.id)} />
            {profile.avatar} {profile.pseudo}
          </label>)}
        </div>
      </div> : <ScopedAccess quizId={quiz.id} />}
      <EmailAccess quizId={quiz.id} />
    </>}
  </div>
}

/** Les adresses e-mail à qui l'accès est donné. La liste ne montre que les adresses saisies : rien ne dit si un compte existe. */
function EmailAccess({ quizId }: { quizId: string }) {
  const { t } = useTranslation()
  const [emails, setEmails] = useState<QuizAccessEmail[] | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const failure = (cause: unknown) => t(QUIZ_ADMIN_ERROR_KEYS[classifyQuizAdminError(cause instanceof Error ? cause.message : (cause as { message?: string } | null)?.message)])

  const load = () => fetchQuizAccessEmails(quizId).then(setEmails).catch((cause) => setError(failure(cause)))
  useEffect(() => { setEmails(null); setError(''); load() }, [quizId])

  const change = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true); setError('')
    try {
      await action()
      await load()
      return true
    } catch (cause) {
      setError(failure(cause))
      return false
    } finally { setBusy(false) }
  }
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (await change(() => addQuizAccessEmail(quizId, email.trim()))) setEmail('')
  }

  return <div className="quiz-access-item">
    <h4>{t('quizAdmin.emailTitle')}</h4>
    <p className="mode-hint">{t('quizAdmin.emailHint')}</p>
    {emails && (emails.length === 0
      ? <p className="mode-hint">{t('quizAdmin.emailNone')}</p>
      : <ul className="quiz-user-results quiz-access-emails">
        {emails.map((item) => <li key={item.email}>
          <span className="quiz-user-name">{item.email}</span>
          <button type="button" className="secondary" disabled={busy} aria-label={t('quizAdmin.emailRemoveLabel', item.email)} onClick={() => change(() => removeQuizAccessEmail(quizId, item.email))}>{t('quizAdmin.emailRemove')}</button>
        </li>)}
      </ul>)}
    <form className="question-create-bar" onSubmit={add}>
      <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-label={t('quizAdmin.emailLabel')} placeholder={t('quizAdmin.emailLabel')} maxLength={254} autoComplete="off" required />
      <button type="submit" className="secondary" disabled={busy || email.trim() === ''}>{t('quizAdmin.emailAdd')}</button>
    </form>
    {error && <p className="alert" role="alert">{error}</p>}
  </div>
}

/** Pour un administrateur de quiz qui n'est pas administrateur global : les comptes qui ont accès, à retirer, et une recherche par
 * pseudo pour en ajouter. */
function ScopedAccess({ quizId }: { quizId: string }) {
  const { t } = useTranslation()
  const [users, setUsers] = useState<QuizAccessUser[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const failure = (cause: unknown) => t(QUIZ_ADMIN_ERROR_KEYS[classifyQuizAdminError(cause instanceof Error ? cause.message : (cause as { message?: string } | null)?.message)])

  const load = () => fetchQuizAccessUsers(quizId).then(setUsers).catch((cause) => setError(failure(cause)))
  useEffect(() => { setUsers(null); setError(''); load() }, [quizId])

  const setAccess = async (userId: string, granted: boolean) => {
    setBusy(true); setError('')
    try {
      if (granted) await grantAccess(quizId, userId)
      else await revokeAccess(quizId, userId)
      await load()
      setRefreshKey((key) => key + 1)
    } catch (cause) {
      setError(failure(cause))
      await load()
    } finally { setBusy(false) }
  }

  return <div className="quiz-access-item">
    <h4>{t('quizAdmin.accessListTitle')}</h4>
    {users && (users.length === 0
      ? <p className="mode-hint">{t('quizAdmin.accessNone')}</p>
      : <ul className="quiz-user-results">
        {users.map((user) => <li key={user.user_id}>
          <span className="quiz-user-name">{user.avatar} {user.pseudo}</span>
          <button type="button" className="secondary" disabled={busy} onClick={() => setAccess(user.user_id, false)}>{t('quizAdmin.revokeAccess')}</button>
        </li>)}
      </ul>)}
    {error && <p className="alert" role="alert">{error}</p>}
    <QuizUserSearch
      quizId={quizId}
      refreshKey={refreshKey}
      renderAction={(match) => match.has_access
        ? <span className="quiz-admin-tag">{t('quizAdmin.hasAccess')}</span>
        : <button type="button" className="secondary" disabled={busy} onClick={() => setAccess(match.user_id, true)}>{t('quizAdmin.grantAccess')}</button>}
    />
  </div>
}
