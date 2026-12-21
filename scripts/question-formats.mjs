import { readProviders } from './lib/exam-data.mjs'
import { readRegistryCerts } from './lib/registry.mjs'

const certs = readRegistryCerts()
const providers = readProviders()

export const YESNO_ROWS = Object.fromEntries(
  certs.filter(c => c.yesnoRows !== undefined).map(c => [c.code, c.yesnoRows]),
)
export const LEARN_URL_REQUIRED = new Set(certs.filter(c => c.learnUrlRequired).map(c => c.code))
export const EXPLANATION_REQUIRED = LEARN_URL_REQUIRED
export const LEARN_URL_HOSTS = Object.fromEntries(
  certs.map(c => [c.code, providers[c.provider].learnUrlHosts]),
)

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0
}

/**
 * A yesno question: `statements` (2 to 5, exactly YESNO_ROWS[cert] where set),
 * non-empty and unique; `correctYesNo` booleans of the same length; options all
 * empty, `answer` '' and `isMultiAnswer` false, like ordering and matching.
 */
export function checkYesNo(q, certCode) {
  const errors = []
  const { statements, correctYesNo } = q
  const rows = YESNO_ROWS[certCode]
  if (!Array.isArray(statements)) {
    errors.push('yesno question missing statements array')
  } else {
    if (rows !== undefined && statements.length !== rows) {
      errors.push(`yesno needs exactly ${rows} statements for ${certCode}, has ${statements.length}`)
    } else if (statements.length < 2 || statements.length > 5) {
      errors.push(`yesno needs 2 to 5 statements, has ${statements.length}`)
    }
    if (!statements.every(isNonEmptyString)) {
      errors.push('yesno statements must be non-empty strings')
    } else if (new Set(statements.map(s => s.trim())).size !== statements.length) {
      errors.push('yesno statements must be unique')
    }
  }
  if (!Array.isArray(correctYesNo) || !correctYesNo.every(v => typeof v === 'boolean')) {
    errors.push('yesno question needs correctYesNo, an array of booleans')
  } else if (Array.isArray(statements) && correctYesNo.length !== statements.length) {
    errors.push(`correctYesNo has ${correctYesNo.length} values for ${statements.length} statements`)
  }
  const options = q.options && typeof q.options === 'object' && !Array.isArray(q.options) ? q.options : null
  if (!options || !['A', 'B', 'C', 'D'].every(k => k in options)) {
    errors.push('yesno options must be an object with A, B, C and D all empty strings')
  } else if (Object.values(options).some(v => v !== undefined && v !== '')) {
    errors.push('yesno options must all be empty strings')
  }
  if (q.answer !== '') {
    errors.push('yesno answer must be an empty string')
  }
  if (q.isMultiAnswer !== false) {
    errors.push('yesno question must have isMultiAnswer false')
  }
  return errors
}

/**
 * `isMultiAnswer` must be a boolean when present, and an explicit `type` must
 * agree with it: 'multi' needs true, every other type false (the pages pick the
 * input and the answer shape from isMultiAnswer, the grading from the type).
 */
export function checkTypeAgreement(q) {
  const errors = []
  if (q.isMultiAnswer !== undefined && typeof q.isMultiAnswer !== 'boolean') {
    errors.push(`isMultiAnswer must be true or false, is ${JSON.stringify(q.isMultiAnswer)}`)
    return errors
  }
  if (q.type === 'multi' && q.isMultiAnswer !== true) {
    errors.push('type "multi" needs isMultiAnswer true')
  } else if (typeof q.type === 'string' && q.type !== 'multi' && q.isMultiAnswer === true) {
    errors.push(`type "${q.type}" needs isMultiAnswer false`)
  }
  return errors
}

/**
 * single and multi: an option is a button, so an empty value would show a
 * blank answer. A 3-option question leaves the unused key out instead.
 */
export function checkChoiceOptions(q, qType) {
  if (qType !== 'single' && qType !== 'multi') return []
  if (!q.options || typeof q.options !== 'object') return []
  return Object.keys(q.options)
    .filter(k => q.options[k] === '')
    .map(k => `option ${k} is an empty string (a 3-option question leaves the key out)`)
}

/**
 * `display` may only be 'dropdown', only on a single question, and the stem
 * must hold exactly one blank (`____`) for the dropdown to sit in.
 */
export function checkDisplay(q, qType) {
  if (q.display === undefined) return []
  const errors = []
  if (q.display !== 'dropdown') {
    errors.push(`invalid display "${q.display}" (only "dropdown")`)
    return errors
  }
  if (qType !== 'single') {
    errors.push(`display "dropdown" is only for single questions, this one is ${qType}`)
  }
  const blanks = typeof q.question === 'string' ? (q.question.match(/_{3,}/g) || []) : []
  if (blanks.length !== 1 || blanks[0] !== '____') {
    errors.push(`display "dropdown" needs exactly one ____ blank in the question, found ${blanks.length}`)
  }
  return errors
}

/**
 * The pairing rule of a matching question. Without `reuseTargets` each option
 * maps to a distinct target (one to one, as before). With `reuseTargets: true`
 * a target may repeat and some may go unused, but at least two distinct
 * targets must be used. Unknown keys are reported by the caller.
 */
export function checkMatchingTargets(q, optionKeys, targetKeys) {
  const errors = []
  if (q.reuseTargets !== undefined && typeof q.reuseTargets !== 'boolean') {
    errors.push('reuseTargets must be true or false')
  }
  const matches = q.correctMatches && typeof q.correctMatches === 'object' ? q.correctMatches : {}
  const usedTargets = new Set(Object.values(matches).filter(tk => targetKeys.includes(tk)))
  if (q.reuseTargets === true) {
    if (usedTargets.size < 2) {
      errors.push(`correctMatches with reuseTargets must use at least 2 distinct targets, uses ${usedTargets.size}`)
    }
  } else if (usedTargets.size !== optionKeys.length) {
    errors.push(`correctMatches must be one-to-one - ${optionKeys.length} option(s) map to only ${usedTargets.size} distinct target(s)`)
  }
  return errors
}

/**
 * `learnUrl`: optional, required for certs in LEARN_URL_REQUIRED; when present
 * an https URL on a permitted host if the provider lists any.
 */
export function checkLearnUrl(q, certCode) {
  const errors = []
  if (q.learnUrl === undefined) {
    if (LEARN_URL_REQUIRED.has(certCode)) errors.push(`learnUrl is required on every ${certCode} question`)
    return errors
  }
  let url = null
  try {
    url = typeof q.learnUrl === 'string' ? new URL(q.learnUrl) : null
  } catch {
    url = null
  }
  const hosts = LEARN_URL_HOSTS[certCode]
  if (!url || url.protocol !== 'https:' || (hosts && !hosts.includes(url.hostname)) || q.learnUrl !== q.learnUrl.trim()) {
    const where = hosts ? ` on ${hosts.join(' or ')}` : ''
    errors.push(`learnUrl "${q.learnUrl}" must be an https link${where}`)
  }
  return errors
}
