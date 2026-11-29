import type { Question } from '../types/quiz'
import { useTranslation } from '../i18n'
import { dictationLanguageTag } from '../utils/dictation'
import { useQuizLanguage } from '../utils/quizLanguageContext'
import { questionAndAnswerToSpeech } from '../utils/speech'
import { ListenButton } from './ListenButton'

/** Lit à voix haute l'énoncé d'une question corrigée, puis sa bonne réponse (jamais celle du joueur). Lue dans la langue du quiz, celle de
 * l'interface à défaut, comme l'explication (`CorrectionExplanation`). Masqué quand le navigateur ne sait pas lire à voix haute. */
export function ListenQuestionAnswer({ question }: { question: Question }) {
  const { t, language } = useTranslation()
  const quizLanguage = useQuizLanguage()
  const languageTag = dictationLanguageTag(quizLanguage, language)
  return <ListenButton key={question.id} text={questionAndAnswerToSpeech(question, languageTag)} languageTag={languageTag} label={t('result.listenQuestionAnswer')} />
}
