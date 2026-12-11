/**
 * Finds an explanation that names an answer option by its letter ("option A",
 * "A (Transparency)"). The site shuffles the options, so the learner sees
 * other letters than the ones in the JSON file.
 *
 * Two levels: `sure` cases stop the build. The others can be normal English
 * ("A is the DNS record type ..."), so they only ask for a second look.
 */

const LETTER = '\\(?[A-E]\\)?(?![\\w+#-])'
const START = '(?<=^|[.!?;:]\\s+|\\n)'

const SURE = [
  new RegExp(`\\b[Oo]ptions? ${LETTER}`),
  new RegExp(`\\b[Cc]hoices? (?:(?:is|are) )?${LETTER}`),
  new RegExp(`\\b[Aa]nswers? (?:is|are) ${LETTER}`),
  // Without "is", only B to E: a DNS resolver can "answer A, AAAA, and MX queries".
  new RegExp(`\\b[Aa]nswers? (?!\\(?A)${LETTER}`),
]

const MAYBE = [
  /\([A-E]\)/,
  /\b(?:[Aa]nswer|[Cc]hoice) A\b/,
  /\b(?:[Bb]oth [A-E] and|[Nn]either [A-E] nor|[Uu]nlike) [A-E]\b(?![\w+#-])/,
  // At the start of a sentence: "A is ...", "A, C, and D are ...", "B stores ...", "A) ...", "A: ...", "A (...".
  new RegExp(`${START}[A-E](?:,? (?:and |or )?[A-E])* (?:is|are|was|were|does|do)\\b`),
  new RegExp(`${START}[B-E] \\(?[a-z]`),
  new RegExp(`${START}[A-E](?:\\)|:|\\.| -| \\([A-Z])`),
]

/** "A (Transparency)": the words in brackets are the text of that very option. */
function findLabelledOption(text, options) {
  for (const [, letter, words] of text.matchAll(/\b([A-E]) \(([^)]+)\)/g)) {
    const option = String(options?.[letter] ?? '').toLowerCase()
    const said = words.toLowerCase()
    // The whole option, or at least its first three words: "A (Address) record" is not the option "Address resolution".
    if (option && (said.startsWith(option) || (option.startsWith(said) && said.split(' ').length >= 3))) {
      return `${letter} (${words})`
    }
  }
  return null
}

/**
 * @param {string} text the explanation
 * @param {Record<string, string>} [options] the options of the same question
 * @returns {{ words: string, sure: boolean } | null}
 */
export function findOptionLetter(text, options) {
  const labelled = findLabelledOption(text, options)
  if (labelled) return { words: labelled, sure: true }
  for (const pattern of SURE) {
    const match = text.match(pattern)
    if (match) return { words: match[0], sure: true }
  }
  for (const pattern of MAYBE) {
    const match = text.match(pattern)
    if (match) return { words: match[0], sure: false }
  }
  return null
}
