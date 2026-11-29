import type { Question } from '../types/quiz'

/** Mot lu à la place d'un trou (`___`) dans un texte à trous, dans la langue de lecture ; une courte pause sinon
 * (langue sans équivalent connu), plutôt qu'un mot de la mauvaise langue. */
function blankWord(languageTag: string): string {
  const base = languageTag.toLowerCase().split('-')[0]
  if (base === 'fr') return 'blanc'
  if (base === 'en') return 'blank'
  return ','
}

/** Ce qui est lu pour l'explication d'une réponse : son texte entier (un code en ligne y est lu sans ses apostrophes inversées). */
export function explanationToSpeech(explanation: string): string {
  return explanation.replace(/`/g, '').replace(/\s+/g, ' ').trim()
}

/** Ce qui est lu pour une question : son énoncé seulement — ni les réponses (inutile et trop long), ni le code,
 * les tableaux ou diagrammes, qui se lisent très mal. Les trous d'un texte à trous deviennent « blanc »/« blank »
 * et les apostrophes inversées du code en ligne sont retirées pour ne pas être épelées. */
export function questionToSpeech(question: Question, languageTag: string): string {
  return question.question
    .replace(/_{3,}/g, ` ${blankWord(languageTag)} `)
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Les mots lus autour d'une réponse, dans la langue de lecture. Une langue sans équivalent connu n'a que des pauses (une virgule) : mieux
 * vaut un silence qu'un mot de la mauvaise langue. Seuls « vrai » et « faux » reviennent à l'anglais, car une réponse vrai ou faux sans ces
 * mots n'aurait aucun sens. */
interface SpeechWords { answer: string; and: string; or: string; then: string; matchedWith: string; true: string; false: string }

const SPEECH_WORDS: Record<string, SpeechWords> = {
  fr: { answer: 'Réponse', and: 'et', or: 'ou', then: 'puis', matchedWith: 'associé à', true: 'Vrai', false: 'Faux' },
  en: { answer: 'Answer', and: 'and', or: 'or', then: 'then', matchedWith: 'matched with', true: 'True', false: 'False' },
}
const PAUSE_ONLY: SpeechWords = { answer: ',', and: ',', or: ',', then: ',', matchedWith: ',', true: 'True', false: 'False' }

const speechWords = (languageTag: string): SpeechWords => SPEECH_WORDS[languageTag.toLowerCase().split('-')[0]] ?? PAUSE_ONLY

/** « a, b et c » : les éléments séparés par des virgules, le dernier introduit par `word` (une pause seulement si `word` est une virgule). */
function joinSpoken(items: string[], word: string): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')}${word === ',' ? ',' : ` ${word}`} ${items[items.length - 1]}`
}

/** La bonne réponse d'une question, mise en mots pour être lue : pas de flèches, de code ni de tableau, qui se lisent mal. */
function answerToSpeech(question: Question, languageTag: string): string {
  const words = speechWords(languageTag)
  switch (question.type) {
    case 'qcm':
    case 'code':
      return joinSpoken(question.content.answers.filter((answer) => answer.isCorrect).map((answer) => answer.label), words.and)
    case 'boolean':
      return question.content.isTrue ? words.true : words.false
    case 'text':
    case 'cloze':
      return joinSpoken(question.content.expectedAnswers, words.or)
    case 'ordering':
      return question.content.correctOrder.map((id) => question.content.items.find((item) => item.id === id)?.label ?? '').filter(Boolean).join(words.then === ',' ? ', ' : `, ${words.then} `)
    case 'matching':
      return question.content.left.map((left) => {
        const right = question.content.right.find((item) => item.id === question.content.correctPairs[left.id])
        return right ? `${left.label}, ${words.matchedWith === ',' ? '' : `${words.matchedWith} `}${right.label}` : left.label
      }).join('. ')
    case 'numeric': {
      const value = String(question.content.target)
      // Une voix française lit « 3,5 » comme un nombre décimal, pas « 3.5 ».
      const spoken = languageTag.toLowerCase().startsWith('fr') ? value.replace('.', ',') : value
      return question.content.unit ? `${spoken} ${question.content.unit}` : spoken
    }
  }
}

/** Ce qui est lu pour « question puis réponse » : l'énoncé (comme `questionToSpeech`), puis « Réponse : » et la bonne réponse. Ni les
 * choix proposés, ni le code, les tableaux ou diagrammes. L'énoncé est terminé par une ponctuation, pour que la voix marque une pause. */
export function questionAndAnswerToSpeech(question: Question, languageTag: string): string {
  const statement = questionToSpeech(question, languageTag)
  const answer = answerToSpeech(question, languageTag).replace(/`/g, '').replace(/\s+/g, ' ').trim()
  const { answer: answerWord } = speechWords(languageTag)
  const lead = /[.?!…:;,]$/.test(statement) || statement === '' ? statement : `${statement}.`
  const label = answerWord === ',' ? ',' : `${answerWord} :`
  return [lead, label, answer].filter(Boolean).join(' ')
}
