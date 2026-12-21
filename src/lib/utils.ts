import type { Question, OptionKey, QuestionType } from '../types'
import { MAX_MULTI_ANSWER } from './constants'

/**
 * Resolve a question's response format. `type` is optional in the bank JSON;
 * when absent it is inferred from `isMultiAnswer` for back-compat with the
 * single/multi corpus that predates the discriminator. Ordering/matching
 * questions always carry an explicit `type`.
 */
export function getQuestionType(q: Pick<Question, 'type' | 'isMultiAnswer'>): QuestionType {
  return q.type ?? (q.isMultiAnswer ? 'multi' : 'single')
}

/**
 * Encode a matching question's `{ optionKey: targetKey }` map into a sorted,
 * comparable token array `['A:3', 'B:2', ...]` (sorted by option key for stable
 * storage; `isAnswerCorrect` re-sorts before comparing). The `K:T` token is the
 * on-the-wire shape persisted to the `correct_answer` / `user_answer` text
 * columns (joined with `,`), so a matching question needs no DB migration.
 */
export function matchesToTokens(matches: Record<string, string>): string[] {
  return Object.keys(matches)
    .sort()
    .map(k => `${k}:${matches[k]}`)
}

/**
 * Encode a yesno question's `correctYesNo` into the same sorted token shape as
 * matching: `'<row>:<Y|N>'` with 1-based rows, e.g. `[true, false, true]` ->
 * `['1:Y', '2:N', '3:Y']`. A user's answer uses the same tokens (unanswered rows
 * left out), so it is graded by set equality and stored in the existing text
 * columns as `1:Y,2:N,3:Y` with no DB change. Statements are never shuffled.
 */
export function yesNoToTokens(correctYesNo: boolean[]): string[] {
  return correctYesNo.map((yes, i) => `${i + 1}:${yes ? 'Y' : 'N'}`)
}

/**
 * Convert matching tokens (`['A:3', ...]`) from display keys back to original
 * option keys for DB storage, remapping ONLY the left option key of each token
 * (the right target key is never shuffled). Mirrors `toOriginalAnswer` but for
 * the `K:T` token shape, where a naive whole-string remap would corrupt the
 * pair. Re-sorted by original key so the persisted string is stable.
 */
export function toOriginalMatchTokens(tokens: string[], keyMap: OptionKeyMap): string[] {
  return tokens
    .map(t => {
      const [optionKey, targetKey] = t.split(':')
      return `${keyMap[optionKey] || optionKey}:${targetKey}`
    })
    .sort()
}

/**
 * Encode an in-memory answer value to the single text string persisted in the
 * `user_answer` / `correct_answer` columns, converting display keys back to
 * original bank keys via `keyMap`. Type-aware: matching uses the `K:T` token
 * remap; yesno row tokens pass through, sorted; ordering/single/multi remap
 * plain keys. The inverse decode lives in `QuestionReviewCard` (which
 * `.split(',')` then renders per type).
 */
export function encodeAnswerForDb(
  value: string | string[] | null,
  keyMap: OptionKeyMap,
  type: QuestionType,
): string {
  if (type === 'matching') {
    return toOriginalMatchTokens(Array.isArray(value) ? value : [], keyMap).join(',')
  }
  if (type === 'yesno') {
    // Row tokens carry no option key, so nothing to remap; sort for a stable string.
    return (Array.isArray(value) ? [...value].sort() : []).join(',')
  }
  const original = toOriginalAnswer(value ?? '', keyMap)
  return Array.isArray(original) ? original.join(',') : original
}

/**
 * Look of one option once an answer is checked (review card, practice
 * feedback). A correct option the user did not pick is `missed`, never the
 * same as a correct pick (issue #204).
 */
export function gradedOptionState(isPicked: boolean, isCorrect: boolean): 'default' | 'correct' | 'wrong' | 'missed' {
  if (isPicked) return isCorrect ? 'correct' : 'wrong'
  return isCorrect ? 'missed' : 'default'
}

/**
 * Fisher-Yates shuffle for unbiased random ordering.
 * Shared utility, used by scoring.ts (exam selection) and useSpacedRepetition.ts (practice selection).
 */
