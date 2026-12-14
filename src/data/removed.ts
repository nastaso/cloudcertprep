import type { Question } from '../types'
import clfC02 from './clf-c02/removed.json'

/**
 * Questions that left a bank, per certification. Only Exam history reads them,
 * so that an old exam can still show them. They are in no practice round, exam or count.
 */
export const REMOVED_QUESTIONS: Record<string, Question[]> = {
  'clf-c02': clfC02 as unknown as Question[],
}
