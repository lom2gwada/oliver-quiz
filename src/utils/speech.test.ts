import { describe, expect, it } from 'vitest'
import type { Question } from '../types/quiz'
import { explanationToSpeech, questionAndAnswerToSpeech, questionToSpeech } from './speech'

const question = (text: string): Question => ({
  id: 'q', type: 'text', theme: 't', difficulty: 'easy', points: 1, question: text,
  content: { correctAnswer: 'x', acceptedAnswers: [] },
}) as unknown as Question

describe('questionToSpeech', () => {
  it('ne lit que l’énoncé, nettoyé des espaces superflus', () => {
    expect(questionToSpeech(question('  Quelle est   la capitale de la France ?  '), 'fr-FR')).toBe('Quelle est la capitale de la France ?')
  })

  it('remplace les trous par « blanc » en français et « blank » en anglais', () => {
    expect(questionToSpeech(question('Paris est la capitale de ___.'), 'fr-FR')).toBe('Paris est la capitale de blanc .')
    expect(questionToSpeech(question('The capital of France is ______.'), 'en-GB')).toBe('The capital of France is blank .')
  })

  it('marque seulement une pause pour une autre langue', () => {
    expect(questionToSpeech(question('Die Hauptstadt ist ___'), 'de')).toBe('Die Hauptstadt ist ,')
  })

  it('retire les apostrophes inversées du code en ligne', () => {
    expect(questionToSpeech(question('Que renvoie `Array.isArray([])` ?'), 'fr-FR')).toBe('Que renvoie Array.isArray([]) ?')
  })
})

describe('explanationToSpeech', () => {
  it('lit l’explication entière, sans espaces superflus ni apostrophes inversées', () => {
    expect(explanationToSpeech('  Le symbole W vient de « Wolfram ».\n\nOn écrit `W` pour le tungstène.  ')).toBe('Le symbole W vient de « Wolfram ». On écrit W pour le tungstène.')
  })

  it('ne lit rien pour une explication vide', () => {
    expect(explanationToSpeech('  \n ')).toBe('')
  })
})

