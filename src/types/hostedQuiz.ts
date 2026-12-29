/** Qui voit un quiz (055) : tout le monde (`public`), les personnes à qui l'accès est donné (`protected`), ou ses seuls propriétaires et
 * administrateurs (`private`). */
export type QuizVisibility = 'public' | 'protected' | 'private'

export interface HostedQuizSummary {
  id: string
  title: string
  /** Tenue égale à `visibility === 'public'` par la base. */
  is_public: boolean
  visibility: QuizVisibility
}

export interface HostedQuizRow extends HostedQuizSummary {
  content: unknown
  created_by: string | null
  created_at: string
  updated_at: string
}
