import { useId } from 'react'
import { Check, X } from 'lucide-react'

interface YesNoInputProps {
  /** The statements, in bank order (never shuffled). */
  statements: string[]
  /** User answer as `row:Y|N` tokens (1-based rows), e.g. ['1:Y', '3:N']. `null` => untouched. */
  value: string[] | null
  /** Result mode only: the key, one boolean per statement (true = Yes). */
  correct?: boolean[]
  mode: 'input' | 'result'
  onChange?: (tokens: string[]) => void
  compact?: boolean
}

/** Parse `row:Y|N` tokens into { row: 'Y' | 'N' }. A row given twice counts as unanswered. */
function yesNoTokensToMap(tokens: string[]): Record<string, 'Y' | 'N'> {
  const map: Record<string, 'Y' | 'N'> = {}
  const repeated = new Set<string>()
  for (const t of tokens) {
    const [row, v] = t.split(':')
    if (!row || (v !== 'Y' && v !== 'N')) continue
    if (row in map) repeated.add(row)
    map[row] = v
  }
  for (const row of repeated) delete map[row]
  return map
}

function mapToTokens(map: Record<string, 'Y' | 'N'>): string[] {
  return Object.keys(map)
    .sort()
    .map(row => `${row}:${map[row]}`)
}

const word = (v: 'Y' | 'N' | undefined) => (v === 'Y' ? 'Yes' : v === 'N' ? 'No' : 'Not answered')

/**
 * Microsoft's statement table (AZ-900 "Yes/No series"): one row per statement
 * with a Yes and a No radio. Each row is its own native radio group (shared
 * `name`) wrapped in a role="radiogroup" labelled by the statement, so a screen
 * reader names each group with its statement, Tab moves between rows and the
 * arrow keys switch Yes/No inside a row. Doubles as the read-only result view (review, practice
 * feedback). Every changing text sits alone in its own element (Translate rule).
 */
export function YesNoInput({ statements, value, correct, mode, onChange, compact }: YesNoInputProps) {
  // Called unconditionally (before any early return) to satisfy the Rules of Hooks.
  const uid = useId()
  const picked = yesNoTokensToMap(value ?? [])
  const pad = compact ? 'p-2.5 text-xs md:text-sm' : 'p-3 md:p-3.5 text-sm md:text-base'

  if (mode === 'result') {
    return (
      <div className="space-y-2">
        {statements.map((statement, i) => {
          const row = String(i + 1)
          const chosen = picked[row]
          const key: 'Y' | 'N' | undefined = correct?.[i] === undefined ? undefined : correct[i] ? 'Y' : 'N'
          const isRight = chosen !== undefined && chosen === key
          return (
            <div
              key={row}
              className={`flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 w-full border rounded-xl ${pad} ${isRight ? 'border-success bg-success/10' : 'border-danger bg-danger/10'}`}
            >
              <span className="flex-1 text-text-primary font-medium">{statement}</span>
              <span className="sm:w-44 flex-shrink-0 text-text-muted flex items-start gap-2">
                {isRight
                  ? <Check className="w-4 h-4 text-success flex-shrink-0 mt-0.5" aria-label="correct" />
                  : <X className="w-4 h-4 text-danger flex-shrink-0 mt-0.5" aria-label="wrong" />}
                <span>
                  <span className="block text-text-primary">
                    <span>{chosen === undefined ? 'Not answered' : `Your answer: ${word(chosen)}`}</span>
                  </span>
                  {!isRight && key !== undefined && (
                    <span className="block text-success mt-0.5">
                      <span>{`Correct: ${word(key)}`}</span>
                    </span>
                  )}
                </span>
              </span>
            </div>
          )
        })}
      </div>
    )
  }

  // --- input mode ---
  function setRow(row: string, v: 'Y' | 'N') {
    onChange?.(mapToTokens({ ...picked, [row]: v }))
  }

  const cell =
    'flex items-center justify-center gap-2 min-h-[44px] min-w-[44px] sm:w-16 px-3 rounded-lg border cursor-pointer transition-colors duration-200 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-bg-card'

  return (
    <div>
      {/* Visual column header like Microsoft's table; each radio already carries
          its own "Yes" / "No" label, so this row is hidden from screen readers. */}
      <div aria-hidden="true" className="hidden sm:flex items-center gap-3 px-3.5 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-text-muted">
        <span className="flex-1">Statement</span>
        <span className="w-16 text-center">Yes</span>
        <span className="w-16 text-center">No</span>
      </div>
      <div className="space-y-2.5">
        {statements.map((statement, i) => {
          const row = String(i + 1)
          const name = `${uid}-row-${row}`
          const statementId = `${uid}-statement-${row}`
          return (
            <div
              key={row}
              role="radiogroup"
              aria-labelledby={statementId}
              className={`flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 w-full border border-border-hairline bg-bg-card rounded-xl ${pad}`}
            >
              <span id={statementId} className="flex-1 min-w-0 text-text-primary font-medium">{statement}</span>
              <div className="flex gap-2 sm:gap-3 flex-shrink-0">
                {(['Y', 'N'] as const).map(v => {
                  const checked = picked[row] === v
                  return (
                    <label
                      key={v}
                      className={`${cell} ${checked ? 'border-brand bg-brand/10 text-text-primary' : 'border-text-muted/25 text-text-muted hover:border-text-muted/50 hover:text-text-primary'}`}
                    >
                      <input
                        type="radio"
                        name={name}
                        value={v}
                        checked={checked}
                        onChange={() => setRow(row, v)}
                        className="w-4 h-4 accent-brand cursor-pointer focus:outline-none"
                      />
                      <span className="font-medium sm:sr-only">{v === 'Y' ? 'Yes' : 'No'}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
