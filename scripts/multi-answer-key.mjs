/**
 * Checks the answer list of a multiple-answer question. Nobody can answer a
 * key with fewer than two answers or with the same letter twice.
 *
 * @param {string[]} answer the answer list, for example ["B", "D"]
 * @returns {string | null} the error text, or null when the list is fine
 */
export function checkMultiAnswerKey(answer) {
  if (answer.length < 2) {
    return `needs at least 2 answers, has ${answer.length}`
  }
  const seen = new Set()
  for (const a of answer) {
    if (seen.has(a)) return `answer key "${a}" is listed twice`
    seen.add(a)
  }
  return null
}