export function fisherYatesShuffle<T>(arr: T[]): T[] {
  const shuffled = [...arr]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}

/**
 * Group an array by the value returned from `key(item)`. Insertion order is
 * preserved within each bucket and across keys, matching `Map`'s iteration
 * semantics. Used by the cert switcher, MultiCertHome, and ProviderLanding to
 * group certs by provider/level without three near-identical loops.
 */
export function groupBy<T, K>(list: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of list) {
    const k = key(item)
    const bucket = groups.get(k)
    if (bucket) {
      bucket.push(item)
    } else {
      groups.set(k, [item])
    }
  }
  return groups
}

/** Maps display key to original key so answers can be translated back for DB storage. */
export type OptionKeyMap = Record<string, string>

/**
 * Shuffle a question's answer options into a random order.
 * Returns the shuffled question and a map to convert display keys back to original keys.
 *
 * Flow:
 * 1. Display shuffled options to the user (A/B/C/D labels stay, content moves)
 * 2. User picks a display key (e.g. "B")
 * 3. For live scoring: compare against shuffled question.answer -> correct
 * 4. For DB save: use keyMap to convert "B" -> original key (e.g. "D")
 * 5. History loads original JSON + original keys -> correct display
 */
export function shuffleQuestionOptions(question: Question): { question: Question; keyMap: OptionKeyMap } {
  const originalKeys = (Object.keys(question.options) as OptionKey[]).filter(
    k => question.options[k] !== undefined
  )

  // Shuffle which original slot goes into each display position
  const shuffledSlots = fisherYatesShuffle(
    originalKeys.map(k => ({ key: k, value: question.options[k] }))
  )

  const newOptions = {} as Record<OptionKey, string>
  const displayToOriginal: OptionKeyMap = {}
  const originalToDisplay: Record<string, string> = {}

  originalKeys.forEach((displayKey, i) => {
    const source = shuffledSlots[i]
    newOptions[displayKey] = source.value
    displayToOriginal[displayKey] = source.key
    originalToDisplay[source.key] = displayKey
  })

  // Remap correct answer(s) from original keys -> display keys. The display
  // labels A-E stay put; only the CONTENT behind them moved, so every stored
  // reference to an option key (answer, ordering sequence, matching left key)
  // must be translated to the key now holding that content. Targets are NOT
  // shuffled (the matching right column keeps its 1-5 order), so matching
  // values and ordering are untouched on the right side.
  const remap = (key: string) => originalToDisplay[key] || key
  const newAnswer = Array.isArray(question.answer)
    ? question.answer.map(remap)
    : remap(question.answer)

  const shuffled: Question = { ...question, options: newOptions, answer: newAnswer }

  // Ordering: the correct sequence is a list of option keys -> remap each.
  if (question.correctOrder) {
    shuffled.correctOrder = question.correctOrder.map(remap)
  }
  // Matching: keys are option (left) keys -> remap; values are target (right)
  // keys -> keep as-is (targets are not shuffled).
  if (question.correctMatches) {
    shuffled.correctMatches = Object.fromEntries(
      Object.entries(question.correctMatches).map(([optionKey, targetKey]) => [remap(optionKey), targetKey]),
    )
  }

  return { question: shuffled, keyMap: displayToOriginal }
}

/**
 * Convert shuffled answer key(s) back to original key(s) for database storage.
 * Handles both single-answer (string) and multi-answer (string[]) questions.
 */
export function toOriginalAnswer(
  answer: string | string[],
  keyMap: OptionKeyMap
): string | string[] {
  const toOriginal = (key: string) => keyMap[key] || key

  if (Array.isArray(answer)) {
    return answer.map(toOriginal)
  }
  return answer ? toOriginal(answer) : ''
}

/**
 * Shuffle all questions and track their key mappings.
 * Returns both the shuffled questions and a Map of question ID -> keyMap.
 */
