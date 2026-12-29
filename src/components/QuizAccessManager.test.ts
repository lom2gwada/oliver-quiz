// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fr } from '../i18n/fr'

vi.mock('../i18n', () => ({
  useTranslation: () => ({ t: (key: keyof typeof fr, ...args: unknown[]) => { const value = fr[key] as unknown; return typeof value === 'function' ? (value as (...a: unknown[]) => string)(...args) : value }, language: 'fr' }),
}))
vi.mock('../utils/supabase', () => ({ supabase: {} }))
vi.mock('../utils/hostedQuizzes', () => ({
  fetchAccessGrants: vi.fn(), fetchAllProfiles: vi.fn(), grantAccess: vi.fn(), revokeAccess: vi.fn(), setQuizVisibility: vi.fn(),
}))
vi.mock('../utils/quizAdmins', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/quizAdmins')>()),
  fetchQuizAccessUsers: vi.fn(), searchQuizUsers: vi.fn(), fetchQuizAccessEmails: vi.fn(), addQuizAccessEmail: vi.fn(), removeQuizAccessEmail: vi.fn(),
}))

import * as hosted from '../utils/hostedQuizzes'
import * as admins from '../utils/quizAdmins'
import { QuizAccessManager } from './QuizAccessManager'
import { SEARCH_DELAY_MS } from './QuizUserSearch'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocked = (fn: unknown) => fn as ReturnType<typeof vi.fn>
const fetchAllProfiles = mocked(hosted.fetchAllProfiles)
const fetchAccessGrants = mocked(hosted.fetchAccessGrants)
const grantAccess = mocked(hosted.grantAccess)
const revokeAccess = mocked(hosted.revokeAccess)
const setVisibility = mocked(hosted.setQuizVisibility)
const fetchEmails = mocked(admins.fetchQuizAccessEmails)
const addEmail = mocked(admins.addQuizAccessEmail)
const removeEmail = mocked(admins.removeQuizAccessEmail)
const fetchAccessUsers = mocked(admins.fetchQuizAccessUsers)
const search = mocked(admins.searchQuizUsers)

let container: HTMLDivElement
let root: Root
const onVisibilityChange = vi.fn()
type Level = 'public' | 'protected' | 'private'
const quiz = { id: 'q1', title: 'Mon quiz' }

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
const mount = async (props: { isGlobalAdmin: boolean; isOwner: boolean; visibility?: Level }) => {
  const visibility = props.visibility ?? 'protected'
  await act(async () => { root.render(createElement(QuizAccessManager, { quiz: { ...quiz, is_public: visibility === 'public', visibility }, onVisibilityChange, isGlobalAdmin: props.isGlobalAdmin, isOwner: props.isOwner })) })
  await flush()
}
const radio = (level: Level) => container.querySelector(`input[type="radio"][value="${level}"]`) as HTMLInputElement
const levels = () => container.querySelector('fieldset.quiz-visibility') as HTMLFieldSetElement
const emailInput = () => container.querySelector('input[type="email"]') as HTMLInputElement | null
const submitEmail = async (value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(emailInput(), value)
    emailInput()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  for (const fn of [fetchAllProfiles, fetchAccessGrants, grantAccess, revokeAccess, setVisibility, fetchAccessUsers, search, onVisibilityChange, fetchEmails, addEmail, removeEmail]) fn.mockReset()
  fetchAllProfiles.mockResolvedValue([{ id: 'u1', pseudo: 'Alice', avatar: '🙂' }, { id: 'u2', pseudo: 'Bob', avatar: '😎' }])
  fetchAccessGrants.mockResolvedValue(['u1'])
  fetchAccessUsers.mockResolvedValue([{ user_id: 'u1', pseudo: 'Alice', avatar: '🙂' }])
  grantAccess.mockResolvedValue(undefined)
  revokeAccess.mockResolvedValue(undefined)
  setVisibility.mockResolvedValue(undefined)
  fetchEmails.mockResolvedValue([])
  addEmail.mockResolvedValue(undefined)
  removeEmail.mockResolvedValue(undefined)
  search.mockResolvedValue([])
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => root.unmount()); container.remove(); vi.useRealTimers() })

describe('QuizAccessManager — the global administrator', () => {
  it('ticks every account from the full list, as before', async () => {
    await mount({ isGlobalAdmin: true, isOwner: true })
    expect(fetchAllProfiles).toHaveBeenCalled()
    const boxes = [...container.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]
    expect(boxes).toHaveLength(2)
    expect(boxes[0].checked).toBe(true)
    expect(boxes[1].checked).toBe(false)
    expect(container.querySelector('input[type="search"]')).toBeNull()
  })

  it('can make the quiz public', async () => {
    await mount({ isGlobalAdmin: true, isOwner: true })
    expect(levels().disabled).toBe(false)
    await act(async () => { radio('public').click() })
    await flush()
    expect(setVisibility).toHaveBeenCalledWith('q1', 'public')
    expect(onVisibilityChange).toHaveBeenCalledWith('public')
  })

  it('can make it private, and puts the level back when the database refuses', async () => {
    setVisibility.mockRejectedValue({ message: 'forbidden' })
    await mount({ isGlobalAdmin: true, isOwner: true })
    await act(async () => { radio('private').click() })
    await flush()
    expect(onVisibilityChange.mock.calls).toEqual([['private'], ['protected']])
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })
})

