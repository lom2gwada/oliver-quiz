import { describe, expect, it, vi } from 'vitest'
import type { BooleanQuestion, QCMQuestion } from '../types/quiz'
import { computeDueQuestions, createQuestionProgressJob, MAX_BOX, nextBox, reviewOutcomes, selectReviewCards, summarizeOutcomes } from './leitner'

const { select, upsert } = vi.hoisted(() => ({ select: vi.fn(), upsert: vi.fn() }))
vi.mock('./supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: select }), upsert }) } }))

const qcm: QCMQuestion = {
  id: 'q1', category: 'histoire', difficulty: 'easy', tags: [], explanation: '', points: 1,
  type: 'qcm', question: 'Q ?',
  content: { multiple: false, answers: [{ id: 'a', label: 'A', isCorrect: true }, { id: 'b', label: 'B', isCorrect: false }] },
}
const bool: BooleanQuestion = {
  id: 'q2', category: 'geo', difficulty: 'medium', tags: [], explanation: '', points: 2,
  type: 'boolean', question: 'Vrai ou faux ?', content: { isTrue: true },
}

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()

describe('nextBox', () => {
  it('advances by one box on a correct answer', () => {
    expect(nextBox(1, true)).toBe(2)
    expect(nextBox(3, true)).toBe(4)
  })

  it('caps at the highest box', () => {
    expect(nextBox(MAX_BOX, true)).toBe(MAX_BOX)
  })

  it('resets to box 1 on a wrong answer, regardless of the current box', () => {
    expect(nextBox(4, false)).toBe(1)
    expect(nextBox(1, false)).toBe(1)
  })
})

/** Joue une réponse (juste ou fausse) sur une carte de la boîte `from`, à l'instant `now`, et rend la ligne enregistrée. */
async function answerAt(now: Date, from: number, correct = true) {
  vi.useFakeTimers({ now })
  select.mockResolvedValue({ data: [{ quiz_id: 'quiz-1', question_id: 'q2', box: from, due_at: inDays(-1) }], error: null })
  upsert.mockResolvedValue({ error: null })
  await createQuestionProgressJob('quiz-1', [bool], { q2: [correct ? 'true' : 'false'] })()
  vi.useRealTimers()
  return upsert.mock.lastCall![0][0] as { box: number; due_at: string }
}

/** Une heure locale : `local(2026, 1, 1, 12)` = le 1er janvier 2026 à midi, chez le joueur. */
const local = (year: number, month: number, day: number, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute)

describe('createQuestionProgressJob intervals', () => {
  it.each([[1, 2, 1], [2, 3, 3], [3, 4, 7], [4, 5, 14], [5, 6, 30], [6, 6, 30]])('a right answer from box %i moves to box %i, due %i day(s) later at 4 a.m.', async (from, box, days) => {
    const row = await answerAt(local(2026, 1, 1, 12), from)
    expect(row.box).toBe(box)
    expect(row.due_at).toBe(local(2026, 1, 1 + days, 4).toISOString())
  })
})

describe('the review day starts at 4 a.m.', () => {
  const tomorrow = local(2026, 1, 11, 4).toISOString()

  it.each([
    ['at 4 a.m.', local(2026, 1, 10, 4, 0)],
    ['in the morning', local(2026, 1, 10, 8, 15)],
    ['late in the evening', local(2026, 1, 10, 23, 50)],
    ['after midnight, still the same day', local(2026, 1, 11, 1, 30)],
    ['just before 4 a.m.', local(2026, 1, 11, 3, 59)],
  ])('an answer %s is due the next review day, whatever the hour', async (_when, now) => {
    expect((await answerAt(now, 1)).due_at).toBe(tomorrow)
  })

  it('crosses the end of a month and of a year', async () => {
    expect((await answerAt(local(2026, 1, 31, 22), 2)).due_at).toBe(local(2026, 2, 3, 4).toISOString())
    expect((await answerAt(local(2026, 1, 1, 2), 1)).due_at).toBe(local(2026, 1, 1, 4).toISOString())
    expect((await answerAt(local(2025, 12, 31, 12), 5)).due_at).toBe(local(2026, 1, 30, 4).toISOString())
  })

  it('stays at 4 a.m. local time on both sides of a daylight saving change', async () => {
    vi.stubEnv('TZ', 'Europe/Paris')
    try {
      // Passage à l'heure d'été le 29 mars 2026, retour le 25 octobre : 4 h à Paris vaut 02:00 UTC l'été, 03:00 UTC l'hiver.
      expect((await answerAt(new Date('2026-03-28T11:00:00Z'), 2)).due_at).toBe('2026-03-31T02:00:00.000Z')
      expect((await answerAt(new Date('2026-10-24T10:00:00Z'), 2)).due_at).toBe('2026-10-27T03:00:00.000Z')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('leaves a missed question due right away', async () => {
    const now = local(2026, 1, 10, 18, 30)
    const row = await answerAt(now, 4, false)
    expect(row.box).toBe(1)
    expect(row.due_at).toBe(now.toISOString())
  })
})

describe('computeDueQuestions', () => {
  it('includes a card whose due date has passed', () => {
    const progress = [{ quiz_id: 'quiz-1', question_id: 'q1', box: 1, due_at: inDays(-1) }]
    const due = computeDueQuestions(progress, [qcm, bool])
    expect(due).toEqual([{ question: qcm, box: 1 }])
  })

  it('excludes a card not due yet', () => {
    const progress = [{ quiz_id: 'quiz-1', question_id: 'q1', box: 2, due_at: inDays(5) }]
    expect(computeDueQuestions(progress, [qcm, bool])).toEqual([])
  })

  it('excludes progress for a question no longer in the quiz', () => {
    const progress = [{ quiz_id: 'quiz-1', question_id: 'deleted-question', box: 1, due_at: inDays(-1) }]
    expect(computeDueQuestions(progress, [qcm, bool])).toEqual([])
  })

  it('sorts the lowest box (most fragile) first', () => {
    const progress = [
      { quiz_id: 'quiz-1', question_id: 'q1', box: 3, due_at: inDays(-1) },
      { quiz_id: 'quiz-1', question_id: 'q2', box: 1, due_at: inDays(-1) },
    ]
    expect(computeDueQuestions(progress, [qcm, bool]).map((card) => card.question.id)).toEqual(['q2', 'q1'])
  })

  it('breaks a tie within the same box by the earliest due date', () => {
    const progress = [
      { quiz_id: 'quiz-1', question_id: 'q1', box: 1, due_at: inDays(-1) },
      { quiz_id: 'quiz-1', question_id: 'q2', box: 1, due_at: inDays(-3) },
    ]
    expect(computeDueQuestions(progress, [qcm, bool]).map((card) => card.question.id)).toEqual(['q2', 'q1'])
  })
})

describe('selectReviewCards', () => {
  const card = (index: number, box: number) => ({ question: { ...qcm, id: `q${index}` } as QCMQuestion, box })
  /** 6 cartes fragiles (boîte 1) puis 24 de la boîte 2, déjà triées par priorité comme le fait `computeDueQuestions`. */
  const due = [...Array.from({ length: 6 }, (_, index) => card(index, 1)), ...Array.from({ length: 24 }, (_, index) => card(index + 6, 2))]
  const ids = (cards: { question: { id: string } }[]) => cards.map((card) => card.question.id)

  it('never returns more questions than requested or than are due, without duplicates', () => {
    expect(selectReviewCards(due, 10)).toHaveLength(10)
    expect(selectReviewCards(due, 100)).toHaveLength(30)
    const selected = ids(selectReviewCards(due, 20))
    expect(new Set(selected).size).toBe(selected.length)
  })

  it('always includes the most fragile cards for the priority half', () => {
    for (let run = 0; run < 100; run += 1) {
      const selected = ids(selectReviewCards(due, 10))
      // la moitié de 10 = les 5 premières cartes triées par priorité, toujours présentes
      ;['q0', 'q1', 'q2', 'q3', 'q4'].forEach((id) => expect(selected).toContain(id))
    }
  })

  it('draws the other half at random among the remaining due cards, so the backlog comes back', () => {
    const seenFromTheRest = new Set<string>()
    for (let run = 0; run < 300; run += 1) {
      ids(selectReviewCards(due, 10)).filter((id) => Number(id.slice(1)) >= 5).forEach((id) => seenFromTheRest.add(id))
    }
    // sur 300 sessions, (presque) toutes les 25 cartes restantes ont fini par être proposées
    expect(seenFromTheRest.size).toBeGreaterThanOrEqual(23)
  })

  it('rounds the priority half up and handles an odd count', () => {
    for (let run = 0; run < 50; run += 1) {
      const selected = ids(selectReviewCards(due, 5))
      ;['q0', 'q1', 'q2'].forEach((id) => expect(selected).toContain(id))
      expect(selected).toHaveLength(5)
    }
  })

  it('shuffles the order of the session instead of starting with the most fragile card', () => {
    const firstCards = new Set<string>()
    for (let run = 0; run < 200; run += 1) firstCards.add(ids(selectReviewCards(due, 10))[0])
    expect(firstCards.size).toBeGreaterThan(3)
  })

  it('returns every due card (shuffled) when fewer are due than requested, and nothing when none are due', () => {
    expect(ids(selectReviewCards(due.slice(0, 4), 20)).sort()).toEqual(['q0', 'q1', 'q2', 'q3'])
    expect(selectReviewCards([], 20)).toEqual([])
  })
})

describe('reviewOutcomes', () => {
  const question = (id: string) => ({ ...qcm, id }) as QCMQuestion
  const right = (q: QCMQuestion) => q.content.answers.filter((answer) => answer.isCorrect).map((answer) => answer.id)
  const wrong = (q: QCMQuestion) => q.content.answers.filter((answer) => !answer.isCorrect).slice(0, 1).map((answer) => answer.id)
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(question)

  it('moves a right answer up one box and sends a wrong one back to box 1', () => {
    const outcomes = reviewOutcomes([a, b], { a: right(a), b: wrong(b) }, { a: 2, b: 4 })
    expect(outcomes.map(({ from, to, correct }) => [from, to, correct])).toEqual([[2, 3, true], [4, 1, false]])
  })

  it('starts from box 1 for a question the player has no box for, and does not go past the last box', () => {
    const outcomes = reviewOutcomes([a, b], { a: right(a), b: right(b) }, { b: MAX_BOX })
    expect(outcomes.map(({ from, to }) => [from, to])).toEqual([[1, 2], [MAX_BOX, MAX_BOX]])
  })

  it('counts a skipped question as missed', () => {
    expect(reviewOutcomes([a], {}, { a: 3 })[0]).toMatchObject({ from: 3, to: 1, correct: false })
  })

  it('summarises moves up, falls back to box 1 and questions that stay put', () => {
    const outcomes = reviewOutcomes([a, b, c, d], { a: right(a), b: wrong(b), c: right(c), d: wrong(d) }, { a: 1, b: 3, c: MAX_BOX, d: 1 })
    expect(summarizeOutcomes(outcomes)).toEqual({ up: 1, down: 1, same: 2 })
  })
})