describe('questionAndAnswerToSpeech', () => {
  const base = { id: 'q', category: 'c', difficulty: 'easy' as const, tags: [] as string[], explanation: 'E', points: 1 }
  const option = (id: string, label: string, isCorrect: boolean) => ({ id, label, isCorrect })
  const qcm = (labels: [string, boolean][], prompt = 'Quelle est la capitale ?'): Question => ({ ...base, type: 'qcm', question: prompt, content: { multiple: labels.filter(([, ok]) => ok).length > 1, answers: labels.map(([label, ok], index) => option(`o${index}`, label, ok)) } })

  it('lit l’énoncé, puis « Réponse : » et la bonne réponse', () => {
    expect(questionAndAnswerToSpeech(qcm([['Lyon', false], ['Paris', true]]), 'fr-FR')).toBe('Quelle est la capitale ? Réponse : Paris')
    expect(questionAndAnswerToSpeech(qcm([['Lyon', false], ['Paris', true]], 'What is the capital?'), 'en-GB')).toBe('What is the capital? Answer : Paris')
  })

  it('ne lit pas les choix proposés, seulement les bonnes réponses', () => {
    expect(questionAndAnswerToSpeech(qcm([['Lyon', false], ['Paris', true], ['Nice', false]]), 'fr-FR')).not.toMatch(/Lyon|Nice/)
  })

  it('énumère plusieurs bonnes réponses avec « et », « and » ou de simples pauses', () => {
    const several = qcm([['A', true], ['B', true], ['C', true], ['D', false]])
    expect(questionAndAnswerToSpeech(several, 'fr-FR')).toBe('Quelle est la capitale ? Réponse : A, B et C')
    expect(questionAndAnswerToSpeech(several, 'en-US')).toBe('Quelle est la capitale ? Answer : A, B and C')
    expect(questionAndAnswerToSpeech(several, 'de')).toBe('Quelle est la capitale ? , A, B, C')
  })

  it('ajoute un point à un énoncé sans ponctuation, pour que la voix marque une pause', () => {
    expect(questionAndAnswerToSpeech(qcm([['Paris', true]], 'La capitale de la France'), 'fr-FR')).toBe('La capitale de la France. Réponse : Paris')
  })

  it('lit un code en ligne sans ses apostrophes inversées', () => {
    expect(questionAndAnswerToSpeech(qcm([['`Array.isArray([])`', true]], 'Que renvoie `typeof []` ?'), 'fr-FR')).toBe('Que renvoie typeof [] ? Réponse : Array.isArray([])')
  })

  it('traite les questions de code comme celles à choix', () => {
    const code: Question = { ...base, type: 'code', question: 'Que fait ce code ?', content: { language: 'js', snippet: 'console.log(1)', multiple: false, answers: [option('a', 'Il affiche 1', true), option('b', 'Il plante', false)] } }
    expect(questionAndAnswerToSpeech(code, 'fr-FR')).toBe('Que fait ce code ? Réponse : Il affiche 1')
    expect(questionAndAnswerToSpeech(code, 'fr-FR')).not.toContain('console.log')
  })

  it('dit « Vrai » ou « Faux », « True » ou « False » — et l’anglais pour une autre langue', () => {
    const bool = (isTrue: boolean): Question => ({ ...base, type: 'boolean', question: 'La Terre est ronde.', content: { isTrue } })
    expect(questionAndAnswerToSpeech(bool(true), 'fr-FR')).toBe('La Terre est ronde. Réponse : Vrai')
    expect(questionAndAnswerToSpeech(bool(false), 'fr-FR')).toBe('La Terre est ronde. Réponse : Faux')
    expect(questionAndAnswerToSpeech(bool(true), 'en-GB')).toBe('La Terre est ronde. Answer : True')
    expect(questionAndAnswerToSpeech(bool(false), 'de')).toBe('La Terre est ronde. , False')
  })

  it('lit les réponses acceptées d’un texte libre séparées par « ou »', () => {
    const text: Question = { ...base, type: 'text', question: 'Capitale de la France ?', content: { expectedAnswers: ['Paris', 'Lutèce'], caseSensitive: false } }
    expect(questionAndAnswerToSpeech(text, 'fr-FR')).toBe('Capitale de la France ? Réponse : Paris ou Lutèce')
    expect(questionAndAnswerToSpeech(text, 'en-GB')).toBe('Capitale de la France ? Answer : Paris or Lutèce')
  })

  it('lit un texte à trous avec « blanc » dans l’énoncé puis le mot attendu', () => {
    const cloze: Question = { ...base, type: 'cloze', question: 'Paris est la capitale de la ___.', content: { expectedAnswers: ['France'], caseSensitive: false } }
    expect(questionAndAnswerToSpeech(cloze, 'fr-FR')).toBe('Paris est la capitale de la blanc . Réponse : France')
  })

  it('lit un ordre sans flèches, avec « puis »', () => {
    const ordering: Question = { ...base, type: 'ordering', question: 'Remets dans l’ordre.', content: { items: [{ id: 'x', label: 'Troisième' }, { id: 'y', label: 'Premier' }, { id: 'z', label: 'Deuxième' }], correctOrder: ['y', 'z', 'x'] } }
    expect(questionAndAnswerToSpeech(ordering, 'fr-FR')).toBe('Remets dans l’ordre. Réponse : Premier, puis Deuxième, puis Troisième')
    expect(questionAndAnswerToSpeech(ordering, 'en-GB')).toContain('Premier, then Deuxième, then Troisième')
    expect(questionAndAnswerToSpeech(ordering, 'de')).toBe('Remets dans l’ordre. , Premier, Deuxième, Troisième')
    expect(questionAndAnswerToSpeech(ordering, 'fr-FR')).not.toContain('→')
  })

  it('lit chaque paire d’une association', () => {
    const matching: Question = { ...base, type: 'matching', question: 'Associe.', content: { left: [{ id: 'l1', label: 'France' }, { id: 'l2', label: 'Italie' }], right: [{ id: 'r1', label: 'Rome' }, { id: 'r2', label: 'Paris' }], correctPairs: { l1: 'r2', l2: 'r1' } } }
    expect(questionAndAnswerToSpeech(matching, 'fr-FR')).toBe('Associe. Réponse : France, associé à Paris. Italie, associé à Rome')
    expect(questionAndAnswerToSpeech(matching, 'en-GB')).toBe('Associe. Answer : France, matched with Paris. Italie, matched with Rome')
    expect(questionAndAnswerToSpeech(matching, 'de')).toBe('Associe. , France, Paris. Italie, Rome')
  })

  it('lit la valeur d’un nombre avec son unité, et une virgule décimale en français', () => {
    const numeric = (target: number, unit?: string): Question => ({ ...base, type: 'numeric', question: 'Combien ?', content: { min: 0, max: 100, step: 1, target, tolerance: 2, unit } })
    expect(questionAndAnswerToSpeech(numeric(42, 'km'), 'fr-FR')).toBe('Combien ? Réponse : 42 km')
    expect(questionAndAnswerToSpeech(numeric(3.5), 'fr-FR')).toBe('Combien ? Réponse : 3,5')
    expect(questionAndAnswerToSpeech(numeric(3.5), 'en-GB')).toBe('Combien ? Answer : 3.5')
  })

  it('ne lit ni image, ni diagramme, ni tableau', () => {
    const withMedia = { ...qcm([['Paris', true]]), imageUrl: 'https://exemple.test/x.png', imageAlt: 'carte', diagram: 'graph TD; A-->B', table: { rows: [['a', 'b']] } } as Question
    expect(questionAndAnswerToSpeech(withMedia, 'fr-FR')).toBe('Quelle est la capitale ? Réponse : Paris')
  })
})