describe('QuizAccessManager — a quiz administrator who is not the global administrator', () => {
  it('never reads the full list of accounts: it lists who has access and searches by pseudo', async () => {
    await mount({ isGlobalAdmin: false, isOwner: false })
    expect(fetchAllProfiles).not.toHaveBeenCalled()
    expect(fetchAccessGrants).not.toHaveBeenCalled()
    expect(fetchAccessUsers).toHaveBeenCalledWith('q1')
    expect(container.querySelector('.quiz-user-results')?.textContent).toContain('Alice')
    expect(container.querySelector('input[type="search"]')).not.toBeNull()
  })

  it('cannot change who sees the quiz unless owner, and says why', async () => {
    await mount({ isGlobalAdmin: false, isOwner: false })
    expect(levels().disabled).toBe(true)
    expect(container.textContent).toContain('Seul un propriétaire du quiz peut le rendre public')
  })

  it('can change it as an owner', async () => {
    await mount({ isGlobalAdmin: false, isOwner: true })
    expect(levels().disabled).toBe(false)
    expect(container.textContent).not.toContain('Seul un propriétaire du quiz peut le rendre public')
  })

  it('removes an access and reloads the list', async () => {
    await mount({ isGlobalAdmin: false, isOwner: false })
    fetchAccessUsers.mockResolvedValue([])
    const revoke = container.querySelector('.quiz-user-results button') as HTMLButtonElement
    expect(revoke.textContent).toBe("Retirer l'accès")
    await act(async () => { revoke.click() })
    await flush()
    expect(revokeAccess).toHaveBeenCalledWith('q1', 'u1')
    expect(container.textContent).toContain("Personne n'a accès à ce quiz pour l'instant.")
  })

  it('gives access to an account found by pseudo, and marks accounts that already have it', async () => {
    search.mockResolvedValue([
      { user_id: 'u1', pseudo: 'Alice', avatar: '🙂', role: null, has_access: true },
      { user_id: 'u3', pseudo: 'Alicia', avatar: '🧙', role: null, has_access: false },
    ])
    await mount({ isGlobalAdmin: false, isOwner: false })
    const input = container.querySelector('input[type="search"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'ali')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { vi.advanceTimersByTime(SEARCH_DELAY_MS + 10) })
    await flush()
    const found = [...container.querySelectorAll('.quiz-user-search .quiz-user-results li')]
    expect(found[0].textContent).toContain('A déjà accès')
    expect(found[0].querySelector('button')).toBeNull()
    const give = found[1].querySelector('button') as HTMLButtonElement
    expect(give.textContent).toBe("Donner l'accès")
    await act(async () => { give.click() })
    await flush()
    expect(grantAccess).toHaveBeenCalledWith('q1', 'u3')
  })

  it('explains a refusal and shows the real list again', async () => {
    revokeAccess.mockRejectedValue({ message: 'forbidden' })
    await mount({ isGlobalAdmin: false, isOwner: false })
    await act(async () => { (container.querySelector('.quiz-user-results button') as HTMLButtonElement).click() })
    await flush()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Vous n'avez pas le droit de faire cela sur ce quiz.")
    expect(fetchAccessUsers).toHaveBeenCalledTimes(2)
  })

  it('hides the access lists when the quiz is public', async () => {
    await mount({ isGlobalAdmin: false, isOwner: true, visibility: 'public' })
    expect(container.querySelector('input[type="search"]')).toBeNull()
    expect(emailInput()).toBeNull()
  })

  it('hides them when the quiz is private, and says they are kept', async () => {
    await mount({ isGlobalAdmin: false, isOwner: true, visibility: 'private' })
    expect(container.querySelector('input[type="search"]')).toBeNull()
    expect(emailInput()).toBeNull()
    expect(container.textContent).toContain('sont conservés')
  })
})

describe('QuizAccessManager — access by email on a protected quiz', () => {
  it('lists the addresses as typed and removes one', async () => {
    fetchEmails.mockResolvedValue([{ email: 'ami@example.org', added_at: '2026-12-29T10:00:00Z' }])
    await mount({ isGlobalAdmin: false, isOwner: false })
    expect(container.querySelector('.quiz-access-emails')?.textContent).toContain('ami@example.org')
    await act(async () => { (container.querySelector('.quiz-access-emails button') as HTMLButtonElement).click() })
    await flush()
    expect(removeEmail).toHaveBeenCalledWith('q1', 'ami@example.org')
    expect(fetchEmails).toHaveBeenCalledTimes(2)
  })

  it('adds an address, then empties the field', async () => {
    await mount({ isGlobalAdmin: true, isOwner: true })
    await submitEmail('  nouveau@example.org ')
    expect(addEmail).toHaveBeenCalledWith('q1', 'nouveau@example.org')
    expect(emailInput()!.value).toBe('')
  })

  it('keeps the address and says why when it is refused', async () => {
    addEmail.mockRejectedValue({ message: 'invalid_email' })
    await mount({ isGlobalAdmin: false, isOwner: true })
    await submitEmail('nouveau@example')
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Cette adresse e-mail n’est pas valide.')
    expect(emailInput()!.value).toBe('nouveau@example')
  })
})