export function shuffleAndMapQuestions(questions: Question[]): {
  questions: Question[]
  keyMaps: Map<string, OptionKeyMap>
} {
  const keyMaps = new Map<string, OptionKeyMap>()
  const shuffled = questions.map(q => {
    const { question: shuffledQ, keyMap } = shuffleQuestionOptions(q)
    keyMaps.set(q.id, keyMap)
    return shuffledQ
  })
  return { questions: shuffled, keyMaps }
}

/**
 * Toggle a multi-answer selection (add if not present, remove if present).
 * Enforces maximum selection limit.
 */
export function toggleMultiAnswer(
  current: string[],
  answer: string,
  max: number
): string[] {
  if (current.includes(answer)) {
    return current.filter(a => a !== answer)
  }
  if (current.length >= max) {
    return current
  }
  return [...current, answer]
}

/**
 * What a screen reader says after an answer: "Incorrect. Correct answer: C, Amazon S3."
 * `points` is given only on certs with per-part scoring (AZ-900): the line then
 * says the points, and "Partly correct" when some parts earned a point, as the
 * screen does. Without `points` (every AWS cert) the text is as before.
 */
export function answerAnnouncement(
  question: Question,
  isCorrect: boolean,
  points?: { earned: number; possible: number } | null,
): string {
  const pointsText = points ? ` ${points.earned} of ${points.possible} ${points.possible === 1 ? 'point' : 'points'}.` : ''
  if (isCorrect) return `Correct.${pointsText}`
  const verdict = points && points.earned > 0 ? 'Partly correct.' : 'Incorrect.'
  const keys = [question.answer].flat().filter(Boolean) as OptionKey[]
  if (keys.length === 0) return `${verdict}${pointsText}` // ordering, matching and yesno show the solution in place
  // A dropdown shows option text only (its letters are never on screen).
  if (question.display === 'dropdown') return `${verdict}${pointsText} Correct answer: ${keys.map((k) => question.options[k]).join('; ')}.`
  return `${verdict}${pointsText} Correct answer: ${keys.map((k) => `${k}, ${question.options[k]}`).join('; ')}.`
}

/**
 * How many options a choose-n question lets the user pick: n, the size of its
 * key. Every AWS multi is a choose two, so for them this is the old fixed cap
 * of MAX_MULTI_ANSWER (2); a choose three (allowed for AZ-900) can now be
 * completed. Non-array answers fall back to MAX_MULTI_ANSWER.
 */
export function multiAnswerLimit(q: Pick<Question, 'answer'>): number {
  return Array.isArray(q.answer) && q.answer.length > 0 ? q.answer.length : MAX_MULTI_ANSWER
}

/** The option keys a single or multi question shows: an empty value is never a button. */
export function visibleOptionEntries(options: Question['options']): [string, string][] {
  return Object.entries(options).filter(([, text]) => typeof text === 'string' && text !== '')
}

/**
 * How many parts of a question an answer fills, for the incomplete-answer
 * warning (certs with `incompleteWarning`): `needed` is what a full
 * answer takes, `done` what this answer has. Single, dropdown and ordering need
 * 1 (ordering counts once reordered); choose n needs n picks; yesno one answer
 * per statement; matching one target per option row.
 */
export function answerProgress(
  q: Question,
  value: string | string[] | null | undefined,
): { done: number; needed: number } {
  const list = Array.isArray(value) ? value : value ? [value] : []
  switch (getQuestionType(q)) {
    case 'multi':
      return { done: new Set(list).size, needed: Array.isArray(q.answer) ? q.answer.length : 1 }
    case 'yesno': {
      const rows = new Set(list.map(t => t.split(':')[0]).filter(Boolean))
      return { done: rows.size, needed: q.statements?.length ?? 0 }
    }
    case 'matching': {
      const rows = new Set(list.map(t => t.split(':')[0]).filter(Boolean))
      const needed = (Object.keys(q.options) as OptionKey[]).filter(k => q.options[k]).length
      return { done: rows.size, needed }
    }
    default:
      return { done: list.length > 0 ? 1 : 0, needed: 1 }
  }
}

/** True when every part of the question has an answer (see `answerProgress`). */
export function isAnswerComplete(q: Question, value: string | string[] | null | undefined): boolean {
  const { done, needed } = answerProgress(q, value)
  return done >= needed
}
