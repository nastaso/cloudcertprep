import { useId } from 'react'
import type { OptionKey } from '../types'

/** The blank marker a dropdown question carries exactly once in its stem (validator rule). */
const DROPDOWN_BLANK = '____'

interface DropdownStemProps {
  /** The stem with its one `____` blank. */
  question: string
  /** Display key -> option text (already shuffled by the caller). */
  options: Record<string, string>
  /** The picked display key, or null / '' when nothing is picked. */
  value: string | null
  onChange?: (key: string) => void
  disabled?: boolean
}

/**
 * Microsoft's sentence completion: the stem as a sentence with one native
 * <select> at its `____` blank. Rendered INSIDE the question heading (the
 * caller's h2.cc-question-stem), so it returns inline content only. A native
 * select keeps keyboard and screen-reader use for free. Each text part sits in
 * its own element (Google Translate rule). Scored and stored as a single.
 */
export function DropdownStem({ question, options, value, onChange, disabled }: DropdownStemProps) {
  // The sentence around the blank describes the select, so a screen reader
  // tabbing straight to it hears the context, not only its name.
  const uid = useId()
  const at = question.indexOf(DROPDOWN_BLANK)
  const before = at === -1 ? question : question.slice(0, at)
  const after = at === -1 ? '' : question.slice(at + DROPDOWN_BLANK.length)
  const keys = (Object.keys(options) as OptionKey[]).filter(k => options[k])

  return (
    <>
      <span id={`${uid}-before`}>{before}</span>
      <select
        value={value ?? ''}
        onChange={e => onChange?.(e.target.value)}
        disabled={disabled}
        aria-label="Choose the word or phrase for the blank"
        aria-describedby={[before.trim() && `${uid}-before`, after.trim() && `${uid}-after`].filter(Boolean).join(' ') || undefined}
        className="inline-block max-w-full align-baseline mx-1 my-1 min-h-[44px] bg-bg-dark border border-brand/60 rounded-lg px-3 py-2 text-sm md:text-base font-normal text-text-primary hover:border-brand transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-100 disabled:cursor-default disabled:border-border-hairline"
      >
        <option value="">Select...</option>
        {keys.map(k => (
          <option key={k} value={k}>{options[k]}</option>
        ))}
      </select>
      <span id={`${uid}-after`}>{after}</span>
    </>
  )
}
